import json
import pathlib

import pytest

from tests.py.conftest import serve_module
from tests.stub_device import KEY

M = serve_module()
RECORDS = pathlib.Path(__file__).resolve().parents[2] / "web" / "tools" / "records"
MODEL = "Qwen%2FQwen3-8B"
BASES = {"v1": "/v1", "mgmt": "/api/v1"}


def _calls():
    for f in sorted(RECORDS.glob("*.json")):
        for c in json.loads(f.read_text())["calls"]:
            yield f.stem, c["method"], BASES[c["base"]] + c["path"].replace("{model}", MODEL)


@pytest.fixture(scope="module")
def allow():
    return M.load_allowlist(str(RECORDS))


def _h(stub, **extra):
    h = {"X-Ttwui-Target": "http://" + stub.addr, "X-Ttwui-Device-Auth": "Bearer " + KEY}
    h.update(extra)
    return h


def test_allows_each_call_of_each_record(allow, serve, stub):
    calls = list(_calls())
    assert len(calls) >= 12                     # a loop over nothing proves nothing
    assert any(p.endswith("/start/stream") for _, _, p in calls)
    assert any(p.endswith("/interrupt") for _, _, p in calls)
    assert any(p.endswith("/account/unlock_with_auth_key") for _, _, p in calls)
    for name, method, path in calls:
        assert allow.allows(method, path), (name, method, path)
        before = len(stub.requests)
        body = b"{}" if method == "POST" else None
        st, _, _ = serve.request(method, "/proxy/kitchen" + path, _h(stub, **({"Content-Type": "application/json"} if body else {})), body)
        assert st != 403, (method, path)
        assert len(stub.requests) == before + 1, (method, path)


def test_model_id_with_encoded_slash_matches_one_segment(allow):
    assert allow.allows("GET", "/api/v1/models/Qwen%2FQwen3-8B/unload_candidate")
    assert allow.allows("POST", "/api/v1/models/Qwen%2FQwen3-8B/start/stream")


def test_unencoded_slash_in_model_segment_is_denied(allow):
    assert not allow.allows("GET", "/api/v1/models/Qwen/Qwen3-8B/unload_candidate")
    assert not allow.allows("POST", "/api/v1/models/Qwen/Qwen3-8B/start/stream")


def test_method_must_match(allow):
    assert not allow.allows("POST", "/v1/models")
    assert not allow.allows("GET", "/v1/chat/completions")
    assert not allow.allows("DELETE", "/api/v1/models/")
    assert not allow.allows("HEAD", "/v1/models")


@pytest.mark.parametrize("method,path", [
    ("POST", "/api/v1/models/Qwen%2FQwen3-8B/stop"),
    ("POST", "/api/v1/models/unload_all"),
    ("POST", "/api/v1/models/x/download"),
    ("GET", "/api/services"),
    ("GET", "/api/v1/sys/device_info"),
    ("GET", "/api/v1/statistics/week_usage"),
    ("GET", "/health"),
    ("GET", "/"),
    ("GET", ""),
])
def test_unlisted_routes_denied(allow, method, path):
    assert not allow.allows(method, path)


@pytest.mark.parametrize("path", [
    "/v1/../api/v1/models/unload_all",
    "/v1/%2e%2e/x",
    "/v1/%2E/models",
    "/v1//models",
    "/v1/models%00",
    "/v1/models\x00",
    "/v1/models%0a",
    "/api/v1/models/..%2F../start/stream",
    "/api/v1/models/%2e%2e%2fx/interrupt",
    "/v1/./models",
])
def test_dot_segments_denied(allow, path):
    assert not allow.allows("GET", path)
    assert not allow.allows("POST", path)


@pytest.mark.parametrize("model", ["a%00b", "a%0d%0ab", "a%0Ab", "a%1fb", "a%7fb", "a\x00b", "a\r\nb"])
def test_control_character_inside_a_template_segment_is_denied(allow, model):
    # `{model}` matches [^/]+, so only the control-character check keeps these out
    assert allow.allows("GET", "/api/v1/models/ok-model/unload_candidate")
    assert not allow.allows("GET", "/api/v1/models/%s/unload_candidate" % model)
    assert not allow.allows("POST", "/api/v1/models/%s/start/stream" % model)


def test_template_segment_with_dot_segment_denied_even_for_a_listed_shape(allow):
    assert allow.allows("POST", "/api/v1/models/a.b/interrupt")      # dots inside a name are fine
    assert not allow.allows("POST", "/api/v1/models/../interrupt")


def test_unlisted_query_key_denied(allow):
    assert allow.allows("GET", "/v1/models")
    assert not allow.allows("GET", "/v1/models?x=1")
    assert not allow.allows("GET", "/v1/models?")
    assert not allow.allows("GET", "/api/v1/models/running?debug=1")


def test_query_or_fragment_inside_a_template_segment_is_denied(allow):
    # `{model}` matches [^/]+, so without the ?/# guard this is a listed shape; the device would read
    # path /api/v1/models/x with query y=/unload_candidate, a route in no record
    assert allow.allows("GET", "/api/v1/models/x/unload_candidate")
    assert not allow.allows("GET", "/api/v1/models/x?y=/unload_candidate")
    assert not allow.allows("POST", "/api/v1/models/x?y=/interrupt")
    assert not allow.allows("GET", "/api/v1/models/x#/unload_candidate")


def test_proxy_denies_a_query_inside_a_template_segment(serve, stub):
    st, _, body = serve.request("GET", "/proxy/kitchen/api/v1/models/x?y=/unload_candidate", _h(stub))
    assert st == 403 and json.loads(body) == {"error": "path_not_allowed"}
    assert stub.requests == []


# F2: the record lists POST /connect, as TTt data_state() sends it (tiinylib.py @ 8bb899e)
def test_connect_is_a_post_in_the_records(allow):
    assert allow.allows("POST", "/api/v1/connect")
    assert not allow.allows("GET", "/api/v1/connect")


def test_a_get_only_connect_record_would_403_the_real_call(start_serve, stub, tmp_path):
    (tmp_path / "unlock.json").write_text(json.dumps(
        {"calls": [{"method": "GET", "base": "mgmt", "path": "/connect"}]}))
    s = start_serve(records_dir=str(tmp_path))
    st, _, body = s.request("POST", "/proxy/kitchen/api/v1/connect", _h(stub), b'{"auth_key":""}')
    assert st == 403 and json.loads(body) == {"error": "path_not_allowed"}
    assert stub.requests == []


def test_the_real_records_let_the_post_connect_through(serve, stub):
    st, _, body = serve.request("POST", "/proxy/kitchen/api/v1/connect",
                                {"X-Ttwui-Target": "http://" + stub.addr, "Content-Type": "application/json"},
                                b'{"auth_key":""}')
    assert st == 200 and json.loads(body) == {"data_state": "unlocked"}


def test_proxy_denies_before_connecting(serve, stub):
    for method, path in (("GET", "/api/services"), ("POST", "/api/v1/models/unload_all"),
                         ("GET", "/v1/%2e%2e/x"), ("GET", "/v1/models?x=1"), ("GET", "/health")):
        st, _, body = serve.request(method, "/proxy/kitchen" + path, _h(stub))
        assert st == 403 and json.loads(body) == {"error": "path_not_allowed"}, path
    assert stub.requests == []


def test_a_denied_path_is_not_queued(serve, stub):
    st, _, _ = serve.request("POST", "/proxy/kitchen/v1/chat/completions/extra", _h(stub), b"{}")
    assert st == 403
    assert serve.server.queue.counts(("http", stub.addr.split(":")[0], int(stub.addr.split(":")[1]))) == (0, 0)


def test_records_dir_option_replaces_the_default(start_serve, stub, tmp_path):
    (tmp_path / "x.json").write_text(json.dumps({"calls": [{"method": "GET", "base": "v1", "path": "/only"}]}))
    s = start_serve(records_dir=str(tmp_path))
    assert s.request("GET", "/proxy/kitchen/v1/only", _h(stub))[0] != 403
    assert s.request("GET", "/proxy/kitchen/v1/models", _h(stub))[0] == 403


def test_no_records_denies_everything(start_serve, stub, tmp_path):
    s = start_serve(records_dir=str(tmp_path))
    assert s.request("GET", "/proxy/kitchen/v1/models", _h(stub))[0] == 403
    assert stub.requests == []
