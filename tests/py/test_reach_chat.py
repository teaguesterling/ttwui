"""The chat call of the reach script: which model, and when it gives up."""
import json
import pathlib
import sys
import tempfile

import pytest
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from measure import reach  # noqa: E402
from tests.stub_device import GEMMA, KEY, TURBO  # noqa: E402


def measure(stub, limits=(120000, 300000), key=KEY):
    work = tempfile.mkdtemp()
    try:
        with sync_playwright() as p:
            return reach._measure(p, stub.addr, key, work, limits=limits)
    finally:
        stub.release_slow()


def test_chat_uses_the_running_model_not_the_first_listed(stub):
    stub.running = [GEMMA]  # the first listed model is TURBO
    rows = measure(stub)
    assert stub.chat_models and set(stub.chat_models) == {GEMMA}
    assert TURBO not in stub.chat_models
    assert all(r["chat_status"] == 200 and r["sse_first_event"] and r["chat_note"] is None for r in rows)


def test_no_running_model_sends_no_chat_post(stub):
    stub.running = []
    rows = measure(stub)
    assert not [r for r in stub.requests if r["method"] == "POST"]
    assert stub.chat_models == []
    assert all(r["chat_status"] is None and not r["sse_first_event"] for r in rows)
    assert all(r["chat_note"] == "no model running; no chat POST sent" for r in rows)


def test_first_event_gives_up_at_its_limit(stub):
    stub.running = ["slow/model"]
    rows = measure(stub, limits=(1000, 20000))
    assert all(r["chat_note"] == "first event timeout" and not r["sse_first_event"] for r in rows)


def test_whole_call_gives_up_at_its_limit(stub):
    stub.hang_running = True
    rows = measure(stub, limits=(20000, 1000))
    assert all(r["chat_note"] == "call timeout" and r["chat_status"] is None for r in rows)


def test_running_model_must_be_listed_by_v1_models(stub):
    stub.running = ["not/listed"]
    rows = measure(stub)
    assert stub.chat_models == []
    assert all(r["chat_status"] is None and not r["sse_first_event"] for r in rows)
    assert all(r["chat_note"] == "no running model is listed by /v1/models; no chat POST sent" for r in rows)


def test_chat_capable_running_model_is_preferred(stub):
    stub.running = [TURBO, GEMMA]
    stub.model_entries = [{"id": TURBO, "supports_chat": False}, {"id": GEMMA, "supports_chat": True}]
    rows = measure(stub)
    assert set(stub.chat_models) == {GEMMA}
    assert all(r["chat_status"] == 200 and r["chat_error"] is None for r in rows)


def test_listed_running_model_without_the_flag_is_used(stub):
    # older firmware lists models with no supports_chat field
    stub.running = ["not/listed", GEMMA]
    rows = measure(stub)
    assert set(stub.chat_models) == {GEMMA}
    assert all(r["chat_status"] == 200 for r in rows)


def test_non_2xx_body_is_recorded_without_key_or_address(stub):
    stub.chat_error_body = json.dumps({"error": "bad request for %s at %s" % (KEY, stub.addr)})
    rows = measure(stub)
    assert all(r["chat_status"] == 400 and not r["sse_first_event"] for r in rows)
    assert all(r["chat_error"] == '{"error": "bad request for <redacted> at <redacted>"}' for r in rows)
    text = json.dumps(rows)
    assert KEY not in text and stub.addr not in text


def test_error_body_is_capped_at_400(stub):
    stub.chat_error_body = "x" * 1000
    rows = measure(stub)
    assert all(r["chat_error"] == "x" * 400 for r in rows)


def test_key_cut_by_the_cap_leaves_no_part_of_it(stub):
    # the page must redact before it cuts; Python cannot match half a key afterwards
    stub.chat_error_body = "x" * 390 + KEY
    rows = measure(stub)
    assert all(r["chat_error"] is not None and r["chat_error"].startswith("x" * 390) for r in rows)
    assert all(KEY[:6] not in r["chat_error"] for r in rows)


def test_bare_host_in_the_error_body_is_removed(stub):
    host = stub.addr.split(":")[0]
    stub.chat_error_body = "bare %s here, key %s" % (host, KEY)
    rows = measure(stub)
    assert all(r["chat_error"] == "bare <redacted> here, key <redacted>" for r in rows)


def _u(text):
    return "".join("\\u%04x" % ord(c) for c in text)


def test_escaped_and_encoded_forms_of_the_host_and_key_are_removed(stub):
    host = stub.addr.split(":")[0]
    forms = {
        "json unicode host": ('{"e":"host %s"}' % host.replace(".", "\\u002e"), '{"e":"host <redacted>"}'),
        "json slashes": ('{"u":"http:\\/\\/%s\\/v1"}' % stub.addr, '{"u":"http://<redacted>/v1"}'),
        "json unicode key": ('{"k":"%s"}' % _u(KEY), '{"k":"<redacted>"}'),
        "url host": ("h=" + host.replace(".", "%2E"), "h=<redacted>"),
        "url key": ("k=" + KEY.replace("-", "%2D"), "k=<redacted>"),
        "key split by a newline": ("key: " + KEY[:5] + "\n" + KEY[5:], "key: <redacted>"),
        "encoded twice": ("h=" + host.replace(".", "%252E"), "h=<redacted>"),
    }
    for name, (body, want) in forms.items():
        stub.chat_error_body = body
        rows = measure(stub)
        assert all(r["chat_error"] == want for r in rows), (name, [r["chat_error"] for r in rows])


def test_no_flag_anywhere_drops_service_models_like_ttt(stub):
    stub.running = ["bge/embed-model", GEMMA]
    stub.model_entries = [{"id": "bge/embed-model"}, {"id": GEMMA}]
    measure(stub)
    assert set(stub.chat_models) == {GEMMA}


def test_with_the_flag_somewhere_only_true_counts(stub):
    stub.running = [TURBO, GEMMA]
    stub.model_entries = [{"id": TURBO}, {"id": GEMMA, "supports_chat": True}]
    measure(stub)
    assert set(stub.chat_models) == {GEMMA}
    stub.chat_models.clear()
    stub.running = [TURBO]
    rows = measure(stub)
    assert stub.chat_models == []
    assert all(r["chat_note"] == "no running model is listed by /v1/models; no chat POST sent" for r in rows)


def test_only_running_model_flagged_no_chat_gets_no_post(stub):
    stub.running = [GEMMA]
    stub.model_entries = [{"id": GEMMA, "supports_chat": False}]
    rows = measure(stub)
    assert stub.chat_models == []
    assert not [r for r in stub.requests if r["method"] == "POST"]
    assert all(r["chat_note"] == "no running model is listed by /v1/models; no chat POST sent" for r in rows)


def test_failed_model_list_gets_no_post(stub):
    stub.models_fail = True
    rows = measure(stub)
    assert stub.chat_models == []
    assert not [r for r in stub.requests if r["method"] == "POST"]
    assert all(r["chat_status"] is None and r["chat_note"] == "model list unavailable; no chat POST sent"
               for r in rows)


@pytest.fixture
def page_only(monkeypatch):
    """The Python clean and decode off, so only the page's own redaction is tested."""
    monkeypatch.setattr(reach, "_clean", lambda text, *a: text)
    monkeypatch.setattr(reach, "_decode", lambda text: text)


def test_page_alone_removes_the_key_in_any_case(stub, page_only):
    stub.chat_error_body = "k=" + KEY.upper()
    assert all(r["chat_error"] == "k=<redacted>" for r in measure(stub))


def test_page_alone_removes_the_bare_host(stub, page_only):
    stub.chat_error_body = "at " + stub.addr.split(":")[0] + " only"
    assert all(r["chat_error"] == "at <redacted> only" for r in measure(stub))


def test_page_alone_removes_the_trimmed_key(stub, page_only):
    stub.chat_error_body = "k=" + KEY
    assert all(r["chat_error"] == "k=<redacted>" for r in measure(stub, key=KEY + " "))


def test_page_alone_removes_the_longer_form_first(stub, page_only):
    stub.chat_error_body = "at " + stub.addr
    assert all(r["chat_error"] == "at <redacted>" for r in measure(stub))


def test_page_alone_removes_encoded_forms(stub, page_only):
    stub.chat_error_body = "h=" + stub.addr.split(":")[0].replace(".", "%2E") + " k=" + _u(KEY)
    assert all(r["chat_error"] == "h=<redacted> k=<redacted>" for r in measure(stub))


ODD_KEY = "tk%2Bkey\\nx-0000"  # a key that holds a %XX form and a backslash escape as plain text


def test_a_key_that_looks_encoded_is_still_removed(stub):
    stub.key = ODD_KEY
    stub.chat_error_body = "k=" + ODD_KEY + "."
    rows = measure(stub, key=ODD_KEY)
    assert all(r["chat_status"] == 400 and r["chat_error"] == "k=<redacted>." for r in rows)


def test_page_alone_removes_a_key_that_looks_encoded(stub, page_only):
    stub.key = ODD_KEY
    stub.chat_error_body = "k=" + ODD_KEY + "."
    assert all(r["chat_error"] == "k=<redacted>." for r in measure(stub, key=ODD_KEY))


def test_doubly_escaped_json_forms_are_removed(stub):
    host = stub.addr.split(":")[0]
    stub.chat_error_body = "h=" + host.replace(".", "\\\\u002e") + " u=http:\\\\/\\\\/" + stub.addr
    rows = measure(stub)
    assert all(r["chat_error"] == "h=<redacted> u=http://<redacted>" for r in rows), [r["chat_error"] for r in rows]


HOST_KEY = "ab127.0.0.1cd+zz-0000"  # a key that holds the stub host; the body sends it %-encoded


def test_key_that_contains_the_host_is_removed_whole(stub):
    stub.key = HOST_KEY
    stub.chat_error_body = "k=" + HOST_KEY.replace("+", "%2B") + "."
    rows = measure(stub, key=HOST_KEY)
    assert all(r["chat_status"] == 400 and r["chat_error"] == "k=<redacted>." for r in rows), [r["chat_error"] for r in rows]


def test_page_alone_removes_a_key_that_contains_the_host(stub, page_only):
    stub.key = HOST_KEY
    stub.chat_error_body = "k=" + HOST_KEY.replace("+", "%2B") + "."
    assert all(r["chat_error"] == "k=<redacted>." for r in measure(stub, key=HOST_KEY))
