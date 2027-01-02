import json
import re

import pytest

from tests.page.conftest import FAKE_KEY, PASSPHRASE, dump_storage, whole_page_text
from tests.stub_device import StubDevice


def test_a_new_profile_sees_first_run_not_unlock(session):
    session.goto()
    assert session.page.locator("#fr-address").count() == 1
    assert session.page.locator("#un-pass").count() == 0
    assert session.page.url.endswith("#first-run")


def test_the_page_gets_from_first_run_to_an_empty_thread_with_one_device_saved(session):
    session.goto()
    session.first_run()
    assert "No messages yet." in session.page.inner_text("#thread")
    assert FAKE_KEY not in whole_page_text(session.page)
    # a fresh visit (reload) asks for the passphrase, and the device is there after it
    session.page.reload()
    session.page.wait_for_selector("#un-pass")
    session.page.fill("#un-pass", PASSPHRASE)
    session.page.click("#un-go")
    session.page.wait_for_selector("#thread", timeout=30000)


def test_the_passphrase_is_asked_first_and_a_short_one_stops_everything(session):
    session.goto()
    p = session.page
    p.fill("#fr-address", session.device_url)
    p.fill("#fr-key", FAKE_KEY)
    p.fill("#fr-pass", "zxqjwvk")             # 7 characters
    p.click("#fr-save")
    session.wait_result()
    assert "8 characters" in p.inner_text("#fr-result")
    assert session.stub.requests == [], "the device was tested before the passphrase was accepted"
    assert "zxqjwvk" not in whole_page_text(p), "the refusal echoes the passphrase"
    assert "zxqjwvk" not in dump_storage(p)
    p.reload()                                 # nothing was created: still First run
    p.wait_for_selector("#fr-address")
    assert p.locator("#un-pass").count() == 0


def test_a_common_password_is_refused_without_echo(session):
    session.goto()
    p = session.page
    p.fill("#fr-address", session.device_url)
    p.fill("#fr-key", FAKE_KEY)
    p.fill("#fr-pass", "sunshine")   # on the list, 8 characters
    p.click("#fr-save")
    session.wait_result()
    assert "common" in p.inner_text("#fr-result")
    assert session.stub.requests == []
    assert "sunshine" not in p.inner_text("#fr-result") and "sunshine" not in p.url
    assert "sunshine" not in whole_page_text(p).lower(), "the typed text is in the markup, an attribute or the URL"


def test_the_honest_text_stands_next_to_the_passphrase_field(session):
    session.goto()
    text = session.page.inner_text("#fr-pass-block").lower()
    for phrase in ["lose this passphrase", "threads are lost", "no lockout", "no recovery", "copy of this browser", "guess the passphrase", "screen, not a guarantee"]:
        assert phrase in text, phrase
    assert "two-factor protection" in text and "not two-factor" in text
    page_text = session.page.inner_text("body").lower()
    assert "secret key protected" not in page_text


def test_the_device_sees_the_key_only_in_authorization_and_the_page_password_is_not_involved(session):
    session.goto()
    seen = []
    session.page.on("request", lambda r: seen.append((r.url, r.headers)))
    session.first_run()
    assert session.stub.last_auth == "Bearer " + FAKE_KEY
    real = [r for r in session.stub.requests if r["method"] != "OPTIONS"]   # a preflight carries no credentials
    assert real and all(r["had_auth"] for r in real)
    device_calls = [(u, h) for u, h in seen if "/v1/models" in u]
    assert device_calls, "the page never called the device"
    for url, headers in device_calls:
        assert FAKE_KEY not in url
        if session.origin == "serve":
            assert headers.get("x-ttwui-device-auth") == "Bearer " + FAKE_KEY
            assert "authorization" not in headers
        else:
            assert headers.get("authorization") == "Bearer " + FAKE_KEY


def test_a_key_with_outer_spaces_is_accepted_and_one_with_a_control_character_is_refused_without_quoting_it(session):
    session.goto()
    p = session.page
    bad = FAKE_KEY + "\u0007x"
    p.fill("#fr-address", session.device_url)
    p.fill("#fr-key", "x")
    p.evaluate("(v) => { document.querySelector('#fr-key').value = v; }", bad)
    p.click("#fr-test")
    session.wait_result()
    assert "character" in p.inner_text("#fr-result")
    assert FAKE_KEY not in p.inner_text("#fr-result")
    assert session.stub.requests == []
    p.fill("#fr-key", "  " + FAKE_KEY + "  ")
    p.click("#fr-test")
    session.wait_result(lambda t: t.startswith("Connected"))


def test_the_fake_key_and_the_passphrase_are_in_no_browser_storage(session):
    session.goto()
    session.first_run()
    text = dump_storage(session.page)
    assert "ttwui" in text or "ds-" in text or len(text) > 50      # the dump saw something
    assert FAKE_KEY not in text and PASSPHRASE not in text


def test_a_wrong_key_shows_key_rejected_and_saves_no_device(session):
    session.goto()
    p = session.page
    p.fill("#fr-address", session.device_url)
    p.fill("#fr-key", "test-key-wrong-0000")
    p.fill("#fr-pass", PASSPHRASE)
    p.click("#fr-save")
    session.wait_result()
    assert "did not accept the key" in p.inner_text("#fr-result")
    assert p.locator("#thread").count() == 0
    p.reload()                                  # the store exists, no device is saved: Unlock, then the device form again
    p.wait_for_selector("#un-pass")
    p.fill("#un-pass", PASSPHRASE)
    p.click("#un-go")
    p.wait_for_selector("#fr-address", timeout=30000)
    assert p.locator("#thread").count() == 0
    assert p.locator("#fr-pass-block").is_hidden()


def test_the_page_requests_datastore_json_from_no_origin(session):
    session.goto()
    session.first_run()
    # positive control: the listener saw page files. Firefox does not report file: subresources, so the device call stands in there.
    assert any(u.endswith("/data.js") or "/v1/models" in u for u in session.requests), "positive control: the listener saw nothing"
    assert session.origin == "file" and session.name == "firefox" or any(u.endswith("/data.js") for u in session.requests)
    assert not any("datastore.json" in u for u in session.requests)
    assert not any("datastore-manifest" in u for u in session.requests)


def test_the_classic_scripts_load_on_every_origin(session):
    session.goto()
    ok = session.page.evaluate("""() => [typeof ttwui.tools.runner, typeof ttwui.rules.resolveModel, typeof ttwui.state.utote.Store,
        typeof ttwui.state.store.openState, typeof ttwui.csp.tighten].join(',')""")
    assert ok == "object,function,function,function,function"
    assert [m for m in session.console if m[0] == "error"] == []


def test_no_text_on_the_page_says_a_mode_name(session):
    session.goto()
    text = session.page.inner_text("body").lower()
    assert not re.search(r"(static|server) mode", text)
    session.first_run()
    text = session.page.inner_text("body").lower()
    assert not re.search(r"(static|server) mode", text)


def test_a_phone_width_page_has_no_horizontal_overflow(session):
    session.page.set_viewport_size({"width": 390, "height": 844})
    session.goto()
    over = "() => document.documentElement.scrollWidth - document.documentElement.clientWidth"
    assert session.page.evaluate(over) <= 0
    session.first_run()
    assert session.page.evaluate(over) <= 0
    session.page.reload()
    session.page.wait_for_selector("#un-pass")
    assert session.page.evaluate(over) <= 0


def test_the_fields_are_password_typed_with_autocomplete_off(session):
    session.goto()
    for sel in ["#fr-key", "#fr-pass"]:
        assert session.page.get_attribute(sel, "type") == "password", sel
        assert session.page.get_attribute(sel, "autocomplete") == "off", sel
    session.first_run()
    session.page.reload()
    session.page.wait_for_selector("#un-pass")
    assert session.page.get_attribute("#un-pass", "type") == "password"
    assert session.page.get_attribute("#un-pass", "autocomplete") == "off"


def test_the_passphrase_field_and_the_key_field_are_cleared_after_the_save(session):
    session.goto()
    p = session.page
    p.fill("#fr-address", session.device_url)
    p.fill("#fr-key", FAKE_KEY)
    p.fill("#fr-pass", PASSPHRASE)
    p.click("#fr-save")
    p.wait_for_selector("#thread", timeout=30000)
    # the form is gone, and the typed values are not in the markup
    assert PASSPHRASE not in whole_page_text(p) and FAKE_KEY not in whole_page_text(p)
    session.page.reload()
    session.page.wait_for_selector("#un-pass")
    session.page.fill("#un-pass", PASSPHRASE)
    session.page.click("#un-go")
    session.page.wait_for_selector("#thread", timeout=30000)
    assert PASSPHRASE not in whole_page_text(p)


def test_after_first_run_and_after_unlock_no_web_storage_value_holds_the_key_or_the_passphrase(session):
    session.goto()
    session.first_run()
    for _ in range(2):
        ls = session.page.evaluate("JSON.stringify([{...localStorage}, {...sessionStorage}])")
        assert FAKE_KEY not in ls and PASSPHRASE not in ls
        session.page.reload()
        session.page.wait_for_selector("#un-pass")
        session.page.fill("#un-pass", PASSPHRASE)
        session.page.click("#un-go")
        session.page.wait_for_selector("#thread", timeout=30000)


def test_the_top_bar_has_four_links_and_the_unbuilt_areas_say_so(session):
    session.goto()
    session.first_run()
    p = session.page
    assert p.locator("nav [data-area]").evaluate_all("els => els.map(e => e.dataset.area)") == ["chat", "tools", "status", "manage"]
    for area in ["tools", "status", "manage"]:
        p.click('nav [data-area="%s"]' % area)
        # a link only sets the hash; the shell renders the area on a hash change
        p.wait_for_selector("#not-built")
        assert p.inner_text("#not-built") == "Not built yet."


COUNT_DS = """() => {
  window.__dsCounts = {};
  const orig = IDBFactory.prototype.deleteDatabase;
  IDBFactory.prototype.deleteDatabase = function (name) {
    const self = this;
    if (!['ds-unlock', 'ds-pair'].includes(name)) return orig.call(self, name);
    (async () => {
      let n = 0;
      try {
        const db = await new Promise((ok, no) => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
        for (const store of db.objectStoreNames) n += await new Promise((ok, no) => { const r = db.transaction(store).objectStore(store).count(); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
        db.close();
      } catch (e) { n = -1; }
      window.__dsCounts[name] = n;
      orig.call(self, name);
    })();
    return undefined;
  };
}"""


def test_ds_unlock_and_ds_pair_hold_no_record_before_they_are_deleted_and_only_ttwui_remains(session):
    session.page.add_init_script("document.addEventListener('DOMContentLoaded', (" + COUNT_DS + "));")
    session.goto()
    session.first_run()
    session.page.reload()
    session.page.wait_for_selector("#un-pass")
    session.page.fill("#un-pass", PASSPHRASE)
    session.page.click("#un-go")
    session.page.wait_for_selector("#thread", timeout=30000)
    session.poll("async () => (await indexedDB.databases()).map(d => d.name)", lambda n: n == ["ttwui"])   # the best-effort delete has run
    counts = session.page.evaluate("window.__dsCounts")
    assert counts, "the library databases were never deleted: the spy saw nothing"
    assert all(n == 0 for n in counts.values()), counts          # no record, measured before the delete
    names = session.page.evaluate("async () => (await indexedDB.databases()).map(d => d.name)")
    assert names == ["ttwui"], names


def test_erase_removes_the_ds_databases_too(session):
    session.goto()
    session.first_run()
    session.page.evaluate("async () => { for (const n of ['ds-unlock', 'ds-pair']) await new Promise((ok) => { const r = indexedDB.open(n); r.onsuccess = () => { r.result.close(); ok(); }; }); }")
    assert {"ds-unlock", "ds-pair"} <= set(session.page.evaluate("async () => (await indexedDB.databases()).map(d => d.name)"))
    session.page.reload()
    session.page.wait_for_selector("#un-pass")
    session.page.click("#un-erase")
    session.page.click("#un-erase-yes")
    session.page.wait_for_selector("#fr-address", timeout=30000)
    names = session.poll("async () => (await indexedDB.databases()).map(d => d.name)", lambda n: not [x for x in n if x.startswith("ds-")])
    assert not [n for n in names if n.startswith("ds-")], names


def test_no_console_message_of_first_run_a_wrong_key_run_or_unlock_holds_a_key_or_a_passphrase(session):
    from tests.page.conftest import FAKE_KEY
    wrong_key, wrong_pass = "test-key-wrong-0000", "wrong-pass-zz9"
    session.goto()
    p = session.page
    p.fill("#fr-address", session.device_url)
    p.fill("#fr-key", wrong_key)
    p.click("#fr-test")
    session.wait_result()
    assert "did not accept the key" in p.inner_text("#fr-result")
    p.fill("#fr-key", FAKE_KEY)
    p.fill("#fr-pass", PASSPHRASE)
    p.click("#fr-save")
    p.wait_for_selector("#thread", timeout=30000)
    p.reload()
    p.wait_for_selector("#un-pass")
    p.fill("#un-pass", wrong_pass)
    p.click("#un-go")
    p.wait_for_selector("#un-error")
    p.fill("#un-pass", PASSPHRASE)
    p.click("#un-go")
    p.wait_for_selector("#thread", timeout=30000)
    for _, text in session.console:
        for secret in (FAKE_KEY, wrong_key, PASSPHRASE, wrong_pass):
            assert secret not in text, text
