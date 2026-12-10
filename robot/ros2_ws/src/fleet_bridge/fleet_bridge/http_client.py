"""Bounded standard-library HTTPS clients for Fleet Sync v1 and Fleet Commands v1."""

from __future__ import annotations

import http.client
import json
import ssl
import threading
import time
import urllib.error
import urllib.request
import uuid
from dataclasses import dataclass
from urllib.parse import urlsplit

MAX_RESPONSE_BYTES = 16 * 1024
# A kept-alive connection idle longer than this is reopened before use: load balancers and proxies commonly drop
# idle connections after 60 s, and a request on a dropped one fails.
IDLE_RECONNECT_SEC = 20.0
# Failures that mean a reused connection had already been closed by the server before the request reached it.
_STALE_CONNECTION_ERRORS = (http.client.RemoteDisconnected, ConnectionResetError, BrokenPipeError)


@dataclass(frozen=True)
class HttpResponse:
    status: int
    body: object
    retry_after: str | None = None


class TransportFailure(Exception):
    """Network failure whose message never includes URL headers or secrets."""

    def __init__(self, kind: str):
        super().__init__(kind)
        self.kind = kind


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, new_url):
        return None


def validate_url(url: str) -> str:
    try:
        parts = urlsplit(url)
        hostname = parts.hostname
        _ = parts.port
    except ValueError as error:
        raise ValueError('FLEET_SYNC_URL is not a valid URL') from error

    if not parts.netloc or hostname is None or parts.username is not None or parts.password is not None:
        raise ValueError('FLEET_SYNC_URL must be absolute and contain no embedded credentials')
    is_loopback_http = parts.scheme == 'http' and hostname in {'localhost', '127.0.0.1', '::1'}
    if parts.scheme != 'https' and not is_loopback_http:
        raise ValueError('FLEET_SYNC_URL must use HTTPS; HTTP is allowed only for loopback tests')
    if parts.query or parts.fragment:
        raise ValueError('FLEET_SYNC_URL must not contain a query or fragment')
    return url


def verified_tls_context() -> ssl.SSLContext:
    """Use platform roots and hostname checks; no insecure mode is exposed."""
    return ssl.create_default_context()


class FleetSyncHttpClient:
    """Each calling thread keeps one connection alive to the backend and every connection shares one TLS context.

    A new TLS connection per request cost the J5005 about 13 ms of CPU, a request on a kept-alive one 0.8 ms
    (06/12/2026). With a proxy set in the environment, requests go through urllib as before, one connection each.
    Redirects are never followed: the robot credential must not reach another host.
    """

    def __init__(self, url: str, robot_code: str, credential: str, timeout_sec: float = 5.0,
                 clock=time.monotonic):
        self.url = validate_url(url)
        self.robot_code = robot_code
        self._credential = credential
        self.timeout_sec = timeout_sec
        parts = urlsplit(self.url)
        self._origin = (parts.scheme, parts.netloc)
        self._host = parts.hostname
        self._port = parts.port
        self._tls = verified_tls_context() if parts.scheme == 'https' else None
        self._use_proxy = bool(urllib.request.getproxies().get(parts.scheme)) and not urllib.request.proxy_bypass(
            parts.hostname)
        self._local = threading.local()
        self._clock = clock

    def post(self, body: str) -> HttpResponse:
        return self._post(self.url, body)

    def _post(self, url: str, body: str) -> HttpResponse:
        return self._send(url, 'POST', body.encode('utf-8'))

    def _get(self, url: str) -> HttpResponse:
        return self._send(url, 'GET', None)

    def _headers(self, data: bytes | None) -> dict[str, str]:
        headers = {
            'Authorization': f'Bearer {self._credential}',
            'X-Robot-Code': self.robot_code,
            'Accept': 'application/json',
            # What urllib sent, so nothing in front of the backend sees a different client.
            'User-Agent': f'Python-urllib/{urllib.request.__version__}',
        }
        if data is not None:
            headers['Content-Type'] = 'application/json'
        return headers

    def _send(self, url: str, method: str, data: bytes | None) -> HttpResponse:
        parts = urlsplit(url)
        if (parts.scheme, parts.netloc) != self._origin:
            raise ValueError('request URL must stay on the configured backend')
        if self._use_proxy:
            return self._send_via_urllib(url, method, data)
        target = parts.path or '/'
        headers = self._headers(data)
        for attempt in range(2):
            connection, reused = self._connection()
            try:
                connection.request(method, target, body=data, headers=headers)
                response = connection.getresponse()
            except _STALE_CONNECTION_ERRORS as error:
                self._close_connection()
                if reused and attempt == 0:
                    continue  # the server had closed the idle connection: send once on a new one
                raise TransportFailure(type(error).__name__) from None
            except (http.client.HTTPException, TimeoutError, OSError) as error:
                # Do not include exception text; it can carry request context.
                self._close_connection()
                raise TransportFailure(type(error).__name__) from None
            try:
                result = self._read_response(response.status, response.headers, response)
            except TransportFailure:
                self._close_connection()
                raise
            if response.will_close or not response.isclosed():
                self._close_connection()  # the server ends it, or an oversized body was left unread
            else:
                self._local.last_used = self._clock()
            return result
        raise AssertionError('unreachable')

    def _connection(self) -> tuple[http.client.HTTPConnection, bool]:
        connection = getattr(self._local, 'connection', None)
        if connection is not None and self._clock() - self._local.last_used > IDLE_RECONNECT_SEC:
            self._close_connection()
            connection = None
        if connection is not None:
            return connection, True
        if self._tls is not None:
            connection = http.client.HTTPSConnection(self._host, self._port, timeout=self.timeout_sec,
                                                     context=self._tls)
        else:
            connection = http.client.HTTPConnection(self._host, self._port, timeout=self.timeout_sec)
        self._local.connection = connection
        return connection, False

    def _close_connection(self) -> None:
        connection = getattr(self._local, 'connection', None)
        self._local.connection = None
        if connection is not None:
            connection.close()

    def close(self) -> None:
        """Close the calling thread's connection."""
        self._close_connection()

    def _send_via_urllib(self, url: str, method: str, data: bytes | None) -> HttpResponse:
        request = urllib.request.Request(url, data=data, headers=self._headers(data), method=method)
        handlers: list[urllib.request.BaseHandler] = [NoRedirect()]
        if self._tls is not None:
            handlers.append(urllib.request.HTTPSHandler(context=self._tls))
        opener = urllib.request.build_opener(*handlers)
        try:
            with opener.open(request, timeout=self.timeout_sec) as response:
                return self._read_response(response.status, response.headers, response)
        except urllib.error.HTTPError as error:
            return self._read_response(error.code, error.headers, error)
        except (urllib.error.URLError, http.client.HTTPException, TimeoutError, OSError) as error:
            raise TransportFailure(type(error).__name__) from None

    @staticmethod
    def _read_response(status: int, headers: object, response: object) -> HttpResponse:
        try:
            raw = response.read(MAX_RESPONSE_BYTES + 1)
        except (http.client.HTTPException, TimeoutError, OSError) as error:
            # An incomplete response is a transport uncertainty, even when the
            # status line was 200. The worker will retry the exact request body.
            raise TransportFailure(type(error).__name__) from None
        if len(raw) > MAX_RESPONSE_BYTES:
            return HttpResponse(status, None, _header(headers, 'Retry-After'))
        try:
            body = json.loads(raw.decode('utf-8'))
        except (UnicodeDecodeError, json.JSONDecodeError):
            body = None
        return HttpResponse(status, body, _header(headers, 'Retry-After'))


MAX_MAP_PACKAGE_BYTES = 32 * 1024 * 1024


class FleetCommandsHttpClient(FleetSyncHttpClient):
    """Same credential, TLS and bounds as Fleet Sync; `url` is the v1 base without a trailing slash."""

    def poll(self, body: str) -> HttpResponse:
        return self._post(f'{self.url}/poll', body)

    def post_result(self, command_id: str, body: str) -> HttpResponse:
        return self._post(f'{self.url}/{uuid.UUID(command_id)}/results', body)

    def download_map_package(self, map_version_id: str) -> tuple[int, bytes]:
        """Download raw map ZIP bytes from GET /api/maps/versions/{id}/package using robot auth (ADR-0090)."""
        target = f'{maps_url_from_commands_url(self.url)}/{uuid.UUID(map_version_id)}/package'
        request = urllib.request.Request(target, headers=self._headers(None), method='GET')
        handlers: list[urllib.request.BaseHandler] = [NoRedirect()]
        if self._tls is not None:
            handlers.append(urllib.request.HTTPSHandler(context=self._tls))
        opener = urllib.request.build_opener(*handlers)
        try:
            with opener.open(request, timeout=max(self.timeout_sec, 30.0)) as response:
                raw = response.read(MAX_MAP_PACKAGE_BYTES + 1)
                if len(raw) > MAX_MAP_PACKAGE_BYTES:
                    raise TransportFailure('MapPackageTooLarge')
                return response.status, raw
        except urllib.error.HTTPError as error:
            return error.code, b''
        except (urllib.error.URLError, http.client.HTTPException, TimeoutError, OSError) as error:
            raise TransportFailure(type(error).__name__) from None

    def post_mapping_preview(self, body: str) -> HttpResponse:
        """POST api/fleet/mapping/v1/preview: one JSON frame of the scan preview (ADR-0092)."""
        return self._post(f'{_backend_root(self.url)}/api/fleet/mapping/v1/preview', body)

    def upload_map_package(self, mapping_session_id: str, filename: str, data: bytes) -> HttpResponse:
        """POST api/fleet/maps/v1/packages as multipart/form-data: mappingSessionId + package (ADR-0092)."""
        target = f'{_backend_root(self.url)}/api/fleet/maps/v1/packages'
        boundary = uuid.uuid4().hex
        safe_name = ''.join(c if c.isalnum() or c in '._-' else '_' for c in filename) or 'scan.zip'
        body = b''.join([
            f'--{boundary}\r\nContent-Disposition: form-data; name="mappingSessionId"\r\n\r\n'
            f'{uuid.UUID(mapping_session_id)}\r\n'.encode('ascii'),
            f'--{boundary}\r\nContent-Disposition: form-data; name="package"; filename="{safe_name}"\r\n'
            'Content-Type: application/zip\r\n\r\n'.encode('ascii'),
            data,
            f'\r\n--{boundary}--\r\n'.encode('ascii'),
        ])
        headers = dict(self._headers(None), **{'Content-Type': f'multipart/form-data; boundary={boundary}'})
        request = urllib.request.Request(target, data=body, headers=headers, method='POST')
        handlers: list[urllib.request.BaseHandler] = [NoRedirect()]
        if self._tls is not None:
            handlers.append(urllib.request.HTTPSHandler(context=self._tls))
        opener = urllib.request.build_opener(*handlers)
        try:
            # The backend validates the whole package before it answers: a longer timeout than a report's.
            with opener.open(request, timeout=max(self.timeout_sec, 60.0)) as response:
                return self._read_response(response.status, response.headers, response)
        except urllib.error.HTTPError as error:
            return self._read_response(error.code, error.headers, error)
        except (urllib.error.URLError, http.client.HTTPException, TimeoutError, OSError) as error:
            raise TransportFailure(type(error).__name__) from None


def _backend_root(commands_url: str) -> str:
    suffix = '/api/fleet/commands/v1'
    if not commands_url.endswith(suffix):
        raise ValueError('commands_url does not end with /api/fleet/commands/v1')
    return commands_url[:-len(suffix)]


def maps_url_from_commands_url(commands_url: str) -> str:
    suffix = '/api/fleet/commands/v1'
    if not commands_url.endswith(suffix):
        raise ValueError('commands_url does not end with /api/fleet/commands/v1')
    return commands_url[:-len(suffix)] + '/api/maps/versions'


def commands_url_from_sync_url(sync_url: str) -> str:
    """The sibling Fleet Commands base of a Fleet Sync URL, so one setting serves both."""
    suffix = '/api/fleet/v1/sync'
    if not sync_url.endswith(suffix):
        raise ValueError('Set command_base_url: FLEET_SYNC_URL does not end with the Fleet Sync path')
    return sync_url[:-len(suffix)] + '/api/fleet/commands/v1'


def _header(headers: object, name: str) -> str | None:
    getter = getattr(headers, 'get', None)
    if getter is None:
        return None
    value = getter(name)
    return str(value) if value is not None else None
