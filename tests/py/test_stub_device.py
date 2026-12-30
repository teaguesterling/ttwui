import json
import threading
import time
import urllib.error
import urllib.request
from urllib.parse import quote

from tests.stub_device import KEY, MODELS


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


_opener = urllib.request.build_opener(_NoRedirect)


def call(stub, path, method="GET", key=KEY, body=None, headers=None):
    h = dict(headers or {})
    if key:
        h["Authorization"] = "Bearer " + key
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        h["Content-Type"] = "application/json"
    req = urllib.request.Request("http://%s%s" % (stub.addr, path), data=data, headers=h, method=method)
    try:
        r = _opener.open(req, timeout=5)
    except urllib.error.HTTPError as e:
        r = e
    return r.status if hasattr(r, "status") else r.code, r.headers, r.read()


def chat(stub, model, stream=False):
    return call(stub, "/v1/chat/completions", "POST",
                body={"model": model, "messages": [{"role": "user", "content": "hi"}], "stream": stream})


def test_model_route_needs_key_and_has_cors(stub):
    st, h, b = call(stub, "/v1/models", key=None, headers={"Origin": "http://localhost:9"})
    # as measured on the device: 401 body, ACAO "*" on actual responses
    assert st == 401 and json.loads(b) == {"error": "unauthorized", "reason": "missing_token"}
    assert h["Access-Control-Allow-Origin"] == "*"
    assert "x-request-id" in h["Access-Control-Expose-Headers"]
    st, _, b = call(stub, "/v1/models", key="wrong-key")
    assert st == 401 and json.loads(b) == {"error": "auth_failed"}
    st, h, b = call(stub, "/v1/models", headers={"Origin": "http://localhost:9"})
    assert st == 200
    assert h["Access-Control-Allow-Origin"] == "*"
    assert h["Access-Control-Allow-Credentials"] == "true"
    assert json.loads(b)["data"][0]["id"] in MODELS


def test_preflight_allows_authorization(stub):
    st, h, _ = call(stub, "/v1/chat/completions", "OPTIONS", key=None,
                    headers={"Origin": "http://localhost:9", "Access-Control-Request-Method": "POST"})
    assert st == 200
    assert h["Access-Control-Allow-Headers"] == "authorization,content-type"
    # the preflight echoes the Origin (also "null"), as measured
    assert h["Access-Control-Allow-Origin"] == "http://localhost:9"
    assert h["Access-Control-Allow-Methods"] == "DELETE, GET, HEAD, OPTIONS, PATCH, POST, PUT"
    assert h["Access-Control-Max-Age"] == "600" and h["Vary"] == "Origin"


def test_system_route_has_no_cors_and_options_404(stub):
    st, h, b = call(stub, "/api/v1/sys/device_info", key=None, headers={"Origin": "http://localhost:9"})
    assert st == 200 and "Access-Control-Allow-Origin" not in h
    st, h, _ = call(stub, "/api/v1/sys/storage", headers={"Origin": "http://localhost:9"})
    assert st == 200 and "Access-Control-Allow-Origin" not in h
    st, _, b = call(stub, "/api/v1/sys/storage")
    assert {"total_bytes", "used_bytes", "remaining_bytes"} <= set(json.loads(b)["data"])
    st, _, b = call(stub, "/api/v1/statistics/week_usage?start_date=2026-01-01")
    day = next(iter(json.loads(b).values()))
    assert {"request_count", "prompt_tokens", "completion_tokens"} <= set(next(iter(day.values())))
    for p in ("/api/v1/sys/device_info", "/api/v1/sys/storage"):
        st, _, _ = call(stub, p, "OPTIONS", key=None, headers={"Origin": "http://localhost:9"})
        assert st == 404


def test_models_without_slash_redirects(stub):
    st, h, _ = call(stub, "/api/v1/models")
    assert st == 307 and h["Location"].endswith("/api/v1/models/")
    st, _, b = call(stub, "/api/v1/models/")
    assert st == 200
    st, _, b = call(stub, "/api/v1/models/running")
    run = json.loads(b)
    assert run["running"] == ["Qwen/Qwen3.6-35B-A3B-Turbo"]
    assert run["instances"]["running"][0].keys() >= {"model_id", "npu_usage", "status"}


def test_unload_candidate_and_start(stub):
    mid = quote("big/model-x", safe="")
    st, _, b = call(stub, "/api/v1/models/%s/unload_candidate" % mid)
    d = json.loads(b)
    assert st == 200 and d["unload_required"] is True
    assert d["candidate"]["model_id"] == "google/gemma-4-26B-A4B-it"
    assert {"npu_required", "npu_available"} <= set(d) and "npu_usage" in d["target_model"]
    st, _, b = call(stub, "/api/v1/models/%s/unload_candidate" % quote("google/gemma-4-26B-A4B-it", safe=""))
    assert json.loads(b)["unload_required"] is False
    st, _, _ = call(stub, "/api/v1/models/%s/start" % mid, "POST", body={})
    assert st == 200


def test_stream_shape(stub):
    st, h, b = chat(stub, "Qwen/Qwen3.6-35B-A3B-Turbo", stream=True)
    assert st == 200 and h["Content-Type"].startswith("text/event-stream")
    lines = [l for l in b.decode().splitlines() if l]
    assert all(l.startswith("data:") for l in lines)
    assert lines[-1] == "data: [DONE]"
    assert json.loads(lines[0][5:])["choices"][0]["delta"]
    st, _, b = chat(stub, "Qwen/Qwen3.6-35B-A3B-Turbo")
    c = json.loads(b)["choices"][0]
    assert c["message"]["content"] and c["finish_reason"] == "stop"


def test_cut_empty_trunc_models(stub):
    c = json.loads(chat(stub, "cut/model")[2])["choices"][0]
    assert c["finish_reason"] == "length"
    c = json.loads(chat(stub, "empty/model")[2])["choices"][0]
    assert not c["message"].get("content") and c["message"]["reasoning_content"]
    lines = chat(stub, "trunc/model", stream=True)[2].decode().splitlines()
    assert "data: [DONE]" not in lines and "finish_reason\": \"stop" not in "".join(lines)
    assert "event: error" in chat(stub, "err/model", stream=True)[2].decode()


def test_requests_log_never_holds_the_key(stub):
    call(stub, "/v1/models")
    call(stub, "/v1/models", key=None)
    assert KEY not in str(stub.requests)
    assert stub.requests[0]["had_auth"] is True and stub.requests[1]["had_auth"] is False
    assert stub.last_auth is None or stub.last_auth == "Bearer " + KEY
    assert set(stub.requests[0]) == {"method", "path", "had_auth", "body_len"}


def test_redirect_aid(stub):
    st, h, _ = call(stub, "/__test/redirect?to=http%3A%2F%2F127.0.0.1%3A1%2Fx")
    assert st == 302 and h["Location"] == "http://127.0.0.1:1/x"


def test_slow_blocks_until_release(stub):
    done = []
    t = threading.Thread(target=lambda: done.append(call(stub, "/__test/slow")[0]))
    t.start()
    time.sleep(0.3)
    assert not done
    stub.release_slow()
    t.join(3)
    assert done == [200]


def test_running_list_can_be_set_and_chat_models_are_logged(stub):
    stub.running = ["google/gemma-4-26B-A4B-it"]
    assert json.loads(call(stub, "/api/v1/models/running")[2])["running"] == stub.running
    chat(stub, "google/gemma-4-26B-A4B-it")
    assert stub.chat_models == ["google/gemma-4-26B-A4B-it"]
    stub.running = []
    assert json.loads(call(stub, "/api/v1/models/running")[2])["running"] == []


def _in_thread(fn):
    done = []
    t = threading.Thread(target=lambda: done.append(fn()))
    t.start()
    return t, done


def test_slow_model_sends_nothing_until_release(stub):
    t, done = _in_thread(lambda: chat(stub, "slow/model", stream=True)[0])
    time.sleep(0.3)
    assert not done
    stub.release_slow()
    t.join(3)
    assert done == [200]


def test_stall_model_sends_a_first_event_then_waits(stub):
    req = urllib.request.Request(
        "http://%s/v1/chat/completions" % stub.addr, method="POST",
        data=json.dumps({"model": "stall/model", "stream": True, "messages": []}).encode(),
        headers={"Authorization": "Bearer " + KEY, "Content-Type": "application/json"})
    r = urllib.request.urlopen(req, timeout=5)
    assert r.readline().startswith(b"data:")
    got = []
    t, _ = _in_thread(lambda: got.append(r.read()))
    time.sleep(0.3)
    assert not got
    stub.release_slow()
    t.join(3)
    assert got and b"[DONE]" in got[0]


def test_hang_running_blocks_until_release(stub):
    stub.hang_running = True
    t, done = _in_thread(lambda: call(stub, "/api/v1/models/running")[0])
    time.sleep(0.3)
    assert not done
    stub.release_slow()
    t.join(3)
    assert done == [200]


def test_model_entries_and_chat_error_body_aids(stub):
    stub.model_entries = [{"id": "a/b", "supports_chat": False}]
    assert json.loads(call(stub, "/v1/models")[2])["data"] == stub.model_entries
    stub.chat_error_body = "nope"
    st, _, b = chat(stub, "a/b")
    assert st == 400 and b == b"nope" and stub.chat_models == ["a/b"]


def test_models_fail_aid(stub):
    stub.models_fail = True
    assert call(stub, "/v1/models")[0] == 500
