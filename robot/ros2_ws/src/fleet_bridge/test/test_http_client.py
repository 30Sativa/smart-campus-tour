import http.client
import json
import ssl
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import ClassVar
from unittest import mock

from fleet_bridge.credentials import read_credential
from fleet_bridge.http_client import (
    IDLE_RECONNECT_SEC,
    FleetSyncHttpClient,
    TransportFailure,
    validate_url,
    verified_tls_context,
)


class MockBackend(BaseHTTPRequestHandler):
    seen: ClassVar[list] = []
    redirect_url: ClassVar[str | None] = None
    response_bytes: ClassVar[bytes | None] = None
    partial_response: ClassVar[bool] = False

    def do_POST(self):
        body = self.rfile.read(int(self.headers['Content-Length']))
        self.__class__.seen.append((self.path, self.headers.get('Authorization'),
                                    self.headers.get('X-Robot-Code'), json.loads(body)))
        if self.__class__.redirect_url:
            self.send_response(307)
            self.send_header('Location', self.__class__.redirect_url)
            self.end_headers()
            return
        response = self.__class__.response_bytes
        if response is None:
            response = json.dumps(
                {'success': True, 'data': {'accepted': True, 'duplicate': False}}).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        expected_length = len(response) + (20 if self.__class__.partial_response else 0)
        self.send_header('Content-Length', str(expected_length))
        self.end_headers()
        self.wfile.write(response)
        if self.__class__.partial_response:
            self.close_connection = True

    def log_message(self, format, *args):
        pass


class FleetSyncHttpClientTests(unittest.TestCase):
    def setUp(self):
        MockBackend.seen = []
        MockBackend.redirect_url = None
        MockBackend.response_bytes = None
        MockBackend.partial_response = False
        self.server = ThreadingHTTPServer(('127.0.0.1', 0), MockBackend)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.url = f'http://127.0.0.1:{self.server.server_port}/api/fleet/v1/sync'

    def tearDown(self):
        self.server.shutdown()
        self.thread.join(timeout=2)
        self.server.server_close()

    def test_http_mock_backend_receives_expected_headers_and_contract(self):
        client = FleetSyncHttpClient(self.url, 'robot_01', 'credential-secret')
        response = client.post('{"robotId":"robot_01","status":"UNKNOWN"}')

        self.assertEqual(200, response.status)
        self.assertTrue(response.body['data']['accepted'])
        path, authorization, robot_code, body = MockBackend.seen[0]
        self.assertEqual('/api/fleet/v1/sync', path)
        self.assertEqual('Bearer credential-secret', authorization)
        self.assertEqual('robot_01', robot_code)
        self.assertEqual({'robotId': 'robot_01', 'status': 'UNKNOWN'}, body)

    def test_default_request_timeout_is_five_seconds(self):
        client = FleetSyncHttpClient(self.url, 'robot_01', 'credential-secret')
        self.assertEqual(5.0, client.timeout_sec)

    def test_client_does_not_follow_redirect_with_robot_authorization(self):
        MockBackend.redirect_url = 'https://other-host.invalid/collect'
        client = FleetSyncHttpClient(self.url, 'robot_01', 'credential-secret')

        response = client.post('{"robotId":"robot_01"}')

        self.assertEqual(307, response.status)
        self.assertEqual(1, len(MockBackend.seen))

    def test_empty_and_invalid_200_bodies_are_returned_as_unparseable_outcomes(self):
        client = FleetSyncHttpClient(self.url, 'robot_01', 'credential-secret')
        for raw in (b'', b'{not-json'):
            with self.subTest(raw=raw):
                MockBackend.response_bytes = raw
                response = client.post('{"robotId":"robot_01"}')
                self.assertEqual(200, response.status)
                self.assertIsNone(response.body)

    def test_partial_response_body_is_transport_uncertainty(self):
        MockBackend.response_bytes = b'{"success":true'
        MockBackend.partial_response = True
        client = FleetSyncHttpClient(self.url, 'robot_01', 'credential-secret')

        try:
            response = client.post('{"robotId":"robot_01"}')
        except TransportFailure as error:
            self.assertEqual('IncompleteRead', error.kind)
        else:
            # Some http.client versions return a short body for read(amt)
            # without raising. The worker treats the resulting invalid JSON
            # as an uncertain 200 and retains the immutable request body.
            self.assertEqual(200, response.status)
            self.assertIsNone(response.body)

    def test_http_protocol_exception_while_reading_body_is_transport_failure(self):
        class BrokenResponse:
            def read(self, _size):
                raise http.client.BadStatusLine('broken response')

        with self.assertRaises(TransportFailure) as error:
            FleetSyncHttpClient._read_response(200, {}, BrokenResponse())

        self.assertEqual('BadStatusLine', error.exception.kind)

    def test_remote_http_and_embedded_url_credentials_are_rejected(self):
        for url in ('http://backend.example/api/fleet/v1/sync',
                    'https://user:pass@backend.example/api/fleet/v1/sync',
                    'https://backend.example/api/fleet/v1/sync?token=secret'):
            with self.subTest(url=url), self.assertRaises(ValueError):
                validate_url(url)

    def test_remote_tls_context_requires_ca_and_hostname_validation(self):
        context = verified_tls_context()
        self.assertEqual(ssl.CERT_REQUIRED, context.verify_mode)
        self.assertTrue(context.check_hostname)

    def test_credential_file_requires_private_permissions_on_posix(self):
        with tempfile.TemporaryDirectory() as directory:
            credential_file = Path(directory) / 'robot.credential'
            credential_file.write_text('one-time-provisioned-token\n', encoding='utf-8')
            credential_file.chmod(0o600)
            self.assertEqual('one-time-provisioned-token', read_credential(str(credential_file)))
            if sys.platform != 'win32':
                credential_file.chmod(0o640)
                with self.assertRaisesRegex(ValueError, 'group or other'):
                    read_credential(str(credential_file))



class KeepAliveBackend(BaseHTTPRequestHandler):
    """HTTP/1.1 keeps the connection open; `ports` tells requests on one connection from those on new ones."""

    protocol_version = 'HTTP/1.1'
    ports: ClassVar[list] = []
    response_bytes: ClassVar[bytes] = b'{"success":true}'

    def do_POST(self):
        self.rfile.read(int(self.headers['Content-Length']))
        self.__class__.ports.append(self.client_address[1])
        body = self.__class__.response_bytes
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format, *args):
        pass


class QuietServer(ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, request, client_address):
        pass  # a connection the test drops on purpose is not a failure


class KeepAliveTests(unittest.TestCase):
    def setUp(self):
        KeepAliveBackend.ports = []
        KeepAliveBackend.response_bytes = b'{"success":true}'
        self.server = QuietServer(('127.0.0.1', 0), KeepAliveBackend)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.url = f'http://127.0.0.1:{self.server.server_port}/api/fleet/v1/sync'
        self.now = [0.0]
        self.client = FleetSyncHttpClient(self.url, 'robot_01', 'credential-secret', clock=lambda: self.now[0])

    def tearDown(self):
        self.client.close()
        self.server.shutdown()
        self.thread.join(timeout=2)
        self.server.server_close()

    def post(self):
        response = self.client.post('{"robotId":"robot_01"}')
        self.assertEqual({'success': True}, response.body)

    def test_requests_reuse_one_connection(self):
        for _ in range(3):
            self.post()
            self.now[0] += 2.0
        self.assertEqual(3, len(KeepAliveBackend.ports))
        self.assertEqual(1, len(set(KeepAliveBackend.ports)))

    def test_a_connection_idle_too_long_is_reopened_before_use(self):
        self.post()
        self.now[0] += IDLE_RECONNECT_SEC + 1
        self.post()
        self.assertEqual(2, len(set(KeepAliveBackend.ports)))

    def test_a_connection_the_server_closed_is_replaced_without_a_failure(self):
        self.post()
        # The server drops the idle connection; the client only learns it when it sends the next request.
        self.client._local.connection.sock.shutdown(2)
        self.post()
        self.assertEqual(2, len(set(KeepAliveBackend.ports)))

    def test_an_oversized_body_is_not_left_on_the_connection(self):
        KeepAliveBackend.response_bytes = b'x' * (2 * 16 * 1024)
        self.assertIsNone(self.client.post('{}').body)
        KeepAliveBackend.response_bytes = b'{"success":true}'
        self.post()
        self.assertEqual(2, len(set(KeepAliveBackend.ports)))

    def test_each_thread_has_its_own_connection(self):
        self.post()

        def from_another_thread():
            self.post()
            self.client.close()

        other = threading.Thread(target=from_another_thread)
        other.start()
        other.join(timeout=5)
        self.post()
        self.assertEqual(3, len(KeepAliveBackend.ports))
        self.assertEqual(KeepAliveBackend.ports[0], KeepAliveBackend.ports[2])
        self.assertNotEqual(KeepAliveBackend.ports[0], KeepAliveBackend.ports[1])

    def test_a_request_never_leaves_the_configured_backend(self):
        with self.assertRaises(ValueError):
            self.client._post('http://127.0.0.1:1/api/fleet/v1/sync', '{}')

    def test_one_tls_context_serves_every_request(self):
        with mock.patch('fleet_bridge.http_client.verified_tls_context', wraps=verified_tls_context) as context:
            client = FleetSyncHttpClient('https://backend.example/api/fleet/v1/sync', 'robot_01', 'secret')
        self.assertEqual(1, context.call_count)
        connection, reused = client._connection()
        self.assertFalse(reused)
        self.assertIs(client._tls, connection._context)
        self.assertEqual(ssl.CERT_REQUIRED, connection._context.verify_mode)
        client.close()

if __name__ == '__main__':
    unittest.main()
