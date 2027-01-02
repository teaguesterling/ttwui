"""Each unlock adds a hashchange listener (window) and a pointerdown listener (the page root). A lock must remove them, so three
lock and unlock cycles leave one of each, not four. The old ones kept the closures of the old store and page alive (platform review
of PR 15, stacked listeners)."""
from tests.page.conftest import PASSPHRASE

# Counts the listeners that are added and not removed. The page adds each one with a function that is only its own, so the
# count of live (type, function) pairs is the number of listeners.
SPY = """() => {
  window.__live = { hashchange: new Set(), pointerdown: new Set() };
  function watch(target, name) {
    const add = target.addEventListener, remove = target.removeEventListener;
    target.addEventListener = function (type, fn, opts) { if (window.__live[type] && name === (type === 'hashchange' ? 'window' : 'root')) window.__live[type].add(fn); return add.apply(this, arguments); };
    target.removeEventListener = function (type, fn, opts) { if (window.__live[type]) window.__live[type].delete(fn); return remove.apply(this, arguments); };
  }
  watch(window, 'window');
  watch(document.getElementById('app'), 'root');
}"""
LIVE = "() => [window.__live.hashchange.size, window.__live.pointerdown.size]"


def _unlock(p):
    p.wait_for_selector("#un-pass", timeout=20000)
    p.fill("#un-pass", PASSPHRASE)
    p.click("#un-go")
    p.wait_for_selector("#thread", timeout=30000)


def test_three_lock_and_unlock_cycles_leave_one_hashchange_and_one_pointerdown_listener(session):
    session.goto()
    session.page.evaluate(SPY)
    session.first_run()
    p = session.page
    assert p.evaluate(LIVE) == [1, 1], "the spy did not see the listeners of the first unlock: the test would prove nothing"
    for cycle in range(3):
        p.evaluate("() => ttwui.app.session.lockNow()")
        p.wait_for_selector("#un-pass", timeout=20000)
        assert p.evaluate(LIVE) == [0, 0], "a lock left a listener (cycle %d): %r" % (cycle, p.evaluate(LIVE))
        _unlock(p)
        assert p.evaluate(LIVE) == [1, 1], "after unlock %d: %r" % (cycle + 2, p.evaluate(LIVE))

