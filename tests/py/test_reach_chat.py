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


def measure(stub, limits=(120000, 300000)):
    work = tempfile.mkdtemp()
    try:
        with sync_playwright() as p:
            return reach._measure(p, stub.addr, KEY, work, limits=limits)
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
