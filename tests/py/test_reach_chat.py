"""The chat call of the reach script: which model, and when it gives up."""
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
