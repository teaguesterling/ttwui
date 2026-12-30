# ttwui Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build phase 1 of ttwui: backend list and key entry, dashboard, `models`, `fits`, streamed `ask` and `chat`, in static mode (model routes) and server mode (`ttwui-serve`, system routes).

**Architecture:** A page of plain ES modules (no build) sends every backend request through one transport function. Tools are JSON records plus hand-written `run(params, ctx)` functions. Each copied `ttt` rule is its own module with one exported function. `ttwui-serve` is one Python standard-library file. State lives in a copied utote.js with sealed collections.

**Tech Stack:** Python 3.10+ (standard library, `pytest`), Node 18 `node --test` for JS unit tests, Playwright for Python for page tests, plain ES modules.

**Spec:** `docs/superpowers/specs/2026-12-29-ttwui-design.md` at commit 434610f. Read all of it first. It is the contract. This plan does not change it.

## Global Constraints

- Public repo (design 12): no host name, address, device serial, personal name or session link anywhere. The example device is `kitchen`. Test servers bind `127.0.0.1` on a free port.
- No real key anywhere (design 3). Tests use the fixed fake key `test-key-kitchen-0000` and the fake page password `test-password-1`.
- License MIT (design 12). The copied utote.js files keep Apache-2.0 (design 9).
- No build step to run the page (design 3, 12). Dev tools (pytest, Playwright) are fine.
- Python 3.10 or later, standard library only for `bin/ttwui-serve` (design 6.2).
- `ttwui-serve` listens on `127.0.0.1` by default; keeps no key after a request (design 6.2, 3).
- Phase 1 tools are `models`, `fits`, `ask`, `chat`, plus the dashboard (design 8). `image`, attachments, `load`/`unload` tools and woollama are not in phase 1. Until TTt PR 65 merges, no tool takes a file attachment (design 7, rule 7).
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
web/package.json                {"type":"module"} so node can import the page modules
web/index.html, web/app.js      entry, boot, mode choice
web/datastore.json              utote manifest (9)
web/backends/{transport,sse,address}.js
web/rules/{resolve-model,think-fast,answer-cut,load-before-use,one-at-a-time,scrub}.js
web/rules/data/{roles,scrub-names}.json
web/tools/{schema,runner,ensure-loaded,models,fits,ask,chat,dashboard}.js
web/tools/records/{models,fits,ask,chat,dashboard}.json
web/state/{adapter,unlock,local-provider}.js, LICENSE-utote, NOTICE-utote.md, PINNED.md, store.js
web/ui/{shell,backends-view,dashboard-view,models-view,fits-view,ask-view,chat-view}.js
```

## Review Focus

Spec-implied cases that no spec line tests. Each has a test in the task named after it.

1. A model id holds `/` (`Qwen/Qwen3-8B`). It travels as `%2F` through transport, allowlist and the stub. Tasks 10, 15, 17.
2. The device answers 401 (wrong or pasted-with-spaces key). The page says "key rejected" for that backend, never a blank view; a key with spaces or a newline is trimmed, one with a control character is refused (source: `check_key`). Tasks 15, 21.
3. A stream ends with no `finish_reason` and no `[DONE]`, or the device reports an error event. The page shows an error, not a partial answer as complete (source: `Device.stream`). Task 18.
4. One device is down (502, timeout, refused) while another answers. The dashboard shows a per-device error and still draws the other. Task 22.
5. The model answers with only `reasoning_content` and no `content` (source: `Device.ask`). The page says so and offers more tokens or an Instruct model. Task 18.

---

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

### Task 3: `ttwui-serve` skeleton

**Files:**
- Create: `bin/ttwui-serve`, `web/index.html` (placeholder: `<title>ttwui</title>`)
- Test: `tests/py/test_serve_basic.py`; modify `tests/py/conftest.py` (add `serve_module()` that loads `bin/ttwui-serve` with `importlib.machinery.SourceFileLoader`, and a `serve` fixture)

**Interfaces:**
- Produces: `make_server(web_dir: str, host: str = "127.0.0.1", port: int = 0, **options) -> ThreadingHTTPServer`; `main(argv: list[str]) -> int`; module constant `PROXY_PREFIX = "/proxy/"`.
- Behaviour: `GET /` and any file under `web_dir` is served (no path escape). `GET /proxy/` answers 200 `{"ttwui_serve": "ok"}` (the page's mode probe, design 6.1). `<METHOD> /proxy/<backend-id>/<path>` forwards to the host in `X-Ttwui-Target`, with `Authorization` and `Content-Type` unchanged, and streams the upstream body back chunk by chunk (SSE works). `backend-id` is a label only (`[A-Za-z0-9_-]{1,64}`, else 400).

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
- Create: `web/package.json` (`{"private":true,"type":"module"}`), `web/tools/schema.js`, `web/tools/records/{models,fits,ask,chat,dashboard}.json`
- Test: `tests/js/schema.test.mjs`

**Interfaces:**
- Produces: `validateRecord(rec: object) -> string[]` (error messages, empty when valid); `effectOf(rec) -> "read"|"infer"|"control"` (any other value gives `"control"`); `loadAll(dir) -> object[]` for Node tests.
- Record rules (design 6.4): required `name`, `title`, `params[]`, `run.{module,function}`, `calls[]` (each `{method, base: "v1"|"mgmt", path}`), `effect`, `stream: "none"|"sse"`, `needs: "model-routes"|"system-routes"`, `backends: ["device"]`; optional `returns`, `binary`, `ttt`. A param has `name`, `type` in `str|int|float|bool|bytes|list` or `choices`, optional `format`, `help`, `min`, `max`, `default`, `required`.
- Records, phase 1:
  - `models`: `effect read`, calls `GET v1 /models`, `GET mgmt /models/`, `GET mgmt /models/running`; `needs model-routes`.
  - `fits`: param `model` (`str`, `format model-id`, required); calls `GET mgmt /models/{model}/unload_candidate`, `GET mgmt /models/running`; `effect read`; `returns fit-report`.
  - `ask`: params `prompt` (str, required), `model` (str, format `model-id`, default null), `mode` (choices `default|think|no-think|fast`, default `default`), `max_tokens` (int, min 1, max 32768, default null); calls `GET v1 /models`, `GET mgmt /models/`, `GET mgmt /models/running`, `GET mgmt /models/{model}/unload_candidate`, `POST mgmt /models/{model}/start`, `POST v1 /chat/completions`; `effect infer`; `stream sse`.
  - `chat`: same as `ask` plus `thread` (str, format `thread-id`); `effect infer`; `stream sse`.
  - `dashboard`: calls `GET mgmt /models/`, `GET mgmt /models/running`, `GET mgmt /models/npu/status`, `GET mgmt /models/storage`, `GET mgmt /sys/storage`, `GET mgmt /statistics/week_usage`; `effect read`; `needs system-routes`.

- [ ] **Step 1: Write failing tests** (`node --test tests/js/schema.test.mjs`):
  - `every phase 1 record validates`.
  - `a record missing run.module is invalid`; `base other than v1 or mgmt is invalid`; `type outside the set is invalid`.
  - `effectOf maps an unknown value to control` and `read/infer/control stay as they are` (design 6.4).
  - `the page treats a missing effect as control`.
  - `no phase 1 record takes bytes input or a file param` (design 7, rule 7, until TTt PR 65 merges).
  - `only the dashboard needs system-routes`.
  - `every calls path starting with /sys is system-routes` (design 4).
- [ ] **Step 2: Run** `node --test tests/js/schema.test.mjs`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement `schema.js` and write the five records** with the values above. Take any route path not listed here from TTt `docs/device-api.md` at 8bb899e (design 13).
- [ ] **Step 4: Run** `node --test tests/js/schema.test.mjs`. Expected: all pass.
- [ ] **Step 5: Commit** `web/package.json web/tools tests/js/schema.test.mjs`.

---

### Task 10: Rule — path allowlist from tool records

**Files:**
- Modify: `bin/ttwui-serve`
- Test: `tests/py/test_serve_allowlist.py`

**Interfaces:**
- Produces: `load_allowlist(records_dir: str) -> Allowlist`; `Allowlist.allows(method: str, path: str) -> bool`. Each `calls` entry becomes a rule: `base v1` → prefix `/v1`, `base mgmt` → `/api/v1`, then `path`; `{name}` matches one path segment of `[^/]+` in the still-encoded path (so `Qwen%2FQwen3-8B` matches). Method must equal. Nothing else is allowed. `make_server(..., records_dir=...)` defaults to `<web_dir>/tools/records`. A disallowed path gives 403 `{"error":"path_not_allowed"}` and the stub sees no request.
- Reject before matching: any path with `..` or `.` segments (also percent-encoded `%2e`), an encoded slash inside a non-template segment, `//`, a NUL or control character, a query key that the rule does not list (no rule lists a key, except `start_date` on `statistics/week_usage`).

- [ ] **Step 1: Write failing tests**:
  - `test_allows_each_call_of_each_record` (generated from the records: every `calls` entry, with `{model}` filled by `Qwen%2FQwen3-8B`, is allowed).
  - `test_model_id_with_encoded_slash_matches_one_segment`; `test_unencoded_slash_in_model_segment_is_denied`.
  - `test_method_must_match` (POST `/v1/models` denied).
  - `test_unlisted_routes_denied`: `/api/v1/models/Qwen%2FQwen3-8B/stop`, `/api/v1/models/unload_all`, `/api/v1/models/x/download`, `/api/services`, `/health`, `/` under proxy.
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
- Create: `web/rules/resolve-model.js`, `web/rules/data/roles.json`
- Test: `tests/js/resolve-model.test.mjs`

**Interfaces:**
- Produces: `resolveModel(name: string, installed: string[], opts?: {aliases?: Record<string,string>, chatFirst?: string, label?: string}) -> string`. Throws `Error` with `.code === "not-installed"`.
- `roles.json` holds `ROLES`, `SAME_AS`, `CHAT_ROLES`, `LISTED_ROLES` copied verbatim from `bin/tiinylib.py` at 8bb899e (lines 56–92), plus `"source": "TTt 8bb899e bin/tiinylib.py"`. Get them with `git -C ~/Projects/TTt show 8bb899e:bin/tiinylib.py`.
- Behaviour: a user alias wins; a name that is not a role passes unchanged; a role picks the first of `roles(role)` that is installed, where `roles(role)` is `[chatFirst]` (only if `role` is in `CHAT_ROLES`) followed by `ROLES[SAME_AS[role] ?? role]`; none installed throws `no <role> model on <label>: <first> is not installed, nor any other`.

- [ ] **Step 1: Write failing tests** (names end with the source):
  - `a role picks the first installed model in list order — source: Device.pick`.
  - `a model id passes unchanged — source: Device.resolve_model`.
  - `an alias beats a role — source: user_alias`.
  - `instruct means fast and speech means asr — source: SAME_AS, Device.roles`.
  - `chatFirst leads only for fast, coder and ocr — source: Device.roles, CHAT_ROLES`.
  - `no installed model for a role throws not-installed naming the first candidate — source: Device.resolve_model`.
  - `roles.json equals the pinned values — source: ROLES`: assert `ROLES.fast[0] === "Qwen/Qwen3.6-35B-A3B-Turbo"`, `Object.keys(ROLES)` has 13 keys, `ROLES.classify[0] === "vllm-sr/d3-lite"`, `VOICES` is not needed.
- [ ] **Step 2: Run** `node --test tests/js/resolve-model.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** the module and copy the data file.
- [ ] **Step 4: Run** the same command. Expected: all pass.
- [ ] **Step 5: Commit** `web/rules/resolve-model.js web/rules/data/roles.json tests/js/resolve-model.test.mjs`.

---

### Task 12: Rules — think/fast and the answer-cut

**Files:**
- Create: `web/rules/think-fast.js`, `web/rules/answer-cut.js`
- Test: `tests/js/think-fast.test.mjs`, `tests/js/answer-cut.test.mjs`

**Interfaces:**
- `thinkFast({command: "ask"|"chat", mode: "default"|"think"|"no-think"|"fast", maxTokens?: number}) -> {think: boolean|null, role: "smart"|"fast"|null, maxTokens: number, fragment: object}`.
  - `think` mode: `think true`, role `smart`; `no-think`: `think false`, role `null`; `fast`: `think false`, role `fast`; `default`: `ask` gives `think false`, `chat` gives `think null`.
  - Default `maxTokens`: `ask` 1200, or 16384 when `think`; `chat` 4096, or 16384 when `think`. A given `maxTokens` wins, never raised.
  - `fragment`: `{}` when `think` is null; `{chat_template_kwargs:{enable_thinking:<think>}}` otherwise, and also `enable_thinking: false` when `think` is false.
- `answerCut({finishReason: string|null, limit: number, hasContent: boolean, level?: "ok"|"warn"|"error"|"fail"}) -> {cut: boolean, level: string, exitCode: 0|4, notice: string|null}`. Cut means `finishReason === "length"` with content. Default level `error`. Level `ok`: `notice null`, `exitCode 0`. `warn`: notice, `exitCode 0`. `error` and `fail`: notice and `exitCode 4`. Notice text: `the answer stops at the limit of <limit> tokens. Give more with --max-tokens.` with `--max-tokens` replaced by `a higher max_tokens`. An unknown level counts as `error`.

- [ ] **Step 1: Write failing tests**, names ending with sources:
  - think-fast: `ask default is 1200 and thinking off — source: bin/ttt ask (MAXTOK), Device.chat`; `think raises ask to 16384 — source: bin/ttt line 466`; `chat default is 4096 and 16384 with think — source: bin/ttt chat`; `the last of think, no-think and fast wins is one mode value — source: bin/ttt flag parsing (--fast, --smart)`; `fast sets role fast and think false`; `a given maxTokens is kept even above or below the default — source: tiinylib.max_tokens`; `thinking off sends both spellings — source: Device.chat`; `default chat sends no thinking field — source: Device.stream`.
  - answer-cut: `length with content is cut and exits 4 at the default level — source: cutoff, cut_warning, cut_exit`; `level ok is silent`; `level warn notes without the code`; `unknown level means error — source: cutoff`; `stop is not cut`; `length with no content is not a cut (an empty answer is another error) — source: Device.ask`.
- [ ] **Step 2: Run** `node --test tests/js/think-fast.test.mjs tests/js/answer-cut.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement both modules**, one exported function each.
- [ ] **Step 4: Run** the same command. Expected: all pass.
- [ ] **Step 5: Commit** `web/rules/think-fast.js web/rules/answer-cut.js tests/js/think-fast.test.mjs tests/js/answer-cut.test.mjs`.

---

### Task 13: Rules — load before use, one request at a time

**Files:**
- Create: `web/rules/load-before-use.js`, `web/rules/one-at-a-time.js`
- Test: `tests/js/load-before-use.test.mjs`, `tests/js/one-at-a-time.test.mjs`

**Interfaces:**
- `loadBeforeUse({model: string, installed: string[], running: string[], candidate: object|null, instances?: object[]}) -> {action: "none"|"confirm-load"|"refuse", notice: string|null}`.
  - `model` in `running`: `none`. Not in `installed`: `refuse`, notice `<model> is not installed on this device` (source `Device.require_installed`; the page cannot download, design 3). Otherwise `confirm-load`. Notice when `candidate.unload_required` is true: `no room beside the loaded models: <model> needs <need>% of the NPU, so the device will unload <victim> (<share>%)`, with `?` for any unknown figure and `another model` when no candidate id (source `Device._no_room_notice`). When `unload_required` is false: `<model> fits beside the loaded models`. When `candidate` is `null` (the call failed): `the device did not say whether <model> fits beside the loaded models`.
- `makeQueue() -> {run<T>(key: string, fn: () => Promise<T>, opts?: {onWait?: () => void}): Promise<T>}`. Calls with the same key run one at a time in arrival order; `onWait` fires when a call has to wait; a failing `fn` frees the slot; different keys run in parallel.

- [ ] **Step 1: Write failing tests**, names ending with sources: `loaded model needs no load — source: ensure_service_model`; `not installed refuses — source: Device.require_installed`; `eviction notice names the victim and both shares — source: Device._no_room_notice`; `unknown figures show a question mark`; `no candidate answer says the device did not say`; `fit with no eviction says it fits`; queue: `same key runs in order — source: Device.lock`; `different keys overlap`; `onWait fires for the second call only`; `a rejected fn frees the slot`.
- [ ] **Step 2: Run** `node --test tests/js/load-before-use.test.mjs tests/js/one-at-a-time.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement both modules.**
- [ ] **Step 4: Run** the same command. Expected: all pass.
- [ ] **Step 5: Commit** `web/rules/load-before-use.js web/rules/one-at-a-time.js tests/js/load-before-use.test.mjs tests/js/one-at-a-time.test.mjs`.

---

### Task 14: Rule — scrub list for text sent to a model

**Files:**
- Create: `web/rules/scrub.js`, `web/rules/data/scrub-names.json`
- Test: `tests/js/scrub.test.mjs`

**Interfaces:**
- `scrub(text: string, environ: Record<string,string>, names?: ScrubNames) -> {text: string, found: string[]}`. `ScrubNames` is the parsed data file: `{patterns: [...], ownPrefixes: [...], min: 8, source: "TTt 8bb899e bin/tiinylib.py SECRET_NAMES"}` with the 13 `SECRET_NAMES` globs, `ownPrefixes` `["TTT_","TL_"]` and `min` 8. Behaviour as `tiinylib.scrub` and `secret_name`: values of length ≥ 8 whose variable name matches a pattern (case-insensitive glob, not for own-prefix names) are replaced by `[NAME]`, longest value first; `scheme://user:PASSWORD@host` becomes `scheme://user:[password]@host` and adds `a-password-in-a-URL` to `found`. `found` is sorted.
- The page builds `environ` from its backends: `KITCHEN_KEY` for a backend with id `kitchen` (id upper-cased, `-` to `_`).

- [ ] **Step 1: Write failing tests**, names ending with sources: `a secret value is replaced by its name — source: scrub`; `values shorter than 8 stay — source: SECRET_MIN`; `longest value is replaced first`; `name matching is case-insensitive globbing — source: secret_name`; `TTT_ names are never secrets`; `URL password is hidden and reported — source: URL_PASSWORD`; `found is sorted`; `scrub-names.json holds the 13 patterns — source: SECRET_NAMES`.
- [ ] **Step 2: Run** `node --test tests/js/scrub.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** with a glob-to-regex helper inside the module (no dependency); copy the data.
- [ ] **Step 4: Run** the same command. Expected: all pass. Then `node --test tests/js/` Expected: all pass.
- [ ] **Step 5: Commit** `web/rules/scrub.js web/rules/data/scrub-names.json tests/js/scrub.test.mjs`.

---

### Task 15: Transport, mode detection, SSE reader, address and key checks

**Files:**
- Create: `web/backends/transport.js`, `web/backends/sse.js`, `web/backends/address.js`
- Test: `tests/js/transport.test.mjs`, `tests/js/sse.test.mjs`, `tests/js/address.test.mjs`

**Interfaces:**
- `address.js`: `checkAddress(addr: string) -> string` (throws on a scheme, path, query, fragment, bad port or bad IPv6; same grammar as Task 4 and `ttt check_address`); `checkKey(key: string) -> string` (trimmed; throws `Error` with `.code "bad-key"` on a control or non-ASCII character; the message never holds the key; source `check_key`).
- `transport.js`: `makeTransport({mode: "static"|"server", fetchFn?: typeof fetch, queue?: Queue}) -> {mode, send(backend, req) -> Promise<Response>}`. `backend` is `{id, scheme, address, key}`. `req` is `{base: "v1"|"mgmt", method, path, body?, headers?, signal?, infer?: boolean}`. URL prefix `v1` → `/v1`, `mgmt` → `/api/v1`. Static: `fetch(<scheme>://<address><prefix><path>)` with `Authorization: Bearer <key>`. Server: `fetch("/proxy/<id><prefix><path>")` with `X-Ttwui-Target: <scheme>://<address>` and the same `Authorization`. `infer: true` requests go through the page queue (Task 13) keyed by `<scheme>://<address>` in static mode only (the server queues in server mode). A non-OK status 401 throws nothing here; callers read the status. A network failure throws `Error` with `.code "unreachable"`.
- `detectMode(fetchFn?, origin?) -> Promise<"static"|"server">`: `GET /proxy/` answering 200 JSON `{"ttwui_serve":"ok"}` gives `server`; anything else, including a throw or a non-JSON 200, gives `static`.
- `canRun(record, mode) -> {ok: boolean, why: string|null}`: a `system-routes` record in static mode gives `{ok:false, why:"needs server mode"}`.
- `sse.js`: `readSse(body: ReadableStream) -> AsyncGenerator<{event: string, data: string}>`: splits on blank lines, handles `\r\n`, a split inside a chunk, multi-line `data:`; does not stop at `[DONE]` (the caller does).

- [ ] **Step 1: Write failing tests**:
  - transport: `static builds the direct url and sends the bearer key`; `server builds the proxy url with the target header and no key in the url`; `a model id with a slash keeps %2F in both modes` (Review Focus 1); `an infer request waits behind another for the same device in static mode — source: Device.lock`; `a network error becomes code unreachable`; `a 401 is returned, not thrown`; `detectMode answers server only for the ttwui_serve body`; `canRun marks system-routes in static mode`.
  - sse: `parses events across chunk edges`; `handles CRLF`; `joins multi-line data`; `ignores comment lines`.
  - address: reuse the Task 4 accepted and rejected lists (same table, JS side); `checkKey trims spaces and a newline — source: check_key`; `checkKey refuses a control character without quoting the key`; `checkKey refuses non-ASCII`; `checkKey refuses a "Bearer " prefix` (Review Focus 2: the page adds the word itself).
- [ ] **Step 2: Run** `node --test tests/js/transport.test.mjs tests/js/sse.test.mjs tests/js/address.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement the three modules.** `readSse` uses `body.getReader()` and `TextDecoder` with `stream: true`.
- [ ] **Step 4: Run** the same command. Expected: all pass.
- [ ] **Step 5: Commit** `web/backends tests/js/transport.test.mjs tests/js/sse.test.mjs tests/js/address.test.mjs`.

---

### Task 16: Tool runner

**Files:**
- Create: `web/tools/runner.js`
- Test: `tests/js/runner.test.mjs`

**Interfaces:**
- Consumes: `validateRecord`, `effectOf` (Task 9); `canRun` (Task 15).
- Produces: `normalizeParams(record, raw: object) -> object` (applies defaults, coerces `int`/`float`/`bool` from strings, checks `required`, `min`, `max`, `choices`; throws `Error` with `.code "bad-param"` and the param name); `runTool(record, raw, ctx) -> Promise<any | AsyncIterable<any>>`. `ctx` is `{transport, backend, mode, rules, confirm: (message: string) => Promise<boolean>, signal?, root?: string}`. `runTool` checks `canRun(record, ctx.mode)` (throws `.code "needs-server-mode"`), normalizes, asks `ctx.confirm` first when `effectOf(record) === "control"` (refusal throws `.code "declined"`), then imports the module `record.run.module`, resolved against the web root (`ctx.root`, a URL; default the folder above `tools/`), and calls its export named `record.run.function` with `(params, ctx)`.

- [ ] **Step 1: Write failing tests** with a fake module folder: `defaults fill in`; `int from string`; `below min is bad-param naming the param`; `outside choices is bad-param`; `missing required is bad-param`; `a control tool asks confirm first and a no stops it before the module runs`; `an unknown effect is treated as control`; `system-routes record in static mode throws needs-server-mode`; `a stream tool returns an async iterable the caller can iterate`; `run is called with (params, ctx)`.
- [ ] **Step 2: Run** `node --test tests/js/runner.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command. Expected: all pass.
- [ ] **Step 5: Commit** `web/tools/runner.js tests/js/runner.test.mjs`.

---

### Task 17: Tools `models` and `fits`

**Files:**
- Create: `web/tools/models.js`, `web/tools/fits.js`
- Test: `tests/js/models-fits.test.mjs`

**Interfaces:**
- Consumes: `ctx.transport.send`, `resolveModel` (Task 11), `ctx.rules.resolveModel`.
- `models.run(params, ctx) -> Promise<{items: {id, installed: boolean, running: boolean, npuUsage: number|null, roles: string[]}[], roles: {role: string, model: string|null}[]}>`. Calls `GET /v1/models`, `GET /api/v1/models/`, `GET /api/v1/models/running` (the first three of `calls`). `roles` lists each of `LISTED_ROLES` resolved with `resolveModel` against the installed ids (`null` when none; never throws).
- `fits.run({model}, ctx) -> Promise<{model, loaded, npuRequired, npuAvailable, fits: boolean, wouldUnload: string[], text: string}>`. Resolves the name with `resolveModel`, calls `GET /api/v1/models/<encoded id>/unload_candidate` and `/models/running`. `text` is the `ttt fits` output (source `bin/tiiny-routes.py fits`): `<model>`; then `already loaded`, or `needs <n>% of the NPU, <m>% free` and `fits`, or `does not fit: loading it unloads` followed by one indented line per model (`another model` when the id is missing).

- [ ] **Step 1: Write failing tests** against a fake transport that returns the recorded shapes of Task 2:
  - `models joins installed, running and loaded npu share`; `models lists every listed role, null when not installed`; `a 401 raises an error with code key-rejected` (Review Focus 2).
  - `fits for a loaded model says already loaded — source: tiiny-routes.fits`; `fits that fits prints needs and free then fits`; `fits that evicts lists the model that would be unloaded`; `fits with a role name resolves it first — source: resolve_model`; `the id with a slash is requested as %2F` (Review Focus 1).
- [ ] **Step 2: Run** `node --test tests/js/models-fits.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement both tools.** A shared helper `deviceJson(ctx, base, path)` inside `models.js` is not allowed to be copied into `fits.js`; put it in `web/backends/device.js` (create) and import it in both. It throws `code "key-rejected"` on 401, `"unreachable"` on a network error, `"device-error"` with the status otherwise.
- [ ] **Step 4: Run** the same command. Expected: all pass.
- [ ] **Step 5: Commit** `web/tools/models.js web/tools/fits.js web/backends/device.js tests/js/models-fits.test.mjs`.

---

### Task 18: Tool `ask` (streamed)

**Files:**
- Create: `web/tools/ask.js`, `web/tools/ensure-loaded.js`
- Test: `tests/js/ask.test.mjs`

**Interfaces:**
- Consumes: `resolveModel`, `thinkFast`, `answerCut`, `loadBeforeUse`, `scrub`, `readSse`, `deviceJson`.
- `ensure-loaded.js`: `ensureLoaded(model: string, ctx, opts?: {pollMs?: number, limitMs?: number}) -> Promise<{loaded: boolean, notice: string|null}>`. Reads installed and running; asks `GET /models/<id>/unload_candidate`; builds the plan with `loadBeforeUse`; for `confirm-load` calls `ctx.confirm(notice)`; a yes sends `POST /models/<id>/start` and polls `running` every `pollMs` (default 3000) up to `limitMs` (default 180000) (source `_start_and_wait`); a no throws `.code "declined"`; a timeout throws `.code "load-timeout"` with the text `<model> did not report loaded within <n>s`.
- `ask.run({prompt, model, mode, max_tokens}, ctx) -> AsyncIterable<{type: "piece", text} | {type: "done", text, finishReason, cut: ReturnType<answerCut>, model, thinking}>`. Order: scrub the prompt with `ctx.environ` (replaced text is what is sent; `found` is yielded first as `{type: "scrubbed", names}` when not empty); pick the model (`model` param, else the loaded chat model, else `resolveModel("fast")` or `"smart"` per `thinkFast().role`); `ensureLoaded`; `POST /v1/chat/completions` with `stream: true`, `infer: true`, `max_tokens` and the `fragment` from `thinkFast`. Errors, each with its `.code`: `stream` for a stream that ends with no `finish_reason` and no `[DONE]` or carries an `error` payload or `event: error` (source `Device.stream`); `empty` for no content and no reasoning, and `reasoned-only` for no content with `reasoning_content` (source `Device.ask`: "the model reasoned for the whole budget and returned no answer"); `key-rejected` for 401.

- [ ] **Step 1: Write failing tests** with a fake transport and a scripted SSE body:
  - `a normal stream yields pieces then done with finishReason stop`.
  - `length finish yields done with cut.cut true and exitCode 4 — source: cut_warning`.
  - `a stream with no finish and no DONE throws code stream` and `an event: error throws code stream with the device's message` (Review Focus 3); `a chunk cut in half by the network is still read`.
  - `reasoning only throws reasoned-only` and `nothing at all throws empty` (Review Focus 5).
  - `mode think sends enable_thinking true and 16384`; `mode fast picks the fast role`.
  - `the key typed into the prompt is replaced by [KITCHEN_KEY] and a scrubbed event comes first — source: scrub`.
  - `ensureLoaded: a loaded model sends no start`; `not loaded and declined sends no start`; `not loaded and confirmed sends start then polls until running`; `a load that never shows up throws load-timeout (with pollMs 1, limitMs 20)`; `the eviction notice reaches confirm — source: _no_room_notice`.
  - `infer requests pass infer: true to the transport`.
- [ ] **Step 2: Run** `node --test tests/js/ask.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** `ask.js` is an `async function*`.
- [ ] **Step 4: Run** the same command. Expected: all pass.
- [ ] **Step 5: Commit** `web/tools/ask.js web/tools/ensure-loaded.js tests/js/ask.test.mjs`.

---

### Task 19: Tool `chat`

**Files:**
- Create: `web/tools/chat.js`
- Test: `tests/js/chat.test.mjs`

**Interfaces:**
- Consumes: `ask.js` internals. To avoid copying, extract from Task 18 a function `streamChat(messages, params, ctx) -> AsyncIterable` (same events as `ask`) exported from `ask.js`; `ask.run` calls it with one user message.
- `chat.run({prompt, thread, model, mode, max_tokens}, ctx)`: loads the thread from `ctx.threads.get(thread)` (shape `{backend, model, messages: {role, content}[]}`; a new thread when missing), appends the user message, streams with `streamChat` (`command: "chat"`, so default limit 4096), and on `done` appends the assistant message and calls `ctx.threads.put(thread, ...)`. A failed or cut stream does not append an assistant message (a cut one is kept with `cut: true` so the page can offer to raise the limit, design 7 rule 3). The thread keeps the messages scrubbed as sent.

- [ ] **Step 1: Write failing tests** (extend the fake transport of Task 18): `a new thread gets user then assistant messages`; `the second turn sends the earlier messages`; `a stream error leaves the thread with the user message only`; `a cut answer is stored with cut true`; `the default limit is 4096 and think raises it`; `the thread stores the model id it used`; `ask still passes its own tests` (rerun `tests/js/ask.test.mjs`).
- [ ] **Step 2: Run** `node --test tests/js/chat.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Extract `streamChat` (tests of Task 18 stay green), then implement `chat.js`.**
- [ ] **Step 4: Run** `node --test tests/js/`. Expected: all pass.
- [ ] **Step 5: Commit** `web/tools/chat.js web/tools/ask.js tests/js/chat.test.mjs`.

---

### Task 20: State in utote (copied, pinned)

**Files:**
- Create: `web/state/{adapter.js,unlock.js,local-provider.js}` (copies), `web/state/LICENSE-utote`, `web/state/NOTICE-utote.md`, `web/state/PINNED.md`, `web/datastore.json`, `web/state/store.js`
- Test: `tests/js/state.test.mjs`, `tests/py/test_state_pin.py`

**Interfaces:**
- Pin: datastore repo `~/Projects/datastore` at commit `b95fd801e3ea2cb0d9d938883b76ba7b1d859b0a`. Copy with `git -C ~/Projects/datastore show b95fd801e3ea2cb0d9d938883b76ba7b1d859b0a:clients/utote.js/<file>` for `adapter.js`, `unlock.js`, `local-provider.js` (utote.js 0.14.0), and `LICENSE` from the same commit to `LICENSE-utote`. Do not edit a copied file. `NOTICE-utote.md` states: copied from the datastore repository at that commit, Apache-2.0, unchanged, to be replaced by the published package when the utote lead publishes it (design 9). `PINNED.md` holds the commit, the three file names and the SHA-256 of each copy.
- `datastore.json` (manifest, design 9): `app "ttwui"`, `schema 1`, `needs.kv {}`, `needs.docs` with `backends` (`key "backends/{id}"`, sealed) and `threads` (`key "threads/{id}"`, sealed). Settings live in `kv`, unsealed. Check the exact manifest rules in `docs/guides/app-authors.md` §1 and §3a of the datastore repo.
- `store.js`: `openState({provider?: LocalProvider, password: string, create?: boolean}) -> Promise<State>`; `State` has `backends: {list(): Promise<Backend[]>, get(id), put(backend), remove(id)}`, `threads: {list(), get(id), put(id, thread), remove(id)}`, `settings: {get(name), set(name, value)}`, `lock()`. `Backend` is `{id, name, kind: "device", scheme: "http"|"https", address, key}`. The default provider is `LocalProvider(indexedDbBackend("ttwui"))`; tests pass `LocalProvider(memoryBackend())`. First run (`create: true`) calls `setUp`; later runs call `unlock` (read `unlock.js` exports `setUp`, `unlock`; the guide §3a gives the call shapes). With no store connected, the page works from this local provider (design 9).

- [ ] **Step 1: Write failing tests**:
  - `test_state_pin.py`: each copied file's SHA-256 equals the one in `PINNED.md`; `LICENSE-utote` starts with `Apache License`; `NOTICE-utote.md` names the commit; `PINNED.md` names `b95fd801e3ea2cb0d9d938883b76ba7b1d859b0a`.
  - `state.test.mjs` (set `globalThis.crypto = webcrypto` first; Node 18): `a backend round-trips through put and get`; `the memory backend holds no copy of the fake key in clear` (dump every stored value as text and assert `test-key-kitchen-0000` is absent); `a wrong password does not unlock`; `settings are plain kv`; `threads are sealed too`; `remove deletes`; `lock then get fails until unlock`.
- [ ] **Step 2: Run** `python3 -m pytest tests/py/test_state_pin.py -v` and `node --test tests/js/state.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Copy the files, write `PINNED.md` with `sha256sum`, write `datastore.json`, implement `store.js`.**
- [ ] **Step 4: Run** both commands. Expected: all pass.
- [ ] **Step 5: Commit** `web/state web/datastore.json tests/js/state.test.mjs tests/py/test_state_pin.py`.

---

### Task 21: Page shell, mode choice, backends view and key entry

**Files:**
- Create: `web/app.js`, `web/ui/shell.js`, `web/ui/backends-view.js`, `tests/page/conftest.py`
- Modify: `web/index.html` (links `datastore.json` as `<link rel="datastore-manifest">`, loads `app.js` as a module)
- Test: `tests/page/test_backends.py`

**Interfaces:**
- `tests/page/conftest.py`: fixtures `stub` (Task 2), `serve_url` (`make_server(web)` on a free port), `static_url` (`python -m http.server` equivalent on `127.0.0.1`, serving `web/`), `file_url` (`file://.../web/index.html`), and a `page_for(browser_name, where)` parametrization over `chromium`, `firefox` × `file`, `static`, `server`. Every test creates a new browser context (no profile left behind).
- Page contract (ids that the tests use): password dialog `#pw-set`, `#pw-unlock` with input `#password` and button `#password-go`; mode label `#mode` (`static` or `server`) with a switch `#mode-switch` (design 6.1: settings can force either mode); views by `<nav>` buttons `data-view="backends|dashboard|models|fits|ask|chat"`; backends view: inputs `#backend-name`, `#backend-address`, `#backend-key` (type password), select `#backend-scheme`, button `#backend-add`, list items `[data-backend="<id>"]` with status text `.backend-status` (`ok`, `key rejected`, `unreachable`) and button `.backend-remove`. A tool that the mode cannot run shows `needs server mode` on its nav button.
- Boot: `detectMode()` (Task 15) picks the mode; the settings page `#mode-switch` overrides it and stores `settings/mode`. `app.js` opens state with the password and builds the transport.

- [ ] **Step 1: Write failing page tests** (`python3 -m pytest tests/page/test_backends.py -v`), in both browsers and the three origins where the mode allows:
  - `first run asks for a password, then lists no backends`.
  - `adding a backend with the fake key lists it as ok` (address is the stub's `127.0.0.1:<port>`); `status reads key rejected for a wrong key` and `unreachable` for a closed port, each only on that backend (Review Focus 2, 4).
  - `a key with a trailing newline is accepted; one with a control character is refused with a message that does not hold the key`.
  - `the fake key is in no localStorage, sessionStorage or IndexedDB value` (scan every store of the context after adding; design 3 anti-goal) — and `a reload asks for the password and then lists the backend`.
  - `mode reads server on the serve origin and static on file and static origins`; `the switch forces static on the serve origin`.
  - `in static mode the dashboard button shows needs server mode`; `in server mode it does not`.
  - `the stub saw the key only in the Authorization header` (stub `requests` has `had_auth`, no key text).
- [ ] **Step 2: Run** the same command. Expected: FAIL (install first: `python3 -m playwright install chromium firefox` with `PLAYWRIGHT_BROWSERS_PATH` from Global Constraints).
- [ ] **Step 3: Implement `app.js`, `shell.js`, `backends-view.js`.** Views are plain DOM functions `render(root, ctx)`; no framework. The look is the builder's call (design 13): phone and desktop widths, light and dark via `prefers-color-scheme`.
- [ ] **Step 4: Run** the same command. Expected: all pass on both browsers. If a case fails only on `file` pages, record it with the Task 1 result and report it; do not skip it.
- [ ] **Step 5: Commit** `web/app.js web/index.html web/ui tests/page`.

---

### Task 22: Dashboard (tool function and view)

**Files:**
- Create: `web/tools/dashboard.js`, `web/ui/dashboard-view.js`
- Test: `tests/js/dashboard.test.mjs`, `tests/page/test_dashboard.py`

**Interfaces:**
- `dashboard.run({}, ctx) -> Promise<{rows: DeviceCard[]}>` for the one backend in `ctx.backend`; the view calls it per backend in parallel with `Promise.allSettled`. `DeviceCard` is `{backend, npuPercent: number|null, diskPercent: number|null, loaded: {id, status, npuUsage}[], weekTokens: number|null, installed: number, updates: number|null}`. `npuPercent` is the sum of `npu_usage` of loaded rows (as tttui does); `updates` counts rows with `need_update === true` and is `null` unless every installed row has a boolean `need_update` (absence is not "0 updates", per the woollama source); `diskPercent` and `weekTokens` come from `/sys/storage` and `/statistics/week_usage`, shapes as recorded in the stub (Task 2). Fits sits beside each card: a link to the `fits` view.
- The dashboard needs system routes: in static mode its nav button shows `needs server mode` (Task 21) and the view shows the model-route part only (installed, loaded, NPU) with the rest marked unavailable, matching design 8, phase 1 ("disk and device info in server mode"). tttui's license badge is not built (design 10).

- [ ] **Step 1: Write failing tests**: node: `npu is the sum of loaded usage — source: woollama tiiny.rs devices_api`; `updates is null when any installed row lacks need_update`; `updates counts true values when all rows have the field`; `week tokens and disk are null when the system routes fail, the rest still fills`. Page: `server mode shows NPU, disk, week tokens and loaded models for the stub device`; `static mode shows installed and loaded only and says needs server mode for the rest`; `two backends, one pointing at a closed port: the first card is drawn and the second shows unreachable` (Review Focus 4).
- [ ] **Step 2: Run** `node --test tests/js/dashboard.test.mjs` and `python3 -m pytest tests/page/test_dashboard.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement** the tool and the view.
- [ ] **Step 4: Run** both commands. Expected: all pass.
- [ ] **Step 5: Commit** `web/tools/dashboard.js web/ui/dashboard-view.js tests/js/dashboard.test.mjs tests/page/test_dashboard.py`.

---

### Task 23: Models and fits views

**Files:**
- Create: `web/ui/models-view.js`, `web/ui/fits-view.js`
- Test: `tests/page/test_models_fits.py`

**Interfaces:**
- Ids: `#models-table` rows `[data-model="<id>"]` with cells `.installed`, `.running`, `.npu`; role table `[data-role="fast"]`; fits form `#fits-model`, `#fits-go`, result `#fits-result` (the `text` of Task 17).
- Backend choice: a `<select id="backend-pick">` in the shell, shared by all views.

- [ ] **Step 1: Write failing page tests** (both browsers; static and server origins): `models lists the stub's installed and running models and the roles`; `fits for a running model says already loaded`; `fits for big/model-x says does not fit and names gemma`; `fits accepts a role name`; `a model id with a slash works through both modes` (Review Focus 1); `a 401 shows key rejected on the view`.
- [ ] **Step 2: Run** `python3 -m pytest tests/page/test_models_fits.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement both views** over `runTool`.
- [ ] **Step 4: Run** the same command. Expected: all pass.
- [ ] **Step 5: Commit** `web/ui/models-view.js web/ui/fits-view.js tests/page/test_models_fits.py`.

---

### Task 24: Ask view

**Files:**
- Create: `web/ui/ask-view.js`
- Test: `tests/page/test_ask.py`

**Interfaces:**
- Ids: `#ask-prompt`, `#ask-mode` (select: default, think, no-think, fast), `#ask-max`, `#ask-go`, `#ask-out` (answer text, grows while streaming), `#ask-status`, confirm dialog `#confirm` with text `#confirm-text`, buttons `#confirm-yes`, `#confirm-no`; cut banner `#cut` with button `#cut-raise` (raises `max_tokens` to double and re-asks only on click, design 7 rule 3); error banner `#error` with the code text.

- [ ] **Step 1: Write failing page tests**: `the answer streams in pieces and ends complete`; `a model that is not loaded asks before loading and shows the eviction text` then `no` sends no start (stub `requests`); `cut/model shows the cut banner and the raise button`; `trunc/model shows an error, not a finished answer` (Review Focus 3); `err/model shows the device's message`; `empty/model says the model reasoned for the whole budget` (Review Focus 5); `a key typed in the prompt is not in the stub's chat body` (stub records `body_len` only; add a `last_body` test aid for this one test, in memory); `two asks to one device in static mode run one after the other and the second shows waiting`.
- [ ] **Step 2: Run** `python3 -m pytest tests/page/test_ask.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement the view.** Render pieces with `textContent`, never `innerHTML` (model output is untrusted).
- [ ] **Step 4: Run** the same command. Expected: all pass.
- [ ] **Step 5: Commit** `web/ui/ask-view.js tests/page/test_ask.py tests/stub_device.py`.

---

### Task 25: Chat view

**Files:**
- Create: `web/ui/chat-view.js`
- Test: `tests/page/test_chat.py`

**Interfaces:**
- Ids: `#thread-list` items `[data-thread="<id>"]`, `#thread-new`, `#thread-remove`, messages `.msg[data-role="user|assistant"]`, input `#chat-input`, `#chat-send`, plus `#confirm`, `#cut`, `#error` as in Task 24. Threads persist through `state.threads` (sealed).

- [ ] **Step 1: Write failing page tests**: `a thread streams, keeps both messages and survives a reload (after unlock)`; `the second turn sends the first turn's messages` (stub `last_body`); `a thread belongs to its backend and its model id is stored`; `a failed turn leaves the user message and shows the error`; `remove deletes the thread`; `thread text is not in any storage unsealed` (scan localStorage and IndexedDB for the message text).
- [ ] **Step 2: Run** `python3 -m pytest tests/page/test_chat.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement the view** over `runTool(chat)`.
- [ ] **Step 4: Run** the same command. Expected: all pass.
- [ ] **Step 5: Commit** `web/ui/chat-view.js tests/page/test_chat.py`.

---

### Task 26: Full matrix, README, and the release check

**Files:**
- Modify: `README.md` (status line, how to run in both modes, how to run the tests; no host, address or key)
- Test: `tests/py/test_public_repo.py`

**Interfaces:**
- `test_public_repo.py` scans every tracked file (`git ls-files`) and fails on: any string matching a private IPv4 range other than `127.0.0.1`; the strings of the forbidden words listed in the file itself as regular expressions built from character classes (so the test file does not hold the words); `x-woollama-caller`; `woollama` token assignments; `Authorization: Bearer ` followed by anything but the fake key or a placeholder; the two forbidden `TTt` script names (`resolve-device-ip`, `run-pcsvr`) outside this plan and the global constraints that name them.

- [ ] **Step 1: Write the failing test** `tests/py/test_public_repo.py` as above. If it passes at once, add a planted-string case (a temp git repo with a bad line) to prove it can fail.
- [ ] **Step 2: Run** `python3 -m pytest tests/py/test_public_repo.py -v`. Expected: FAIL on the planted case, or PASS with the planted case failing as designed.
- [ ] **Step 3: Update `README.md`** and fix anything the scan finds.
- [ ] **Step 4: Run the whole suite**: `python3 -m pytest tests/py tests/page -q && node --test tests/js/`. Expected: all pass; the pytest summary line names tests in both browsers (check the count is not zero and no test is skipped for a browser; read the summary, a green run with `0 passed` is not a pass).
- [ ] **Step 5: Write the phase 1 check list** in the commit message: which tests ran, in which browsers, from which origins; what was not measured (a real device, Safari, woollama CORS).
- [ ] **Step 6: Commit** `README.md tests/py/test_public_repo.py`.

---

## Self-Review

- **Spec coverage.** Section 4 measurement: Task 1 (run vs stub in Task 2). 6.1 transport: 15, 21. 6.2 rules: grammar 4, redirect 5, queue 6, log and retention 7, listen/https/password 8, allowlist 10; the Caddy/nginx snippet bullet is not planned (see Gaps). 6.3 woollama: out of phase 1. 6.4 records and runner: 9, 16. 7 rules 1–7: 11, 12 (rules 2, 3), 13 (rules 4, 5), 14, rule 7 in Task 9; the stub 11 and page tests 21–25. 8 phase 1 tools: 17, 18, 19, 22. 9 state: 20. 10 dashboard: 22; badge dropped. 11 testing: stub 2, serve tests 3–10, page tests 21–25, no profile left behind (every test makes its own context).
- **Type consistency.** `thinkFast().fragment`, `answerCut().exitCode`, `loadBeforeUse().action`, `makeQueue().run`, `readSse`, `deviceJson`, `streamChat`, `ensureLoaded` and `State.threads.get/put` are each defined in one task and used by name in later ones.
- **Gaps and decisions I could not settle from the spec** (also in the report):
  1. Task 1 needs the stub (Task 2): the run step is at the end of Task 2.
  2. "Depth-1 queue" is read as one running plus one waiting, a third gets 429. The page queue in static mode is unbounded FIFO (like `ttt`'s lock).
  3. `module_script_loads` on a `file:` page is added to the measurement: Chromium may refuse ES module scripts from `file:`, which would break "open `index.html` from disk" (design 3, goal 1).
  4. `/statistics/week_usage` is not under the two prefixes the spec calls system routes; the plan treats it as one (needs server mode) because it is not measured as CORS-enabled.
  5. The Caddy and nginx sample snippet (design 6.2, last bullet) is not planned: it has no test and the header-named upstream needs a measurement first.
  6. Allowlist rules include `POST /models/{model}/start` because `ask` can load (design 7, rule 4); that makes the proxy able to start any model for any backend the page names.
