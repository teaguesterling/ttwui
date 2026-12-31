# ttwui build spec, version one

Dec 30, 2026

Build ttwui as static files that call the Tiiny device, a utote store and MCP servers directly, or through the owner's cross-origin method, behind the transport module. ttwui does not run ttt. It follows the same names and rules as ttt. Version one is the chat path: connect a device, unlock, chat in a thread, and set the options for a message. This page replaces the ttwui UI spec for the builder.

## How it fits together

**Decision, 2026-12-30, owner:** "Keep as the CORS method." `ttwui-serve` stays. It is the owner's method for cross-origin calls to the device (limit 1 below). It sits behind the transport module, as an option beside a direct call. The UI shows no mode name. This replaces the design session's text "there is no server mode".

*Diagram: The page calls the device, the store and MCP servers directly, or through the owner's cross-origin method, behind the transport module (data paths · 1 page, 3 services)*

ttwui page · Static HTML, CSS and scripts · Runs in the browser · Does not run ttt\
Tiiny device · Chat, models, unlock and status\
utote store · Threads, saved items, settings and names\
MCP servers · Capabilities that a model can call\
device API, bearer key\
utote, no server needed\
MCP over HTTPS

ttwui and ttt are separate apps. They use the same names, rules and protocols. They share no code path.

The owner decided these rules on 2026-12-30:

- The page calls the device API directly, or through the owner's cross-origin method, behind the transport module. It sends the device key as a bearer token.
- The page never runs ttt and never reads ttt files.
- A ttwui thread is a record in a utote store. The store can be in the browser, or on a server if the owner configures one.
- The settings and the saved names (agents, templates, MCP capabilities) also live in the utote store. They work with no server.
- MCP calls go over HTTPS. ttwui does not start a local MCP server.
- A ttt thread is a short-lived JSON file. ttwui does not import it in version one.

**Three browser limits, and who solves them.** A browser limits a page that calls a different origin. The owner solves these limits; the builder does not. The owner’s plan on 2026-12-30:

1. **Cross-origin calls to the device.** The owner's method is `ttwui-serve`, the proxy that is merged in this repository. It is an option beside a direct call, behind the transport module. The transport module reads the base address of each service from configuration, so the choice is a setting, not a screen.

   **Decision, 2026-12-30 (the owner's local time):** name three cross-origin methods behind the one transport module.

   - (a) `ttwui-serve`, the proxy that is merged in this repository.
   - (b) A small host app, for example a PHP script, that serves the static page with the right CORS headers and takes parameters.
   - (c) A Tiiny app or agent that handles the device connection. This one is under research.
2. **HTTP and HTTPS.** The device can serve both. ttwui will also ship as a Tiiny app. A Tiiny app has a built-in route to the device.
3. **Origins of the store and of MCP servers.** The owner may add a page that prepares the configuration for a site that is almost static. This is not decided.

The builder must leave room for these methods:

- Put each call to a device, a store or an MCP server behind one transport module.
- The transport module reads the base address of each service from configuration. No screen code makes a URL.
- Build the screens against a mock device. The mock device is a small script that answers the routes in the Controls table. This is the designer’s recommendation, so that screen work does not wait for the owner’s methods.

## Version one

Version one is the chat path. The designer proposed this scope; the owner has not confirmed it.

| In version one | Later |
| --- | --- |
| First run: add a device address, a key and a passphrase | Tools mode (one form for each task command) |
| Unlock the keys that the browser holds | Manage: models, roles, downloads |
| Chat thread: send, stream, stop, copy, run again | Manage: agents, templates, MCP capabilities, stores |
| Thread list: new, open, rename, delete | Status page and the fit check |
| Options sheet: model, think, limits, record | Attach menu and the Send-as menu |
| Devices menu: choose a device or Best available | Save to store, more than one store |
| Settings: theme, light or dark, keys, connection | Agent, template and MCP sections of the Options sheet |
| The nine error messages | Restore the earlier model after a request |

Three parts of the mockups stay out of version one on purpose:

- **MCP capabilities.** The owner has not decided the path from a browser (see the third browser limit).
- **Agent and template.** Both need the Manage screens to make them. Show the two sections in the Options sheet only when the store holds an agent or a template.
- **All available.** Results from more than one device need a rule that the owner and the ttt lead have not agreed.

Draw the four mode links in the top bar from the start. A mode that is not built shows one line: “Not built yet.”

## Screens in version one

Each screen names its artboard on the mockup canvas. The artboard shows the layout. This section gives the behaviour and the check.

### First run

Artboard: First run.

- Show this screen when the store holds no device.
- Ask for three things: the device address, the device key, and a new passphrase.
- The passphrase locks the keys in this browser. Do not show a key again after the save. Do not put a key in a URL.
- Test the connection before the save. Show the result in words.
- **Done when:** a new browser profile gets from this screen to an empty thread with one device saved.

### Unlock

Artboard: Unlock.

- This screen unlocks the keys that the browser holds. It does not unlock a device.
- Show it when the keys are locked: at the start of a visit, and after the lock time in Settings.
- A wrong passphrase shows the message on the artboard. The user can erase the keys and paste each device key again; the threads stay.
- **Done when:** a reload asks for the passphrase, and the correct passphrase opens the last thread.

A locked device is a different case. See Errors.

### Chat thread

Artboards: Chat thread (desktop), Thread (phone).

- The top bar holds the brand, the four mode links, the Devices icon and the Settings icon.
- The thread list sits in a side panel. One icon opens and closes it. At phone width it starts closed.
- The composer holds the Options icon, the text field and the Send icon. Leave out the Attach icon and the Send-as button in version one.
- Stream the answer as it arrives. The Send icon becomes a Stop icon while a request runs.
- Each answer has a footer: device, model, time. Each answer has Copy and Run again.
- The summary line under the composer shows the model, the device choice and the record state.
- Send one request at a time to a device. A second request to a busy chat model can block all requests.
- **Done when:** a five-turn thread survives a page reload, and Stop ends a long answer within two seconds.

### Confirm a load

Artboard: Confirm load.

- Show this sheet when the chosen model is not loaded.
- Ask the device what it must unload to make room. Name that model in the sheet.
- Show the load progress. Let the user cancel.
- **Done when:** a message to a model that is not loaded shows the sheet, then the answer.

### Options sheet

Artboards: Options sheet, Options: open menus.

- Sections collapse. Model and Switches start open. Limits starts closed.
- The Model list has two groups: roles for chat, then models by device. Mark each model as loaded or not loaded.
- Version one has two switches: Think first, and Record in the thread.
- Disable Think first when the model cannot change it. The device model list says which models can.
- Limits holds Longest answer, Timeout and When an answer is cut.
- “Keep these for the rest of this thread” stores the options on the thread record.
- **Done when:** each control changes the next request as the Controls table says.

### Devices menu

Artboard: Devices menu.

- List each saved device with its state: ready, loading, locked, not reachable.
- The first choice is Best available. It is the default.
- **Done when:** with two devices saved, a pinned device receives the next request.

### Settings

Artboard: Settings.

- Theme: seven themes, Deep Field first. Mode: Auto, Light, Dark.
- Ask before a model change: only when a different model gets unloaded, or each time a model loads.
- Keys: lock after a time without use, lock now, change the passphrase.
- Devices: add, change, remove.
- Leave out the Restore mode row and the Connection section in version one.
- **Done when:** the theme, the mode and the lock time survive a reload.

### Errors

Artboard: Errors.

- Use the wording and the buttons on the artboard. Each message says what happened and what to do next.
- Message 2 (a route blocked by the browser's cross-origin limit). Use the wording and the buttons on the artboard, but drop any text that names a mode. The UI shows no mode name.
- The artboard shows a limit of 512 tokens. The default is 1200; show the limit that was in effect.
- Add one message that is not drawn: the device is locked. A locked device answers the model API with status 502. Offer one button that sends the device key to the unlock route, then tries the request again.
- **Done when:** each of the nine cases can be forced in a test and shows its message.

## Controls

Each control has a ttt name and a device call. The ttt name is what the page shows as a hint and what the lead keeps consistent. The device call is what the page sends.

The routes come from the TTt documents at commit c508c14. The designer did not call a device. Confirm each route in the first build step.

| Control | ttt name | What the page sends |
| --- | --- | --- |
| Send | `ttt chat -t THREAD` | `POST /v1/chat/completions` with `stream: true` and the thread messages |
| Stop | none | Abort the request, then `POST /api/v1/models/{id}/interrupt` |
| Model | `-m ID` or `-m ROLE` | The model ID in the body. The page turns a role into an ID from the role map in the store |
| Think first | `--think`, `--no-think` | `chat_template_kwargs: {"enable_thinking": false}` at the top level of the body when off |
| Longest answer | `-x N`, `--max-tokens` | `max_tokens` in the body. Default 1200 |
| Timeout | `-X N`, `--timeout` | The page aborts the request after N seconds |
| When an answer is cut | `--cutoff ok, warn, error, fail` | Nothing. The page reads the finish reason and shows the result by this rule. Default `error` |
| Record in the thread | `--no-record`, `-P` (proposed) | Nothing. When off, the page does not write the exchange to the store |
| Pinned device | `-C NAME` | The request goes to that device address |
| Best available | `-C best` (proposed) | The page picks a device. Default: a reachable device that has the model loaded; if none has it, the device with the most room (see "Open questions for the owner") |
| Model list | `ttt mod list` | `GET /api/v1/models/` (the last slash is necessary) and `GET /api/v1/models/running` |
| Can Think first change | none | The `thinking` object on each entry of the model list |
| Confirm a load | `ttt load` | `GET /api/v1/models/{id}/unload_candidate`, then `POST /api/v1/models/{id}/start/stream` |
| Unlock | `ttt unlock` | `POST /api/v1/account/unlock_with_auth_key` |
| Device state | `ttt status` | `GET /api/v1/models/running` |

Two cautions from the TTt documents:

- The device gateway ends a request after 60 seconds and returns status 504. A Timeout above 60 has no effect through the gateway. The mockup shows 120; that default is probably wrong for this path.
- All calls use `Authorization: Bearer KEY`.

## Rules the code must keep

- **One name for one thing.** Use the ttt name for each command, flag, role and setting. Where the page shows a plain label, show the ttt name beside it as a hint.
- **Fail in words.** Each failure shows what happened, on which device, and one next step. Do not show a bare status code.
- **Ask before a change that costs time.** A model load, an unload and a delete each need a confirm. A read does not.
- **The store is the only state.** Devices, keys, settings, roles and threads live in the utote store. Use browser storage directly only for the theme before the store opens.
- **A thread is a list of records.** Each record has a kind (user, answer, error), the text, the device, the model, the time and the options in effect.
- **Keys stay local.** Do not log a key. Do not put a key in a URL or in an error message.
- **Icons for common actions, with a label for each.** Each icon button has an accessible name and a tooltip.

## Build constraints

- Static files only: plain HTML, CSS and classic scripts. No build step.
- The layouts name "server mode" or "static mode" in FirstRun, Settings, Errors, StatusPhone and ManageTools. Drop that text and show no mode name. The layout files and pictures stay as they came from the design session.
- Where a layout and this page differ, this page wins. Examples: the layouts show a 512-token cut limit (default 1200) and a 120 s timeout (this page: 60 s). The layouts are left unchanged.
- The Google Fonts link in each layout is for the layouts only. The product self-hosts its fonts or uses system fonts.
- Start from `ttwui.css` (in the repo: `docs/design/layouts/ttwui.css`; the layouts are the artboards, one HTML file each, with pictures in `docs/design/layouts/png/`). It holds the seven themes, each with a light and a dark set of tokens, and all the components.
- Layout works at 390 px and at desktop width. The stylesheet uses container queries for the narrow layout.
- The built UI loads its fonts from its own files and makes no third-party request.
- The built UI accepts only the seven theme names and the two modes from a query value, and never copies a query value into markup.
- The transport module sends the device key only to a base address from the owner's configuration. It never sends it to an address from a URL, a thread or a model answer.
- `ttwui-serve` listens on a non-loopback address only with an operator target allowlist (planned).
- Tap targets are 44 px or more. Keyboard focus is always visible.
- The repository is public. Put no real names, hosts, addresses or keys in any file.
- The mockup files are not product code. They use a canvas format. Copy the stylesheet and the markup patterns; write the scripts new.

## Open questions for the owner

The three browser limits belong to the owner. See “How it fits together”. The questions below need a decision. Until then the builder uses the default.

| Question | Default until decided |
| --- | --- |
| Is version one the chat path? | Yes |
| What are the fields of a thread record? | The fields in “Rules the code must keep”. They are the designer’s proposal |
| Does a request that is not recorded still send the earlier messages? | Yes |
| How does a not-recorded exchange look in the thread? | Shown until the page reloads, with a “not recorded” mark. Not drawn in the mockups |
| What is the rule for Best available? | A reachable device that has the model loaded. If none has it, the device with the most room. This is the rule on the Devices menu artboard |
| Where does the role map come from? | The store. The page offers the ten built-in role names and the user assigns models |
| What is the default Timeout? | 60 seconds, because of the gateway limit |
| How does MCP work from the page? | Not in version one |

## Conflicts with the architecture (2026-12-29)

Each line is a point where this page and `2026-12-29-ttwui-design.md` disagree. The source is the platform review of PR #8.

- C1, modes: this page has no mode name and a config-only transport; the architecture has two modes, a `/proxy/` probe and a "needs server mode" label (sections 2 and 6.1).
- C2, version-one scope: this page puts Status, the fit check, Tools and Manage in "Later"; the architecture has the dashboard, `models` and `fits` in phase 1 (sections 8 and 10).
- C3, sealed state: this page keeps threads after the keys are erased; the architecture seals both `threads` and `backends` (section 9).
- C4, roles: this page keeps roles in the store; the architecture has role lists as data files and no roles, agents, templates or MCP collection (sections 7 and 9).
- C5, thread record: this page has a kind, device, model, time and options on each record; the architecture has one backend and model per thread (section 9).
- C6, unlock route: this page calls `/api/v1/account/unlock_with_auth_key` from the page; the architecture's route classes do not cover it and it is not measured (section 4).
- C7, phone: this page draws phone layouts; the architecture says an https page cannot call the device, so a phone needs a proxy (section 4).
- C8, tool records: this page gives one route per control; the architecture has tool records with `run`, `effect` and `needs`, and builds the proxy allowlist from them (section 6.4).
- C9, timeout: this page uses 60 s through the gateway; the architecture gives no gateway limit. This page wins; the layouts show 120 s.
- C10, tttui: this page puts Status in "Later"; the architecture makes the dashboard replace the woollama page (section 10). See C2.
- C11, key entry: First run asks for a key before any store exists; the architecture seals `backends`, so the store must exist and be unlocked first (section 9).
- C12, store collections: `ManageStores` draws four collections; the architecture has `backends`, `threads` and `settings` (section 9).

Resolved in the implementation plan revision; until then the spec wins where it is newer.

## Sources

- Mockup canvas: “ttwui interface mockups”, 26 artboards and `ttwui.css`. The designer saw most artboards only as small pictures. Look at each one at full size before you copy it.
- “ttt and ttwui: consistency brief”, with the lead’s iteration 3. This is the contract for names and flags.
- TTt repository at commit c508c14 (2026-12-30): `docs/device-api.md`, `docs/apis.md`, `docs/manual.md`.
- Owner decisions on the data path, threads and static files: chat of 2026-12-30.
- “ttwui UI spec”: replaced by this page. It is out of date; do not build from it.
