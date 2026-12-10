import contextlib
import datetime as dt
import io
import json
import os
import shlex
import sys
import tempfile
from pathlib import Path
import unittest

SCRIPTS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS))
import setup_fleet_sync as setup  # noqa: E402


TOKEN = "A" * 43
SHA = "c0ffee" + "0" * 58
MAP_LINES = (
    "export FLEET_ROBOT_MAP_KEY='tang-1-v1'\n"
    "export FLEET_ROBOT_FRAME_ID='map'\n"
    "export FLEET_MAP_PACKAGE_PATH='/home/x/.config/campustour/maps/tang-1-v1.zip'\n"
    f"export FLEET_MAP_PACKAGE_SHA256='{SHA}'\n"
)


class FakeSystem:
    """systemctl and the launcher as the script calls them, recorded; never the real ones."""
    def __init__(self, active=False, start_code=0):
        self.active, self.start_code, self.calls = active, start_code, []

    def __call__(self, argv, **kwargs):
        self.calls.append(list(argv))
        if argv[:3] == ["systemctl", "--user", "is-active"]:
            return type("Result", (), {"returncode": 0 if self.active else 3, "stdout": "active\n" if self.active else "inactive\n", "stderr": ""})()
        return type("Result", (), {"returncode": self.start_code, "stdout": "", "stderr": "Unit sct-fleet.service not found." if self.start_code else ""})()


class SetupFleetSyncTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.home = Path(self.temp.name)
        self.env_path = self.home / ".config" / "campustour" / "fleet-sync.env"

    def tearDown(self):
        self.temp.cleanup()

    def env_values(self):
        values = {}
        for line in self.env_path.read_text(encoding="utf-8").splitlines():
            key, shell_value = line.removeprefix("export ").split("=", 1)
            values[key] = shlex.split(shell_value)[0]
        return values

    def with_map(self, extra=""):
        self.env_path.parent.mkdir(parents=True, exist_ok=True)
        self.env_path.write_text(MAP_LINES + extra, encoding="utf-8")

    def run_main(self, answers, system=None, sleep=None, clock=None, argv=()):
        """main() with scripted answers; returns (code, stdout, stderr, prompts asked)."""
        prompts, answers = [], iter(answers)

        def ask(prompt):
            prompts.append(prompt)
            return next(answers)

        def hidden(prompt):
            prompts.append(prompt)
            return TOKEN

        stdout, stderr = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            result = setup.main(list(argv), ask, hidden, self.home, environment={},
                                service_runner=system or FakeSystem(), sleep=sleep or (lambda _: None),
                                clock=clock or iter(range(0, 10_000, 5)).__next__)
        self.prompts = prompts
        return result, stdout.getvalue(), stderr.getvalue()

    def status_after_save(self, **sync):
        """A sleep that writes fleet-service.json as the service would once it reloaded the new setup."""
        state = self.home / ".local" / "state" / "sct-robot"

        def sleep(_):
            state.mkdir(parents=True, exist_ok=True)
            at = (dt.datetime.now() + dt.timedelta(seconds=5)).isoformat(timespec="seconds")
            (state / "fleet-service.json").write_text(json.dumps(dict(why="telemetry", sync=dict(at=at, **sync))))
        return sleep

    # Two questions only: RobotCode and the key. The URL is the default or --url; there is no probe.
    def test_first_install_asks_two_questions_and_saves_the_identity(self):
        system = FakeSystem(active=True)
        line = "[WARN] [1] [robot_01.fleet_bridge]: No map configured; waiting for LoadMap command."
        result, out, err = self.run_main(["amr_05"], system, self.status_after_save(state="awaiting_map", line=line))

        self.assertEqual(result, 0, err)
        self.assertEqual(self.prompts, ["RobotCode: ", "Robot credential (input hidden): "])
        # Exactly the identity: the running service starts the bridge on it (ADR-0090, no map lines needed).
        values = self.env_values()
        self.assertEqual(set(values), {"FLEET_SYNC_URL", "FLEET_ROBOT_CODE", "FLEET_ROBOT_CREDENTIAL_FILE"})
        self.assertEqual(values["FLEET_SYNC_URL"], "https://api.fptcampustour.cloud/api/fleet/v1/sync")
        self.assertEqual(values["FLEET_ROBOT_CREDENTIAL_FILE"], str(self.home / ".config" / "campustour" / "amr_05.credential"))
        self.assertIn("Đã lưu danh tính. Dịch vụ sct-fleet sẽ tự tải và nạp bản đồ sau khi bạn gán trên web.", out)
        self.assertIn("✓ Dịch vụ sct-fleet đã chạy với amr_05 và đang chờ lệnh nạp bản đồ.", out)
        self.assertNotIn(TOKEN, out + err)

    def test_a_map_mismatch_answer_proves_the_key(self):
        self.with_map()
        line = "Map on MiniPC (tang-1-v1) differs from assigned map (betea-v2); waiting for LoadMap command."
        result, out, err = self.run_main(["amr_05"], FakeSystem(active=True),
                                         self.status_after_save(state="awaiting_map", line=line))
        self.assertEqual(result, 0, err)
        self.assertIn("✓ Server đã nhận khóa của amr_05.", out)

    def test_identity_only_with_a_stopped_service_names_it(self):
        result, out, err = self.run_main(["amr_05"], FakeSystem(active=False))
        self.assertEqual(result, 0, err)
        self.assertIn("Dịch vụ sct-fleet chưa chạy: chạy robot fleet start rồi xem robot fleet status.", out)

    def test_url_flag_overrides_the_default_and_is_validated(self):
        result, _, err = self.run_main(["amr_05"], argv=["--url", "https://staging.example.test/api/fleet/v1/sync"])
        self.assertEqual(result, 0, err)
        self.assertEqual(self.prompts, ["RobotCode: ", "Robot credential (input hidden): "])
        self.assertEqual(self.env_values()["FLEET_SYNC_URL"], "https://staging.example.test/api/fleet/v1/sync")

        for bad in ("http://staging.example.test/sync", "https://user:pw@x.test/sync", "https://x.test/sync?a=1"):
            with self.subTest(url=bad):
                result, _, err = self.run_main([], argv=["--url", bad])
                self.assertEqual(result, 2)
                self.assertIn("FLEET_SYNC_URL", err)
                self.assertEqual(self.prompts, [])          # refused before asking anything
        self.assertEqual(self.env_values()["FLEET_SYNC_URL"], "https://staging.example.test/api/fleet/v1/sync")

    def test_a_new_key_for_the_same_robot_does_not_ask_and_keeps_the_map_lines(self):
        self.with_map("# hand note\nexport FLEET_SYNC_URL='https://old.example.test/api/fleet/v1/sync'\nexport FLEET_ROBOT_CODE='amr_05'\n")
        (self.env_path.parent / "amr_05.credential").write_text("B" * 43 + "\n")
        result, out, err = self.run_main(["amr_05"], FakeSystem(active=True),
                                         self.status_after_save(state="connected", line="Fleet Sync acknowledged"))
        self.assertEqual(result, 0, err)
        self.assertEqual(self.prompts, ["RobotCode: ", "Robot credential (input hidden): "])
        text = self.env_path.read_text(encoding="utf-8")
        for line in MAP_LINES.splitlines() + ["# hand note"]:
            self.assertIn(line, text)
        self.assertEqual(setup.read_env(self.env_path)["FLEET_SYNC_URL"], setup.DEFAULT_URL)
        self.assertEqual(text.count("FLEET_ROBOT_CODE="), 1)
        self.assertEqual((self.env_path.parent / "amr_05.credential").read_text().strip(), TOKEN)
        self.assertIn("✓ Server đã nhận dữ liệu của amr_05.", out)

    def test_another_robots_identity_asks_overwrite_and_names_the_old_robot(self):
        self.with_map("export FLEET_ROBOT_CODE='amr_04'\n")
        result, out, _ = self.run_main(["amr_05", "no"])
        self.assertEqual(result, 2)
        self.assertEqual(self.prompts[-1], "Type OVERWRITE to replace amr_04 with amr_05: ")
        self.assertIn("MiniPC này đang mang danh tính robot amr_04.", out)
        self.assertIn("Existing setup retained (amr_04).", out)
        self.assertEqual(setup.read_env(self.env_path)["FLEET_ROBOT_CODE"], "amr_04")
        self.assertFalse((self.env_path.parent / "amr_05.credential").exists())

        result, _, err = self.run_main(["amr_05", "OVERWRITE"], FakeSystem(active=False))
        self.assertEqual(result, 0, err)
        self.assertEqual(len(self.prompts), 3)
        self.assertEqual(setup.read_env(self.env_path)["FLEET_ROBOT_CODE"], "amr_05")
        self.assertEqual(setup.read_env(self.env_path)["FLEET_ROBOT_MAP_KEY"], "tang-1-v1")

    def test_overwrite_is_not_asked_without_an_identity_or_for_a_leftover_key_file(self):
        self.env_path.parent.mkdir(parents=True)
        (self.env_path.parent / "amr_05.credential").write_text("B" * 43 + "\n")
        result, _, err = self.run_main(["amr_05"])
        self.assertEqual(result, 0, err)
        self.assertEqual(self.prompts, ["RobotCode: ", "Robot credential (input hidden): "])

    def test_env_values_are_shell_safe_and_files_private(self):
        env_path, credential_path = setup.save_identity(self.home, "https://sync.example.test/path", "amr_01", TOKEN)
        setup.update_env(env_path, {"FLEET_ROBOT_MAP_KEY": "map 'alpha';$(id)", "FLEET_ROBOT_FRAME_ID": "map frame"})

        config = env_path.read_text(encoding="utf-8")
        self.assertNotIn(TOKEN, config)
        self.assertIn("'\"'\"'", config)  # embedded apostrophe is safely quoted for POSIX shell
        self.assertEqual(credential_path.read_text(encoding="utf-8").strip(), TOKEN)
        self.assertEqual(os.stat(env_path.parent).st_mode & 0o777, 0o700)
        self.assertEqual(os.stat(env_path).st_mode & 0o777, 0o600)
        self.assertEqual(os.stat(credential_path).st_mode & 0o777, 0o600)
        values = self.env_values()
        self.assertEqual(values["FLEET_ROBOT_MAP_KEY"], "map 'alpha';$(id)")
        self.assertEqual(values["FLEET_ROBOT_FRAME_ID"], "map frame")
        self.assertEqual(values["FLEET_ROBOT_CODE"], "amr_01")

    def test_update_env_replaces_in_place_drops_copies_and_appends_new_keys(self):
        self.env_path.parent.mkdir(parents=True)
        self.env_path.write_text("A=1\nFLEET_ROBOT_CODE=old\n# FLEET_ROBOT_CODE=comment\nexport FLEET_ROBOT_CODE='again'\n")
        setup.update_env(self.env_path, {"FLEET_ROBOT_CODE": "amr_05", "FLEET_SYNC_URL": "https://x"})
        self.assertEqual(self.env_path.read_text(), "A=1\nexport FLEET_ROBOT_CODE='amr_05'\n# FLEET_ROBOT_CODE=comment\n"
                                                    "export FLEET_SYNC_URL='https://x'\n")

    def test_robot_code_credential_and_map_value_contracts(self):
        self.assertTrue(setup.ROBOT_CODE.fullmatch("amr_01.-"))
        self.assertTrue(setup.ROBOT_CODE.fullmatch("A" * 100))
        self.assertFalse(setup.ROBOT_CODE.fullmatch("-amr"))
        self.assertFalse(setup.ROBOT_CODE.fullmatch("éclair"))
        self.assertFalse(setup.ROBOT_CODE.fullmatch("A" * 101))
        self.assertTrue(setup.MAP_VALUE.fullmatch("tang-1-v1"))
        self.assertFalse(setup.MAP_VALUE.fullmatch(""))
        self.assertFalse(setup.MAP_VALUE.fullmatch("a" * 101))
        self.assertFalse(setup.MAP_VALUE.fullmatch("a\nb"))

    def test_a_bad_robot_code_is_refused_before_the_key_is_asked(self):
        result, _, err = self.run_main(["-amr"])
        self.assertEqual(result, 2)
        self.assertIn("RobotCode must start", err)
        self.assertEqual(self.prompts, ["RobotCode: "])
        self.assertFalse(self.env_path.exists())

    # A new key on a robot that has a map: the running service reloads it and the script says how it went.
    def test_reports_a_refused_key_with_the_log_line_and_a_hint(self):
        self.with_map()
        line = "Fleet Sync retry/recovery: HTTP 401 Unauthorized " + "x" * 300
        result, out, err = self.run_main(["amr_05"], FakeSystem(active=True),
                                         self.status_after_save(state="retrying", line=line))
        self.assertEqual(result, 1)
        self.assertIn("✗ Fleet Sync retrying: ", out)
        self.assertIn(line[-160:], out)
        self.assertNotIn(line[:40], out)                 # cut to the last 160 characters
        self.assertIn("khóa không khớp, kiểm tra 4 ký tự cuối với web", out)
        self.assertNotIn(TOKEN, out + err)

    def test_says_what_the_service_waits_for_when_nothing_comes(self):
        self.with_map()
        state = self.home / ".local" / "state" / "sct-robot"
        state.mkdir(parents=True)
        old = (dt.datetime.now() - dt.timedelta(hours=1)).isoformat(timespec="seconds")
        (state / "fleet-service.json").write_text(json.dumps(dict(why="waiting for NTP: clock not synchronized",
                                                                   sync=dict(state="connected", line="old", at=old))))
        result, out, _ = self.run_main(["amr_05"], FakeSystem(active=True))
        self.assertEqual(result, 1)
        self.assertNotIn("✓", out)                       # an old line says nothing about this setup
        self.assertIn("Sau 45 giây chưa có kết quả. Dịch vụ đang: waiting for NTP: clock not synchronized", out)
        self.assertIn("timedatectl timesync-status", out)
        self.assertIn("robot fleet status", out)

    def test_a_stopped_service_is_only_named_never_started_or_asked(self):
        self.with_map()
        system = FakeSystem(active=False)
        result, out, err = self.run_main(["amr_05"], system)
        self.assertEqual(result, 0, err)
        self.assertEqual(self.prompts, ["RobotCode: ", "Robot credential (input hidden): "])
        self.assertEqual([c for c in system.calls if c[-2:] == ["fleet", "start"]], [])
        self.assertIn("Dịch vụ sct-fleet chưa chạy: chạy robot fleet start rồi xem robot fleet status.", out)


if __name__ == "__main__":
    unittest.main()
