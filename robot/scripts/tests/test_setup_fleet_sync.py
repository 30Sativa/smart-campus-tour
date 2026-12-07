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
from unittest.mock import patch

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

    def run_main(self, answers, system=None, sleep=None, clock=None):
        answers = iter(answers)
        stdout, stderr = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            result = setup.main(lambda _: next(answers), lambda _: TOKEN, self.home, environment={},
                                service_runner=system or FakeSystem(), sleep=sleep or (lambda _: None),
                                clock=clock or iter(range(0, 10_000, 5)).__next__)
        return result, stdout.getvalue(), stderr.getvalue()

    def status_after_save(self, **sync):
        """A sleep that writes fleet-service.json as the service would once it reloaded the new setup."""
        state = self.home / ".local" / "state" / "sct-robot"

        def sleep(_):
            state.mkdir(parents=True, exist_ok=True)
            at = (dt.datetime.now() + dt.timedelta(seconds=5)).isoformat(timespec="seconds")
            (state / "fleet-service.json").write_text(json.dumps(dict(why="telemetry", sync=dict(at=at, **sync))))
        return sleep

    # The identity half only: URL, RobotCode and the key; the map lines belong to "robot map use".
    def test_first_install_saves_the_identity_and_points_to_robot_map_use(self):
        prompts = []
        answers = iter(["", "amr_05"])
        stdout = io.StringIO()

        def ask(prompt):
            prompts.append(prompt)
            return next(answers)

        system = FakeSystem(active=True)
        with contextlib.redirect_stdout(stdout):
            result = setup.main(ask, lambda _: TOKEN, self.home, environment={}, service_runner=system)

        self.assertEqual(result, 0)
        self.assertEqual(prompts, [f"Fleet Sync URL [{setup.DEFAULT_URL}]: ", "RobotCode: "])
        values = self.env_values()
        self.assertEqual(set(values), {"FLEET_SYNC_URL", "FLEET_ROBOT_CODE", "FLEET_ROBOT_CREDENTIAL_FILE"})
        self.assertEqual(values["FLEET_ROBOT_CREDENTIAL_FILE"], str(self.home / ".config" / "campustour" / "amr_05.credential"))
        self.assertIn("Đã lưu danh tính. Dịch vụ sct-fleet sẽ tự tải và nạp bản đồ sau khi bạn gán trên web.", stdout.getvalue())
        # No MapKey yet, so no bridge can run: no probe question and no waiting.
        self.assertEqual(system.calls, [])
        self.assertNotIn(TOKEN, stdout.getvalue())

    def test_a_new_key_keeps_the_map_lines_and_the_other_settings(self):
        self.with_map("# hand note\nexport FLEET_SYNC_URL='https://old.example.test/api/fleet/v1/sync'\nexport FLEET_ROBOT_CODE='amr_05'\n")
        (self.env_path.parent / "amr_05.credential").write_text("B" * 43 + "\n")
        result, out, err = self.run_main(["", "amr_05", "OVERWRITE", "n"], FakeSystem(active=True),
                                         self.status_after_save(state="connected", line="Fleet Sync acknowledged"))
        self.assertEqual(result, 0, err)
        text = self.env_path.read_text(encoding="utf-8")
        for line in MAP_LINES.splitlines() + ["# hand note"]:
            self.assertIn(line, text)
        self.assertEqual(setup.read_env(self.env_path)["FLEET_SYNC_URL"], setup.DEFAULT_URL)
        self.assertEqual(text.count("FLEET_ROBOT_CODE="), 1)
        self.assertEqual((self.env_path.parent / "amr_05.credential").read_text().strip(), TOKEN)
        self.assertIn("✓ Server đã nhận dữ liệu của amr_05.", out)

    def test_another_robot_code_needs_overwrite(self):
        self.with_map("export FLEET_ROBOT_CODE='amr_04'\n")
        result, out, _ = self.run_main(["", "amr_05", "no"])
        self.assertEqual(result, 2)
        self.assertIn("Existing setup retained.", out)
        self.assertEqual(setup.read_env(self.env_path)["FLEET_ROBOT_CODE"], "amr_04")
        self.assertFalse((self.env_path.parent / "amr_05.credential").exists())

        result, _, err = self.run_main(["", "amr_05", "OVERWRITE", "n", "n"], FakeSystem(active=False))
        self.assertEqual(result, 0, err)
        self.assertEqual(setup.read_env(self.env_path)["FLEET_ROBOT_CODE"], "amr_05")
        self.assertEqual(setup.read_env(self.env_path)["FLEET_ROBOT_MAP_KEY"], "tang-1-v1")

    def test_the_same_robot_without_a_key_file_does_not_ask(self):
        self.with_map("export FLEET_ROBOT_CODE='amr_05'\n")
        prompts = []
        answers = iter(["", "amr_05", "n", "n"])

        def ask(prompt):
            prompts.append(prompt)
            return next(answers)

        with contextlib.redirect_stdout(io.StringIO()):
            setup.main(ask, lambda _: TOKEN, self.home, environment={}, service_runner=FakeSystem())
        self.assertNotIn("Setup exists. Type OVERWRITE to replace it: ", prompts)
        self.assertIn("Run one Fleet Sync probe now? [y/N]: ", prompts)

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

    def test_probe_reuses_existing_probe_and_never_receives_plaintext_in_argv_or_env(self):
        env_path, credential_path = setup.save_identity(self.home, "https://sync.example.test/path", "amr_01", TOKEN)
        seen = {}

        def runner(argv, env, check):
            seen.update(argv=argv, env=env, check=check)
            return type("Result", (), {"returncode": 0})()

        self.assertEqual(setup.run_probe(env_path, {"PATH": "safe"}, runner, lambda _: "y"), 0)
        self.assertEqual(Path(seen["argv"][1]), setup.PROBE)
        self.assertNotIn(TOKEN, seen["argv"])
        self.assertNotIn(TOKEN, seen["env"].values())
        self.assertEqual(seen["env"]["FLEET_ROBOT_CREDENTIAL_FILE"], str(credential_path))
        self.assertFalse(seen["check"])

    def test_probe_cancels_without_running_if_bridge_is_not_confirmed_stopped(self):
        env_path, _ = setup.save_identity(self.home, "https://sync.example.test/path", "amr_01", TOKEN)
        invoked = False

        def runner(*args, **kwargs):
            nonlocal invoked
            invoked = True
            raise AssertionError("probe must not run")

        self.assertEqual(setup.run_probe(env_path, {}, runner, lambda _: "n"), 2)
        self.assertFalse(invoked)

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

    def test_main_with_a_map_probes_with_the_exact_saved_configuration(self):
        self.with_map()
        answers = iter(["https://sync.example.test/api/fleet/v1/sync", "amr_01", "y", "y"])
        calls = []
        stdout, stderr = io.StringIO(), io.StringIO()

        def runner(argv, env, check):
            calls.append((argv, env, check))
            return type("Result", (), {"returncode": 0})()

        with tempfile.TemporaryDirectory() as outside:
            original_cwd = Path.cwd()
            try:
                os.chdir(outside)
                with patch.dict(os.environ, {"PYTHONPATH": ""}, clear=False), \
                        contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                    result = setup.main(lambda _: next(answers), lambda _: TOKEN, self.home,
                                        environment={}, runner=runner, service_runner=FakeSystem())
            finally:
                os.chdir(original_cwd)

        self.assertEqual(result, 0)
        argv, env, check = calls[0]
        self.assertEqual(Path(argv[1]), setup.PROBE)
        self.assertEqual(env["FLEET_SYNC_URL"], "https://sync.example.test/api/fleet/v1/sync")
        self.assertEqual(env["FLEET_ROBOT_CODE"], "amr_01")
        self.assertEqual(env["FLEET_ROBOT_MAP_KEY"], "tang-1-v1")
        self.assertEqual(env["FLEET_MAP_PACKAGE_SHA256"], SHA)
        self.assertNotIn(TOKEN, argv)
        self.assertNotIn(TOKEN, env.values())
        self.assertNotIn(TOKEN, stdout.getvalue() + stderr.getvalue())
        self.assertFalse(check)

    def test_main_reports_missing_probe_without_traceback_or_secret(self):
        stdout, stderr = io.StringIO(), io.StringIO()
        answers = iter(["", "amr_01"])
        missing_probe = self.home / "missing" / "fleet_sync_probe.py"
        with patch.object(setup, "PROBE", missing_probe), \
                contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            result = setup.main(lambda _: next(answers), lambda _: TOKEN, self.home, environment={},
                                service_runner=FakeSystem())

        self.assertEqual(result, 2)
        self.assertIn("Fleet Sync probe is unavailable", stderr.getvalue())
        self.assertNotIn("Traceback", stderr.getvalue())
        self.assertNotIn(TOKEN, stdout.getvalue() + stderr.getvalue())
        self.assertFalse(self.env_path.exists())

    # A new key on a robot that has a map: the running service reloads it and the script says how it went.
    def test_reports_a_refused_key_with_the_log_line_and_a_hint(self):
        self.with_map()
        line = "Fleet Sync retry/recovery: HTTP 401 Unauthorized " + "x" * 300
        result, out, err = self.run_main(["", "amr_05", "n"], FakeSystem(active=True),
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
        result, out, _ = self.run_main(["", "amr_05", "n"], FakeSystem(active=True))
        self.assertEqual(result, 1)
        self.assertNotIn("✓", out)                       # an old line says nothing about this setup
        self.assertIn("Sau 45 giây chưa có kết quả. Dịch vụ đang: waiting for NTP: clock not synchronized", out)
        self.assertIn("timedatectl timesync-status", out)
        self.assertIn("robot fleet status", out)

    def test_offers_to_start_a_stopped_service_and_waits_for_it(self):
        self.with_map()
        system = FakeSystem(active=False)
        with patch.object(setup, "robot_command", lambda home: "/opt/robot"):
            result, out, err = self.run_main(["", "amr_05", "n", ""], system,
                                             self.status_after_save(state="connected", line="Fleet Sync acknowledged"))
        self.assertEqual(result, 0, err)
        self.assertIn(["/opt/robot", "fleet", "start"], system.calls)
        self.assertIn("✓ Server đã nhận dữ liệu của amr_05.", out)

    def test_a_declined_start_or_a_missing_launcher_only_explains(self):
        self.with_map()
        system = FakeSystem(active=False)
        result, out, _ = self.run_main(["", "amr_05", "n", "n"], system)
        self.assertEqual(result, 0)
        self.assertEqual([c for c in system.calls if c[-2:] == ["fleet", "start"]], [])
        self.assertIn("robot fleet start", out)
        with patch.object(setup, "robot_command", lambda home: None):
            result, out, _ = self.run_main(["", "amr_05", "OVERWRITE", "n", "y"], system)
        self.assertEqual(result, 0)
        self.assertIn("The robot launcher was not found", out)


if __name__ == "__main__":
    unittest.main()
