"""Tests for the tour bridge (headset MC events). Run from robot/quest-stream/:

    python3 -m unittest discover -s tests -v
"""

import contextlib
import io
import json
import shutil
import socket
import ssl
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

import server  # noqa: E402
import tour_bridge  # noqa: E402
from tour_bridge import TourBridge, UsbReverse, start_bridge_server  # noqa: E402


def tour(step, stop="s1", visit="v1", held=False, name="Thư viện", text="Đây là thư viện.", tour_id="t1"):
    return {"tourId": tour_id, "step": step, "isHeld": held, "visitId": visit, "stopId": stop, "stopOrder": 1,
            "stopName": name, "narrationText": text}


class TourBridgeTests(unittest.TestCase):
    def setUp(self):
        self.bridge = TourBridge(clock=lambda: 1.0)
        self.start = self.bridge.wait(-1, 0)["seq"]

    def events(self):
        return self.bridge.wait(self.start, 0)["events"]

    def test_first_call_returns_the_sequence_without_old_events(self):
        self.bridge.update(tour("OBSERVING"))
        answer = self.bridge.wait(-1, 5)
        self.assertEqual(answer["events"], [])
        self.assertEqual(answer["seq"], self.start + 1)
        self.assertEqual(answer["current_stop"], "s1")

    def test_arrival_is_announced_once_per_visit_with_the_narration(self):
        for _ in range(3):
            self.bridge.update(tour("OBSERVING"))
        events = self.events()
        self.assertEqual(len(events), 1)
        self.assertEqual(events[0]["type"], "arrived")
        self.assertEqual(events[0]["stop_id"], "s1")
        self.assertEqual(events[0]["name"], "Thư viện")
        self.assertEqual(events[0]["narration"], "Đây là thư viện.")

    def test_a_new_visit_of_the_same_stop_is_a_new_arrival(self):
        self.bridge.update(tour("OBSERVING", visit="v1"))
        self.bridge.update(tour("OBSERVING", visit="v2"))
        self.assertEqual([e["type"] for e in self.events()], ["arrived", "arrived"])

    def test_a_held_stop_waits_until_released(self):
        self.bridge.update(tour("OBSERVING", held=True))
        self.assertEqual(self.events(), [])
        self.assertEqual(self.bridge.wait(-1, 0)["state"], "holding")
        self.bridge.update(tour("OBSERVING", held=False))
        self.assertEqual([e["type"] for e in self.events()], ["arrived"])

    def test_departure_names_the_next_stop_once(self):
        self.bridge.update(tour("NAVIGATING", stop="s2", visit="", name="Sân bóng"))
        self.bridge.update(tour("NAVIGATING", stop="s2", visit="", name="Sân bóng"))
        events = self.events()
        self.assertEqual([(e["type"], e["target_stop"], e["target_name"]) for e in events],
                         [("departed", "s2", "Sân bóng")])

    def test_returning_to_the_end_is_a_departure_to_the_end(self):
        self.bridge.update(tour("RETURNING_TO_END", stop="", visit=""))
        self.assertEqual([(e["type"], e["target_name"]) for e in self.events()],
                         [("departed", tour_bridge.END_NAME)])

    def test_tour_ending_cancels_and_a_new_tour_starts_fresh(self):
        self.bridge.update(tour("OBSERVING"))
        self.bridge.update(None)
        self.bridge.update(tour("OBSERVING", tour_id="t2"))
        self.assertEqual([e["type"] for e in self.events()], ["arrived", "cancelled", "arrived"])

    def test_arrival_carries_when_the_narration_starts_and_which_file_is_spoken(self):
        timed = dict(tour("OBSERVING"), narrationStartsAtEpoch=1006.5, narrationAudioUrl="https://api.test/a.mp3")
        self.bridge.update(timed)
        arrived = self.events()[0]
        self.assertEqual(arrived["narration_starts_at"], 1006.5)
        self.assertEqual(arrived["narration_audio_url"], "https://api.test/a.mp3")
        self.assertEqual(self.bridge.wait(-1, 0)["now"], 1.0, "the answer says the NUC's time for the headset")

    def test_without_timing_the_arrival_leaves_the_headset_to_time_itself(self):
        self.bridge.update(tour("OBSERVING"))
        arrived = self.events()[0]
        self.assertIsNone(arrived["narration_starts_at"])
        self.assertEqual(arrived["narration_audio_url"], "")

    def test_server_times_are_read_with_dotnet_precision_and_need_an_offset(self):
        parse = tour_bridge.parse_server_time
        self.assertAlmostEqual(parse("1970-01-01T00:16:40.1234567+00:00"), 1000.123456, places=5)
        self.assertEqual(parse("1970-01-01T00:16:40Z"), 1000.0)
        self.assertEqual(parse("1970-01-01T07:16:40.5+07:00"), 1000.5)
        for strange in ("1970-01-01T00:16:40", "soon", "", None, 5):
            self.assertIsNone(parse(strange))

    def test_no_tour_ever_emits_nothing(self):
        self.bridge.update(None)
        self.assertEqual(self.events(), [])

    def test_wait_blocks_until_an_event(self):
        seq = self.bridge.wait(-1, 0)["seq"]
        threading.Timer(0.2, lambda: self.bridge.update(tour("OBSERVING"))).start()
        began = time.monotonic()
        answer = self.bridge.wait(seq, 5)
        self.assertLess(time.monotonic() - began, 3)
        self.assertEqual([e["type"] for e in answer["events"]], ["arrived"])


class BridgeHttpTests(unittest.TestCase):
    def setUp(self):
        self.bridge = TourBridge()
        self.httpd = start_bridge_server(self.bridge, "127.0.0.1", 0, token="secret")
        self.base = f"http://127.0.0.1:{self.httpd.server_address[1]}"

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()

    def call(self, path, body=None, token="secret"):
        request = urllib.request.Request(self.base + path, data=None if body is None else json.dumps(body).encode(),
                                         method="GET" if body is None else "POST")
        if token:
            request.add_header("Authorization", f"Bearer {token}")
        with urllib.request.urlopen(request, timeout=5) as response:
            raw = response.read()
            return response.status, json.loads(raw) if raw else None

    def test_events_need_the_token(self):
        with self.assertRaises(urllib.error.HTTPError) as caught:
            self.call("/quest/events?after=-1&wait=0", token="wrong")
        self.assertEqual(caught.exception.code, 401)

    def test_events_and_narration_reports(self):
        status, first = self.call("/quest/events?after=-1&wait=0")
        self.assertEqual(status, 200)
        self.bridge.update(tour("OBSERVING"))
        _, answer = self.call(f"/quest/events?after={first['seq']}&wait=1")
        self.assertEqual(answer["events"][0]["narration"], "Đây là thư viện.")
        status, _ = self.call("/quest/narration", {"stop_id": "s1", "state": "started"})
        self.assertEqual(status, 204)
        self.assertEqual(self.bridge.snapshot()["lastNarration"]["state"], "started")


@unittest.skipUnless(shutil.which("openssl"), "openssl makes the test certificate")
class BridgeTlsTests(unittest.TestCase):
    """HTTPS, as the headset app uses it: one client must never keep the others waiting."""

    @classmethod
    def setUpClass(cls):
        folder = tempfile.TemporaryDirectory()
        cls.addClassCleanup(folder.cleanup)
        cls.cert, cls.key = str(Path(folder.name) / "cert.pem"), str(Path(folder.name) / "key.pem")
        subprocess.run(["openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes",
                        "-keyout", cls.key, "-out", cls.cert, "-days", "1", "-subj", "/CN=test"],
                       check=True, capture_output=True)

    def setUp(self):
        self.httpd = start_bridge_server(TourBridge(), "127.0.0.1", 0, token="secret", cert=self.cert, key=self.key)
        self.addCleanup(self.httpd.server_close)
        self.addCleanup(self.httpd.shutdown)
        self.port = self.httpd.server_address[1]

    def health(self):
        context = ssl.create_default_context(cafile=self.cert)
        context.check_hostname = False
        with urllib.request.urlopen(f"https://127.0.0.1:{self.port}/health", timeout=3, context=context) as response:
            return json.loads(response.read())

    def connect(self):
        client = socket.create_connection(("127.0.0.1", self.port), timeout=5)
        self.addCleanup(client.close)
        return client

    def test_a_client_that_never_starts_tls_does_not_block_a_headset(self):
        self.connect()
        time.sleep(0.2)
        self.assertEqual(self.health(), {"ok": True})

    def test_a_client_that_never_starts_tls_is_dropped(self):
        with mock.patch.object(tour_bridge, "TLS_HANDSHAKE_TIMEOUT", 0.2):
            self.assertEqual(self.connect().recv(1), b"")

    def test_plain_http_on_the_tls_port_is_dropped_without_a_traceback(self):
        errors = io.StringIO()
        with contextlib.redirect_stderr(errors):
            client = self.connect()
            client.sendall(b"GET /health HTTP/1.0\r\n\r\n")
            with contextlib.suppress(ConnectionResetError):
                while client.recv(1024):
                    pass
            self.assertEqual(self.health(), {"ok": True})
        self.assertEqual(errors.getvalue(), "")


class CameraPollFeedsTheBridgeTests(unittest.TestCase):
    def test_the_poll_answer_tour_reaches_the_bridge(self):
        cfg = server.Config(control_url="https://api.test/api/fleet/camera/v1/poll", robot_code="amr_01",
                            robot_credential_file=str(HERE / "fake_adb.py"))
        got = []

        class Answer:
            def __init__(self, body):
                self.body = json.dumps(body).encode()

            def read(self):
                return self.body

            def __enter__(self):
                return self

            def __exit__(self, *exc):
                return False

        body = {"data": {"wanted": True, "reason": "TOUR_RUNNING", "pollSeconds": 5, "tour": tour("OBSERVING")}}
        demand = server.CameraDemand(cfg, opener=lambda request, timeout: Answer(body), on_tour=got.append)
        demand.poll_once()
        body["data"].pop("tour")
        demand.poll_once()
        self.assertEqual(got, [tour("OBSERVING"), None])

    def test_the_narration_start_is_moved_to_the_nuc_clock_and_the_file_to_the_backend(self):
        cfg = server.Config(control_url="https://api.test/api/fleet/camera/v1/poll", robot_code="amr_01",
                            robot_credential_file=str(HERE / "fake_adb.py"))
        got = []
        times = iter([1000.0, 1000.4])  # the request leaves at 1000.0 and its answer is back at 1000.4

        class Answer:
            def read(self):
                # The server's clock runs 30 s ahead: it answered at 1030.2 (halfway) and narrates at 1036.2.
                return json.dumps({"data": {"wanted": True, "reason": "TOUR_RUNNING", "pollSeconds": 2,
                                            "serverTime": "1970-01-01T00:17:10.2+00:00",
                                            "tour": dict(tour("OBSERVING"),
                                                         narrationStartsAt="1970-01-01T00:17:16.2Z",
                                                         narrationAudioUrl="/api/narration-audio/abc")}}).encode()

            def __enter__(self):
                return self

            def __exit__(self, *exc):
                return False

        demand = server.CameraDemand(cfg, opener=lambda request, timeout: Answer(), clock=lambda: next(times, 1000.4),
                                     on_tour=got.append)
        demand.poll_once()
        self.assertAlmostEqual(got[0]["narrationStartsAtEpoch"], 1006.2, places=3)
        self.assertEqual(got[0]["narrationAudioUrl"], "https://api.test/api/narration-audio/abc")


class UsbReverseTests(unittest.TestCase):
    def test_reapplies_on_a_new_serial_and_after_a_while(self):
        calls = []
        serial = ["Q1"]
        runner = lambda cmd, **kw: calls.append(cmd) or SimpleNamespace(returncode=0, stdout="", stderr="")
        rev = UsbReverse("adb", 8890, lambda: serial[0], runner=runner, every=60)
        self.assertTrue(rev.apply_once(now=0))
        self.assertFalse(rev.apply_once(now=10))
        self.assertTrue(rev.apply_once(now=61))
        serial[0] = "Q2"
        self.assertTrue(rev.apply_once(now=62))
        serial[0] = ""
        self.assertFalse(rev.apply_once(now=63))
        self.assertEqual(calls[0], ["adb", "-s", "Q1", "reverse", "tcp:8890", "tcp:8890"])
        self.assertEqual(len(calls), 3)


if __name__ == "__main__":
    unittest.main()
