import pathlib
import sys

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from tests.stub_device import StubDevice  # noqa: E402


@pytest.fixture
def stub():
    s = StubDevice()
    s.addr = s.start()
    try:
        yield s
    finally:
        s.stop()


import http.client  # noqa: E402
import importlib.machinery  # noqa: E402
import importlib.util  # noqa: E402
import io  # noqa: E402
import threading  # noqa: E402


def serve_module():
    """Load bin/ttwui-serve (no .py suffix) as a module."""
    path = str(ROOT / "bin" / "ttwui-serve")
    loader = importlib.machinery.SourceFileLoader("ttwui_serve", path)
    spec = importlib.util.spec_from_loader("ttwui_serve", loader)
    mod = importlib.util.module_from_spec(spec)
    loader.exec_module(mod)
    return mod


class OpenAllowlist:
    """Allows every path. For tests of the redirect, log and password rules, which use stub aid paths
    (`/__test/redirect?to=`) that no tool record lists. The allowlist has its own tests."""

    def allows(self, method, path):
        return True


class ServeHandle:
    """A running ttwui-serve on 127.0.0.1. `log` holds what the server logged."""

    def __init__(self, module, **options):
        self.module = module
        self.log = io.StringIO()
        options.setdefault("log_stream", self.log)
        self.server = module.make_server(str(ROOT / "web"), "127.0.0.1", 0, **options)
        self.port = self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def conn(self, timeout=10):
        return http.client.HTTPConnection("127.0.0.1", self.port, timeout=timeout)

    def request(self, method, path, headers=None, body=None):
        c = self.conn()
        try:
            c.request(method, path, body=body, headers=headers or {})
            r = c.getresponse()
            return r.status, dict(r.getheaders()), r.read()
        finally:
            c.close()

    def stop(self):
        self.server.shutdown()
        self.server.server_close()


@pytest.fixture
def start_serve():
    handles = []

    def start(**options):
        h = ServeHandle(serve_module(), **options)
        handles.append(h)
        return h

    yield start
    for h in handles:
        h.stop()


@pytest.fixture
def serve(start_serve):
    return start_serve()
