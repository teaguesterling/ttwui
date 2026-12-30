import ast
import json
import pathlib
import sys

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from measure import reach  # noqa: E402

KEY = "test-key-kitchen-0000"


def test_summary_omits_key_and_address():
    out = reach.summarize({
        "browser": "chromium", "page": "file", "secure_context": False,
        "crypto_subtle": False, "module_script_loads": True,
        "module_script_error": None, "classic_script_loads": True,
        "chat_note": None, "chat_status": 200, "chat_error": None, "sse_first_event": True,
        "key": KEY, "device": "127.0.0.1:1",
    })
    text = json.dumps(out)
    assert KEY not in text
    assert "127.0.0.1" not in text
    assert set(out) == {"browser", "page", "secure_context", "crypto_subtle",
                        "module_script_loads", "module_script_error", "classic_script_loads",
                        "chat_note", "chat_status", "chat_error", "sse_first_event"}


def test_main_needs_both_variables(capsys):
    for env in ({}, {"TTWUI_REACH_DEVICE": "x:1"}, {"TTWUI_REACH_KEY": KEY}):
        assert reach.main([], env) == 2
        err = capsys.readouterr().err
        assert "TTWUI_REACH_DEVICE" in err and "TTWUI_REACH_KEY" in err
        assert KEY not in err and "x:1" not in err


def test_script_writes_no_file_but_its_page():
    src = (ROOT / "measure" / "reach.py").read_text()
    tree = ast.parse(src)
    for node in ast.walk(tree):
        if isinstance(node, ast.Call) and getattr(node.func, "id", None) == "open":
            mode = ""
            if len(node.args) > 1 and isinstance(node.args[1], ast.Constant):
                mode = str(node.args[1].value)
            for kw in node.keywords:
                if kw.arg == "mode" and isinstance(kw.value, ast.Constant):
                    mode = str(kw.value.value)
            assert not set(mode) & set("wax+"), "open() in write mode"
    assert "tempfile.mkdtemp" in src


@pytest.mark.parametrize("value", [
    pytest.param("http://kitchen", id="scheme"),
    pytest.param("kitchen/x", id="path"),
    pytest.param("kitchen/", id="trailing-slash"),
    pytest.param("user@kitchen", id="userinfo"),
    pytest.param("user:pw@kitchen:80", id="userinfo-with-password"),
    pytest.param("kitchen?x=1", id="query"),
    pytest.param("kitchen#x", id="fragment"),
    pytest.param("kit chen", id="space"),
    pytest.param("kitchen\nX-Evil: 1", id="newline"),
    pytest.param("kitchen\t", id="tab"),
    pytest.param("kitchen:", id="empty-port"),
    pytest.param("kitchen:0", id="port-zero"),
    pytest.param("kitchen:65536", id="port-too-big"),
    pytest.param("kitchen:80a", id="port-not-digits"),
    pytest.param("kitchen:80:81", id="two-ports"),
    pytest.param("kitchen, other", id="list"),
    pytest.param("[::1", id="open-bracket"),
    pytest.param("[zzz]", id="bad-ipv6"),
    pytest.param("[fe80::1%eth0]:80", id="zone-id"),
    pytest.param("[::1%25eth0]:80", id="encoded-zone-id"),
])
def test_main_rejects_a_device_that_is_not_host_or_host_port(value, capsys):
    assert reach.main([], {"TTWUI_REACH_DEVICE": value, "TTWUI_REACH_KEY": KEY}) == 2
    out = capsys.readouterr()
    assert "TTWUI_REACH_DEVICE" in out.err
    assert KEY not in out.err + out.out


@pytest.mark.parametrize("value", ["kitchen", "kitchen:80", "127.0.0.1:8080", "a-b.c_d:1", "[::1]:80", "[::1]"])
def test_main_accepts_host_or_host_port(value):
    assert reach.check_device(value) == value


def test_harness_checks_that_probe_js_exists(tmp_path):
    # a missing probe.js must stop the run, so a wrong path never looks like a browser block
    with pytest.raises(RuntimeError, match="probe.js"):
        reach.check_files(str(tmp_path))
    reach.write_files(str(tmp_path))
    reach.check_files(str(tmp_path))


def test_page_loads_a_classic_script_with_no_type():
    page = reach.build_page()
    assert '<script src="probe-classic.js"></script>' in page
    assert 'type="module" src="probe.js"' in page


def test_check_files_wants_the_page_to_name_both_probes(tmp_path):
    reach.write_files(str(tmp_path))
    reach.check_files(str(tmp_path))
    for name in ("probe.js", "probe-classic.js"):
        page = pathlib.Path(tmp_path, "index.html")
        page.write_text(reach.build_page().replace(name, "wrong-name.js"))
        with pytest.raises(RuntimeError, match=name.replace(".", r"\.")):
            reach.check_files(str(tmp_path))
        reach.write_files(str(tmp_path))


def test_measure_calls_check_files_before_any_browser(monkeypatch, tmp_path):
    def sentinel(workdir):
        raise RuntimeError("sentinel")

    monkeypatch.setattr(reach, "check_files", sentinel)
    with pytest.raises(RuntimeError, match="sentinel"):
        reach._measure(None, "kitchen", KEY, str(tmp_path))  # None: a browser launch would fail differently


def test_clean_removes_each_secret():
    text = "blocked /w/probe.js for 127.0.0.1:9 key %s" % KEY
    out = reach._clean(text, "/w", "127.0.0.1:9", KEY)
    assert "/w" not in out and "127.0.0.1" not in out and KEY not in out
    assert out.count("<redacted>") == 3


class _Msg:
    def __init__(self, text, type="error"):
        self.text, self.type = text, type


class _FakePage:
    """Plays the order that matters: a console error about the device arrives during the device call."""

    def __init__(self, device, module_ok, workdir, quiet=False):
        self.device, self.module_ok, self.workdir, self.quiet, self.handlers = device, module_ok, workdir, quiet, []

    def on(self, event, fn):
        self.handlers.append(fn)

    def goto(self, url):
        for h in ([] if self.quiet else self.handlers):
            h(_Msg("blocked at %s/probe.js, origin null, device %s" % (self.workdir, self.device)))

    def wait_for_function(self, *a, **k):
        if not self.module_ok:
            raise TimeoutError

    def evaluate(self, js, args):
        for h in self.handlers:
            h(_Msg("Failed to load http://%s/v1/models" % self.device))
        return {"module_script_loads": self.module_ok, "classic_script_loads": True,
                "secure_context": True, "crypto_subtle": True, "chat_status": None,
                "chat_note": None, "sse_first_event": False,
                "chat_error": "bad request from %s with key %s" % (self.device, KEY)}


class _Fake:
    def __init__(self, device, module_ok, workdir, quiet=False):
        self.device, self.module_ok, self.workdir, self.quiet = device, module_ok, workdir, quiet

    def launch(self):
        return self

    def new_context(self):
        return self

    def new_page(self):
        return _FakePage(self.device, self.module_ok, self.workdir, self.quiet)

    def close(self):
        pass


def test_module_error_is_read_before_the_device_call_and_cleaned(tmp_path):
    device = "127.0.0.1:9"
    fake = type("P", (), {"chromium": _Fake(device, False, str(tmp_path)),
                          "firefox": _Fake(device, True, str(tmp_path))})
    rows = reach._measure(fake, device, KEY, str(tmp_path))
    bad = [r for r in rows if not r["module_script_loads"]]
    assert bad and all(r["module_script_error"] == "blocked at <redacted>/probe.js, origin null, device <redacted>"
                           for r in bad)
    assert all(r["module_script_error"] is None for r in rows if r["module_script_loads"])
    assert device not in json.dumps(rows) and str(tmp_path) not in json.dumps(rows)


def test_module_error_ignores_console_errors_from_the_device_call(tmp_path):
    # no console error before the device call; the device call logs one. It must not become the reason.
    device = "127.0.0.1:9"
    fake = type("P", (), {"chromium": _Fake(device, False, str(tmp_path), quiet=True),
                          "firefox": _Fake(device, True, str(tmp_path), quiet=True)})
    rows = reach._measure(fake, device, KEY, str(tmp_path))
    bad = [r for r in rows if not r["module_script_loads"]]
    assert bad and all(r["module_script_error"].startswith("no console error") for r in bad)


def test_chat_error_is_cleaned_again_in_python(tmp_path):
    # the page redacts first; this pins the second pass, for a page that missed something
    device = "127.0.0.1:9"
    fake = type("P", (), {"chromium": _Fake(device, True, str(tmp_path)),
                          "firefox": _Fake(device, True, str(tmp_path))})
    rows = reach._measure(fake, device, KEY, str(tmp_path))
    assert all(r["chat_error"] == "bad request from <redacted> with key <redacted>" for r in rows)
    assert KEY not in json.dumps(rows) and device not in json.dumps(rows)


def test_clean_takes_out_the_bare_host_in_any_case_and_the_trimmed_key():
    secrets = reach._secrets("Kitchen.local:80", " " + KEY + " ")
    out = reach._clean("Saw KITCHEN.local and kitchen.LOCAL:80, key %s" % KEY, *secrets)
    assert out == "Saw <redacted> and <redacted>, key <redacted>"
    v6 = reach._clean("at ::1 and [::1]:80", *reach._secrets("[::1]:80", KEY))
    assert "::1" not in v6


def test_decode_gives_the_plain_text_of_json_and_url_forms():
    assert reach._decode("a\\u002eb\\/c%2Ed%252Ee") == "a.b/c.d.e"
    assert reach._decode("ke\ny") == "key"
    assert reach._decode("100% sure %zz") == "100% sure %zz"


def test_python_decodes_before_it_cleans_the_error_text(tmp_path):
    # a page that missed an encoded form: Python still removes it
    device = "127.0.0.1:9"
    seen = {}

    class Page(_FakePage):
        def evaluate(self, js, args):
            res = super().evaluate(js, args)
            res["chat_error"] = "h=127%2E0%2E0%2E1 k=" + "".join("\\u%04x" % ord(c) for c in KEY) + " ke\ny"
            return res

    class Fake(_Fake):
        def new_page(self):
            return Page(self.device, self.module_ok, self.workdir, self.quiet)

    fake = type("P", (), {"chromium": Fake(device, True, str(tmp_path)), "firefox": Fake(device, True, str(tmp_path))})
    rows = reach._measure(fake, device, KEY, str(tmp_path))
    assert all(r["chat_error"] == "h=<redacted> k=<redacted> key" for r in rows)


def test_scrub_redacts_the_raw_text_before_it_decodes():
    odd = "tk%2Bkey\\nx-0000"
    assert reach._scrub("k=" + odd, "127.0.0.1:9", odd) == "k=<redacted>"
    assert reach._scrub("h=127\\\\u002e0\\\\u002e0\\\\u002e1", "127.0.0.1:9", KEY) == "h=<redacted>"


def test_scrub_removes_a_key_that_contains_the_host_whole():
    key = "ab127.0.0.1cd+zz-0000"
    assert reach._scrub("k=" + key.replace("+", "%2B") + ".", "127.0.0.1:9", key) == "k=<redacted>."
