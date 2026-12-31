# ttwui design

Status: approved on 2026-12-29 as a proof of concept. Revised on 2026-12-30: the page uses classic scripts, not ES modules (section 5, note). The owner's terms: build it as a preliminary implementation; the tool-language research reviews it against its plans; it may be rebuilt. Written by Claude (ttwui lead session).

## Revision 2026-12-31

The UI design `2026-12-30-ttwui-ui-design.md` is newer than this page. Where the two differ, the UI design wins. The sections below stay as written, for history. This revision lists what the UI design replaces. The plan, `docs/superpowers/plans/2026-12-30-ttwui-phase1.md`, carries the change into tasks.

Owner decisions, each with its date:

- 2026-12-30 (owner's local time): version one is the chat path. Its screens are First run, Unlock, Chat thread, Confirm a load, Options sheet, Devices menu, Settings and Errors. The Status dashboard, which takes over tttui, comes right after version one. Tools and Manage come later.
- 2026-12-30: `ttwui-serve` stays as one cross-origin method. Three methods sit behind one transport module: `ttwui-serve`, a small host app (for example a PHP script) and a Tiiny app or agent (under research). No screen shows a mode name.

What the UI design replaces:

| Section here | Now |
|---|---|
| 2 (terms "static mode", "server mode") | No mode name in the UI or in the code. A backend has a configured base address and a cross-origin method. |
| 3, goals 1 and 2; anti-goal "static mode becomes second-class" | One page. Each tool works through whichever method the configuration names. |
| 4, last paragraphs (what each mode reaches) | The measurements stay true. Which route needs a cross-origin method is a route class, recorded in the plan (Task 9b). |
| 6.1 Transport (mode probe, mode switch, "needs server mode") | The transport reads each base address and method from configuration. Nothing else makes a URL. No probe, no switch. |
| 6.2 `ttwui-serve` | Stays, as one method. It gains an operator target allowlist (`--allow-target`) in a later batch. |
| 6.4 Tool records (`needs` as a label) | `needs` stays as data for the allowlist. It is not shown as a label. Version one uses the records `models`, `chat` and `unlock`. |
| 8 Releases, phase 1 | Version one is the chat path. The dashboard, `fits`, `ask` and the other tools move to later batches. |
| 9 State in utote | Collections: `backends` (sealed), `threads` (sealed), `roles`, and `kv` settings. The thread record takes the shape of the UI design. |
| 10 tttui | The dashboard is the Status batch, right after version one. |

Resolved points (C1 to C12 of the UI design) are listed in the plan.

## 1. Intent

ttwui is a web app for Tiiny devices. It gives, in a browser, the tools and the parameters that the `ttt` command-line tool gives. One page can connect to more than one device.

ttwui is a parallel implementation of `ttt`. It is not a port, and it is not `ttt` compiled to WASM. It copies the rules of `ttt` (section 7) and calls the same device routes.

The users are any Tiiny owners, on their own network. A user who is not technical must be able to add a device and use it.

ttwui also takes over the device dashboard ("tttui") that was a page inside woollama. That page becomes ttwui's dashboard. woollama becomes one backend that ttwui can connect to, beside the devices themselves.

## 2. Terms

| Term | Meaning in this document |
|---|---|
| device | One Tiiny unit, reached at its gateway address (port 80). |
| backend | Something ttwui sends requests to: a device, or a woollama router. |
| model route | A device route under `/v1/*` or `/api/v1/models/*`. |
| system route | A device route under `/api/v1/sys/*` or `/api/services`. |
| tool | One `ttt` command as ttwui offers it, for example `ask` or `fits`. |
| tool record | The data that describes one tool (section 6). |
| static mode | ttwui runs as files only, with no server of ours. |
| server mode | ttwui runs behind `ttwui-serve`, its own small proxy. |
| store | A utote store that holds ttwui's state. |
| key | A device's bearer key, or a woollama key. |

## 3. Goals, non-goals, anti-goals

**Goals**

1. Static mode: open `index.html` from disk, or serve the folder on `http://localhost`, and use the model routes of a device. (Lead's call: sealed state needs `crypto.subtle`, which a browser gives only to a secure context. A page from `localhost` is one. A `file:` page is one too, by the specs; this is inferred, not yet measured. A page on a plain-http LAN address is not, so it cannot seal a key. Such a host uses server mode with https.)
2. Server mode: `ttwui-serve` gives every tool, the system routes included, and works from an https page.
3. Several backends in one page: devices and woollama routers.
4. State in utote: the backend list, the keys, the chat threads and the settings.
5. The tools of the first release (section 8) behave as `ttt` does: the same defaults, limits and refusals.
6. The tool layer is data. A new tool is mostly a new tool record, not new page code.

**Non-goals**

- A port of `bin/ttt` or `tiinylib.py`. ttwui does not run their code.
- Tools that need the host's disk or programs: `duckeye`, `ask --code`, `ask --librarian`, `-M` (local MCP servers), `dialog`, and the `rapidocr` engine of `ocr`.
- `image` in the first release. `ttt image` uses the vendor CLI, and no HTTP route for it is known.
- Model download, import or delete.

**Anti-goals** (the work fails if these happen, even if it runs)

- A key in the repo, in a test, in a log, or in browser storage that is not sealed.
- `ttwui-serve` keeps a key on disk or in memory after a request ends.
- Static mode becomes second-class: a model tool that works in server mode must also work in static mode.
- A build step is needed to run the page.
- A host name, address, device serial or personal name of the author appears in the repo.

## 4. What a browser can reach (measured 2026-12-29)

These facts come from a probe of one device with curl and headless Chromium. The second device was down, so only one device was measured.

| Route | Needs a key | CORS headers | From an http or file page | From an https page |
|---|---|---|---|---|
| model routes (`/v1/*`, `/api/v1/models/*`) | yes | yes; the preflight allows `authorization` and every method | works | blocked (mixed content) |
| system routes (`/api/v1/sys/*`, `/api/services`) | some | no | blocked (CORS) | blocked |

- The gateway serves http only. No https port answered.
- The device sends no `Access-Control-Allow-Private-Network` header. Plain fetches from http and file pages worked in Chromium.
- A page cannot get a key from the device. The user pastes it.
- The probe sent no chat POST. That a chat POST works from a page is inferred from the preflight answer, not measured.

So static mode gives the model routes only, from a file or localhost page. Server mode is needed for the system routes, for an https page, and for a phone.

The first step of the plan is a measurement: one chat POST and one streamed (SSE) reply from a file page, in Chromium and Firefox, with a real key. The same step checks that `crypto.subtle` exists on a file page. The device owner approves who holds the key for that step. If it fails, the design comes back before phase 1 is built.

## 5. Approaches

| | A. Static app + Python proxy (chosen) | B. Framework app + Node server | C. Server first |
|---|---|---|---|
| Page | Classic scripts and HTML, no build | Svelte or Preact, built with Vite | Server renders, page is thin |
| Static mode | Open from disk or any http server | Only after a build | Cut-down |
| Server | `ttwui-serve`, Python standard library | Node | Python or Node |
| Cost | UI code by hand | Dependencies, a build, a new runtime | Static mode loses |

The owner chose A on 2026-12-29. Python matches the `ttt` tools. B adds a build and a dependency tree to a small app. C works against the static mode.

**Note, 2026-12-30: classic scripts, not ES modules.** The first plan step measured a `file://` page against the stub device (PR 1). Chromium did not load a module script from the `file` page (`module_script_loads` false; the console says the load is blocked by CORS policy, origin `null`). Firefox loaded it; both browsers loaded it over `http://localhost`. Goal 1 needs a page that opens from disk in Chromium, so the owner decided: no ES modules. Each file is a classic script that sets one name on one global object, `globalThis.ttwui` (`window.ttwui` in the page). `index.html` loads the files in a fixed order with plain `<script>` tags. There is still no build step to run the page. utote.js is written as ES modules, so a small generated wrapper file turns the pinned copy into a classic script (section 9).

## 6. Architecture

```
 browser page (static files)
 ├── ui/            views: dashboard, tools, chat, backends, settings
 ├── tools/         tool records (JSON) + one runner
 ├── backends/      device client, woollama client, transport
 ├── state/         utote.js copy (pinned) + its classic-script wrapper
 └── datastore.json the utote manifest
        │
        ├── static mode ──► device gateway :80 (model routes only)
        │                   woollama /v1 (if its CORS allows; not measured)
        │
        └── server mode ──► ttwui-serve (same origin) ──► device :80, system routes, woollama
```

Every `.js` file is a classic script. It sets `globalThis.ttwui.<group>.<name>`, where `<group>` is its folder (`rules`, `backends`, `tools`, `state`, `ui`) and `<name>` is the file name in camelCase. A file reads another only at call time, never while it loads, so the load order in `index.html` is a list, not a graph. A tool record's `run.module` stays a file path; the runner finds the tool at `ttwui.tools.<name>`.

### 6.1 Transport

The page sends every backend request through one function. In static mode it calls the backend directly. In server mode it calls `ttwui-serve` at `/proxy/<path>`, on the same origin. The page decides the mode at start: if `/proxy/` answers, it uses server mode. The settings page can force either mode. A tool that the current mode cannot run stays visible, marked "needs server mode".

### 6.2 `ttwui-serve`

- One Python file, standard library only, Python 3.10 or later.
- It serves the page files and forwards `/proxy/<backend-id>/<path>` to the backend.
- The page names the backend in the header `X-Ttwui-Target` (scheme, host and port only) and sends the key in `Authorization`. The server forwards `Authorization` unchanged and keeps neither after the request ends.
- `X-Ttwui-Target` must match a written grammar: `http` or `https`, a host, an optional port, and nothing else (no user part, path, query or fragment). Each rejected form has a test.
- The log never holds the `Authorization` header or a request body.
- An allowlist decides the forwarded paths: the device routes that the tool records name, and nothing else.
- It never follows a redirect to another host while it carries a key. (woollama's Tiiny page has this rule. Copy it.)
- One request at a time per device. Requests for one device wait in a queue of depth 1. This copies the per-device lock of `ttt`.
- It listens on `127.0.0.1` by default, over http (a loopback page is a secure context). A flag sets another address. Any address that is not loopback needs https (a certificate and a key file) and a page password.
- A sample Caddy and nginx snippet does the same proxy job for users who already run one.

### 6.3 Backends

- **Device.** It is reached at its gateway address. Tool records call its routes.
- **woollama.** It is an OpenAI-shaped `/v1` with named routes. ttwui lists `GET /v1/models` and sends chat to `POST /v1/chat/completions`. The router picks and loads the model, so the model choice is hidden for this backend. A thread on it stores the route name in its `model` field. Device-only tools (load, fits, asr, music) are not offered on it.

### 6.4 Tool records

A tool record is one JSON object. It describes a tool. The tool's logic is a function that the record names.

```json
{
  "name": "fits",
  "title": "Would a model fit?",
  "params": [
    {"name": "model", "type": "str", "format": "model-id", "required": true, "default": null,
     "help": "A model id, alias or role"}
  ],
  "run": {"module": "tools/fits.js", "function": "run"},
  "calls": [
    {"method": "GET", "base": "mgmt", "path": "/models/{model}/unload_candidate"},
    {"method": "GET", "base": "mgmt", "path": "/models/running"}
  ],
  "effect": "read",
  "stream": "none",
  "binary": {"in": null, "out": null},
  "returns": "fit-report",
  "needs": "model-routes",
  "backends": ["device"],
  "ttt": "ttt fits"
}
```

- `run` names a tool file and a function with one interface: `run(params, ctx)`. It returns a result, or an async iterator when `stream` is `sse`. `ctx` holds the transport, the backend and the copied rules. The function is hand-written now. A generator may write it later.
- `calls` is information only: the routes the tool touches. The page uses it for `needs`, for the `ttwui-serve` allowlist, and for display. It is not an execution plan.
- `base` names a route base: `v1` (`/v1`) or `mgmt` (`/api/v1`). `path` is relative to it.
- `params[].type` is a data type: `str`, `int`, `float`, `bool`, `bytes`, `list`, or a literal set in `choices`. `format` carries the meaning, for example `model-id`. `help`, `min` and `max` are optional.
- `effect` is `read`, `infer` or `control`. `infer` is a model call that can cause a load (rule 4 of section 7). A `control` tool changes the device (load, unload) and needs a confirm step. The page treats an unknown value as `control`.
- `stream` is `none` or `sse`. `binary` names a media type for audio or image input or output, or `null`.
- `returns` is optional. It names a result shape, so that a view can choose how to draw it.
- `needs` is `model-routes` or `system-routes`. A `system-routes` tool shows "needs server mode" in static mode.
- A later project may declare the `ttt` tools once, as restricted Python, and generate both `ttt` and these records and functions from it. Its draft is `tool-edsl-spec-v0` of the tool-language research (2026-12-29, v0, nothing built, it will change). That research reviewed this section on 2026-12-29, and this shape includes its four changes. ttwui does not wait for that project.

## 7. Rules copied from `ttt`

Each rule is copied with a test that names the `ttt` source function. Each rule lives in its own file, a classic script that sets one function on `ttwui.rules`. The role lists and the scrub names are data files, not code. A generator can then replace a rule file later. Sources are `bin/tiinylib.py` and `bin/ttt` of the public TTt repo at commit 8bb899e (main on 2026-12-29). A later TTt change is copied on purpose, not by drift.

1. Model roles and resolution: a role (`chat`, `fast`, `ocr`, `tts`, `asr`, ...) maps to a model id (`resolve_model`, `ROLES`).
2. `--think` and `--fast`, and their `max_tokens` defaults (1200, or 16384 with think, for `ask`).
3. The answer-cut rule: an answer cut at `max_tokens` is an error by default (`ttt` exit 4). The page shows it as cut and offers to raise the limit.
4. Load before use: a tool that needs a model not loaded asks `unload_candidate` first. It shows what would be evicted and asks before it starts a load.
5. One request at a time per device (section 6.2 in server mode; a page-local queue in static mode).
6. The scrub list for text sent to a model.
7. Attachments follow the rules of TTt PR 65 when it merges. Until then, no tool takes a file attachment. A browser upload is a file the user picked, so the deny list for server disk paths does not apply. The size and type limits do apply.

## 8. Releases

| Phase | Tools | Mode |
|---|---|---|
| 1 | Backend list and key entry; dashboard (from tttui: loaded models, NPU, disk, week usage, fits); `models`; `fits`; `ask` (streamed); `chat` | static for model routes; disk and device info in server mode |
| 2 | `ocr`, `say`, `asr`, `listen` (microphone), `embed`, `rerank`, `classify` | both |
| 3 | `load`, `unload` with a confirm; `music`; woollama as a backend | both |
| later | `image` if a route is found; `code`, `review`, `judge`, `decide`, `options` as templates on `ask` | both |

## 9. State in utote

The page uses utote.js (`adapter.js`, `unlock.js`, `local-provider.js`), copied into `state/src/` at a pinned version. The copies are ES modules and stay unedited. A small stdlib script joins them into one classic script, `state/utote.classic.js`, which sets `ttwui.state.utote`. The result is committed, and a test checks that it is what the script produces from the pinned copies. The manifest `datastore.json`:

| Collection | Key pattern | Sealed | Holds |
|---|---|---|---|
| `backends` | `backends/{id}` | yes | name, kind (device or woollama), address, key |
| `threads` | `threads/{id}` | yes | chat thread: backend, model, messages |
| `settings` | kv | no | default backend, theme, per-tool defaults |

- Sealed collections are encrypted in the page. The store cannot read a key.
- With no store connected, the page uses utote's `local-provider.js` (state in this browser only). The user can connect a store later and move the state. A remote store's connect flow needs a page at `https://` or `http://localhost` (the store's rule, datastore `docs/guides/users.md:77`; the store also refuses `Origin: null`, `docs/guides/security-model.md:45`; the utote client has no such check), so a page opened from a `file:` address uses the local provider only. The page holds the manifest as data and never fetches `datastore.json`; the pinned utote client does not fetch it either (measured 2026-12-30).
- utote is Apache-2.0. The copy keeps its license file and notice in `state/`. The owner decided on 2026-12-29: copy utote.js now, at a pinned commit, and replace the copy with the published package when the utote lead publishes it. The utote repo opens at the same time.

## 10. tttui

- ttwui's dashboard replaces woollama's `/tiiny/` page. The dashboard shows what tttui shows: per device NPU %, disk %, loaded and loading models, week tokens, installed and update counts, and fits.
- tttui's license badge reads a file from the woollama host. ttwui drops the badge. It is not planned.
- woollama changes go through the woollama owner's PRs: first a link to ttwui, later `/tiiny/` redirects to ttwui. ttwui does not change woollama.

## 11. Testing

- A stub device: a small Python server that answers the tool records' routes with recorded shapes, including CORS headers as measured (model routes with them, system routes without). No test calls a real device.
- Page tests in headless Chromium and Firefox (Playwright for Python, the same language as `ttwui-serve`). Safari is best effort. They use the stub, in both modes, from a file page and from an http page.
- `ttwui-serve` tests: the path allowlist, no redirect with a key to another host, the queue of depth 1, and that no key appears in its log.
- Keys in tests are fixed fake strings. A test leaves no browser profile behind.

## 12. Constraints

- License: MIT, the same as `ttt`.
- Public repo: no host name, address, device serial or personal name. Examples use made-up devices, such as `kitchen`.
- No build step to run the page. A dev tool (a linter, Playwright) is fine.

## 13. Left to the builder

- The look of the page. Phone and desktop widths, light and dark.
- The page password for a non-loopback `ttwui-serve`.
- Whether woollama answers CORS for a page. This is not measured.
- The exact route list of each tool record, from TTt `docs/device-api.md`.

## 14. Open for the owner

None on 2026-12-29.
