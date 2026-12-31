import json
import socket
import threading
import time

import pytest

from tests.py.conftest import serve_module
from tests.stub_device import KEY, TURBO, StubDevice

M = serve_module()
CHAT = "/proxy/kitchen/v1/chat/completions"


def _h(stub):
    return {"X-Ttwui-Target": "http://" + stub.addr, "X-Ttwui-Device-Auth": "Bearer " + KEY,
            "Content-Type": "application/json"}


def _chat_body(model):
    return json.dumps({"model": model, "stream": False, "messages": []})


def _in_thread(fn):
    out = []
    t = threading.Thread(target=lambda: out.append(fn()), daemon=True)
    t.start()
    return t, out


def _wait(cond, what, limit=5):
    end = time.time() + limit
    while time.time() < end:
        if cond():
            return
        time.sleep(0.02)
    raise AssertionError("timed out waiting for " + what)


def _key(stub):
    host, port = stub.addr.split(":")
    return ("http", host, int(port))


def _post(serve, stub, model):
    return serve.request("POST", CHAT, _h(stub), _chat_body(model))


def test_second_chat_waits_for_first(serve, stub):
    a, a_out = _in_thread(lambda: _post(serve, stub, "slow/model"))
    _wait(lambda: stub.chat_models == ["slow/model"], "A at the stub")
    b, b_out = _in_thread(lambda: _post(serve, stub, TURBO))
    _wait(lambda: serve.server.queue.counts(_key(stub)) == (1, 1), "B in the queue")
    time.sleep(0.2)
    assert stub.chat_models == ["slow/model"]           # B has not reached the device
    stub.release_slow()
    a.join(10)
    b.join(10)
    assert a_out[0][0] == 200 and b_out[0][0] == 200
    assert stub.chat_models == ["slow/model", TURBO]    # B arrived after A


def test_third_chat_gets_429(serve, stub):
    a, _ = _in_thread(lambda: _post(serve, stub, "slow/model"))
    _wait(lambda: stub.chat_models == ["slow/model"], "A at the stub")
    b, _ = _in_thread(lambda: _post(serve, stub, TURBO))
    _wait(lambda: serve.server.queue.counts(_key(stub)) == (1, 1), "B in the queue")
    st, h, body = _post(serve, stub, TURBO)
    assert st == 429 and json.loads(body) == {"error": "busy"} and h["Retry-After"] == "1"
    assert stub.chat_models == ["slow/model"]
    stub.release_slow()
    a.join(10)
    b.join(10)


def test_reads_are_not_queued(serve, stub):
    a, _ = _in_thread(lambda: _post(serve, stub, "slow/model"))
    _wait(lambda: stub.chat_models == ["slow/model"], "A at the stub")
    st, _, body = serve.request("GET", "/proxy/kitchen/v1/models", _h(stub))
    assert st == 200 and json.loads(body)["object"] == "list"
    assert serve.server.queue.counts(_key(stub)) == (1, 0)
    stub.release_slow()
    a.join(10)


def test_two_devices_do_not_block_each_other(serve, stub):
    other = StubDevice()
    other.addr = other.start()
    try:
        a, _ = _in_thread(lambda: _post(serve, stub, "slow/model"))
        _wait(lambda: stub.chat_models == ["slow/model"], "A at the stub")
        st, _, _ = _post(serve, other, TURBO)
        assert st == 200
        stub.release_slow()
        a.join(10)
    finally:
        other.stop()


class _Broken:
    """A fake device: the first answer is cut mid-body, later ones are whole."""

    def __init__(self):
        self.sock = socket.socket()
        self.sock.bind(("127.0.0.1", 0))
        self.sock.listen(5)
        self.addr = "127.0.0.1:%d" % self.sock.getsockname()[1]
        self.count = 0
        threading.Thread(target=self._run, daemon=True).start()

    def _run(self):
        while True:
            try:
                c, _ = self.sock.accept()
            except OSError:
                return
            self.count += 1
            c.recv(65536)
            if self.count == 1:
                c.sendall(b"HTTP/1.0 200 OK\r\nContent-Type: application/json\r\n"
                          b"Content-Length: 100\r\n\r\n{\"cut")
            else:
                c.sendall(b"HTTP/1.0 200 OK\r\nContent-Type: application/json\r\n"
                          b"Content-Length: 2\r\n\r\n{}")
            c.close()


def test_slot_is_released_after_upstream_error(serve):
    dev = _Broken()
    h = {"X-Ttwui-Target": "http://" + dev.addr, "X-Ttwui-Device-Auth": "Bearer " + KEY}
    serve.request("POST", CHAT, h, _chat_body(TURBO))           # cut mid-body
    st, _, body = serve.request("POST", CHAT, h, _chat_body(TURBO))
    assert st == 200 and body == b"{}"
    assert serve.server.queue.counts(("http", "127.0.0.1", int(dev.addr.split(":")[1]))) == (0, 0)
    dev.sock.close()


def test_slot_is_released_when_client_disconnects(serve, stub):
    c = serve.conn()
    c.request("POST", CHAT, body=_chat_body("slow/model"), headers=_h(stub))
    _wait(lambda: stub.chat_models == ["slow/model"], "A at the stub")
    c.close()                                                    # the client gives up
    stub.release_slow()                                          # the device answers into a closed socket
    _wait(lambda: serve.server.queue.counts(_key(stub)) == (0, 0), "slot released")
    st, _, _ = _post(serve, stub, TURBO)
    assert st == 200


def test_queue_enter_returns_none_when_both_slots_are_taken():
    q = M.DeviceQueue()
    k = ("http", "kitchen", 80)
    first = q.enter(k)
    assert first is not None and q.counts(k) == (1, 0)
    got = []
    t = threading.Thread(target=lambda: got.append(q.enter(k)), daemon=True)
    t.start()
    _wait(lambda: q.counts(k) == (1, 1), "one waiter")
    assert q.enter(k) is None                                    # running and waiting both taken
    first.release()
    t.join(5)
    assert got[0] is not None and q.counts(k) == (1, 0)
    got[0].release()
    assert q.counts(k) == (0, 0)
    assert q.enter(("http", "other", 80)) is not None            # another device is free
