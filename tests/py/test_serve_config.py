"""Task 15b: ttwui-serve answers /config.js with its own transport configuration."""
import base64
import json
import re
import subprocess
import time

from tests.py.conftest import ROOT, serve_module
from tests.stub_device import KEY

PW = "test-password-1"
M = serve_module()


def _basic(pw):
    return {"Authorization": "Basic " + base64.b64encode(("u:" + pw).encode()).decode()}


def _config_of(script, tmp_path):
    """Run a config script in node (a classic script) and return ttwui.config as a dict."""
    f = tmp_path / "config.js"
    f.write_bytes(script)
    js = ("const vm=require('vm'),fs=require('fs');globalThis.ttwui={};"
          "vm.runInThisContext(fs.readFileSync(process.argv[1],'utf8'));"
          "console.log(JSON.stringify(globalThis.ttwui.config))")
    out = subprocess.run(["node", "-e", js, str(f)], capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


def test_serve_answers_config_js_with_method_serve_and_queues_true(serve, tmp_path):
    st, _, body = serve.request("GET", "/config.js")
    assert st == 200
    assert _config_of(body, tmp_path) == {"transport": {"method": "serve", "base": "", "queues": True}}


def test_content_type_is_a_javascript_type(serve):
    _, h, _ = serve.request("GET", "/config.js")
    assert re.match(r"(application|text)/javascript", h["Content-Type"]), h["Content-Type"]


def test_head_answers_without_a_body_and_other_methods_are_refused(serve):
    st, h, body = serve.request("HEAD", "/config.js")
    assert st == 200 and body == b"" and int(h["Content-Length"]) > 0
    assert serve.request("POST", "/config.js", body=b"x")[0] == 405


def test_the_static_web_config_js_still_says_direct(tmp_path):
    body = (ROOT / "web" / "config.js").read_bytes()
    assert _config_of(body, tmp_path) == {"transport": {"method": "direct", "base": "", "queues": False}}


def test_config_js_is_not_the_static_file(serve):
    _, _, served = serve.request("GET", "/config.js")
    assert served != (ROOT / "web" / "config.js").read_bytes()


def test_config_js_is_not_forwarded_and_not_allowlisted_as_a_proxy_path(start_serve, stub):
    s = start_serve()
    assert not s.server.allowlist.allows("GET", "/config.js")
    h = {"X-Ttwui-Target": "http://" + stub.addr, "Authorization": "Bearer " + KEY}
    st, _, body = s.request("GET", "/proxy/kitchen/config.js", h)
    assert st == 403 and json.loads(body) == {"error": "path_not_allowed"}
    assert stub.requests == []


def test_the_answer_holds_no_key_and_no_address(start_serve, stub):
    s = start_serve()
    _, _, body = s.request("GET", "/config.js")
    text = body.decode()
    for secret in (KEY, stub.addr, "127.0.0.1"):
        assert secret not in text


def test_a_password_protected_server_still_asks_for_the_password(start_serve, tmp_path):
    s = start_serve(password=PW)
    assert s.request("GET", "/config.js")[0] == 401
    assert s.request("GET", "/config.js", _basic("wrong"))[0] == 401
    st, _, body = s.request("GET", "/config.js", _basic(PW))
    assert st == 200 and _config_of(body, tmp_path)["transport"]["method"] == "serve"


def test_a_wrong_host_header_is_refused_before_the_config(serve):
    assert serve.request("GET", "/config.js", {"Host": "evil.example.test"})[0] == 403


def test_the_log_line_holds_method_path_and_status_only(serve):
    serve.request("GET", "/config.js")
    deadline = time.time() + 5   # the server logs after the response
    while "/config.js" not in serve.log.getvalue() and time.time() < deadline:
        time.sleep(0.02)
    assert serve.log.getvalue().strip().splitlines()[-1].startswith("GET - /config.js 200 ")
