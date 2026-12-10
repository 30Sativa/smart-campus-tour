"""relay-push.sh pushes to the public relay only while "robot nav --fleet" holds the workflow lock.

Runs a copy of the script against a stub ffmpeg that logs its start and stop, with the robot
state directory in a temp folder. Needs bash.
"""
import json
import os
import shutil
import signal
import subprocess
import tempfile
import time
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "relay-push.sh"
HAVE_BASH = shutil.which("bash") is not None

FAKE_FFMPEG = """#!/usr/bin/env bash
echo "start $*" >> "$FAKE_LOG"
trap 'echo stop >> "$FAKE_LOG"; exit 0' TERM
while :; do sleep 0.05; done
"""


def wait_for(cond, timeout=5.0):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if cond():
            return True
        time.sleep(0.05)
    return cond()


@unittest.skipUnless(HAVE_BASH, "bash is needed")
class RelayPushTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp, True)
        (self.tmp / "scripts").mkdir()
        shutil.copy(SCRIPT, self.tmp / "scripts" / "relay-push.sh")
        bin_dir = self.tmp / "bin"
        bin_dir.mkdir()
        (bin_dir / "ffmpeg").write_text(FAKE_FFMPEG)
        (bin_dir / "ffmpeg").chmod(0o755)
        self.state = self.tmp / "state"
        self.state.mkdir()
        self.log = self.tmp / "ffmpeg.log"
        self.env = {**os.environ, "PATH": f"{bin_dir}:{os.environ['PATH']}", "FAKE_LOG": str(self.log),
                    "SCT_ROBOT_STATE": str(self.state), "RELAY_POLL_SECONDS": "0.1",
                    "RELAY_SRT_URL": "srt://relay.example.test:8890?streamid=publish:quest:nuc:secret"}
        self.holder = None

    def tearDown(self):
        if self.holder:
            self.holder.kill()
            self.holder.wait()

    def start(self, when="fleet"):
        proc = subprocess.Popen(["bash", str(self.tmp / "scripts" / "relay-push.sh")],
                                env={**self.env, "RELAY_PUSH_WHEN": when},
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)

        def stop():
            if proc.poll() is None:
                proc.send_signal(signal.SIGTERM)
            proc.communicate(timeout=5)
        self.addCleanup(stop)
        return proc

    def lines(self):
        return self.log.read_text().splitlines() if self.log.exists() else []

    def starts(self):
        return [x for x in self.lines() if x.startswith("start ")]

    def write_lock(self, workflow="nav", fleet=True, pid=None):
        if pid is None:
            if not self.holder:
                self.holder = subprocess.Popen(["sleep", "60"])
            pid = self.holder.pid
        info = {"workflow": workflow, "fleet": fleet, "auto_pose": False, "camera": False, "sonar": "off",
                "pid": pid, "session": "/tmp/x"}
        (self.state / "workflow.lock").write_text(json.dumps(info))

    def test_idle_without_a_session(self):
        proc = self.start()
        time.sleep(0.6)
        self.assertEqual(self.starts(), [])
        self.assertIsNone(proc.poll())

    def test_pushes_during_nav_fleet_and_stops_after(self):
        self.start()
        time.sleep(0.3)
        self.write_lock()
        self.assertTrue(wait_for(lambda: len(self.starts()) == 1), self.lines())
        self.assertIn("-c copy -f mpegts srt://relay.example.test:8890", self.starts()[0])
        time.sleep(0.4)
        self.assertEqual(len(self.starts()), 1, "one ffmpeg for the whole session")
        self.holder.kill()
        self.holder.wait()
        self.assertTrue(wait_for(lambda: "stop" in self.lines()), self.lines())

    def test_stops_when_the_lock_changes_to_another_workflow(self):
        self.write_lock()
        self.start()
        self.assertTrue(wait_for(lambda: len(self.starts()) == 1), self.lines())
        self.write_lock(workflow="map", fleet=False)
        self.assertTrue(wait_for(lambda: "stop" in self.lines()), self.lines())

    def test_nav_without_fleet_does_not_push(self):
        self.write_lock(fleet=False)
        self.start()
        time.sleep(0.6)
        self.assertEqual(self.starts(), [])

    def test_stale_lock_file_does_not_push(self):
        dead = subprocess.Popen(["true"])
        dead.wait()
        self.write_lock(pid=dead.pid)
        self.start()
        time.sleep(0.6)
        self.assertEqual(self.starts(), [])

    def test_always_pushes_without_a_session(self):
        self.start(when="always")
        self.assertTrue(wait_for(lambda: len(self.starts()) == 1), self.lines())

    def test_restarts_ffmpeg_that_exits(self):
        (self.tmp / "bin" / "ffmpeg").write_text('#!/usr/bin/env bash\necho "start $*" >> "$FAKE_LOG"\nexit 1\n')
        self.start(when="always")
        self.assertTrue(wait_for(lambda: len(self.starts()) >= 2, timeout=6), self.lines())

    def test_service_stop_also_stops_ffmpeg(self):
        proc = self.start(when="always")
        self.assertTrue(wait_for(lambda: len(self.starts()) == 1), self.lines())
        proc.send_signal(signal.SIGTERM)
        self.assertEqual(proc.wait(timeout=5), 0)
        self.assertIn("stop", self.lines())

    def test_rejects_an_unknown_mode(self):
        proc = self.start(when="sometimes")
        self.assertEqual(proc.wait(timeout=5), 2)
        self.assertEqual(self.starts(), [])


if __name__ == "__main__":
    unittest.main()
