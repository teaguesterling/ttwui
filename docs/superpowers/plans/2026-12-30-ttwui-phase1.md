# ttwui Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build version one of ttwui, the chat path of the UI design: First run, Unlock, a streamed chat thread, Confirm a load, the Options sheet, the Devices menu, Settings and Errors. Revision 2026-12-31: the earlier goal listed a dashboard, `models`, `fits` and `ask` and two modes; those leave this plan (see "Revision 2026-12-31").

**Architecture:** A page of classic scripts (no build, no ES modules; revision of 2026-12-30, design 5 note) sends every backend request through one transport function. Tools are JSON records plus hand-written `run(params, ctx)` functions. Each copied `ttt` rule is its own file that sets one function on `ttwui.rules`. `ttwui-serve` is one Python standard-library file. State lives in a copied utote.js, joined into one classic script, with sealed collections.

**Tech Stack:** Python 3.10+ (standard library, `pytest`), Node 18 `node --test` for JS unit tests (the tests are `.test.mjs` files; they load the page scripts with `tests/js/load.mjs`), Playwright for Python for page tests, classic scripts.

**Spec:** the architecture `docs/superpowers/specs/2026-12-29-ttwui-design.md` (read all of it, and its section "Revision 2026-12-31"), and the UI design `docs/superpowers/specs/2026-12-30-ttwui-ui-design.md`. The UI design is newer and wins where they differ. This plan does not change either.

## Revision 2026-12-31 (version one is the chat path)

The UI design `docs/superpowers/specs/2026-12-30-ttwui-ui-design.md` (PR 8, `2725cf8`) is newer than the architecture. The architecture has a dated revision section at its top. This revision changes Tasks 9 to 26 of this plan. Tasks 1 to 8 were built and are not changed. Where this plan and the UI design differ, the UI design wins, except where this plan records an owner decision that is newer than the UI design (the passphrase decisions below). Where the UI design and the architecture differ, the UI design wins. The later tasks (the Status batch and the rest) are only listed, in "Later batches" at the end.

**Owner decisions applied:**

- 2026-12-30 (owner's local time): version one is the chat path. Its screens are First run, Unlock, Chat thread, Confirm a load, Options sheet, Devices menu, Settings and Errors. The Status dashboard, which takes over tttui, comes next, right after version one. Tools and Manage come later.
- 2026-12-30 (owner's local time): threads stay sealed under the passphrase, and a forgotten passphrase loses them. The Unlock screen says so and offers "Erase everything and start again"; it no longer says "the threads stay". The UI design and the layout `Unlock.html` keep their older wording ("Your threads are kept"); this plan changes it, and the spec-wins rule of the UI design (Build constraints) names this plan's task as the newer text.
- 2026-12-30 (owner's local time): the shortest passphrase is 8 characters. First run (and a passphrase change) refuses a shorter one, and the refusal message does not contain the passphrase.
- 2026-12-30: `ttwui-serve` stays as one cross-origin method. Three methods sit behind one transport module: `ttwui-serve`, a small host app (for example a PHP script) and a Tiiny app or agent (under research). No screen shows a mode name.

**What changes:** the page has no modes. The names `#mode`, `#mode-switch`, `detectMode`, the `canRun` check with its "needs server mode" text, and every "static mode" and "server mode" phrase leave Tasks 9 to 26. The transport module reads each base address and each method from configuration, and nothing else makes a URL (Task 15). The dashboard, `fits`, `ask` and the Models and Fits views leave version one (Later batches).

### How each conflict is resolved

The list is the UI design's section "Conflicts with the architecture (2026-12-29)". The UI design wins where it is newer. Items marked **lead default, owner may veto** are the lead's choice, not the owner's.

| # | Resolution | Task |
|---|---|---|
| modes | No mode in the page or the code. A configured base address and method per backend (`web/config.js`). No probe, no switch, no label. | 15, 15b, 21 |
| version-one scope | Version one is the chat path (decision of 2026-12-30). The dashboard, `fits`, Tools and Manage are later batches; the Status batch is next. | Later batches |
| sealed state | **Owner decision, 2026-12-30:** threads are sealed under the passphrase. A forgotten passphrase loses them. Unlock offers "Erase everything and start again" (after a confirm) and promises nothing about threads. | 20, 21 |
| where roles live | **Lead default, owner may veto:** the role lists stay data files (`roles.json`). A new unsealed collection `roles` holds the user's assignments of a model to a role. | 11, 20 |
| thread record | **Lead default, owner may veto:** the thread takes the UI design's shape: a thread has `name`, `device` (a backend id or `best`), `options` kept for the thread, and `records[]`; each record has `kind` (`user`, `answer`, `error`), `text`, `device`, `model`, `time`, `options`. | 19, 20 |
| unlock route | **Lead default, owner may veto:** `POST /api/v1/account/unlock_with_auth_key` is a route that may not answer a cross-origin call. Task 9b measures it against the stub with each CORS profile and records the result. Until a real device is measured, the page treats it as a route that needs a cross-origin method. | 9b |
| phone | **Lead default, owner may veto:** an https page cannot call an http device (measured, mixed content). A phone page uses a cross-origin method (`ttwui-serve` today). Task 9b records the result for each method. | 9b, 21 |
| tool records | **Lead default, owner may veto:** version one needs three records: `models`, `chat`, `unlock`. The `ttwui-serve` allowlist is built from their `calls`. | 9, 10 |
| timeout | Default 60 s, because the gateway ends a request at 60 s. The page aborts after the Timeout in Options. | 15, 19 |
| tttui | The dashboard is the first batch after version one (Status). | Later batches |
| key entry | **Lead default, owner may veto:** First run asks for the passphrase and creates the store, then tests and saves the first device. The Unlock screen is for later visits. | 20, 21 |
| store collections | **Lead default, owner may veto:** the manifest has `backends` (sealed), `threads` (sealed), `roles` and `kv` settings. The pictures of later screens (`ManageStores`) add no collection in version one. | 20 |

### Reviewer gaps checked against the full UI design

A review of PR 8 lists eight builder gaps. Each was checked against the full spec first.

| Gap | Result |
|---|---|
| 1 Stop, Run again, Copy, Rename, Delete, New thread, lock time have no "what it sends" | **Real, in part.** Stop is covered by the Controls table. The rest get a lead default in Task 25. Lock time: Task 20. |
| 2 Devices menu "Done when" has no failing case | **Real.** Lead default in Task 22. |
| 3 "See the open questions" has no such section | **Dropped.** The section "Open questions for the owner" exists, with the row "What is the rule for Best available?", and the Controls row now points to it (PR 8, commit `cb2e94b`). Ties are covered by the default in Task 22. |
| 4 Think first: no field name for the `thinking` object | **Dropped.** The spec's Controls table says the routes come from the TTt documents. TTt `docs/device-api.md` section 5b gives the fields: `thinking.supported`, `thinking.toggleable`, `thinking.enabled_by_default`. Task 17 uses `toggleable`. |
| 5 Settings: no key or default for "Ask before a model change" and the lock time | **Real.** Lead defaults in Task 20. |
| 6 Errors: nine messages, no way to force each | **Dropped.** The spec section "Errors" says "each of the nine cases can be forced in a test", and the layout `Errors.html` holds the nine. The stub (Task 2) and Task 9b supply the forcing. Task 24 maps each message to a stub behaviour. |
| 7 Unlock: no retry count or delay | **Real.** Lead default in Task 21. |
| 8 Version-one scope is not confirmed | **Dropped.** The owner decided on 2026-12-30 (see above). |

### Lead defaults written in this revision (owner may veto each)

role lists, thread record, unlock route, phone, tool records, key entry and store collections (table above); and these:

1. **Method selection (Task 15, 15b):** `web/config.js` sets `ttwui.config`. The default is the direct method. `ttwui-serve` answers `/config.js` with its own, so a page it serves uses it. The user sees no choice.
2. **Fonts (Task 21):** system fonts only in version one. Font files can come later; the rule is that none come from a third party.
3. **Gap 1 (Task 25):** Copy sends nothing. Run again sends the last user record again with the options in effect. New, rename and delete are store calls with no device call; a delete asks for a confirm.
4. **Gap 2 (Task 22):** a pinned device that is down or locked shows its own error (Task 24) and the page does not send the request to another device. Best available breaks a tie by the saved order of the devices.
5. **Gap 5 (Task 20):** settings keys `askBeforeModelChange` (`unload` or `always`, default `unload`), `lockMinutes` (default 15), `timeoutSeconds` (default 60), `maxTokens` (default 1200), `cutoff` (default `error`), `theme` (default `deepfield`), `mode` (default `auto`).
6. **Gap 7 (Task 21):** no retry limit and no added delay. The key derivation of utote is the only cost of an attempt.
7. **Chat default limit (Task 12):** the chat default is 1200 tokens, as the UI design says. The old 4096 is dropped.

## Revision 2026-12-31b (public pin, device-key header, Task 21 carries, PR 11 carries)

This section changes Tasks 15, 15b, 20 and 21 and adds small carries from the review of PR 11. Where it differs from the earlier text of those tasks or from "Revision 2026-12-31", **this section wins**. The earlier text is not edited. Each item names its source: "owner decision", "security review" or "lead default, the owner may veto".

**Decisions this section builds to:**

- **The device key stays in the page** (owner decision). It is sealed in the browser store, and `ttwui-serve` stays a CORS relay. A second launch form, where the server holds the key, is later work by the lead's ordering; the owner may change the order. This plan builds none of it. No file in `web/`, no test and no README names a "mode" for either form. The one word the plan may use is the setting `deviceAuth: "page"`.
- **Device addresses stay sealed** in version one (owner decision).
- **Passphrase:** the minimum is 8 characters, plus a block list of common passwords (owner decision; the security review accepted the minimum as a Low).

**1. Task 20 re-pinned to the public utote release.**

- *Pin* (design rule for a public repository): the public repository `teaguesterling/utote` at commit `05d3a96ebfb6f9dbde26c5011a5091313fd1929d` (utote.js 0.15.1). Files `clients/utote.js/adapter.js`, `unlock.js`, `local-provider.js`, and the top-level `LICENSE`. This replaces the pin of Task 20. Only this public repository is named in any file, test, commit or PR text. The pin test compares the hashes of the copied files; it reads no checkout outside this repository.
- *Key derivation* (security review): `PINNED.md` quotes, with line numbers at that commit, what `unlock.js` derives from the passphrase. The expected result is PBKDF2-SHA256 at 650000 iterations, XOR with HKDF of the Secret Key. If the file differs, the builder stops and reports.
- *Wrapper* (lead default, the owner may veto): each copied file runs in its own function scope. The exports go on one shared object, and an `import` reads from that object. The copies stay unedited. This replaces the single shared scope of Task 20, so two files may declare one name. The other refusals of the wrapper stay.
- *Manifest* (lead default, the owner may veto): the manifest adds the sealed collection `keyring`, which `unlock.js` needs. It adds no other collection. This changes collections rule.
- *Origins document* (lead default, the owner may veto; this changes the collections rule a second time): the manifest adds one more sealed collection, `meta`. Its one document, `meta/origins`, holds only `scheme://address` values of the saved devices and never a key. Its key is outside the `backends/` prefix, so no device id can collide with it. On put the origin is written first, then the backend; on remove the backend is deleted first, then the origin, so a crash leaves an extra origin and never a missing one. The page reads only this document to tighten the policy, before any `backends/<id>` document is opened (Task 21, CSP rule 1). If it is missing while backends exist, the page tightens to nothing, shows an error and never rebuilds it from the keys.
- *Secret Key* (lead default, the owner may veto; security review clean with four conditions): `setUp` makes the account id and the Secret Key with `crypto.getRandomValues` only. Both stay unsealed in `kv`. The person types only the passphrase. Version one has no emergency kit. Conditions, one test each:
  1. The Secret Key and the account id never leave the browser and are in no sealed collection. The test reads every outgoing request body and header in a full flow.
  2. The page text is honest. It makes no two-factor claim. It says a lost passphrase loses the threads. It says that someone who holds a copy of the browser storage can try to guess the passphrase.
  3. The minimum length counts the typed passphrase after NFKC and trim.
  4. Random values come only from `crypto.getRandomValues`. No `Math.random` in `web/`.
- *Block list* (owner decision, security review): a fixed public list of the 1000 most common passwords. Its source and licence are in a NOTICE file. It is downloaded once, at build time only. The page compares after NFKC, trim and casefold, the same text as the length check. A refusal never echoes the typed text in the DOM, an attribute, a log line or a URL. The page text calls the list a screen, not a guarantee.
- *Carries from PR 4* (lead default): the spy asserts the identity of `ttwui.data.manifest`; one strong fetch test; utote lines are cited "at 05d3a96".
- *Device address in Settings* (lead default, the owner may veto; replaces "change updates its address" in Task 22): a saved device keeps its address. Change may set a new key or name; a new address needs Remove, then Add. Reason: the policy can only tighten, so a new origin needs the open add-device load, and a device key must never be sent to another saved device's origin. `store.change` and the Settings form both refuse another address.
- *Checkpoint* (design rule for a public repository): the copies, the wrapper output and `PINNED.md` are committed locally. Nothing is pushed until the security review has screened the copied files and the 0.14 to 0.15.1 changes of `unlock.js` and `adapter.js`.

**2. The device-key header (amends Tasks 15 and 15b; owner decision and security review).**

- Through `ttwui-serve`, the page sends the device key in `X-Ttwui-Device-Auth: Bearer <key>`, whether or not a page password is set. Reason: with a page password, `Authorization` holds the password, so the key cannot use it.
- On `/proxy/`, `ttwui-serve` deletes any client `Authorization`, sets `Authorization` from `X-Ttwui-Device-Auth`, and forwards no `X-Ttwui-Device-Auth`. A call with a client `Authorization` and no `X-Ttwui-Device-Auth` reaches the device with no `Authorization`.
- A direct call from the page to a device keeps `Authorization`.
- The header value is in no log line, error or response. The allowlist and the redirect-hop check do not change.

**3. Task 21 carries (security conditions).**

- The First run fields take the key that item 2 sends. The text of item 1, condition 2, stands next to `#fr-pass`.
- The order-spy test and the `securitypolicyviolation` tests of Task 21 are required, not optional.
- The typed passphrase stays in memory only while the open window lasts. The field and the variable are cleared after `setUp` or `unlock`. If a test cannot prove this, `PINNED.md` or the README records it as a known limit.

**4. Carries from the review of PR 11 (lead decisions).**

- `readSse` (N2) flushes a lone CR at the end of the stream.
- `readSse` (N4, review Low B): a CR at a chunk end, then a chunk of only `\n`, does not swallow the next blank line. `skipLf` is cleared after it skips one LF.
- `readSse` (review Low A): one test for the no-newline branch and one for the completed-line branch of the 4 MB limit. Each test is shown to fail with its defect planted.
- `streamChat` (F5): a `data:` line that is empty or not JSON is skipped, as the source does, and does not end the stream.
- `chat.run` (N3): if the view stops reading early (`return()`), the user record is still saved.
- Not in this section: F2 (a control-character rule for answer text) goes to the chat-view task; F6 needs a real device.

## Revision 2026-12-31c (build 7: carries, Tasks 24 and 25)

Each item is a lead default or a measured fact. The owner may veto the defaults.

- **Device id holds the scheme** (CISO F8). `backendId(scheme, address)` gives `http-192-0-2-7-8080`, so `http://h:p` and `https://h:p` are two devices with two keys. No data saved before this id exists, so none is migrated.
- **Answer-text rule** (PR 11 review F2, option a). `ttwui.rules.answerText` keeps `\n` and `\t` and removes the other C0 and C1 controls, DEL, U+202A to U+202E and U+2066 to U+2069. `streamChat` applies it to `piece.text`, `done.text` and `done.thinking`. `printable` stays for names and error texts.
- **Message variants** (Task 24). Some of the ten messages have more than one cause. The number and the next step stay; the text changes (for example 7: dropped, timed out, no answer). Messages 6 and 9 name no device, because the layout texts name none.
- **`tools/unlock.js`** did not exist: the `unlock` record named it, and no task wrote it. It sends the key of one device to the unlock route of that device. The key reaches it only through `ctx.keyOf`, which the unlock button adds (`ui/errors.js`, `unlockDevice`). `session.ctxFor` has no key accessor.
- **`session.ctxFor`** now also returns `settings`, `roles` and `environ` (the key of each saved device under its name). Before, the scrub rule of Task 14 saw no key in the page.
- **`ensureLoaded`** gives `ctx.confirm` a second argument, `{model, device, unload}`, for the Confirm a load sheet. A start that the device answers with an error status is `load-failed` (message 8).
- **Best available with no usable device.** The rule gives `device: null`. The chat view then sends to a locked device first, or else the first saved one, so the person sees that device's own message (10 has the unlock button) and not a blank view.
- **Fix round of PR 14 (2026-12-31).** Each unlock test now tells one device's key from another's (`device_key(id)`). Every request has `redirect: 'error'`. `environ` names stay unique (`MY_DEV_KEY`, `MY_DEV_2_KEY`). A failure text is cleaned and scrubbed before it is stored. A model id loses control and bidi characters where the listing is built. Run again, Continue and the retry after Unlock go to the device of the message. `unlockDevice(session, ctx)` and `handlers(session, ctx, ...)` no longer take an id beside the context.
- **Follow-up, not done (CISO F3).** After a lock, text of not-recorded exchanges and keys stay in page memory until a reload.
- **Open for the owner (review F-4).** `answerText` keeps U+200E, U+200F, U+061C, U+2028, U+2029, U+FEFF and U+200B. The PR 11 ruling names only U+202A to U+202E and U+2066 to U+2069, so the rule is unchanged.
- **Tests the plan lists that cannot run as written:** (1) mixed content with the stub: browsers treat loopback as secure, so an https page may call an http stub; the classifier is tested in Node with a non-loopback address. (2) "the second send waits": the composer is the Stop button while a request runs, so a second send cannot start; the queue is tested in Node (`one-at-a-time`).

---

## Global Constraints

- Public repo (design 12): no host name, address, device serial, personal name or session link anywhere. The example device is `kitchen`. Test servers bind `127.0.0.1` on a free port.
- No real key anywhere (design 3). Tests use the fixed fake key `test-key-kitchen-0000` and the fake page password `test-password-1`.
- License MIT (design 12). The copied utote.js files keep Apache-2.0 (design 9).
- No build step to run the page (design 3, 12). Dev tools (pytest, Playwright) are fine.
- No mode names (revision 2026-12-31): no `static mode`, `server mode`, `detectMode`, `canRun` or mode switch in `web/`, in the page tests or in the README. A page has a configured base address and method per backend (Task 15), not a mode. Task 26 tests this.
- No ES modules in the page (design 5 note, 2026-12-30): in `web/`, no `import`, no `export`, no `import()`, no `type="module"`, no `.mjs`. The one exception is `web/state/src/`, the unedited utote copies, which `web/state/utote.classic.js` replaces at load. Chromium does not load module scripts from a `file://` page (PR 1 measurement).
- Every page script follows the layout below ("Classic-script layout"). Test files (`tests/js/*.test.mjs`) may use `import`; they are not page files.
- Python 3.10 or later, standard library only for `bin/ttwui-serve` (design 6.2).
- `ttwui-serve` listens on `127.0.0.1` by default; keeps no key after a request (design 6.2, 3).
- Version one tools are `models`, `chat` and `unlock` (the chat path; tool records). `fits`, `ask`, the dashboard, `image`, attachments, `load`/`unload` tools and woollama are not in version one. Until TTt PR 65 merges, no tool takes a file attachment (design 7, rule 7).
- woollama, when it comes (phase 3): no `x-woollama-caller` header and no woollama token in any page. Nothing in this plan builds it.
- Never run, and no step runs, `TTt/bin/resolve-device-ip.py` or `TTt/launcher/run-pcsvr.sh`.
- No step calls a real device. Task 1 is the only task that can, and only its named key holder runs it that way.
- Browsers and temp files stay off the root disk. Before any command in this plan, run in the shell:
  `export TMPDIR=$SCRATCH PLAYWRIGHT_BROWSERS_PATH=$SCRATCH/browsers`
  where `$SCRATCH` is the scratch folder the session names (create both folders if missing). Do not write under `/tmp`, `~/.cache` or `~/.local`.
- Commit step in every task: from `~/Projects/ttwui`, run `jetsam save -m '<message>' --execute <the files of the task>`. The message ends with the attribution trailer the session requires. No push.
- Copied `ttt` rules cite TTt at commit `8bb899e` (`bin/tiinylib.py`, `bin/ttt`, `bin/tiiny-routes.py`). Each rule test name ends with `— source: <ttt function>`.

## File Structure

```
bin/ttwui-serve                 one Python file: server (6.2)
measure/reach.py                Task 1 measurement script
tests/stub_device.py            stub device (11)
tests/py/                       pytest: stub, serve, rule data
tests/js/                       node --test: rules, tools, transport, state
tests/page/                     Playwright for Python: page tests
web/index.html                  loads every script in the fixed order below
web/config.js                   transport configuration: method and base (Task 15; ttwui-serve answers its own, Task 15b)
web/ttwui.css                   copy of docs/design/layouts/ttwui.css (Task 21)
web/app.js                      boot (last script)
web/data.js                     generated: records, roles, scrub names, manifest (Task 9a)
web/datastore.json              utote manifest (9)
web/backends/{address,sse,device,transport}.js
web/rules/{resolve-model,think-fast,answer-cut,load-before-use,one-at-a-time,scrub,best-available}.js
web/rules/data/{roles,scrub-names}.json
web/tools/{schema,runner,ensure-loaded,stream-chat,models,chat}.js
web/tools/records/{models,chat,unlock}.json
web/state/src/{adapter,unlock,local-provider}.js   unedited copies (ES modules, not loaded by the page)
web/state/utote.classic.js      generated from src/ by tools/wrap_utote.py (Task 20)
web/state/LICENSE-utote, NOTICE-utote.md, PINNED.md, store.js
web/ui/{shell,theme,first-run,unlock,devices-menu,settings,options-sheet,errors,confirm-load,thread-list,chat-view}.js
tools/pack_data.py              writes web/data.js from the JSON data files (Task 9a)
tools/wrap_utote.py             writes web/state/utote.classic.js (Task 20)
measure/routes.py               route classes against the stub (Task 9b)
docs/superpowers/measurements/  recorded measurements (Task 9b)
tests/js/load.mjs               test helper: loads page scripts into a node process
```

## Classic-script layout

Revision of 2026-12-30. Every task below follows this section.

- **One shape for every page file** (`web/**/*.js` except `web/state/src/`, `web/state/utote.classic.js`, `web/data.js`). These are exempt: the generated files and `config.js` are not in this shape (`data.js` starts with a `//` comment), and the first-line test of Task 9 skips them. Anywhere else this plan says "classic script" for them, that is all it means:
  ```js
  (function () {
    'use strict';
    var ns = (globalThis.ttwui = globalThis.ttwui || {});
    var g = (ns.rules = ns.rules || {});   // group = the folder: rules, backends, tools, state, ui
    g.resolveModel = function resolveModel(name, installed, opts) { /* ... */ };
  })();
  ```
  Name = file name in camelCase (`resolve-model.js` → `ttwui.rules.resolveModel`; `load-before-use.js` → `loadBeforeUse`). A file with several functions sets an object: `ttwui.backends.transport = {makeTransport}`, `ttwui.backends.sse = {readSse}`, `ttwui.backends.address = {checkAddress, checkKey}`, `ttwui.backends.device = {deviceJson}`, `ttwui.tools.schema = {validateRecord, effectOf}`, `ttwui.tools.runner = {normalizeParams, runTool}`, `ttwui.tools.ensureLoaded = {ensureLoaded}`, tools `ttwui.tools.models = {run}`, `ttwui.tools.streamChat = {streamChat}`, `ttwui.tools.chat = {run, stop}`, views `ttwui.ui.<name> = {render}`. The task interfaces below keep their function names and signatures; "module" means this file, and "export" means this assignment.
- **No work at load time.** A file only assigns. It reads another file's name (`ttwui.rules.resolveModel`) inside a function, at call time. So the load order is a list, not a graph, and a file that loads out of order fails only when called. `app.js` is the one file that starts work, and only on `DOMContentLoaded` (`if (typeof document !== 'undefined')`).
- **Load order** in `index.html`, plain `<script src>` tags, no `defer`, no `type`: `config.js`, `data.js`, `state/utote.classic.js`, `backends/address.js`, `backends/sse.js`, `backends/device.js`, `backends/transport.js`, `rules/*.js` (alphabetical), `tools/schema.js`, `tools/runner.js`, `tools/ensure-loaded.js`, `tools/stream-chat.js`, `tools/models.js`, `tools/chat.js`, `state/store.js`, `ui/shell.js`, the views, `app.js`. Task 21 tests that the page lists every `web/**/*.js` file and that each loads when only the earlier ones are present.
- **Data files.** The JSON files stay the source (Python reads the records; tests read the rest). The page cannot `fetch` JSON from a `file://` page, so `tools/pack_data.py` writes `web/data.js`: a classic script that sets `ttwui.data = {records, roles, scrubNames, manifest}`. `web/data.js` is committed; a test fails when it differs from the packer's output. Tasks 9, 11, 14 and 20 re-run the packer and commit `web/data.js`. The runner and the rules read `ttwui.data` at call time.
- **Tool lookup.** A record's `run.module` stays a path (`tools/chat.js`). The runner finds the tool at `ttwui.tools[<camelCase of the file name>]` and calls its `run.function` (design 6.4).
- **Tests load scripts with `tests/js/load.mjs`** (Task 9): `loadScripts(paths: string[]) -> ttwui`. It sets `globalThis.ttwui = {}`, then runs each file with `vm.runInThisContext` in the order given, and returns `globalThis.ttwui`. Each `node --test` file runs in its own process, so one reset per file is enough. `pageScripts() -> string[]` reads the `<script src>` list of `web/index.html`.

## Review Focus

Spec-implied cases that no spec line tests. Each has a test in the task named after it.

1. A model id holds `/` (`Qwen/Qwen3-8B`). It travels as `%2F` through transport, allowlist and the stub. Tasks 10, 15, 17.
2. The device answers 401 (wrong or pasted-with-spaces key). The page says "key rejected" for that backend, never a blank view; a key with spaces or a newline is trimmed, one with a control character is refused (source: `check_key`). Tasks 15, 21, 24.
3. A stream ends with no `finish_reason` and no `[DONE]`, or the device reports an error event. The page shows an error, not a partial answer as complete (source: `Device.stream`). Task 18.
4. One device is down (502, timeout, refused) while another answers. The Devices menu shows a per-device state and a request to a pinned device does not go to the other. Task 22. (The dashboard version of this case moves with the Status batch.)
5. The model answers with only `reasoning_content` and no `content` (source: `Device.ask`). The page says so and offers more tokens or an Instruct model. Task 18.

---

> Tasks 1 and 2 were executed as written in PR 1 (`reach-stub`). Their text is kept as run, so it still says "module script". The layout section above governs every later task.

### Task 1: Browser reach measurement script — RUN BY THE LEAD'S CHOSEN KEY HOLDER ONLY

This task writes the script and runs it against the stub only (the stub is built in Task 2, so the run step sits at the end of Task 2). The executor never has a real device address or key. The person the lead chooses runs it later against a real device.

**Files:**
- Create: `measure/reach.py`, `measure/README.md`
- Test: `tests/py/test_reach_script.py`

**Interfaces:**
- Produces: `measure.reach.build_page() -> str` (HTML, holds no address or key); `measure.reach.summarize(result: dict) -> dict` (the printed record); `measure.reach.main(argv, environ) -> int`.
- Env at run time: `TTWUI_REACH_DEVICE` (host or host:port, plain http), `TTWUI_REACH_KEY`. Missing either: exit 2, message names the variables, not their values.
- Output: one JSON line per case on stdout: `{"browser","page","secure_context","crypto_subtle","module_script_loads","chat_status","sse_first_event"}`. `page` is `file` or `http-localhost`. The address and key never appear in output, in files or in the page source. The script passes them to the page with `page.evaluate(fn, args)` only.

- [ ] **Step 1: Write the failing tests** in `tests/py/test_reach_script.py`:
  - `test_page_holds_no_key_or_address`: `build_page()` contains none of `test-key-kitchen-0000`, `127.0.0.1`.
  - `test_summary_omits_key_and_address`: `summarize({... "key":"test-key-kitchen-0000","device":"127.0.0.1:1"})` as JSON holds neither string.
  - `test_main_needs_both_variables`: `main([], {})` returns 2; stderr names `TTWUI_REACH_DEVICE` and `TTWUI_REACH_KEY`; with only one set it still returns 2.
  - `test_script_writes_no_file_but_its_page`: source of `reach.py` has no `open(` in write mode; the page file goes under `tempfile.mkdtemp()` (assert by reading the source with `ast`).
- [ ] **Step 2: Run** `python3 -m pytest tests/py/test_reach_script.py -v`. Expected: FAIL (import error).
- [ ] **Step 3: Implement `measure/reach.py`.** Playwright for Python, `chromium` and `firefox`. For each browser, two pages: a `file://` page written to a temp folder together with `probe.js` (a module script that sets `window.__module_ok = true`), and the same page served by `http.server` on `http://localhost:<free port>`. In each page: record `isSecureContext`, `!!crypto.subtle`, `window.__module_ok`; then `fetch('http://<device>/v1/chat/completions')` POST with `Authorization: Bearer <key>`, body `{"model":"<first id from GET /v1/models>","messages":[{"role":"user","content":"Say hi."}],"max_tokens":8,"stream":true}`; read the body stream with `getReader()` to the first `data:` line; report status and whether a first event arrived. Close the browser contexts; no persistent profile (use `browser.new_context()`).
- [ ] **Step 4: Run** the same pytest command. Expected: 4 passed.
- [ ] **Step 5: Write `measure/README.md`** (under 150 words): the two variables, the output line, the sentence "Run only by the person the lead names; the executor of this plan runs it against the stub only", and that `module_script_loads` false in either browser on the `file` page stops phase 1 (design 3, goal 1; design 4 says the design comes back).
- [ ] **Step 6: Commit** `measure/ tests/py/test_reach_script.py`.

---

### Task 2: Stub device

**Files:**
- Create: `tests/stub_device.py`
- Test: `tests/py/test_stub_device.py`, `tests/py/conftest.py`

**Interfaces:**
- Produces: `class StubDevice` with `start() -> str` (returns `127.0.0.1:<port>`), `stop()`, `requests: list[dict]` (each `{method, path, had_auth: bool, body_len: int}`; never the key), `last_auth: str|None` (test aid, in memory only), `release_slow()`; constants `KEY = "test-key-kitchen-0000"`, `MODELS`. A `stub` pytest fixture in `conftest.py` yields a started instance and stops it.
- Routes. Model routes need `Authorization: Bearer <KEY>`; without it: 401 `{"error":"missing_token"}`. They send CORS headers (`Access-Control-Allow-Origin` echoing `Origin`, `Allow-Credentials: true`); the preflight (OPTIONS) answers 200 with `Allow-Headers: authorization,content-type` and every method. System routes send no CORS header and answer OPTIONS 404.
  - Model: `GET /v1/models`; `GET /api/v1/models/` (slash required; no slash gives 307 to the slash form); `GET /api/v1/models/running`; `GET /api/v1/models/{id}/unload_candidate` (id percent-encoded); `POST /api/v1/models/{id}/start`; `POST /v1/chat/completions` (plain and `stream:true`).
  - System: `GET /api/v1/sys/device_info`, `GET /api/v1/sys/storage`, `GET /api/v1/statistics/week_usage`, with no key needed for `device_info` (as measured).
  - Test aids, not device routes: `GET /__test/redirect?to=<url>` (302), `GET /__test/slow` (blocks until `release_slow()`).
- Shapes come from `ttt`: `/models/running` is `{"running":[ids],"instances":{"running":[{"model_id","npu_usage","status"}]}}`; `unload_candidate` is `{"unload_required","npu_required","npu_available","candidate":{"model_id"},"target_model":{"npu_usage"}}`; chat is `{"choices":[{"message":{"content"},"finish_reason"}]}`. For `sys/storage`, `statistics/week_usage` and `sys/device_info`, read `woollama` `woollama-server/src/tiiny.rs` at commit `ea49daad` (`disk_and_usage`, `devices_api`) with `git -C ~/Projects/woollama show ea49daad:woollama-server/src/tiiny.rs` and record the shapes it parses.
- Model behaviours keyed by id: `Qwen/Qwen3.6-35B-A3B-Turbo` (installed, running), `google/gemma-4-26B-A4B-it` (installed), `big/model-x` (installed, unload_required true, candidate gemma), `cut/model` (finish_reason `length`), `empty/model` (only `reasoning_content`), `trunc/model` (stream ends with no finish and no `[DONE]`), `err/model` (stream sends `event: error`).

- [ ] **Step 1: Write failing tests** in `test_stub_device.py`, each with real HTTP via `urllib`:
  - `test_model_route_needs_key_and_has_cors`: no key gives 401 and the CORS header; with key 200.
  - `test_preflight_allows_authorization`.
  - `test_system_route_has_no_cors_and_options_404`.
  - `test_models_without_slash_redirects`.
  - `test_stream_shape`: `stream:true` returns `text/event-stream`, `data:` lines, last `data: [DONE]`.
  - `test_cut_empty_trunc_models`: the three behaviours above.
  - `test_requests_log_never_holds_the_key`: after calls, `str(stub.requests)` lacks the key; `had_auth` is true.
  - `test_slow_blocks_until_release`.
- [ ] **Step 2: Run** `python3 -m pytest tests/py/test_stub_device.py -v`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement `StubDevice`** on `http.server.ThreadingHTTPServer`, as specified in Interfaces.
- [ ] **Step 4: Run** the same command. Expected: all pass.
- [ ] **Step 5: Run Task 1's script against the stub.** In one shell: start the stub with `python3 -c "from tests.stub_device import StubDevice; import time; s=StubDevice(); print(s.start(), flush=True); time.sleep(300)"`; in another: `TTWUI_REACH_DEVICE=<printed address> TTWUI_REACH_KEY=test-key-kitchen-0000 python3 measure/reach.py`. Expected: 4 JSON lines (2 browsers × 2 pages); `chat_status` 200 and `sse_first_event` true on all. If `module_script_loads` is false for a `file` page, do not go on: write the finding in the commit message and report it to the lead (the page is plain ES modules, so this decides the design).
- [ ] **Step 6: Commit** `tests/stub_device.py tests/py/conftest.py tests/py/test_stub_device.py`.

---

### Task 2b: Classic-script oracle in the reach script — START ONLY AFTER PR 1 (Tasks 1 and 2) IS MERGED

PR 1 is `reach-stub`. This task changes `measure/reach.py`, which exists on `main` only after that merge. Branch from `main` at that point.

**Files:**
- Modify: `measure/reach.py`, `measure/README.md`, `tests/py/test_reach_script.py`

**Interfaces:**
- The probe page also loads `probe-classic.js` with a plain `<script src>` (no `type`). It sets `window.__classic_ok = true`, and builds a small namespace the way the layout section does: `(function(){var ns=(globalThis.ttwui=globalThis.ttwui||{});ns.probe={ok:true};})();`. The result line gains `classic_script_loads` (true when `window.__classic_ok === true` and `window.ttwui.probe.ok === true`), after `module_script_loads`. `module_script_loads` stays, as the record of the Chromium finding.
- `FIELDS` and the README list get the new field. The address and key rules do not change.

- [ ] **Step 1: Write the failing tests**: extend `test_summary_omits_key_and_address` so the key set holds `classic_script_loads`; add `test_page_loads_a_classic_script_with_no_type` (`build_page()` holds a `<script src="probe-classic.js">` without `type`); `test_page_still_holds_no_key_or_address`.
- [ ] **Step 2: Run** `python3 -m pytest tests/py/test_reach_script.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement** the probe file, the page tag and the new field.
- [ ] **Step 4: Run** the same command. Expected: all pass. Then run the script against the stub as in Task 2 step 5. Expected: 4 JSON lines; `classic_script_loads` true on all four, including `chromium` on `file`. If it is false on Chromium `file`, stop and report: the layout does not load there, and phase 1 does not go on.
- [ ] **Step 5: Update `measure/README.md`** (still under 150 words) and **commit** `measure/ tests/py/test_reach_script.py`.

---

### Task 3: `ttwui-serve` skeleton

**Files:**
- Create: `bin/ttwui-serve`, `web/index.html` (placeholder: `<title>ttwui</title>`)
- Test: `tests/py/test_serve_basic.py`; modify `tests/py/conftest.py` (add `serve_module()` that loads `bin/ttwui-serve` with `importlib.machinery.SourceFileLoader`, and a `serve` fixture)

**Interfaces:**
- Produces: `make_server(web_dir: str, host: str = "127.0.0.1", port: int = 0, **options) -> ThreadingHTTPServer`; `main(argv: list[str]) -> int`; module constant `PROXY_PREFIX = "/proxy/"`.
- Behaviour: `GET /` and any file under `web_dir` is served (no path escape). `GET /proxy/` answers 200 `{"ttwui_serve": "ok"}` (a health answer; the page no longer probes, revision 2026-12-31). `<METHOD> /proxy/<backend-id>/<path>` forwards to the host in `X-Ttwui-Target`, with `Authorization` and `Content-Type` unchanged, and streams the upstream body back chunk by chunk (SSE works). `backend-id` is a label only (`[A-Za-z0-9_-]{1,64}`, else 400).

- [ ] **Step 1: Write failing tests**:
  - `test_serves_index_file`; `test_static_path_cannot_escape` (`/../bin/ttwui-serve` gives 404).
  - `test_proxy_probe_answers`.
  - `test_forwards_get_with_authorization_unchanged`: GET `/proxy/kitchen/v1/models` with the header `X-Ttwui-Target: http://<stub>` and the fake key; response 200; `stub.last_auth == "Bearer test-key-kitchen-0000"`.
  - `test_forwards_post_and_streams`: POST chat with `stream:true`; the response `Content-Type` is `text/event-stream`; the client sees the first `data:` line before the stub finishes (use a stub event pause or read the first line then assert more follow).
  - `test_bad_backend_id_is_400`.
- [ ] **Step 2: Run** `python3 -m pytest tests/py/test_serve_basic.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement** with `http.server` and `http.client` (no urllib auto-redirects; Task 5 builds on this). Copy `Content-Type`, `Authorization`, and `Accept` to upstream; copy status, `Content-Type` and body back. Chunked streaming back with `Transfer-Encoding: chunked` or `Connection: close`; choose `Connection: close`.
- [ ] **Step 4: Run** the same command. Expected: all pass.
- [ ] **Step 5: Commit** `bin/ttwui-serve web/index.html tests/py/conftest.py tests/py/test_serve_basic.py`.

---

### Task 4: Rule — `X-Ttwui-Target` grammar

**Files:**
- Modify: `bin/ttwui-serve`
- Test: `tests/py/test_serve_target.py`

**Interfaces:**
- Produces: `parse_target(value: str | None) -> tuple[str, str, int]` returning `(scheme, host, port)`; raises `BadTarget(reason)`. Grammar (design 6.2): `scheme "://" host [":" port]`; scheme exactly `http` or `https` (lowercase); host is a DNS name `[A-Za-z0-9_.-]+`, an IPv4 address, or `[IPv6 or IPv6%zone]` (as `ttt check_address`); port 1–65535, default 80 or 443. Nothing else. The proxy answers a rejected target with 400 `{"error":"bad_target","reason":...}`, before any upstream connection.

- [ ] **Step 1: Write failing tests**, one per accepted form and one per rejected form (a table with `pytest.mark.parametrize`, each a named case so one failing case names itself):
  - Accepted: `http://kitchen`, `https://kitchen:8443`, `http://127.0.0.1:8080`, `http://[::1]:80`, `http://[fe80::1%eth0]:80`.
  - Rejected: header missing (`None`), empty string, `kitchen` (no scheme), `//kitchen`, `ftp://kitchen`, `HTTP://kitchen`, `http://` (no host), `http://user@kitchen`, `http://user:pw@kitchen`, `http://kitchen/`, `http://kitchen/v1`, `http://kitchen?x=1`, `http://kitchen#x`, `http://kitchen:0`, `http://kitchen:65536`, `http://kitchen:80a`, `http://kitchen:`, `http://kitchen, http://other`, `http://kit chen`, `http://kitchen\r\nX-Evil: 1`, `http://kitchen\\@evil`, `http://[::1`, `http://[zzz]`, a value over 255 characters.
  - `test_proxy_rejects_before_connecting`: with a bad target, the stub's `requests` stays empty and the answer is 400.
- [ ] **Step 2: Run** `python3 -m pytest tests/py/test_serve_target.py -v`. Expected: FAIL (`parse_target` missing).
- [ ] **Step 3: Implement `parse_target`** with one anchored regex and `ipaddress` for IPv6, as in `ttt check_address` (`bin/tiinylib.py`). Wire it first in the proxy handler.
- [ ] **Step 4: Run** the same command. Expected: all pass.
- [ ] **Step 5: Commit** `bin/ttwui-serve tests/py/test_serve_target.py`.

---

### Task 5: Rule — no redirect with a key to another host

**Files:**
- Modify: `bin/ttwui-serve`
- Test: `tests/py/test_serve_redirect.py`

**Interfaces:**
- Behaviour: when the upstream answers 301/302/303/307/308 to a request that carried `Authorization`, `ttwui-serve` follows `Location` only if its scheme, host and port equal the target's, for at most 3 hops, and re-sends `Authorization` only on those hops. A redirect to any other scheme, host or port is not followed: the proxy answers 502 `{"error":"redirect_refused"}`. A request with no `Authorization` follows nothing and passes the 3xx through unchanged.

- [ ] **Step 1: Write failing tests**:
  - `test_same_host_redirect_is_followed`: GET `/proxy/kitchen/api/v1/models` (no slash; the stub answers 307 to the slash form) returns 200 with the list.
  - `test_other_host_redirect_with_key_is_refused`: `/proxy/kitchen/__test/redirect?to=http://127.0.0.1:1/x` with key gives 502 `redirect_refused`; a second stub instance (the other host) shows zero requests.
  - `test_other_port_counts_as_other_host`.
  - `test_other_scheme_is_refused` (`to=https://<same host:port>`).
  - `test_more_than_three_hops_is_refused`.
  - `test_redirect_without_key_is_passed_through`.
- [ ] **Step 2: Run** `python3 -m pytest tests/py/test_serve_redirect.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement** the hop loop in the forward function. Source of the rule: woollama's Tiiny page rule named in design 6.2; no code is copied.
- [ ] **Step 4: Run** the same command. Expected: all pass.
- [ ] **Step 5: Commit** `bin/ttwui-serve tests/py/test_serve_redirect.py`.

---

### Task 6: Rule — depth-1 queue per device

**Files:**
- Modify: `bin/ttwui-serve`
- Test: `tests/py/test_serve_queue.py`

**Interfaces:**
- Decision (my reading of "queue of depth 1", design 6.2; flagged in the report): per device (key `(scheme, host, port)`), one request runs and at most one waits. A third concurrent request is refused at once with 429 `{"error":"busy"}` and header `Retry-After: 1`. The waiting request runs when the first ends, even when the first fails or its client disconnects. Different devices do not block each other. Only requests to model-inference routes are queued: `POST /v1/chat/completions` (matches `ttt Device.infer`/`chat` using `lock()`); reads (`GET`) are not.
- Produces: `class DeviceQueue` with `enter(key) -> Ticket | None` and `Ticket.release()`.

- [ ] **Step 1: Write failing tests**:
  - `test_second_chat_waits_for_first`: the stub's `/v1/chat/completions` blocks (a `slow` model id that waits for `release_slow()`); request A starts, request B starts; the stub shows B arrives only after A is released.
  - `test_third_chat_gets_429`.
  - `test_reads_are_not_queued` (GET models answers while A is in flight).
  - `test_two_devices_do_not_block_each_other` (two stub instances).
  - `test_slot_is_released_after_upstream_error` (upstream closes mid-body; the next request runs).
  - `test_slot_is_released_when_client_disconnects`.
  - Unit: `DeviceQueue` `enter` returns `None` when running and waiting are both taken.
- [ ] **Step 2: Add** a `slow/model` behaviour to the stub (chat blocks until `release_slow()`); extend `test_stub_device.py` with one test for it, run it, see it fail, then implement it (stub change first, tests of the stub only).
- [ ] **Step 3: Run** `python3 -m pytest tests/py/test_serve_queue.py -v`. Expected: FAIL.
- [ ] **Step 4: Implement** `DeviceQueue` with a lock and two counters per key; wrap the chat forward in `try/finally release`.
- [ ] **Step 5: Run** the same command. Expected: all pass.
- [ ] **Step 6: Commit** `bin/ttwui-serve tests/stub_device.py tests/py/test_stub_device.py tests/py/test_serve_queue.py`.

---

### Task 7: Rule — no key or body in the log; nothing kept after the request

**Files:**
- Modify: `bin/ttwui-serve`
- Test: `tests/py/test_serve_log.py`

**Interfaces:**
- Behaviour: the log line holds `method`, backend id, path without query values, status and byte count. It never holds `Authorization`, any header value, or any request or response body. The server and handler objects hold no key after the response ends.

- [ ] **Step 1: Write failing tests**:
  - `test_log_has_no_authorization_or_body`: send a POST with the fake key and body `{"messages":[{"content":"MARKER-BODY-7"}]}`; capture everything the server logs (pass `log=io.StringIO()` through `make_server(..., log_stream=...)` and also capture stderr with `capfd`); assert neither the key nor `MARKER-BODY-7` appears, and `Authorization` as a word does not appear.
  - `test_log_has_no_key_on_errors` (bad target, refused redirect, 429, upstream down).
  - `test_nothing_keeps_the_key`: after the response, walk `vars(server)` and the `DeviceQueue` state recursively for the key string; absent.
  - `test_query_values_are_not_logged` (`?start_date=2026-01-01` logs `?start_date=`).
- [ ] **Step 2: Run** `python3 -m pytest tests/py/test_serve_log.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement** by overriding `log_message` with the fields above only; no `repr` of a request object anywhere.
- [ ] **Step 4: Run** the same command. Expected: all pass. Then run the whole suite: `python3 -m pytest tests/py -q`. Expected: all pass.
- [ ] **Step 5: Commit** `bin/ttwui-serve tests/py/test_serve_log.py`.

---

### Task 8: Listen address, https and page password

**Files:**
- Modify: `bin/ttwui-serve`
- Test: `tests/py/test_serve_listen.py`

**Interfaces:**
- CLI: `ttwui-serve [--host ADDR] [--port N] [--web DIR] [--cert FILE --key-file FILE] [--password-file FILE]`. Default `--host 127.0.0.1`, `--port 8080`.
- Rule (design 6.2): a host that is not loopback needs `--cert`, `--key-file` and `--password-file`; otherwise `main` prints the missing flags to stderr and returns 2 without binding. When a password file is given, every request (pages and proxy) needs HTTP Basic auth whose password equals the file's first line (user name ignored); wrong or missing gives 401 with `WWW-Authenticate: Basic`. Comparison uses `hmac.compare_digest`. The page password mechanism is the builder's call (design 13): HTTP Basic is the choice here.
- Produces: `is_loopback(host: str) -> bool`.

- [ ] **Step 1: Write failing tests**: `is_loopback` for `127.0.0.1`, `::1`, `localhost`, `127.5.0.9` (true) and `0.0.0.0`, `192.0.2.7`, `::` (false); `main(["--host","0.0.0.0"])` returns 2 and names the three flags; `--host 0.0.0.0 --cert x --key-file y` still returns 2 naming `--password-file`; with password file: no auth gives 401, wrong password 401, right password 200; the password is not in the log (extend the Task 7 capture).
- [ ] **Step 2: Run** `python3 -m pytest tests/py/test_serve_listen.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement** the flags with `argparse`; wrap the socket with `ssl.SSLContext` when `--cert` is given.
- [ ] **Step 4: Run** the same command. Expected: all pass.
- [ ] **Step 5: Commit** `bin/ttwui-serve tests/py/test_serve_listen.py`.

---

### Task 9: Tool records and schema validator

**Files:**
- Create: `web/tools/schema.js`, `web/tools/records/{models,chat,unlock}.json`, `tests/js/load.mjs`
- Test: `tests/js/schema.test.mjs`, `tests/py/test_classic_scripts.py`
- No `web/package.json`: with none, node treats any page file as a classic script, which is the point.
- **Order.** Task 2b comes first. Tasks 9 and later do not start until the result of Task 2b is read: `classic_script_loads` true on all four lines, Chromium `file` included. If it is false there, stop and report; do not run Task 9 in parallel with 2b.

**Interfaces:**
- Produces: `ttwui.tools.schema = {validateRecord, effectOf}`: `validateRecord(rec: object) -> string[]` (error messages, empty when valid); `effectOf(rec) -> "read"|"infer"|"control"` (any other value gives `"control"`). In `tests/js/load.mjs`: `loadScripts`, `pageScripts` (see the layout section) and `loadRecords(dir) -> object[]` (reads the JSON files, for tests only).
- Record rules (design 6.4): required `name`, `title`, `params[]`, `run.{module,function}`, `calls[]` (each `{method, base: "v1"|"mgmt", path}`), `effect`, `stream: "none"|"sse"`, `needs: "model-routes"|"system-routes"`, `backends: ["device"]`; optional `returns`, `binary`, `ttt`. A param has `name`, `type` in `str|int|float|bool|bytes|list` or `choices`, optional `format`, `help`, `min`, `max`, `default`, `required`. `needs` is data for the allowlist and for Task 9b. No screen shows it as a label.
- Records, version one (tool records, **lead default, owner may veto**):
  - `models`: `effect read`; calls `GET v1 /models`, `GET mgmt /models/`, `GET mgmt /models/running`; `needs model-routes`; `returns model-list`.
  - `chat`: params `prompt` (str, required), `thread` (str, format `thread-id`), `model` (str, format `model-id`, default null), `think` (bool, default null), `max_tokens` (int, min 1, max 32768, default 1200), `timeout` (int, min 1, default 60), `cutoff` (choices `ok|warn|error|fail`, default `error`), `record` (bool, default true); calls `GET v1 /models`, `GET mgmt /models/`, `GET mgmt /models/running`, `GET mgmt /models/{model}/unload_candidate`, `POST mgmt /models/{model}/start/stream`, `POST mgmt /models/{model}/interrupt`, `POST v1 /chat/completions`; `effect infer`; `stream sse`; `needs model-routes`.
  - `unlock`: no params (the key comes from the backend); calls `POST mgmt /account/unlock_with_auth_key`, `GET mgmt /connect`; `effect control`; `needs system-routes` (unlock route, until Task 9b measures it).
  - Not in version one: `fits`, `ask`, `dashboard` (Later batches).

- [ ] **Step 1: Write failing tests** (`node --test tests/js/schema.test.mjs`):
  - `every version one record validates`.
  - `a record missing run.module is invalid`; `base other than v1 or mgmt is invalid`; `type outside the set is invalid`.
  - `effectOf maps an unknown value to control` and `read/infer/control stay as they are` (design 6.4).
  - `the page treats a missing effect as control`.
  - `no version one record takes bytes input or a file param` (design 7, rule 7, until TTt PR 65 merges).
  - `only unlock needs system-routes in version one`.
  - `every calls path starting with /sys, /account or /connect is system-routes` (design 4; unlock route default).
  - `chat defaults: max_tokens 1200, timeout 60, cutoff error, record true` (UI design, Controls table).
  - `test_classic_scripts.py` (Python): no file under `web/` (except `web/state/src/`) has a line starting `import ` or `export `, or the text `import(`, or `type="module"` in `index.html`; no `.mjs` under `web/`; every page file in the layout shape starts with `(function () {` (`web/data.js`, `web/config.js`, `web/state/utote.classic.js` and `web/state/src/` are exempt and the test skips them by name). Today it covers `schema.js`; later tasks add files and it keeps passing.
- [ ] **Step 2: Run** `node --test tests/js/schema.test.mjs` and `python3 -m pytest tests/py/test_classic_scripts.py -v`. Expected: FAIL (file not found).
- [ ] **Step 3: Write `tests/js/load.mjs`, `schema.js` (in the layout shape) and the three records** with the values above. Take any route path not listed here from TTt `docs/device-api.md` (design 13; the UI design pins commit `c508c14`).
- [ ] **Step 4: Run** the two commands of Step 2. Expected: all pass.
- [ ] **Step 5: Commit** `web/tools tests/js/load.mjs tests/js/schema.test.mjs tests/py/test_classic_scripts.py`.

---

### Task 9a: Data pack (JSON to a classic script)

**Files:**
- Create: `tools/pack_data.py`, `web/data.js`
- Test: `tests/py/test_pack_data.py`

**Interfaces:**
- Produces: `pack(web_dir: str) -> str` (the text of `web/data.js`); `main(argv) -> int` writes it (default `web`). Output: a classic script (exempt from the one-shape rule; see the layout section) that sets `ttwui.data = {records: {<name>: <record>}, roles: <roles.json or null>, scrubNames: <scrub-names.json or null>, manifest: <web/datastore.json or null>}`. Keys sorted, 2-space JSON, a first line comment `// generated by tools/pack_data.py; do not edit`. A missing optional data file gives `null` (roles, scrub names and the manifest arrive in Tasks 11, 14 and 20).

- [ ] **Step 1: Write failing tests**: `test_pack_holds_every_record` (the three names `models`, `chat`, `unlock`, equal to the JSON files); `test_committed_data_js_is_the_pack_output` (reads `web/data.js`, compares with `pack("web")`; this is the test that fails when a data file changes and nobody re-ran the packer); `test_pack_runs_as_a_classic_script` (node `vm.runInThisContext` through `subprocess`, then reads `ttwui.data.records.chat.name`); `test_missing_optional_files_are_null`; `test_manifest_is_packed` (with a temp `datastore.json`, `ttwui.data.manifest` equals it).
- [ ] **Step 2: Run** `python3 -m pytest tests/py/test_pack_data.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement** with `json` and `pathlib` only; run `python3 tools/pack_data.py` to write `web/data.js`.
- [ ] **Step 4: Run** the same command and `python3 -m pytest tests/py/test_classic_scripts.py`. Expected: all pass.
- [ ] **Step 5: Commit** `tools/pack_data.py web/data.js tests/py/test_pack_data.py`.

---

### Task 9b: Stub routes for version one, and the route classes (unlock route, phone)

The UI design needs three routes that the stub of Task 2 does not have, and it does not say which of them a page can call across origins. This task adds them to the stub and measures what the page does with each cross-origin method. It runs against the stub only. A real device needs a re-run by the person the lead names, as in Task 1.

**Files:**
- Modify: `tests/stub_device.py`, `tests/py/test_stub_device.py`
- Create: `measure/routes.py`, `tests/py/test_routes_script.py`, `docs/superpowers/measurements/route-classes.md`

**Interfaces:**
- Stub additions. Shapes come from TTt `docs/device-api.md` and `bin/ttt` (`Device.auth_base`, `Device.auth_headers`, `bin/ttt` around the `unlock` command). Where a shape is not in those files, write `unmeasured` beside it in the stub and in the record:
  - `POST /api/v1/models/{id}/interrupt` (200, logs the id); `POST /api/v1/models/{id}/start/stream` (SSE progress lines, then the model is in `running`); `POST /api/v1/account/unlock_with_auth_key` with body `{"auth_key": KEY}` (200 `{"status","data_state":"unlocking"}`; a wrong key 401); `GET /api/v1/connect` (`{"data_state": "locked"|"unlocked"}`).
  - A `locked` start state: model routes answer 502 until the unlock call succeeds (UI design, Errors).
  - Model behaviours by id: `busy/model` (429 `{"error":"queue_full"}`), `drop/model` (the stream ends in the middle of an answer with no event), `noload/model` (start fails), and a `thinking` object on every model entry in `GET /api/v1/models/` (`supported`, `toggleable`, `enabled_by_default`; TTt `docs/device-api.md` section 5b), with `toggleable` false on `think/fixed`.
  - A constructor argument `cors_classes` (default `{"model": true, "system": false, "account": false}`). A route in a class with `false` sends no CORS header and answers OPTIONS 404. Route classes: `model` is `/v1/*` and `/api/v1/models/*`; `system` is `/api/v1/sys/*`, `/api/services`; `account` is `/api/v1/account/*` and `/api/v1/connect`.
- `tests/helpers/tls.py` (test-only; N1 of the review of this plan): `make_test_cert(folder) -> (cert_path, key_path)` runs `openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=localhost -addext subjectAltName=DNS:localhost,IP:127.0.0.1 -keyout <folder>/key.pem -out <folder>/cert.pem` (list-form `subprocess.run`, `check=True`). Pass a pytest `tmp_path`. It writes only under that folder. Task 8's CLI and tests are unchanged; this helper is the first user of a real certificate. A missing `openssl` fails the test with its name (it never skips). `.gitignore` gains `*.pem` and `*.key`.
- A test aid `last_body` (the last request body as bytes, in memory only, never logged; the key is never in `requests`). Tasks 23 to 25 read it. It lives here so that no task uses it before it exists.
- `measure/routes.py`: for each of `chromium` and `firefox`, from a `file:` page, an `http://localhost` page and an `https://localhost` page (served by `ttwui-serve` with the certificate that `tests/helpers/tls.py` makes; the browser context ignores certificate errors for it), with the methods `direct` and `serve` (the page of Task 3's server on its own origin), and with `cors_classes` set to the default and to all `true`: call the three routes and print one JSON line each: `{"browser","page","method","route","cors_account","status"}`, where `status` is the number, or `"blocked"` for a browser CORS or mixed-content failure. The address and key never appear in the output (same rule as Task 1).
- `docs/superpowers/measurements/route-classes.md`: under 200 words. A table of the lines above, and one sentence: "Measured against the stub only. The class of each route on a real device is not measured." The defaults in this plan (unlock route, phone) stand until the real-device re-run.

- [ ] **Step 1: Write failing tests.** Stub: `interrupt, start/stream, unlock and connect answer with the recorded shapes`; `a locked stub answers model routes 502 until unlock succeeds`; `a wrong auth_key gets 401 and the stub log never holds the key`; `busy/model answers 429`; `drop/model ends a stream with no finish and no DONE and no event`; `think/fixed has toggleable false`; `last_body holds the last chat body and requests never holds the key`; `make_test_cert writes cert.pem and key.pem only under the folder it is given, and ttwui-serve answers https with them`; `git ls-files holds no .pem or .key file` (the repo has none; this stops a later commit of key material); `cors_classes false sends no CORS header and OPTIONS 404 for that class`. Script: `routes.py output holds no key and no address` and `main needs the same two variables as reach.py only for a real device; against the stub it takes none`.
- [ ] **Step 2: Run** `python3 -m pytest tests/py/test_stub_device.py tests/py/test_routes_script.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement** the stub routes and `measure/routes.py`.
- [ ] **Step 4: Run** the same command. Expected: all pass. Then run `measure/routes.py` against the stub (as in Task 2 step 5) and write `route-classes.md` from its output. If `unlock` answers in `direct` with the account class `false` (no CORS), the unlock route default is confirmed for the stub; if it answers, write that, and do not change the record `needs` until the real-device re-run.
- [ ] **Step 5: Commit** `tests/stub_device.py tests/py/test_stub_device.py measure/routes.py tests/py/test_routes_script.py docs/superpowers/measurements/route-classes.md tests/helpers/tls.py .gitignore`.

---
### Task 10: Rule — path allowlist from tool records

**Files:**
- Modify: `bin/ttwui-serve`
- Test: `tests/py/test_serve_allowlist.py`

**Interfaces:**
- Produces: `load_allowlist(records_dir: str) -> Allowlist`; `Allowlist.allows(method: str, path: str) -> bool`. Each `calls` entry becomes a rule: `base v1` → prefix `/v1`, `base mgmt` → `/api/v1`, then `path`; `{name}` matches one path segment of `[^/]+` in the still-encoded path (so `Qwen%2FQwen3-8B` matches). Method must equal. Nothing else is allowed. `make_server(..., records_dir=...)` defaults to `<web_dir>/tools/records`. A disallowed path gives 403 `{"error":"path_not_allowed"}` and the stub sees no request.
- Reject before matching: any path with `..` or `.` segments (also percent-encoded `%2e`), an encoded slash inside a non-template segment, `//`, a NUL or control character, a query key that the rule does not list (no version one rule lists a key). The rules are built from the three version one records (tool records: `models`, `chat`, `unlock`).

- [ ] **Step 1: Write failing tests**:
  - `test_allows_each_call_of_each_record` (generated from the records: every `calls` entry, with `{model}` filled by `Qwen%2FQwen3-8B`, is allowed; this includes `start/stream`, `interrupt` and `account/unlock_with_auth_key`).
  - `test_model_id_with_encoded_slash_matches_one_segment`; `test_unencoded_slash_in_model_segment_is_denied`.
  - `test_method_must_match` (POST `/v1/models` denied).
  - `test_unlisted_routes_denied`: `/api/v1/models/Qwen%2FQwen3-8B/stop`, `/api/v1/models/unload_all`, `/api/v1/models/x/download`, `/api/services`, `/api/v1/sys/device_info` and `/api/v1/statistics/week_usage` (in no version one record), `/health`, `/` under proxy.
  - `test_dot_segments_denied`: `/v1/../api/v1/models/unload_all`, `/v1/%2e%2e/x`, `/v1//models`, `/v1/models%00`.
  - `test_unlisted_query_key_denied`.
  - `test_proxy_denies_before_connecting` (403, stub `requests` empty).
- [ ] **Step 2: Run** `python3 -m pytest tests/py/test_serve_allowlist.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement** `Allowlist` with compiled regexes built once at start; the handler checks it after `parse_target` (Task 4) and before the queue (Task 6).
- [ ] **Step 4: Run** `python3 -m pytest tests/py -q`. Expected: all pass (earlier tests must still pass: they now use paths in the records).
- [ ] **Step 5: Commit** `bin/ttwui-serve tests/py/test_serve_allowlist.py`.

---

### Task 11: Rule — model roles and resolution

**Files:**
- Create: `web/rules/resolve-model.js`, `web/rules/data/roles.json`; Modify: `web/data.js` (re-pack)
- Test: `tests/js/resolve-model.test.mjs`

**Interfaces:**
- Produces: `ttwui.rules.resolveModel(name: string, installed: string[], opts?: {aliases?: Record<string,string>, chatFirst?: string, label?: string}) -> string`. Throws `Error` with `.code === "not-installed"`. It reads the role lists from `ttwui.data.roles` at call time.
- `roles.json` holds `ROLES`, `SAME_AS`, `CHAT_ROLES`, `LISTED_ROLES` copied verbatim from `bin/tiinylib.py` at 8bb899e (lines 56–92), plus `"source": "TTt 8bb899e bin/tiinylib.py"`. Get them with `git -C ~/Projects/TTt show 8bb899e:bin/tiinylib.py`.
- Behaviour: a user alias wins (the page passes the user's assignments from the `roles` collection of Task 20 as `aliases`, role lists); a name that is not a role passes unchanged; a role picks the first of `roles(role)` that is installed, where `roles(role)` is `[chatFirst]` (only if `role` is in `CHAT_ROLES`) followed by `ROLES[SAME_AS[role] ?? role]`; none installed throws `no <role> model on <label>: <first> is not installed, nor any other`.

- [ ] **Step 1: Write failing tests** (names end with the source):
  - `a role picks the first installed model in list order — source: Device.pick`.
  - `a model id passes unchanged — source: Device.resolve_model`.
  - `an alias beats a role — source: user_alias`.
  - `instruct means fast and speech means asr — source: SAME_AS, Device.roles`.
  - `chatFirst leads only for fast, coder and ocr — source: Device.roles, CHAT_ROLES`.
  - `no installed model for a role throws not-installed naming the first candidate — source: Device.resolve_model`.
  - `roles.json equals the pinned values — source: ROLES`: assert `ROLES.fast[0] === "Qwen/Qwen3.6-35B-A3B-Turbo"`, `Object.keys(ROLES)` has 13 keys, `ROLES.classify[0] === "vllm-sr/d3-lite"`, `VOICES` is not needed.
- [ ] **Step 2: Run** `node --test tests/js/resolve-model.test.mjs`. Expected: FAIL. (The test loads `web/data.js` and `web/rules/resolve-model.js` with `loadScripts`.)
- [ ] **Step 3: Implement** the file and copy the data file; run `python3 tools/pack_data.py`.
- [ ] **Step 4: Run** the same command and `python3 -m pytest tests/py/test_pack_data.py tests/py/test_classic_scripts.py`. Expected: all pass.
- [ ] **Step 5: Commit** `web/rules/resolve-model.js web/rules/data/roles.json web/data.js tests/js/resolve-model.test.mjs`.

---

### Task 12: Rules — think/fast and the answer-cut

**Files:**
- Create: `web/rules/think-fast.js`, `web/rules/answer-cut.js`
- Test: `tests/js/think-fast.test.mjs`, `tests/js/answer-cut.test.mjs`

**Interfaces:**
- `ttwui.rules.thinkFast({command: "ask"|"chat", mode: "default"|"think"|"no-think"|"fast", maxTokens?: number}) -> {think: boolean|null, role: "smart"|"fast"|null, maxTokens: number, fragment: object}`.
  - `think` mode: `think true`, role `smart`; `no-think`: `think false`, role `null`; `fast`: `think false`, role `fast`; `default`: `ask` gives `think false`, `chat` gives `think null`.
  - Default `maxTokens`: `ask` 1200, or 16384 when `think`; `chat` 1200 (UI design, Controls table; the older 4096 is dropped), or 16384 when `think`. A given `maxTokens` wins, never raised.
  - `fragment`: `{}` when `think` is null; `{chat_template_kwargs:{enable_thinking:<think>}}` otherwise, and also `enable_thinking: false` when `think` is false.
- `ttwui.rules.answerCut({finishReason: string|null, limit: number, hasContent: boolean, level?: "ok"|"warn"|"error"|"fail"}) -> {cut: boolean, level: string, exitCode: 0|4, notice: string|null}`. Cut means `finishReason === "length"` with content. Default level `error`. Level `ok`: `notice null`, `exitCode 0`. `warn`: notice, `exitCode 0`. `error` and `fail`: notice and `exitCode 4`. Notice text: `the answer stops at the limit of <limit> tokens. Give more with --max-tokens.` with `--max-tokens` replaced by `a higher max_tokens`. An unknown level counts as `error`.

- [ ] **Step 1: Write failing tests**, names ending with sources:
  - think-fast: `ask default is 1200 and thinking off — source: bin/ttt ask (MAXTOK), Device.chat`; `think raises ask to 16384 — source: bin/ttt line 466`; `chat default is 1200 and 16384 with think — source: UI design Controls, bin/ttt`; `the last of think, no-think and fast wins is one mode value — source: bin/ttt flag parsing (--fast, --smart)`; `fast sets role fast and think false`; `a given maxTokens is kept even above or below the default — source: tiinylib.max_tokens`; `thinking off sends both spellings — source: Device.chat`; `default chat sends no thinking field — source: Device.stream`.
  - answer-cut: `length with content is cut and exits 4 at the default level — source: cutoff, cut_warning, cut_exit`; `level ok is silent`; `level warn notes without the code`; `unknown level means error — source: cutoff`; `the limit named in the notice is the limit that was in effect (512 stays 512, not 1200)`; `stop is not cut`; `length with no content is not a cut (an empty answer is another error) — source: Device.ask`.
- [ ] **Step 2: Run** `node --test tests/js/think-fast.test.mjs tests/js/answer-cut.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement both files**, one function each on `ttwui.rules`.
- [ ] **Step 4: Run** the same command. Expected: all pass.
- [ ] **Step 5: Commit** `web/rules/think-fast.js web/rules/answer-cut.js tests/js/think-fast.test.mjs tests/js/answer-cut.test.mjs`.

---

### Task 13: Rules — load before use, one request at a time

**Files:**
- Create: `web/rules/load-before-use.js`, `web/rules/one-at-a-time.js`
- Test: `tests/js/load-before-use.test.mjs`, `tests/js/one-at-a-time.test.mjs`

**Interfaces:**
- `ttwui.rules.loadBeforeUse({model: string, installed: string[], running: string[], candidate: object|null, instances?: object[]}) -> {action: "none"|"confirm-load"|"refuse", notice: string|null}`.
  - `model` in `running`: `none`. Not in `installed`: `refuse`, notice `<model> is not installed on this device` (source `Device.require_installed`; the page cannot download, design 3). Otherwise `confirm-load`. Notice when `candidate.unload_required` is true: `no room beside the loaded models: <model> needs <need>% of the NPU, so the device will unload <victim> (<share>%)`, with `?` for any unknown figure and `another model` when no candidate id (source `Device._no_room_notice`). When `unload_required` is false: `<model> fits beside the loaded models`. When `candidate` is `null` (the call failed): `the device did not say whether <model> fits beside the loaded models`.
- `ttwui.rules.oneAtATime = makeQueue` where `makeQueue() -> {run<T>(key: string, fn: () => Promise<T>, opts?: {onWait?: () => void}): Promise<T>}`. Calls with the same key run one at a time in arrival order; `onWait` fires when a call has to wait; a failing `fn` frees the slot; different keys run in parallel.

- [ ] **Step 1: Write failing tests**, names ending with sources: `loaded model needs no load — source: ensure_service_model`; `not installed refuses — source: Device.require_installed`; `eviction notice names the victim and both shares — source: Device._no_room_notice`; `unknown figures show a question mark`; `no candidate answer says the device did not say`; `fit with no eviction says it fits`; queue: `same key runs in order — source: Device.lock`; `different keys overlap`; `onWait fires for the second call only`; `a rejected fn frees the slot`.
- [ ] **Step 2: Run** `node --test tests/js/load-before-use.test.mjs tests/js/one-at-a-time.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement both files.**
- [ ] **Step 4: Run** the same command. Expected: all pass.
- [ ] **Step 5: Commit** `web/rules/load-before-use.js web/rules/one-at-a-time.js tests/js/load-before-use.test.mjs tests/js/one-at-a-time.test.mjs`.

---

### Task 14: Rule — scrub list for text sent to a model

**Files:**
- Create: `web/rules/scrub.js`, `web/rules/data/scrub-names.json`; Modify: `web/data.js` (re-pack)
- Test: `tests/js/scrub.test.mjs`

**Interfaces:**
- `ttwui.rules.scrub(text: string, environ: Record<string,string>, names?: ScrubNames) -> {text: string, found: string[]}`. `ScrubNames` is the parsed data file (default `ttwui.data.scrubNames`, read at call time): `{patterns: [...], ownPrefixes: [...], min: 8, source: "TTt 8bb899e bin/tiinylib.py SECRET_NAMES"}` with the 13 `SECRET_NAMES` globs, `ownPrefixes` `["TTT_","TL_"]` and `min` 8. Behaviour as `tiinylib.scrub` and `secret_name`: values of length ≥ 8 whose variable name matches a pattern (case-insensitive glob, not for own-prefix names) are replaced by `[NAME]`, longest value first; `scheme://user:PASSWORD@host` becomes `scheme://user:[password]@host` and adds `a-password-in-a-URL` to `found`. `found` is sorted.
- The page builds `environ` from its backends: `KITCHEN_KEY` for a backend with id `kitchen` (id upper-cased, `-` to `_`).

- [ ] **Step 1: Write failing tests**, names ending with sources: `a secret value is replaced by its name — source: scrub`; `values shorter than 8 stay — source: SECRET_MIN`; `longest value is replaced first`; `name matching is case-insensitive globbing — source: secret_name`; `TTT_ names are never secrets`; `URL password is hidden and reported — source: URL_PASSWORD`; `found is sorted`; `scrub-names.json holds the 13 patterns — source: SECRET_NAMES`.
- [ ] **Step 2: Run** `node --test tests/js/scrub.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** with a glob-to-regex helper inside the module (no dependency); copy the data; run `python3 tools/pack_data.py`.
- [ ] **Step 4: Run** the same command. Expected: all pass. Then `node --test tests/js/` and `python3 -m pytest tests/py/test_pack_data.py tests/py/test_classic_scripts.py`. Expected: all pass.
- [ ] **Step 5: Commit** `web/rules/scrub.js web/rules/data/scrub-names.json web/data.js tests/js/scrub.test.mjs`.

---

### Task 15: Transport from configuration, SSE reader, address and key checks

**Files:**
- Create: `web/config.js`, `web/backends/transport.js`, `web/backends/sse.js`, `web/backends/address.js`
- Test: `tests/js/transport.test.mjs`, `tests/js/sse.test.mjs`, `tests/js/address.test.mjs`

**Interfaces:**
- `web/config.js` (a classic script, exempt from the one-shape rule, like `data.js`): `ttwui.config = {transport: {method: "direct", base: "", queues: false}}`. `method` is `"direct"` or `"serve"` (more methods come in later batches). `base` is the address of the cross-origin method, `""` for the page's own origin. `queues` is true when the method queues requests per device (`serve` does). The user sees no choice (see "Lead defaults" 1).
- `address.js` sets `ttwui.backends.address = {checkAddress, checkKey}`; `transport.js` sets `ttwui.backends.transport = {makeTransport}`; `sse.js` sets `ttwui.backends.sse = {readSse}`. `address.js`: `checkAddress(addr: string) -> string` (throws on a scheme, path, query, fragment, bad port or bad IPv6; same grammar as Task 4 and `ttt check_address`); `checkKey(key: string) -> string` (trimmed; throws `Error` with `.code "bad-key"` on a control or non-ASCII character; the message never holds the key; source `check_key`).
- `transport.js`: `makeTransport({config?, getBackend, fetchFn?, queue?}) -> {send(backend, req) -> Promise<Response>}`. `getBackend(id) -> Backend|undefined` is the store's lookup (Task 20); `send` uses only `backend.id` from its first argument and takes the scheme, address and key from `getBackend(id)`; an unknown id throws `.code "unknown-backend"` before any fetch. `config` defaults to `ttwui.config.transport`, read when `makeTransport` is called; `queue` defaults to `ttwui.rules.oneAtATime()`. `backend` is `{id, scheme, address, key}` and comes only from the store (Task 20), never from a URL, a thread or a model answer. `req` is `{base: "v1"|"mgmt", method, path, body?, headers?, signal?, infer?: boolean, timeoutMs?: number}`. URL prefix `v1` → `/v1`, `mgmt` → `/api/v1`. Method `direct`: `fetch(<scheme>://<address><prefix><path>)` with `Authorization: Bearer <key>`. Method `serve`: `fetch(<config.base>/proxy/<id><prefix><path>)` with `X-Ttwui-Target: <scheme>://<address>` and the same `Authorization`. An `infer: true` request goes through the page queue keyed by `<scheme>://<address>` only when `config.queues` is false. `timeoutMs` defaults to 60000; the request aborts after it with `.code "timeout"`. A caller `signal` aborts at once with `.code "aborted"`. A status 401, 429 or 502 throws nothing here; callers read the status. A network failure throws `Error` with `.code "unreachable"`.
- There is no mode, no probe and no "needs server mode" check. No file other than `transport.js` builds a URL for a device.
- `sse.js`: `readSse(body: ReadableStream) -> AsyncGenerator<{event: string, data: string}>`: splits on blank lines, handles `\r\n`, a split inside a chunk, multi-line `data:`; does not stop at `[DONE]` (the caller does).

- [ ] **Step 1: Write failing tests**:
  - transport: `direct builds the url from the backend and sends the bearer key`; `serve builds the proxy url with the target header and no key in the url`; `a model id with a slash keeps %2F in both methods` (Review Focus 1); `an infer request waits behind another for the same device when the method does not queue — source: Device.lock`; `with queues true the page queue is not used`; `a network error becomes code unreachable`; `401, 429 and 502 are returned, not thrown`; `a request aborts after timeoutMs with code timeout`; `a caller signal aborts with code aborted`.
  - **Key rule (security), each must fail first:** `a path that holds a scheme, a host, "//", "@" or a backslash is refused and fetch is not called`; `a backend object with a made-up address or key but a known id still goes to the stored address with the stored key`; `an unknown backend id throws unknown-backend and fetch is not called`; `req carries no address or key field and one that is added is ignored`; `the key is in no url, in no error message and in no log line (spy on console)`; `serve sends the key only to config.base, direct only to backend.address`.
  - `no detectMode and no canRun exist on ttwui.backends.transport`.
  - sse: `parses events across chunk edges`; `handles CRLF`; `joins multi-line data`; `ignores comment lines`.
  - address: reuse the Task 4 accepted and rejected lists (same table, JS side); `checkKey trims spaces and a newline — source: check_key`; `checkKey refuses a control character without quoting the key`; `checkKey refuses non-ASCII`; `checkKey refuses a "Bearer " prefix` (Review Focus 2: the page adds the word itself).
- [ ] **Step 2: Run** `node --test tests/js/transport.test.mjs tests/js/sse.test.mjs tests/js/address.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement the four files.** `readSse` uses `body.getReader()` and `TextDecoder` with `stream: true`.
- [ ] **Step 4: Run** the same command. Expected: all pass.
- [ ] **Step 5: Commit** `web/config.js web/backends tests/js/transport.test.mjs tests/js/sse.test.mjs tests/js/address.test.mjs`.

---

### Task 15b: `ttwui-serve` serves its own `/config.js`

**Files:**
- Modify: `bin/ttwui-serve`
- Test: `tests/py/test_serve_config.py`

**Interfaces:**
- `GET /config.js` on the `ttwui-serve` origin answers a classic script that sets `ttwui.config = {transport: {method: "serve", base: "", queues: true}}`. It comes before the static file lookup, needs no key and no page password beyond what the page itself needs (Task 8 rules apply as for any page file). Any other server that serves `web/` answers the static `web/config.js` of Task 15, which says `direct`.

- [ ] **Step 1: Write failing tests**: `serve answers /config.js with method serve and queues true`; `content type is a JavaScript type`; `the static web/config.js still says direct`; `/config.js is not forwarded and not allowlisted as a proxy path`; `the answer holds no key and no address`.
- [ ] **Step 2: Run** `python3 -m pytest tests/py/test_serve_config.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement** the route in the page-file handler.
- [ ] **Step 4: Run** `python3 -m pytest tests/py -q`. Expected: all pass.
- [ ] **Step 5: Commit** `bin/ttwui-serve tests/py/test_serve_config.py`.

---
### Task 16: Tool runner

**Files:**
- Create: `web/tools/runner.js`
- Test: `tests/js/runner.test.mjs`

**Interfaces:**
- Consumes: `ttwui.tools.schema.{validateRecord, effectOf}` (Task 9). Sets `ttwui.tools.runner = {normalizeParams, runTool}`.
- Produces: `normalizeParams(record, raw: object) -> object` (applies defaults, coerces `int`/`float`/`bool` from strings, checks `required`, `min`, `max`, `choices`; throws `Error` with `.code "bad-param"` and the param name); `runTool(record, raw, ctx) -> Promise<any | AsyncIterable<any>>`. `ctx` is `{transport, backend, rules, confirm: (message: string) => Promise<boolean>, signal?, tools?: object, environ?: Record<string,string>, settings?: {get(name)}, roles?: Record<string,string>, threads?: {get(id), put(id, thread)}}` (the added fields are what Tasks 17 to 19 read: `roles` is the user's assignments of Task 20, `environ` is built by the page from its backends for the scrub rule, `settings` and `threads` come from `State`) (`tools` default `ttwui.tools`; tests pass a fake registry). `runTool` normalizes, asks `ctx.confirm` first when `effectOf(record) === "control"` (refusal throws `.code "declined"`), then finds the tool object `ctx.tools[<camelCase of the file name in record.run.module>]` (`tools/chat.js` gives `chat`; a missing tool throws `.code "no-tool"`), and calls its member named `record.run.function` with `(params, ctx)`. No `import()`: the page cannot use modules. The runner knows no mode and does not read `needs`.

- [ ] **Step 1: Write failing tests** with a fake tool registry (`ctx.tools`), plus `a record whose tool is not loaded throws no-tool`: `defaults fill in`; `int from string`; `below min is bad-param naming the param`; `outside choices is bad-param`; `missing required is bad-param`; `a control tool asks confirm first and a no stops it before the tool runs`; `an unknown effect is treated as control`; `the runner never reads needs`; `a stream tool returns an async iterable the caller can iterate`; `run is called with (params, ctx)`; `environ, settings, roles and threads reach the tool unchanged`.
- [ ] **Step 2: Run** `node --test tests/js/runner.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command. Expected: all pass.
- [ ] **Step 5: Commit** `web/tools/runner.js tests/js/runner.test.mjs`.

---

### Task 17: Tool `models` (the model list, with `thinking`)

**Files:**
- Create: `web/tools/models.js`, `web/backends/device.js`
- Test: `tests/js/models.test.mjs`

**Interfaces:**
- Consumes: `ctx.transport.send`, `ctx.rules.resolveModel` (Task 11). Sets `ttwui.tools.models = {run}` and `ttwui.backends.device = {deviceJson}`.
- `models.run(params, ctx) -> Promise<{items: {id, installed: boolean, running: boolean, npuUsage: number|null, roles: string[], thinking: {supported: boolean, toggleable: boolean, enabledByDefault: boolean}|null}[], roles: {role: string, model: string|null}[]}>`. Calls `GET /v1/models`, `GET /api/v1/models/`, `GET /api/v1/models/running`. `thinking` is read from the `thinking` object on each catalog entry (TTt `docs/device-api.md` section 5b: `supported`, `toggleable`, `enabled_by_default`); `null` when the entry has none (the Options sheet then disables nothing and says nothing). `roles` lists each of `LISTED_ROLES` (from `ttwui.data.roles`) resolved with `ctx.rules.resolveModel` against the installed ids and the user's assignments of the `roles` collection (Task 20); `null` when none; never throws.
- `deviceJson(ctx, base, path)` throws `code "key-rejected"` on 401, `"unreachable"` on a network error, `"device-locked"` on 502 (UI design, Errors: a locked device answers the model API with 502), `"queue-full"` on 429, `"device-error"` with the status otherwise.

- [ ] **Step 1: Write failing tests** against a fake transport that returns the recorded shapes of Task 2 and Task 9b:
  - `models joins installed, running and loaded npu share`; `models lists every listed role, null when not installed`; `a user assignment of a role wins over the first installed model — source: user_alias`; `thinking.toggleable false is carried through`; `an entry with no thinking object gives thinking null`.
  - `a 401 raises code key-rejected` (Review Focus 2); `a 502 raises device-locked`; `a 429 raises queue-full`; `a network error raises unreachable`.
  - `the id with a slash is requested as %2F` (Review Focus 1).
- [ ] **Step 2: Run** `node --test tests/js/models.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement both files.** The tool calls `ttwui.backends.device.deviceJson` at call time.
- [ ] **Step 4: Run** the same command. Expected: all pass.
- [ ] **Step 5: Commit** `web/tools/models.js web/backends/device.js tests/js/models.test.mjs`.

---

### Task 18: Stream core for chat (`streamChat`, `ensureLoaded`)

**Files:**
- Create: `web/tools/stream-chat.js`, `web/tools/ensure-loaded.js`
- Test: `tests/js/stream-chat.test.mjs`

**Interfaces:**
- Consumes (all read from `ttwui` at call time): `rules.resolveModel`, `rules.thinkFast`, `rules.answerCut`, `rules.loadBeforeUse`, `rules.scrub`, `backends.sse.readSse`, `backends.device.deviceJson`. Sets `ttwui.tools.ensureLoaded = {ensureLoaded}` and `ttwui.tools.streamChat = {streamChat}`. No `ask` tool in version one (Later batches); a later `ask` calls `streamChat` with one message.
- `ensure-loaded.js`: `ensureLoaded(model: string, ctx, opts?: {limitMs?: number, onProgress?: (p: object) => void}) -> Promise<{loaded: boolean, notice: string|null}>`. Reads installed and running; asks `GET /models/<id>/unload_candidate`; builds the plan with `loadBeforeUse`; for `confirm-load` it asks `ctx.confirm(notice)` when the setting `askBeforeModelChange` says so (`always`, or `unload` and `unload_required` true; Task 20); a yes sends `POST /models/<id>/start/stream` and reads its progress with `readSse` (each event goes to `onProgress`), then checks `running` once (source `_start_and_wait`); a no throws `.code "declined"`; `ctx.signal` aborts a load in progress with `.code "aborted"` (the Cancel of the Confirm sheet); a stream that ends and a model that is still not running throws `.code "load-failed"` with the text `<device> could not load <model>`; more than `limitMs` (default 180000) throws `.code "load-timeout"`.
- `stream-chat.js`: `streamChat(messages, params, ctx) -> AsyncIterable<{type: "scrubbed", names} | {type: "piece", text} | {type: "done", text, finishReason, cut: ReturnType<answerCut>, model, thinking}>`. Order: scrub every user message with `ctx.environ` (`found` is yielded first as `{type: "scrubbed", names}` when not empty); pick the model (`params.model`, else the loaded chat model, else the role from `thinkFast`); `ensureLoaded`; `POST /v1/chat/completions` with `stream: true`, `infer: true`, `max_tokens`, `timeoutMs` and the `fragment` from `thinkFast`. Errors, each with its `.code`: `stream` for a stream that ends with no `finish_reason` and no `[DONE]`, or carries an `error` payload or `event: error` (source `Device.stream`; this is UI message 7 when the connection dropped); `empty` for no content and no reasoning, and `reasoned-only` for no content with `reasoning_content` (source `Device.ask`); `key-rejected`, `device-locked`, `queue-full`, `unreachable` and `timeout` from the transport and `deviceJson`.

- [ ] **Step 1: Write failing tests** with a fake transport and a scripted SSE body:
  - `a normal stream yields pieces then done with finishReason stop`.
  - `length finish yields done with cut.cut true and exitCode 4 — source: cut_warning`.
  - `a stream with no finish and no DONE throws code stream` and `an event: error throws code stream with the device's message` (Review Focus 3); `a chunk cut in half by the network is still read`.
  - `reasoning only throws reasoned-only` and `nothing at all throws empty` (Review Focus 5).
  - `think off sends enable_thinking false at the top level of chat_template_kwargs`; `a model with thinking.toggleable false is sent no thinking field`.
  - `the key typed into the prompt is replaced by [KITCHEN_KEY] and a scrubbed event comes first — source: scrub`.
  - `ensureLoaded: a loaded model sends no start`; `not loaded and declined sends no start`; `not loaded and confirmed sends start/stream, reads progress, then checks running`; `askBeforeModelChange unload asks only when unload_required is true`; `always asks on every load`; `an aborted signal stops a load with code aborted`; `a stream that ends with the model not running throws load-failed`; `the eviction notice reaches confirm — source: _no_room_notice`.
  - `infer requests pass infer: true and timeoutMs to the transport`.
- [ ] **Step 2: Run** `node --test tests/js/stream-chat.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** `streamChat` is an `async function*`.
- [ ] **Step 4: Run** the same command. Expected: all pass.
- [ ] **Step 5: Commit** `web/tools/stream-chat.js web/tools/ensure-loaded.js tests/js/stream-chat.test.mjs`.

---

### Task 19: Tool `chat` (threads, Stop, Run again, Record)

**Files:**
- Create: `web/tools/chat.js`
- Test: `tests/js/chat.test.mjs`

**Interfaces:**
- Consumes: `ttwui.tools.streamChat.streamChat` (Task 18), read at call time. Sets `ttwui.tools.chat = {run, stop}`.
- Thread record (thread record, **lead default, owner may veto**; the UI design's rule "a thread is a list of records"): `{id, name, device: "best"|<backend id>, options: object|null, records: Record[]}`; `Record` is `{kind: "user"|"answer"|"error", text, device, model, time, options}`. `options` on a thread holds what "Keep these for the rest of this thread" saved.
- `run({prompt, thread, model, think, max_tokens, timeout, cutoff, record}, ctx)`: loads the thread from `ctx.threads.get(thread)` (a new thread when missing), appends the user record, streams with `streamChat` over the thread's earlier records (an exchange not recorded still sends them; a not-recorded exchange is kept in memory until reload with `notRecorded: true`, UI design, Open questions), and on `done` appends the answer record and calls `ctx.threads.put`. `record: false` skips `put` for this exchange only. A failed stream appends an `error` record. A cut answer is stored with `cut: true` so the view can offer to raise the limit. Each record stores the options in effect, including the limit that was in effect.
- `stop(ctx) -> Promise<void>`: aborts the request, then sends `POST /api/v1/models/<id>/interrupt` for the model in use (Controls table, Stop). A failed interrupt is not an error to the user.
- Run again: the view calls `run` with the last user record's text and the options in effect; no tool code.

- [ ] **Step 1: Write failing tests** (extend the fake transport of Task 18): `a new thread gets user then answer records`; `the second turn sends the earlier records`; `a stream error leaves the user record and an error record`; `a cut answer is stored with cut true and the limit in effect`; `the default limit is 1200 — UI design, Controls`; `record false does not call threads.put and keeps the exchange in memory with notRecorded true`; `a not-recorded exchange still sends the earlier records, and later turns do not send the not-recorded one`; `the record stores the model id it used`; `stop aborts, then posts interrupt for the model`; `stop with a failing interrupt does not throw`; `stream-chat tests still pass` (rerun `tests/js/stream-chat.test.mjs`).
- [ ] **Step 2: Run** `node --test tests/js/chat.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement `chat.js`.**
- [ ] **Step 4: Run** `node --test tests/js/`. Expected: all pass.
- [ ] **Step 5: Commit** `web/tools/chat.js tests/js/chat.test.mjs`.

---

### Task 20: State in utote (copied, pinned)

**Files:**
- Create: `web/state/src/{adapter.js,unlock.js,local-provider.js}` (copies, ES modules, never loaded by the page), `tools/wrap_utote.py`, `web/state/utote.classic.js` (generated), `web/state/LICENSE-utote`, `web/state/NOTICE-utote.md`, `web/state/PINNED.md`, `web/datastore.json`, `web/state/store.js`
- Modify: `web/data.js` (re-pack, adds the manifest)
- Test: `tests/js/state.test.mjs`, `tests/py/test_state_pin.py`, `tests/py/test_wrap_utote.py`

**Interfaces:**
- Pin: datastore repo `~/Projects/datastore` at commit `b95fd801e3ea2cb0d9d938883b76ba7b1d859b0a`. Copy with `git -C ~/Projects/datastore show b95fd801e3ea2cb0d9d938883b76ba7b1d859b0a:clients/utote.js/<file>` for `adapter.js`, `unlock.js`, `local-provider.js` (utote.js 0.14.0), and `LICENSE` from the same commit to `LICENSE-utote`. Copy into `web/state/src/`. Do not edit a copied file. `NOTICE-utote.md` states: copied from the datastore repository at that commit, Apache-2.0, unchanged, to be replaced by the published package when the utote lead publishes it (design 9). `PINNED.md` holds the commit, the three file names and the SHA-256 of each copy and of `utote.classic.js`, and the key derivation that `unlock.js` uses for the passphrase: the algorithm and its cost parameters (iterations or memory), each quoted from the file with its line number.
- **Wrapper** (`tools/wrap_utote.py`, standard library only; the page never runs it): `wrap(src_dir: str) -> str` joins `adapter.js`, `unlock.js`, `local-provider.js` in that order into one classic script (exempt from the one-shape rule). Per file it drops `import ... from './x.js';` lines (the three files then share one function scope), removes a leading `export ` from `export const|function|async function|class` lines, and drops `export { ... };` lines **including a trailing `// comment` on the same line** (`adapter.js:64` is `export { sealBody, ... };   // the unlock layer ...`; a regex that ends at `;` leaves the comment and the line breaks the script). The names inside the braces still count as exported names for the end object. It ends with `ns.state = ns.state || {}; ns.state.utote = {<every name that was exported, as name: name>}`. It adds no code of its own. It fails (exit 1, message names the line) on an `export default`, `export *`, `export ... from`, `import(`, `import.meta` or top-level `await`, and on two top-level declarations of one name across the three files. At utote.js 0.14.0 the three files use none of these (measured: `adapter.js` has only `export const|function|class` and one `export {...}` line; `unlock.js` has one `import ... from './adapter.js'`). If that is wrong at the pinned commit, stop and report; do not edit the copies.
- `datastore.json` (manifest, design 9 as revised on 2026-12-31): `app "ttwui"`, `schema 1`, `needs.kv {}`, `needs.docs` with `backends` (`key "backends/{id}"`, sealed), `threads` (`key "threads/{id}"`, sealed, value shape of Task 19) and `roles` (`key "roles/{role}"`, not sealed, value `{model}`). role lists, thread record and store collections: no other collection in version one; the pictures of later screens (`ManageStores` and others) add none. Settings live in `kv`, unsealed, with these keys and defaults (gap 5, **lead default, owner may veto**): `theme` `"deepfield"`; `mode` `"auto"` (`auto|light|dark`); `lockMinutes` `15`; `askBeforeModelChange` `"unload"` (`unload|always`); `timeoutSeconds` `60`; `maxTokens` `1200`; `cutoff` `"error"`. Check the exact manifest rules in `docs/guides/app-authors.md` §1 and §3a of the datastore repo. **The page never fetches `datastore.json`.** Measured at the pinned commit: the three utote files read no `<link>` and do no `fetch` of the manifest; the client takes the manifest as an object (`Store.pin(bundled)` at `adapter.js:475`, `LocalProvider.init(ns, manifest)` at `local-provider.js:159`; `connectUrl` only passes a URL to a remote store). A `file:` page cannot fetch it. So `datastore.json` is packed into `web/data.js` as `ttwui.data.manifest` (Task 9a), and `store.js` passes that object to two calls only: `provider.init(ns, manifest)` and `store.pin(manifest)`. `setUp` and `unlock` take no manifest (they read the served one through `store.manifest()`, which the local provider answers from its own state).
- `store.js` sets `ttwui.state.store = {openState, checkPassphrase, eraseAll}` and reads `ttwui.state.utote` and `ttwui.data.manifest` at call time. `openState({provider?: LocalProvider, password: string, create?: boolean}) -> Promise<State>`; `State` has `backends: {list(): Promise<Backend[]>, get(id), put(backend), remove(id)}`, `threads: {list(), get(id), put(id, thread), remove(id)}`, `roles: {list(), put(role, model), remove(role)}`, `settings: {get(name), set(name, value)}` (an unset name gives the default above), `hasKeys(): Promise<boolean>`, `lock()`. `Backend` is `{id, name, kind: "device", scheme: "http"|"https", address, key}`. The default provider is `LocalProvider(indexedDbBackend("ttwui"))`; tests pass `ttwui.state.utote.LocalProvider(memoryBackend())`. **First run (key entry, lead default):** `create: true` runs `setUp` with the new passphrase first, and only then may a backend be put; later runs call `unlock` (read `unlock.js` exports `setUp`, `unlock`; the guide §3a gives the call shapes). With no store connected, the page works from this local provider (design 9).
- **Passphrase rules (owner decisions, 2026-12-30).** `checkPassphrase(p: string) -> string` returns `p` when it has 8 or more characters, else throws `Error` with `.code "short-passphrase"`; the message says the minimum and never holds `p`. `openState({create: true})` and a passphrase change call it first. Threads are sealed under the passphrase and a forgotten passphrase loses them (sealed state). `eraseAll(provider?) -> Promise<void>` deletes every collection of the local store (backends, threads, roles and settings) with no passphrase and no `State`; the next visit is a First run. Unlock calls it only after the confirm of Task 21. Read `unlock.js` first and write in `PINNED.md` how the passphrase seals the collections.

- [ ] **Step 1: Write failing tests**:
  - `test_state_pin.py`: each copied file's SHA-256 equals the one in `PINNED.md`; `PINNED.md names the key derivation algorithm and a cost parameter, and the named algorithm appears in unlock.js`; `LICENSE-utote` starts with `Apache License`; `NOTICE-utote.md` names the commit; `PINNED.md` names `b95fd801e3ea2cb0d9d938883b76ba7b1d859b0a`.
  - `test_wrap_utote.py`: `test_committed_classic_file_is_the_wrapper_output` (compare `web/state/utote.classic.js` with `wrap("web/state/src")`); `test_wrapper_adds_no_import_or_export` (no line starts `import ` or `export `); `test_wrapper_drops_an_export_list_with_a_trailing_comment` (a temp source with the line `export { a, b };   // note`: the output has no `export`, no `// note`, and names `a` and `b` in the end object); `test_wrapper_refuses_export_default` and `test_wrapper_refuses_a_name_clash` (temp folders); `test_wrapped_file_loads_as_a_classic_script` (node `vm.runInThisContext` through `subprocess`, with `crypto` set; `ttwui.state.utote.Store`, `setUp`, `unlock`, `LocalProvider`, `memoryBackend` are functions).
  - `state.test.mjs` (load `web/data.js`, `utote.classic.js` and `store.js` with `loadScripts`; add `openState never calls fetch for the manifest` (set `globalThis.fetch` to a counting stub that throws and assert the count is 0 after the whole `openState` flow; a throw alone can be swallowed: `adapter.js:222` catches a fetch error) and `provider.init and store.pin each receive ttwui.data.manifest` (spy on those two calls); set `globalThis.crypto = webcrypto` first; Node 18): `a backend round-trips through put and get`; `the memory backend holds no copy of the fake key in clear` (dump every stored value as text and assert `test-key-kitchen-0000` is absent); `a wrong password does not unlock`; `settings are plain kv and an unset name gives its default`; `threads are sealed too`; `roles are not sealed and hold only a model id`; `remove deletes`; `lock then get fails until unlock`; `create:true sets up the store before the first backend put`; `a backend put before setUp is refused (key entry)`; `checkPassphrase refuses 7 characters and accepts 8; the refusal message does not contain the passphrase`; `openState create:true with a 7-character passphrase throws short-passphrase and creates nothing`; `eraseAll empties every collection, needs no passphrase, and a later create:true works (sealed state)`; `after eraseAll the old passphrase opens nothing and the old threads are gone`; `the manifest has exactly the collections backends, threads and roles (store collections)`.
- [ ] **Step 2: Run** `python3 -m pytest tests/py/test_state_pin.py tests/py/test_wrap_utote.py -v` and `node --test tests/js/state.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Copy the files, write `tools/wrap_utote.py` and run it, write `PINNED.md` with `sha256sum`, write `datastore.json` and run `python3 tools/pack_data.py`, implement `store.js`.**
- [ ] **Step 4: Run** both commands, then `python3 -m pytest tests/py/test_classic_scripts.py`. Expected: all pass.
- [ ] **Step 5: Commit** `web/state tools/wrap_utote.py web/datastore.json web/data.js tests/js/state.test.mjs tests/py/test_state_pin.py tests/py/test_wrap_utote.py`.

---
### Task 21: Page shell, theme, First run and Unlock

**Files:**
- Create: `web/ttwui.css` (a byte copy of `docs/design/layouts/ttwui.css`), `web/csp.js`, `web/app.js`, `web/ui/{shell,theme,first-run,unlock}.js`, `tests/page/conftest.py`
- Modify: `web/index.html` (one plain `<script src>` per page file in the load order of the layout section, with `config.js` first, then `csp.js`, and the stylesheet `ttwui.css` linked; no `type`, no `defer`; no `<link rel="datastore-manifest">`; no static CSP meta: `csp.js` writes it, see "Security rules" below)
- Test: `tests/page/test_first_run.py`, `tests/page/test_unlock.py`, `tests/page/test_no_third_party.py`, `tests/js/theme.test.mjs`, `tests/js/load-order.test.mjs`

**Interfaces:**
- `tests/page/conftest.py`: fixtures `stub` (Task 2, 9b), `serve_url` (`make_server(web)` on a free port), `http_url` (a plain static server on `127.0.0.1`, serving `web/`), `file_url` (`file://.../web/index.html`), a fixture `serve_https_url` (`ttwui-serve` with the certificate of `tests/helpers/tls.py`; contexts use `ignore_https_errors`), and a `page_for(browser_name, origin)` parametrization over `chromium`, `firefox` × `file`, `http`, `serve`. The https origin is used by the phone tests (phone) in Task 25. The three are origins of the page, not modes. Every test creates a new browser context (no profile left behind).
- Layout source: `docs/design/layouts/FirstRun.html`, `Unlock.html`, `Main.html` (top bar). Copy the markup patterns and the stylesheet; write the scripts new. The layout text that names a mode ("server mode", "static mode") is dropped, as the UI design says. The layouts stay unedited.
- Page contract (ids that the tests use, **lead default**): top bar `nav [data-area="chat|tools|status|manage"]`; an area that is not built shows `Not built yet.`; First run `#fr-address`, `#fr-key` (type password), `#fr-pass`, `#fr-test`, `#fr-save`, `#fr-result`; Unlock `#un-pass`, `#un-go`, `#un-error`, `#un-erase`, `#un-erase-yes`, `#un-erase-no`. Views set `ttwui.ui.<name> = {render}` (`render(root, ctx)`). `app.js` starts boot on `DOMContentLoaded` only.
- `theme.js`: `ttwui.ui.theme = {apply(root, query, stored)}`. Themes: `duck`, `deepfield`, `solarized`, `sepia`, `github`, `mono`, `contrast`. Modes from a query: `light`, `dark`. Stored mode also allows `auto`. Any other value falls back to the default (`deepfield`, `auto`). `apply` sets `data-theme` and `data-mode` from the list entry it matched, never from the query text.
- First run (UI design, First run; key entry): shown when the store holds no device. Asks for the device address, the device key and a new passphrase of 8 characters or more (owner decision, 2026-12-30). Before the passphrase is set, First run says in words: if you lose this passphrase, your saved threads are lost; there is no lockout and no recovery. The text stands next to `#fr-pass`, and the same sentence stands next to a passphrase change in Settings. The KDF cost recorded in `PINNED.md` (Task 20) is why a short passphrase is weaker; the text does not claim more protection than that. Creates the store with the passphrase, then tests the connection and shows the result in words, then saves the first device. Does not show a key again. Does not put a key in a URL. Done when a new browser profile gets from this screen to an empty thread with one device saved.
- Unlock (UI design, Unlock): shown at the start of a visit and after `lockMinutes` without use. A wrong passphrase shows the message of the layout and two buttons: Try again, and "Erase everything and start again" (`#un-erase`). The layout text "Your threads are kept" is dropped: threads are sealed under the passphrase and a forgotten passphrase loses them (owner decision, 2026-12-30; this task is the newer text, so the spec-wins rule applies). `#un-erase` opens a confirm: "This removes every saved device, key and thread from this browser. It cannot be undone." with `#un-erase-yes` (calls `eraseAll`, Task 20, then First run) and `#un-erase-no` (keeps the store, closes the confirm). **Lead default (gap 7):** no retry limit and no added delay. Done when a reload asks for the passphrase and the correct passphrase opens the last thread.
- Security rules (the screen of this plan; each is a test in Step 1 that must fail first):
  - **CSP (three rules from the security review; lead default, owner may veto).** A static meta cannot be loosened later and a second meta can only tighten, so `web/csp.js` (the second script, right after `config.js`) writes the metas. `ttwui.csp.apply(kind)` appends a `<meta http-equiv="Content-Security-Policy">` to `<head>`. **Base policy** (every load): `script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; frame-src 'none'; worker-src 'none'; media-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`; no `unsafe-inline`, no `unsafe-eval`, and no `connect-src` and no `default-src`. **Open load:** only First run and the add-device load (hash `#first-run`, hash `#add-device`) add the explicit string `connect-src 'self' http: https:`, because the page must test an address that is not saved yet. A visit with no hash and no store reloads at `#first-run`. **Tight meta:** `ttwui.csp.tighten(bases)` appends a meta `connect-src 'self' <ttwui.config.transport.base> <the saved devices' bases>`; `app.js` calls it right after the passphrase opens the store and BEFORE any device key is read or used. Rules: (1) tighten comes before any key read; (2) `#add-device` is a request, not trust, because any link can carry that hash: that load shows only the add-device form behind a visible step ("Add a device"), decrypts and loads no saved device key, and calls `tighten` when the form closes, then reloads without the hash; (3) the string `http: https:` appears in the page's policy only on a First run or add-device load, never on a normal Unlock or chat load. Cost: before the passphrase opens the store, a normal load has no `connect-src`, and no key is in memory then. A page that tries to reload with a hash it did not set is the same as a link: it gets the form only.
  - **Fields.** The key field (`#fr-key`) and both passphrase fields (`#fr-pass`, `#un-pass`) have `type="password"` and `autocomplete="off"`.
  - **Storage.** No key and no passphrase in `localStorage` or `sessionStorage`.
  - **No lockout promise.** Unlock has no retry limit and no delay (gap 7), and no text on the page promises a lockout or an attempt limit. The cost of an attempt is the key derivation recorded in `PINNED.md` (Task 20).
- Fonts (security rule: no third-party request, **lead default:** system fonts in version one): the page loads no font from a third party. `ttwui.css` is the unedited copy; it names the families of the layouts, and the browser falls back to system fonts. No `@import`, no `url(` to another origin.

- [ ] **Step 1: Write failing tests.**
  - `theme.test.mjs` (security rule: theme values): `the seven names are accepted`; `an unknown theme falls back to deepfield`; `mode accepts only light and dark from a query`; `a theme value of "<img src=x onerror=1>" is never copied into an attribute or into markup` (assert the attribute equals a list entry and the root `innerHTML` is unchanged).
  - `load-order.test.mjs`: `index.html lists every web/**/*.js page file once` (all but `web/state/src/`); `no script tag has type or defer`; `each script loads with only the earlier ones present` (load them in order with `loadScripts`, a `document` stub and a `crypto` set, and fail on the first throw, naming the file); `app.js starts nothing without a document`.
  - `test_no_third_party.py` (security rule: no third-party request): `web/ttwui.css` equals `docs/design/layouts/ttwui.css` byte for byte; `no file under web/ holds fonts.googleapis, fonts.gstatic or an @import`; `the fonts check fails on a planted case` (a temp copy of web/ with `@import url(https://fonts.googleapis.com/css2)` added to the stylesheet; this case, not only the missing files, is what makes the test fail first); on each of the three origins, Playwright `page.on("request")` records only same-origin requests (a positive control: the listener must have seen `data.js`).
  - First run, both browsers, three origins: `a new profile sees First run, not Unlock`; `the passphrase is asked first, then the device is tested, then saved` (key entry); `a 7-character passphrase is refused, nothing is created, and the refusal message does not contain the passphrase`; `First run shows, before the passphrase is set and next to #fr-pass, text that says a lost passphrase loses the threads, with no lockout and no recovery (assert the three phrases)`; `the stub saw the key only in the Authorization header` (stub `requests` has `had_auth`, no key text); `a key with a trailing newline is accepted; one with a control character is refused with a message that does not hold the key`; `the fake key is in no localStorage, sessionStorage or IndexedDB value` (scan every store of the context); `a wrong key shows the key-rejected message and saves nothing` (Review Focus 2); `the page requests datastore.json from no origin` (with the positive control for `data.js`); `the classic scripts load on every origin, the file page in Chromium too` (`window.ttwui.tools.runner`, `ttwui.rules.resolveModel` and `ttwui.state.utote` are defined; no console error); `no text on the page says static mode or server mode` (no "server mode", "static mode"); `a phone-width page (390 px) has no horizontal overflow`; `csp.js is the second script in index.html and index.html holds no CSP meta`; `the base policy holds each of script-src 'self', style-src 'self', img-src 'self' data:, font-src 'self', frame-src 'none', worker-src 'none', media-src 'none', object-src 'none', base-uri 'none' and form-action 'none', and no unsafe-inline or unsafe-eval`; `a font, frame, worker and media load from another origin each raise securitypolicyviolation` (on each origin; if Chromium does not apply 'self' to a file page, record it with the Task 1 result and report it); `an injected inline script does not run (a securitypolicyviolation event fires)`; `after unlock, a fetch to an origin that no saved device uses is blocked by connect-src (securitypolicyviolation), and during First run it is not`; `order spy (rule 1): tighten is called before the first backends.get or key read after the passphrase opens the store`; `rule 2: with a saved device present, load #add-device: only the add-device form shows, no saved device key is decrypted (spy on backends.get), the stub sees no request that carries the saved key, and when the form closes tighten has run and a fetch to an unlisted host is blocked`; `rule 3: the policy text holds http: https: on a First run load and an add-device load and not on a normal Unlock load or a chat load`; `#fr-key, #fr-pass and #un-pass have type password and autocomplete off`; `after First run and after unlock, no localStorage or sessionStorage value holds the fake key or the passphrase`; `the top bar has four links; Tools, Status and Manage show "Not built yet."`.
  - Unlock: `a reload asks for the passphrase and the right one opens the last thread`; `a wrong passphrase shows the message and the erase button`; `the Unlock text does not say the threads stay`; `erase everything asks a confirm first, and No keeps the store untouched`; `Yes removes the threads and goes to First run (sealed state)`; `the Unlock page makes no promise of a lockout or an attempt limit`; `a forgotten passphrase cannot open the old threads (sealed state)`; `the page locks after lockMinutes` (set the setting to a small value and advance a fake clock).
- [ ] **Step 2: Run** `node --test tests/js/theme.test.mjs tests/js/load-order.test.mjs` and `python3 -m pytest tests/page/test_first_run.py tests/page/test_unlock.py tests/page/test_no_third_party.py -v` (install first: `python3 -m playwright install chromium firefox` with `PLAYWRIGHT_BROWSERS_PATH` from Global Constraints). Expected: FAIL.
- [ ] **Step 3: Implement** `app.js`, the shell, theme, First run and Unlock, and copy `ttwui.css`. Views are plain DOM functions; no framework. Write text with `textContent`, never `innerHTML`.
- [ ] **Step 4: Run** the same commands. Expected: all pass on both browsers. If a case fails only on `file` pages, record it with the Task 1 result and report it; do not skip it.
- [ ] **Step 5: Commit** `web/app.js web/csp.js web/index.html web/ttwui.css web/ui tests/page tests/js/theme.test.mjs tests/js/load-order.test.mjs`.

---

### Task 22: Devices menu and Settings

**Files:**
- Create: `web/rules/best-available.js`, `web/ui/devices-menu.js`, `web/ui/settings.js`
- Modify: `web/index.html` (one `<script src>` per new page file, in the load order of the layout section; Task 21's `load-order.test.mjs` fails until it is done)
- Test: `tests/js/best-available.test.mjs`, `tests/page/test_devices.py`, `tests/page/test_settings.py`

**Interfaces:**
- `ttwui.rules.bestAvailable({devices: {id, reachable, locked, running: string[], npuFree: number|null}[], model: string|null}) -> {device: string|null, why: string}`. The rule is the default of the UI design, "Open questions for the owner": a reachable, unlocked device that has the model loaded; if none has it, the device with the most room (`npuFree`). **Lead default (gap 2):** a tie goes to the first in the saved order; no reachable device gives `device: null`. Source: UI design (a ttwui rule, `-C best (proposed)`; ttt has none).
- Devices menu (layout `DevicesMenu.html`): lists each saved device with its state: `ready`, `loading`, `locked`, `not reachable` (from `GET /models/running` and the 502 of Task 17). The first choice is Best available and the default. **Lead default (gap 2):** a pinned device that is down or locked shows its own error (Task 24) and the page does not send the request to another device.
- Settings (layout `Settings.html`): theme (seven), mode (Auto, Light, Dark), `askBeforeModelChange`, keys (lock after `lockMinutes`, lock now, change the passphrase), devices (add, change, remove; a remove asks a confirm). Left out in version one: the Restore row and the Connection section (UI design).

- [ ] **Step 1: Write failing tests.** Node: `a device with the model loaded beats one with more room`; `with none loaded the device with the most room wins`; `a tie goes to the first saved`; `a locked or unreachable device is never chosen`; `no reachable device gives null`. Page (both browsers, three origins): `with two stub devices saved, a pinned device receives the next request and the other receives none` (Done when); `a pinned device that is down shows its error and the other device gets no request` (gap 2); `states read ready, loading, locked and not reachable from the stub`; `theme, mode and lock time survive a reload` (Done when); `change passphrase re-seals: the old one no longer unlocks`; `a new passphrase of 7 characters is refused and the message does not contain it`; `the passphrase change form shows the same lost-passphrase text`; `remove asks for a confirm and removes the backend only`; `lock now locks and the Unlock screen shows`; `add a device runs the connection test and saves it; change updates its address and key`; `no text says static mode or server mode`.
- [ ] **Step 2: Run** `node --test tests/js/best-available.test.mjs` and `python3 -m pytest tests/page/test_devices.py tests/page/test_settings.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement** the rule and the two views.
- [ ] **Step 4: Run** the same commands. Expected: all pass.
- [ ] **Step 5: Commit** `web/index.html web/rules/best-available.js web/ui/devices-menu.js web/ui/settings.js tests/js/best-available.test.mjs tests/page/test_devices.py tests/page/test_settings.py`.

---

### Task 23: Options sheet

**Files:**
- Create: `web/ui/options-sheet.js`
- Modify: `web/index.html` (one `<script src>` per new page file, in the load order of the layout section; Task 21's `load-order.test.mjs` fails until it is done)
- Test: `tests/js/options.test.mjs`, `tests/page/test_options.py`

**Interfaces:**
- Layouts: `MessageOptions.html`, `OptionsMenus.html`. Sections collapse. Model and Switches start open; Limits starts closed. The Model list has two groups: roles for chat, then models by device; each model is marked loaded or not loaded (from Task 17). Switches in version one: Think first and Record in the thread. Limits: Longest answer (default 1200), Timeout (default 60), When an answer is cut (`ok|warn|error|fail`, default `error`). "Keep these for the rest of this thread" stores the options on the thread record (Task 19). Left out: Attach, Send-as, agent, MCP capabilities, Use MCP, Restore (UI design).
- `ttwui.ui.options.effective(settings, threadOptions, perMessage) -> object` (pure: the per-message value wins, then the thread's, then the settings default).
- Think first is disabled when the chosen model has `thinking.toggleable === false` (Task 17). **Lead default:** Think first on sends `enable_thinking: true` only when the model's `enabled_by_default` is false; off sends `enable_thinking: false` at the top level of `chat_template_kwargs` (UI design, Controls; TTt `docs/device-api.md` section 5b).

- [ ] **Step 1: Write failing tests.** Node: `per-message beats thread beats settings`; `Think first is disabled for toggleable false`. Page (both browsers; stub `last_body` aid): `each control changes the next request as the Controls table says` (Done when): Model sends the model id in the body, a role is turned into an id from the role map; Think first off sends `chat_template_kwargs.enable_thinking false` at the top level; Longest answer sends `max_tokens`; Timeout aborts the request after N seconds (use `/__test/slow` with a 1 s timeout); When an answer is cut changes how `cut/model` shows; Record off writes nothing to the store; `Keep these for the rest of this thread` stores the options and a reload shows them; `the Model list shows loaded and not loaded from the stub`; `Limits starts closed`.
- [ ] **Step 2: Run** `node --test tests/js/options.test.mjs` and `python3 -m pytest tests/page/test_options.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement the sheet** as plain DOM, text through `textContent`.
- [ ] **Step 4: Run** the same commands. Expected: all pass.
- [ ] **Step 5: Commit** `web/index.html web/ui/options-sheet.js tests/js/options.test.mjs tests/page/test_options.py`.

---

### Task 24: Errors and Confirm a load

**Files:**
- Create: `web/ui/errors.js`, `web/ui/confirm-load.js`
- Modify: `web/index.html` (one `<script src>` per new page file, in the load order of the layout section; Task 21's `load-order.test.mjs` fails until it is done)
- Test: `tests/js/errors.test.mjs`, `tests/page/test_errors.py`, `tests/page/test_confirm_load.py`

**Interfaces:**
- Layouts: `Errors.html`, `ConfirmLoad.html`. Wording and buttons come from the layout, except text that names a mode (dropped) and the limit (show the limit in effect; the layout's 512 is an example). Each message says what happened, on which device, and one next step; none shows a bare status code (Rules the code must keep).
- `ttwui.ui.errors = {classify(err, evidence) -> {id: 1..10, device, ...}, render(root, id, data)}`. `classify` maps the codes of Tasks 15 to 19. Ten messages: the nine of the layout and the locked device of the UI design. The rule of the layout for 1 and 2 holds: if a model route on the device answers and another route fails, show message 2; if both fail, show message 1. Message 2 is worded as a route that the browser blocks, with no mode name.
- Each message is forced by a stub behaviour (gap 6, answered): 1 a closed port; 2 a route of a class with no CORS under the `direct` method; 3 `busy/model` (429); 4 `cut/model` (the action "Continue with N tokens" raises the limit to 4 times the limit in effect, capped at 32768; **lead default**: the layout shows 512 to 2048); 5 a wrong key (401); 6 a wrong passphrase; 7 `drop/model` or `err/model`; 8 `noload/model`; 9 the browser store cleared; 10 the locked stub (502), with one button that sends the key to the unlock route through the `unlock` record and then tries the request again. The click is the confirmation for `unlock` (its `ctx.confirm` returns true from the button).
- Confirm a load (UI design, Confirm a load): shown when the chosen model is not loaded and `askBeforeModelChange` says to ask (Task 20). Names the model that will be unloaded (from `unload_candidate`). Shows load progress from `start/stream`. Cancel aborts (Task 18). Done when a message to a model that is not loaded shows the sheet, then the answer.

- [ ] **Step 1: Write failing tests.** Node: `classify gives each of the ten ids from its code`; `1 versus 2 follows the layout rule`; `no message text holds a bare status number or a mode name`. Page, both browsers: one test for each of the ten forced cases above, naming the stub behaviour; `the limit shown in message 4 is the limit in effect, not 512`; `the locked-device button unlocks and then the request is sent again and answered` (run with the stub's `cors_classes` account class true on the `file` and `http` origins, where the method is `direct`, and with the default on the `serve` origin; unlock route); `with the account class false on a direct origin, the unlock click shows message 2, not a blank view`; `confirm load names the model that would be unloaded`; `Cancel sends no start` (stub `requests`); `declining the load sends no start`; `message 9 shows after the browser store is cleared`; `the askBeforeModelChange setting changes the sheet: unload asks only when a model would be unloaded, always asks on every load`.
- [ ] **Step 2: Run** `node --test tests/js/errors.test.mjs` and `python3 -m pytest tests/page/test_errors.py tests/page/test_confirm_load.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement both files.**
- [ ] **Step 4: Run** the same commands. Expected: all pass.
- [ ] **Step 5: Commit** `web/index.html web/ui/errors.js web/ui/confirm-load.js tests/js/errors.test.mjs tests/page/test_errors.py tests/page/test_confirm_load.py`.

---

### Task 25: Chat thread

**Files:**
- Create: `web/ui/chat-view.js`, `web/ui/thread-list.js`
- Modify: `web/index.html` (one `<script src>` per new page file, in the load order of the layout section; Task 21's `load-order.test.mjs` fails until it is done)
- Test: `tests/page/test_chat.py`

**Interfaces:**
- Layouts: `Main.html` (desktop), `ThreadPhone.html` (phone). Top bar, side panel with the thread list (one icon opens and closes it; closed at phone width). Composer: Options icon, text field, Send icon; Send becomes Stop while a request runs. Each answer has a footer (device, model, time), Copy and Run again. The summary line under the composer shows the model, the device choice and the record state. Leave out Attach and Send-as.
- Thread list: new, open, rename, delete. **Lead default (gap 1):** Copy sends nothing; Run again sends the last user record again with the options in effect; new, rename and delete are store calls with no device call; a delete asks a confirm (Rules the code must keep).
- Ids (**lead default**): `#thread-list` items `[data-thread="<id>"]`, `#thread-new`, `#thread-rename`, `#thread-remove`, `#chat-input`, `#chat-send` (becomes `#chat-stop`), records `.rec[data-kind="user|answer|error"]`, `.copy`, `.rerun`, `#summary`.
- One request at a time to a device (Task 13). The view calls `runTool(chat)` (Task 19) and the errors of Task 24.

- [ ] **Step 1: Write failing page tests** (both browsers, three origins): `a thread streams in pieces and keeps both records`; `a five-turn thread survives a page reload after unlock` (Done when); `Stop ends a long answer within two seconds and the stub saw an interrupt` (Done when; use `/__test/slow`); `the second turn sends the first turn's records` (stub `last_body`); `Run again sends the last user text again with the same options`; `Copy puts the answer text on the clipboard and sends no request`; `an exchange with Record off is not in storage after a reload and shows a "not recorded" mark until then`; `a cut answer shows message 4 with the limit in effect`; `trunc/model shows message 7, not a finished answer` (Review Focus 3); `empty/model says the model reasoned for the whole budget` (Review Focus 5); `phone (phone): at 390 px on the https serve origin, the thread streams from an http stub device, and the thread list starts closed (UI design, Chat thread)`; `on the https origin with the direct method, a call to the http stub is blocked by the browser (mixed content) and message 2 shows`; `a key typed in the prompt is not in the stub's chat body` (`last_body` of Task 9b; `requests` holds `body_len` only); `two sends to one device wait one after the other and the second shows waiting` (direct method) and `through the serve origin the server queues instead`; `thread text is in no storage unsealed` (scan localStorage and IndexedDB for the message text); `each answer has a footer with device, model and time, and #summary shows the model, the device choice and the record state`; `open switches to another thread and shows its records`; `rename and delete change the store only (the stub sees no request)`; `delete asks for a confirm`; `model output is shown as text, never as markup` (an answer holding `<img src=x onerror=...>` creates no element).
- [ ] **Step 2: Run** `python3 -m pytest tests/page/test_chat.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement the view.** Render pieces with `textContent`, never `innerHTML` (model output is untrusted).
- [ ] **Step 4: Run** the same command. Expected: all pass.
- [ ] **Step 5: Commit** `web/index.html web/ui/chat-view.js web/ui/thread-list.js tests/page/test_chat.py`.

---

### Task 26: Full matrix, README, and the release check

**Files:**
- Modify: `README.md` (status line, how to open the page from disk or with `ttwui-serve`, how to run the tests; no host, address or key; no mode names)
- Test: `tests/py/test_public_repo.py`, `tests/py/test_no_mode_names.py`, `tests/page/test_a11y.py`

**Interfaces:**
- `test_public_repo.py` scans every tracked file (`git ls-files`) and fails on: any string matching a private IPv4 range other than `127.0.0.1`; the strings of the forbidden words listed in the file itself as regular expressions built from character classes (so the test file does not hold the words); `x-woollama-caller`; `woollama` token assignments; `Authorization: Bearer ` followed by anything but the fake key or a placeholder; the two forbidden `TTt` script names (`resolve-device-ip`, `run-pcsvr`) outside this plan and the global constraints that name them; and, in `web/` outside `web/state/src/`, any `import` or `export` statement, `import(`, or `type="module"` (design 5 note).
- `test_no_mode_names.py` (the revision of 2026-12-31): in `web/`, `bin/`, `README.md` and `tests/page`, none of `static mode`, `server mode`, `detectMode`, `canRun`, `mode-switch`, `needs server`. The layouts under `docs/design/layouts/` are not scanned: they stay as they came.

- `test_a11y.py` (UI design, Build constraints; both browsers, 390 px and desktop): `every button, link and input on First run, Unlock, Chat thread, Options sheet, Devices menu, Settings and Errors has a hit area of 44 px or more`; `keyboard focus shows a visible outline or ring on each of them`; `every icon-only button has an accessible name and a title`.
- README line (a stop-gap until Task 27 lands, not a guard: Task 8 still lets `ttwui-serve` bind a non-loopback address with a certificate and a password file and no target allowlist): `ttwui-serve` is for the loopback address only; test: the README holds that sentence and says it is a stop-gap.
- [ ] **Step 1: Write the failing tests** as above. If `test_public_repo.py` passes at once, add a planted-string case (a temp git repo with a bad line) to prove it can fail. For `test_no_mode_names.py`, plant a line `canRun` in a temp copy and assert the test fails on it.
- [ ] **Step 2: Run** `python3 -m pytest tests/py/test_public_repo.py tests/py/test_no_mode_names.py tests/page/test_a11y.py -v`. Expected: FAIL on the planted cases, or PASS with the planted cases failing as designed.
- [ ] **Step 3: Update `README.md`** and fix anything the scans find.
- [ ] **Step 4: Run the whole suite**: `python3 -m pytest tests/py tests/page -q && node --test tests/js/`. Expected: all pass; the pytest summary line names tests in both browsers and on all three origins (check the count is not zero and no test is skipped for a browser; read the summary, a green run with `0 passed` is not a pass).
- [ ] **Step 5: Write the version one check list** in the commit message: which tests ran, in which browsers, from which origins; what was not measured (a real device, the real route classes of Task 9b, Safari, the host app and Tiiny app methods).
- [ ] **Step 6: Commit** `README.md tests/py/test_public_repo.py tests/py/test_no_mode_names.py tests/page/test_a11y.py`.

---

## Later batches (listed only; not detailed here)

Each is a task or a group for a later plan revision. Order: (a), then (d); (b) and (c) are independent of each other. Until (a) lands, `ttwui-serve` runs on the loopback address only (Task 26 README line).

- **(a) Task 27, `ttwui-serve` operator target allowlist.** A repeatable `--allow-target` flag. `ttwui-serve` listens on a non-loopback address only with at least one. A request whose `X-Ttwui-Target` is not in the list gets 403. (A security review asked for it; it closes the open-target point of PR 7.)
- **(b) Task 29, the small host app** (UI design method b; for example a PHP script that serves the page with the right CORS headers and takes parameters). It does not wait for Task 28. It carries two security requirements: (i) it writes only to a named allowlist of files and never outside the ttt config directory, needs the same key or passphrase proof as the page, and is not reachable from other origins; (ii) its CORS reply names the page's own origin (no `*`, no echo of the request's `Origin`), no credentials for other origins, and its parameters are checked against a fixed list.
- **(c) Task 28, research: Tiiny apps and agents** (UI design method c). What a Tiiny app or agent is, and its route to the device. Output: a short note in `docs/`. It decides whether method (c) can be built, and it must restate requirements (i) and (ii) for the app side before any code.
- **(d) Task 30, the Status dashboard (tttui).** The `dashboard` and `fits` records, the Status layouts, the system routes through a cross-origin method. The old Task 22 text (NPU sum, `need_update`, per-device error) is the starting point.
- Also later, not new: Tools mode (`ask`, `ocr`, `say`, `asr`, `embed`, `rerank`, `classify`), Manage (models, roles, agents, templates, MCP capabilities, stores), Attach and Send-as, Save to a store, Restore the earlier model.


## Self-Review

- **Revision 2026-12-31.** The bullets below describe the plan of 2026-12-30. Where they name modes, the dashboard, `fits`, `ask`, Task 22 (dashboard) or the Models, Fits and Ask views, the "Revision 2026-12-31" section above replaces them. Spec coverage now follows the UI design: First run and Unlock (21), Devices menu and Settings (22), Options sheet (23), Errors and Confirm a load (24), Chat thread (25), the state and manifest (20), transport (15, 15b), records (9), route classes (9b). modes to store collections are in the table above, each with its task.

- **Spec coverage.** Section 4 measurement: Task 1 (run vs stub in Task 2). 6.1 transport: 15, 21. 6.2 rules: grammar 4, redirect 5, queue 6, log and retention 7, listen/https/password 8, allowlist 10; the Caddy/nginx snippet bullet is not planned (see Gaps). 6.3 woollama: out of phase 1. 6.4 records and runner: 9, 16. 7 rules 1–7: 11, 12 (rules 2, 3), 13 (rules 4, 5), 14, rule 7 in Task 9; the stub 11 and page tests 21–25. 8 phase 1 tools: 17, 18, 19, 22. 9 state: 20. 10 dashboard: 22; badge dropped. 11 testing: stub 2, serve tests 3–10, page tests 21–25, no profile left behind (every test makes its own context).
- **Type consistency.** (Names live on `ttwui`, see the layout section.) `thinkFast().fragment`, `answerCut().exitCode`, `loadBeforeUse().action`, `makeQueue().run`, `readSse`, `deviceJson`, `streamChat`, `ensureLoaded` and `State.threads.get/put` are each defined in one task and used by name in later ones.
- **Gaps and decisions I could not settle from the spec** (also in the report):
  1. Task 1 needs the stub (Task 2): the run step is at the end of Task 2.
  2. "Depth-1 queue" is read as one running plus one waiting, a third gets 429. The page queue, used when the method does not queue, is unbounded FIFO (like `ttt`'s lock).
  3. Resolved on 2026-12-30: `module_script_loads` was false on a Chromium `file:` page (PR 1), so the page uses classic scripts (design 5 note; this plan's layout section). Task 2b adds `classic_script_loads` to the measurement as the oracle for the new layout.
  4. `/statistics/week_usage` is not under the two prefixes the spec calls system routes; the plan treats it as one (it needs a cross-origin method) because it is not measured as CORS-enabled.
  5. The Caddy and nginx sample snippet (design 6.2, last bullet) is not planned: it has no test and the header-named upstream needs a measurement first.
  6. Allowlist rules include `POST /models/{model}/start` because `ask` can load (design 7, rule 4); that makes the proxy able to start any model for any backend the page names.
7. Decisions of the 2026-12-30 revision (the owner said classic scripts and a wrapper for utote.js; the rest is the planner's): the namespace is `globalThis.ttwui`; JSON data reaches the page through a generated `web/data.js` (a `file:` page cannot fetch JSON); the utote copies stay unedited in `web/state/src/` and a stdlib script generates the classic wrapper (a generated, committed file, never run to load the page); tool lookup is `ttwui.tools.<name>` in place of `import()`. Cost if wrong: the generated files can drift (tests compare them with the generators), and the wrapper may meet a utote construct it refuses (Task 20 stops and reports).
