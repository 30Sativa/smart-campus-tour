import datetime as dt
import hashlib
import json
import os
import shlex
import sys
import contextlib
import io
import tempfile
from pathlib import Path
import unittest
from unittest.mock import patch

SCRIPTS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS))
import setup_fleet_sync as setup  # noqa: E402


TOKEN = "A" * 43
PACKAGE = b"PK\x03\x04 tang-1-v1 map package"
PACKAGE_SHA = hashlib.sha256(PACKAGE).hexdigest()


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

    def tearDown(self):
        self.temp.cleanup()

    def package(self, name="tang-1-v1.zip", content=PACKAGE):
        path = setup.maps_dir(self.home) / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)
        return path

    def env_values(self):
        values = {}
        for line in (self.home / ".config" / "campustour" / "fleet-sync.env").read_text(encoding="utf-8").splitlines():
            key, shell_value = line.removeprefix("export ").split("=", 1)
            values[key] = shlex.split(shell_value)[0]
        return values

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

    # Saved with no probe: the running service reloads the files itself and the script says how it went.
    def test_reports_the_server_accepting_the_robot(self):
        self.package()
        system = FakeSystem(active=True)
        result, out, err = self.run_main(["", "amr_05", "tang-1-v1", "map", "", PACKAGE_SHA, "n"], system,
                                         self.status_after_save(state="connected", line="Fleet Sync acknowledged (accepted)."))
        self.assertEqual(result, 0, err)
        self.assertIn("Đã lưu. Dịch vụ sct-fleet sẽ tự nạp cấu hình mới", out)
        self.assertIn("✓ Server đã nhận dữ liệu của amr_05. Quay lại web bấm Cập nhật trạng thái.", out)
        self.assertNotIn(["robot", "fleet", "start"], [c[-3:] for c in system.calls])
        self.assertNotIn(TOKEN, out + err)

    def test_reports_a_refused_key_with_the_log_line_and_a_hint(self):
        self.package()
        line = "Fleet Sync retry/recovery: HTTP 401 Unauthorized " + "x" * 300
        result, out, err = self.run_main(["", "amr_05", "tang-1-v1", "map", "", PACKAGE_SHA, "n"], FakeSystem(active=True),
                                         self.status_after_save(state="retrying", line=line))
        self.assertEqual(result, 1)
        self.assertIn("✗ Fleet Sync retrying: ", out)
        self.assertIn(line[-160:], out)
        self.assertNotIn(line[:40], out)                 # cut to the last 160 characters
        self.assertIn("khóa không khớp, kiểm tra 4 ký tự cuối với web", out)
        self.assertNotIn(TOKEN, out + err)

    def test_says_what_the_service_waits_for_when_nothing_comes(self):
        self.package()
        state = self.home / ".local" / "state" / "sct-robot"
        state.mkdir(parents=True)
        old = (dt.datetime.now() - dt.timedelta(hours=1)).isoformat(timespec="seconds")
        (state / "fleet-service.json").write_text(json.dumps(dict(why="waiting for NTP: clock not synchronized",
                                                                   sync=dict(state="connected", line="old", at=old))))
        result, out, _ = self.run_main(["", "amr_05", "tang-1-v1", "map", "", PACKAGE_SHA, "n"], FakeSystem(active=True))
        self.assertEqual(result, 1)
        self.assertNotIn("✓", out)                       # an old line says nothing about this setup
        self.assertIn("Sau 45 giây chưa có kết quả. Dịch vụ đang: waiting for NTP: clock not synchronized", out)
        self.assertIn("timedatectl timesync-status", out)
        self.assertIn("robot fleet status", out)

    def test_offers_to_start_a_stopped_service_and_waits_for_it(self):
        self.package()
        system = FakeSystem(active=False)
        with patch.object(setup, "robot_command", lambda home: "/opt/robot"):
            result, out, err = self.run_main(["", "amr_05", "tang-1-v1", "map", "", PACKAGE_SHA, "n", ""], system,
                                             self.status_after_save(state="connected", line="Fleet Sync acknowledged"))
        self.assertEqual(result, 0, err)
        self.assertIn(["/opt/robot", "fleet", "start"], system.calls)
        self.assertIn("✓ Server đã nhận dữ liệu của amr_05.", out)

    def test_a_declined_start_or_a_missing_launcher_only_explains(self):
        self.package()
        system = FakeSystem(active=False)
        result, out, _ = self.run_main(["", "amr_05", "tang-1-v1", "map", "", PACKAGE_SHA, "n", "n"], system)
        self.assertEqual(result, 0)
        self.assertEqual([c for c in system.calls if c[-2:] == ["fleet", "start"]], [])
        self.assertIn("robot fleet start", out)
        with patch.object(setup, "robot_command", lambda home: None):
            result, out, _ = self.run_main(["", "amr_05", "tang-1-v1", "map", "", PACKAGE_SHA, "OVERWRITE", "n", "y"], system)
        self.assertEqual(result, 0)
        self.assertIn("The robot launcher was not found", out)

    def test_main_writes_the_map_package_with_a_matching_sha(self):
        package = self.package()
        result, _, stderr = self.run_main(["", "amr_05", "tang-1-v1", "map", "", PACKAGE_SHA.upper(), "n", "n"])

        self.assertEqual(result, 0, stderr)
        values = self.env_values()
        self.assertEqual(set(values) - {"FLEET_SYNC_URL"}, {
            "FLEET_ROBOT_CODE", "FLEET_ROBOT_MAP_KEY", "FLEET_ROBOT_FRAME_ID", "FLEET_ROBOT_CREDENTIAL_FILE",
            "FLEET_MAP_PACKAGE_PATH", "FLEET_MAP_PACKAGE_SHA256"})
        self.assertEqual(values["FLEET_MAP_PACKAGE_PATH"], str(package))
        self.assertTrue(Path(values["FLEET_MAP_PACKAGE_PATH"]).is_absolute())
        self.assertEqual(values["FLEET_MAP_PACKAGE_SHA256"], PACKAGE_SHA)

    def test_main_expands_a_home_relative_path(self):
        package = self.package()
        self.package("betea-v1.zip", b"another map")  # two ZIPs: no default
        result, _, stderr = self.run_main(["", "amr_05", "tang-1-v1", "map", "~/.config/campustour/maps/tang-1-v1.zip", PACKAGE_SHA, "n", "n"])

        self.assertEqual(result, 0, stderr)
        self.assertEqual(self.env_values()["FLEET_MAP_PACKAGE_PATH"], str(package))

    def test_a_sha_mismatch_writes_nothing_and_asks_again(self):
        package = self.package()
        wrong = "b" * 64
        prompts = []
        answers = iter(["", "amr_05", "tang-1-v1", "map", "", wrong])
        stderr = io.StringIO()

        def ask(prompt):
            prompts.append(prompt)
            return next(answers)

        with contextlib.redirect_stderr(stderr), self.assertRaises(StopIteration):
            setup.main(ask, lambda _: TOKEN, self.home, environment={})

        self.assertIn(f"SHA256 của tệp là {PACKAGE_SHA} nhưng web ghi {wrong}: có thể tải nhầm bản đồ.", stderr.getvalue())
        self.assertEqual(prompts[-1], f"Map package path (.zip) [{package}]: ")
        self.assertFalse((self.home / ".config" / "campustour" / "fleet-sync.env").exists())
        self.assertFalse((self.home / ".config" / "campustour" / "amr_05.credential").exists())

    def test_a_missing_file_is_refused_and_asked_again(self):
        package = self.package()
        result, _, stderr = self.run_main(["", "amr_05", "tang-1-v1", "map", str(self.home / "nope.zip"), str(package), PACKAGE_SHA, "n", "n"])

        self.assertEqual(result, 0)
        self.assertIn(f"No file at {self.home / 'nope.zip'}.", stderr)
        self.assertEqual(self.env_values()["FLEET_MAP_PACKAGE_PATH"], str(package))

    def test_the_default_is_the_only_zip_in_the_maps_folder(self):
        self.assertIsNone(setup.default_map_package(self.home))
        package = self.package()
        self.assertEqual(setup.default_map_package(self.home), package)
        self.package("betea-v1.zip", b"another map")
        self.assertIsNone(setup.default_map_package(self.home))

    def test_save_refuses_half_a_map_package_or_a_bad_checksum(self):
        package = self.package()
        with self.assertRaises(ValueError):
            setup.save_configuration(self.home, "https://sync.example.test/path", "amr_01", "map-v1", "map", TOKEN,
                                     map_package_path=package)
        with self.assertRaises(ValueError):
            setup.save_configuration(self.home, "https://sync.example.test/path", "amr_01", "map-v1", "map", TOKEN,
                                     map_package_path=package, map_package_sha256="xyz")
        self.assertFalse((self.home / ".config" / "campustour" / "amr_01.credential").exists())

    def test_setup_saves_shell_safe_private_files_without_secret_in_env(self):
        env_path, credential_path = setup.save_configuration(
            self.home, "https://sync.example.test/path", "amr_01", "map 'alpha';$(id)",
            "map frame", TOKEN)

        config = env_path.read_text(encoding="utf-8")
        self.assertNotIn(TOKEN, config)
        self.assertIn("FLEET_ROBOT_CREDENTIAL_FILE=", config)
        self.assertIn("'\"'\"'", config)  # embedded apostrophe is safely quoted for POSIX shell
        self.assertEqual(credential_path.read_text(encoding="utf-8").strip(), TOKEN)
        self.assertEqual(os.stat(env_path.parent).st_mode & 0o777, 0o700)
        self.assertEqual(os.stat(env_path).st_mode & 0o777, 0o600)
        self.assertEqual(os.stat(credential_path).st_mode & 0o777, 0o600)

        values = {}
        for line in config.splitlines():
            key, shell_value = line.removeprefix("export ").split("=", 1)
            values[key] = shlex.split(shell_value)[0]
        self.assertEqual(values["FLEET_ROBOT_MAP_KEY"], "map 'alpha';$(id)")
        self.assertEqual(values["FLEET_ROBOT_FRAME_ID"], "map frame")

    def test_existing_setup_is_not_overwritten_without_explicit_choice(self):
        env_path, credential_path = setup.save_configuration(
            self.home, "https://sync.example.test/path", "amr_01", "map-v1", "map", TOKEN)
        with self.assertRaises(FileExistsError):
            setup.save_configuration(self.home, "https://sync.example.test/path", "amr_01",
                                     "map-v2", "map", "B" * 43)
        self.assertEqual(credential_path.read_text(encoding="utf-8").strip(), TOKEN)
        self.assertIn("map-v1", env_path.read_text(encoding="utf-8"))


    def test_probe_reuses_existing_probe_and_never_receives_plaintext_in_argv_or_env(self):
        env_path, credential_path = setup.save_configuration(
            self.home, "https://sync.example.test/path", "amr_01", "map-v1", "map", TOKEN)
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
        env_path, _ = setup.save_configuration(
            self.home, "https://sync.example.test/path", "amr_01", "map-v1", "map", TOKEN)
        invoked = False

        def runner(*args, **kwargs):
            nonlocal invoked
            invoked = True
            raise AssertionError("probe must not run")

        self.assertEqual(setup.run_probe(env_path, {}, runner, lambda _: "n"), 2)
        self.assertFalse(invoked)


    def test_robot_code_and_credential_contracts(self):
        self.assertTrue(setup.ROBOT_CODE.fullmatch("amr_01.-"))
        self.assertTrue(setup.ROBOT_CODE.fullmatch("A" * 100))
        self.assertFalse(setup.ROBOT_CODE.fullmatch("-amr"))
        self.assertFalse(setup.ROBOT_CODE.fullmatch("éclair"))
        self.assertFalse(setup.ROBOT_CODE.fullmatch("A" * 101))

    def test_main_saves_private_configuration_from_outside_repo_without_pythonpath(self):
        self.package()
        answers = iter(["", "amr_01", "map-v1", "map", "", PACKAGE_SHA, "n", "n"])
        stdout = io.StringIO()
        stderr = io.StringIO()
        with tempfile.TemporaryDirectory() as outside:
            original_cwd = Path.cwd()
            try:
                os.chdir(outside)
                with patch.dict(os.environ, {"PYTHONPATH": ""}, clear=False), \
                        contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                    result = setup.main(lambda _: next(answers), lambda _: TOKEN, self.home, environment={},
                                        service_runner=FakeSystem())
            finally:
                os.chdir(original_cwd)

        env_path = self.home / ".config" / "campustour" / "fleet-sync.env"
        credential_path = self.home / ".config" / "campustour" / "amr_01.credential"
        self.assertEqual(result, 0)
        self.assertTrue(env_path.is_file())
        self.assertTrue(credential_path.is_file())
        self.assertEqual(os.stat(env_path.parent).st_mode & 0o777, 0o700)
        self.assertEqual(os.stat(env_path).st_mode & 0o777, 0o600)
        self.assertEqual(os.stat(credential_path).st_mode & 0o777, 0o600)
        self.assertNotIn(TOKEN, stdout.getvalue() + stderr.getvalue())

    def test_main_probe_uses_repository_probe_with_exact_saved_configuration_and_no_production_request(self):
        package = self.package()
        answers = iter(["https://sync.example.test/api/fleet/v1/sync", "amr_01", "map-v1", "map", "", PACKAGE_SHA, "y", "y"])
        calls = []
        stdout = io.StringIO()
        stderr = io.StringIO()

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
                                        environment={}, runner=runner)
            finally:
                os.chdir(original_cwd)

        self.assertEqual(result, 0)
        self.assertEqual(len(calls), 1)
        argv, env, check = calls[0]
        self.assertEqual(Path(argv[1]), setup.PROBE)
        self.assertEqual(env["FLEET_SYNC_URL"], "https://sync.example.test/api/fleet/v1/sync")
        self.assertEqual(env["FLEET_ROBOT_CODE"], "amr_01")
        self.assertEqual(env["FLEET_ROBOT_MAP_KEY"], "map-v1")
        self.assertEqual(env["FLEET_ROBOT_FRAME_ID"], "map")
        self.assertEqual(env["FLEET_MAP_PACKAGE_PATH"], str(package))
        self.assertEqual(env["FLEET_MAP_PACKAGE_SHA256"], PACKAGE_SHA)
        self.assertEqual(env["FLEET_ROBOT_CREDENTIAL_FILE"],
                         str(self.home / ".config" / "campustour" / "amr_01.credential"))
        self.assertNotIn(TOKEN, argv)
        self.assertNotIn(TOKEN, env.values())
        self.assertNotIn(TOKEN, stdout.getvalue() + stderr.getvalue())
        self.assertFalse(check)

    def test_main_reports_missing_probe_without_traceback_or_secret(self):
        self.package()
        answers = iter(["", "amr_01", "map-v1", "map", "", PACKAGE_SHA, "n", "n"])
        stdout = io.StringIO()
        stderr = io.StringIO()
        missing_probe = self.home / "missing" / "fleet_sync_probe.py"
        with patch.object(setup, "PROBE", missing_probe), \
                contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            result = setup.main(lambda _: next(answers), lambda _: TOKEN, self.home, environment={},
                                service_runner=FakeSystem())

        self.assertEqual(result, 2)
        self.assertIn("Fleet Sync probe is unavailable", stderr.getvalue())
        self.assertNotIn("Traceback", stderr.getvalue())
        self.assertNotIn(TOKEN, stdout.getvalue() + stderr.getvalue())
        self.assertFalse((self.home / ".config" / "campustour" / "fleet-sync.env").exists())
        self.assertFalse((self.home / ".config" / "campustour" / "amr_01.credential").exists())
