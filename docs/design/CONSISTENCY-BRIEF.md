# ttt and ttwui: consistency brief

Dec 30, 2026

The ttwui design uses the names and rules of ttt in most places. The mockups had five errors against ttt, and they are now corrected. ttwui adds nine things that ttt does not have. One rule must become the same in the two clients: roles. This brief lists each one so that the CLI and the web UI stay the same product. The first section is the newest: it answers iteration 3 from the ttt side.

## State of the mockups against iteration 3

Iteration 3 of this brief, from the ttt side, replaces the sections below. It compared ttwui with the canonical ttt rules, and it read rev 7 of this page, not the mockups. This table gives the state of the mockups for each difference in iteration 3, as of 30 December 2026.

| Id | Difference | State in the mockups |
| --- | --- | --- |
| D1 | Free tags next to roles | Done. Tags are removed. The role editor has an “Add a role name” field |
| D2 | Config in a utote store | Done in the text. Manage says that templates, agents, roles and MCP files are in the store, and that ttt needs an export. The Stores section shows a config collection |
| D3 | Presets and the thinking switch | **Decided: roles and one thinking switch, not four presets.** See the note below the table |
| D4 | fits, models and disk in Tools | Done. Tools lists task commands only |
| D5 | Role names | Done. The mockups use smart, fast, coder, embed, rerank, ocr, image, tts, asr, music |
| D6 | Agent and template fields | Done. Agent: description, model, template, MCP Capabilities. Template: description, role |
| D7 | Insert a file as text | Done. Attach has File, File as text in the message, Result of a tool, URL |
| D8 | Download can replace a file | No change |
| D9 | Best available, All available | No change. The mockups keep one flat result list with the device in a footer |
| D10 | Single MCP capabilities | No change. The mockups still let the user pick single capabilities |
| D11 | Result cards in a thread | No change. Waits for the record type in ttt |
| D12 | Download a model | Drawn. Waits for `mod download` in ttt |
| D14 | Several prompts | Not drawn |
| D15 | Command names | Done for scan and transcribe. The label is the plain name, and the ttt name is next to it |
| D16 | Keep for one run, saved state | Done as the Restore switch in Options. Saved state is not drawn |
| D17 | When an answer is cut | Done. Options has the control with error, warn, ok, fail |
| D18 | Model list filters | Done, with more. See the list below |

**D3.** After rev 7 the owner said that the presets are roles: `--smart`, `--think`, `--fast` and `--no-think` are ways to give no model name. The mockups follow that. The Model list shows roles first and has no Presets group. One thinking switch is in Options. The role sets its first value, and the user can change it for one message. Iteration 3 asks for four presets and no switch. Decided by the owner on 30 December 2026: roles and one thinking switch. D3 in iteration 3 must change to match.

**Switches.** Decided by the owner on 30 December 2026: Options has four on or off switches, and no more. Each one changes one message.

| Switch | ttt flag | State in ttt |
| --- | --- | --- |
| Think first | `--think`, `--no-think` | Exists |
| Use MCP capabilities | `--no-mcp` | New flag |
| Restore the earlier model after | `--restore`, `--keep` | Exists. This closes D16 |
| Record in the thread (chat only) | `--record` (the default), `--no-record` or `-P` for private | New flags |

Open for `--no-record`: does the model still get the earlier turns of the thread? The mockup assumes yes. Only the new message and its answer are not stored.

**Model search in Manage, by model.** The filter bar has one control for each `mod list` filter, and the equal ttt command shows below it.

| Control | ttt | State in ttt |
| --- | --- | --- |
| Search box with “Name”, “Name and description” or “All fields” | `PATTERN`, `--search TEXT` | In progress |
| Role buttons | `--role R` | In progress |
| “Works with” list of tools | `--for VERB` | In progress |
| “Where”: Loaded, On device, Repository, Not on device, All | `--loaded`, `--installed`, `--repo`, `--missing`, `--all` | In progress. The repository list waits for D12 |
| Device list | `-C` | Exists |
| Type | None | Not in ttt. Drawn with a “Later” mark |
| Size, with “Fits now” | None | Not in ttt. Drawn with a “Later” mark |

## Concept by concept

The table compares ttt at commit c508c14 with the ttwui mockups. “Corrected” means that the mockup was wrong and now follows ttt. “New” means that ttt has no such thing today.

| Concept | ttt today | ttwui design | Status |
| --- | --- | --- | --- |
| Device name | `ttt config add NAME`, `ttt config default NAME`, `-C NAME` | The Devices menu and Manage show device names | Open: does ttwui read the names from the ttt config? |
| Which device runs | One device for each command: `-C`, else the default | “Best available” by default, “All available”, or one device | New |
| Model by role | `-m ROLE`. Built-in roles: fast, smart, coder, embed, rerank, ocr, image, tts, asr, music. The `models` file adds or changes names | The Model list starts with the roles that the current tool accepts, then the models on each device | Corrected |
| Presets | `--smart`, `--think`, `--fast`, `--no-think`. The last of the four wins. `--fast` is the fast model with no reasoning | No Presets group. A role stands in for a model name. Thinking is one switch in Options: the role sets it, and the user can change it for one message | Corrected. See the first decision |
| Answer limit | `--max-tokens N`. Setting `chat.max_tokens`. 1200 for ask, prompt and dialog | “Longest answer, tokens” in Options, shown as 1200 | Corrected |
| Cut answer | `-x ok`, `warn`, `error` or `fail`. The default is `error`, exit code 4. `chat` stores the cut answer | A cut answer is an error with a “Continue” button | Same default. ttwui has no cutoff level |
| Timeout | Settings `timeout`, `load.timeout`, `tools.timeout`. I found no flag for one command | “Timeout, seconds” for one message, in Options | New (for one message) |
| Template | `-T NAME` or a file. `templates/NAME.md`. The gap is `{{input}}` | Manage, Templates. The mockup now writes the ttt marker. It wrote `{input}` | Corrected |
| Agent | `-A NAME` or a file. `agents/NAME.md`. Frontmatter: `description`, `model`, a template, `mcp:`. The text is the system prompt | Manage, Agents: name, description, preferred model, template, instructions, MCP Capabilities | Corrected |
| MCP | `-M NAME` or a file. `mcp/NAME.json` with an `mcpServers` map. Whole files. ttt starts the servers and does not ask | “MCP Capabilities”: a whole file or single capabilities, and “ask before a capability changes something” | New: single capabilities, and the question |
| Restore | `-R` or `--restore`. Setting `restore`. `--keep` for one run. `ttt state save` and `load` | “Restore mode” switch in Settings | Same. ttwui has no `--keep` and no saved state |
| Threads | `ttt chat -t THREAD`. One JSON Lines file for each thread. Temporary and tied to a terminal. `ttt chat save` keeps one | Thread list, tool result cards in a thread, Scratch for results not sent | Open: where ttwui threads live. New: result cards |
| Attach | `-a FILE` and `@path` on ask, prompt and dialog | Attach menu: File, Result of a tool, URL | New: result and URL |
| Commands | About 35 commands | The Tools mode lists 10: ask, ocr, say, asr, embed, rerank, classify, fits, models, disk | Open: which commands ttwui shows |
| A tool inside a chat | Pipes between commands | “Send as” dropdown next to Send. The result goes into the thread | New |
| Load and unload | `ttt load`, `ttt unload`, `ttt fits`, `ttt models`, `ttt top` | Manage, by device and by model. A confirm sheet before a load that unloads another model | Same actions. New: the confirm step |
| Get a model | A model import script and `docs/model-import-api.md` | Download from the repos of the device, with a fit line. No import | Open: what lists the repos |
| Tags on a model | Not found | Free tags, next to the roles | New |
| Save | `ttt chat save` to a file | Save to a utote store, Download to this device, other stores as context later | New |
| woollama | `TTT_VIA_WOOLLAMA=1` for code, review and judge | Not in this version | Decided |

## Mockup errors, corrected

The mockups had these five errors against ttt. All five are corrected in the mockups as of 30 December 2026.

1. **Role names.** The mockups now use ttt role names: smart, fast, coder, ocr, asr, tts, rerank. They used chat, vision and speech to text.
2. **Presets.** The Presets group is removed. The Model list shows roles first, because a role stands in for a model name.
3. **Template gap.** The template editor now shows the ttt marker `{{input}}`.
4. **Agent fields.** The agent editor now has a description field and a template field.
5. **Answer limit.** Options now shows 1200, the ttt value for ask, prompt and dialog. The real value must come from `chat.max_tokens`.

## Decisions needed

Each decision changes the CLI, the web UI, or the two. The first four block the build of ttwui.

| Decision | Options | My recommendation |
| --- | --- | --- |
| One rule for roles | ttt gives a role in three ways: -m ROLE, the flags --smart, --think, --fast and --no-think, and a role filter for each tool. A: one role table that gives, for each role, the model, the thinking default, and the commands that accept it. The two clients read that table. B: keep the three ways and copy them in ttwui | A. The owner asked for this. The ttwui Model list already assumes it: it shows only the roles that the current tool accepts |
| Where ttwui threads live | The ttt run-time directory (temporary), the ttt state directory, or a utote store | No recommendation. ttt threads are temporary and tied to a terminal, and ttwui needs threads that stay |
| Thread file format | Use the ttt JSON Lines file as it is, or add a record type for a tool result | Add a record type. ttwui puts tool results in a thread, and ttt must read them |
| Does ttwui write the ttt config directory? | Read only, or read and write for templates, agents, MCP files, the `models` file and settings | Read and write through a cross-origin method that runs on the host; read only when the page calls the device directly |
| Best available | ttwui only, or also a value for `-C` in ttt | Also in ttt. If not, the same request goes to different devices in the two clients |
| Single MCP capabilities | ttt gets a way to allow single tools from a file, or ttwui takes whole files only | No recommendation. It depends on the cost in ttt |
| Question before a capability changes something | ttwui only, the two clients, or none | The two clients. ttt starts servers and does not ask today |
| Commands in the Tools mode | A fixed list in ttwui, or one list that ttt gives with a plain name for each command | One list from ttt. Then a new command shows in the two clients |
| Tags on a model | A field in the `models` file, or a ttwui setting | In the `models` file, so that `-m` can use them later |
| Restore | ttwui has the switch only, or also `--keep` for one run and saved state | The switch only in the first version |

## Decided so far

The owner decided these items in the design session on 30 December 2026.

- ttwui has four modes: Chat, Tools, Status, Manage. “Tools” means the ttt commands.
- “MCP Capabilities” is the name for what a model can use. The name leaves room for MCP resources and prompts.
- A role stands in for a model name. The flags --smart, --think, --fast and --no-think are short ways to give a role. ttwui shows roles and has no presets.
- The frontmatter field for the short text is `description`.
- No woollama router in this version.
- No model import in ttwui. A model is loaded, unloaded, removed or downloaded.
- A model can have more than one role, and free tags.
- “Run on” is one icon next to the Model list. The default is best available.
- Results show the device in a small footer. Results are not grouped by device.
- The answer limit, the timeout and the thinking control are in Options. Restore mode is in Settings.
- Each result has Save (to a utote store) and Download (to this device).
- The themes are the seven duckeye themes. Deep Field is the default.

## Sources and limits

- Mockups: the 26 layouts in `docs/design/layouts/`.
- UI rules and open questions: `docs/superpowers/specs/2026-12-30-ttwui-ui-design.md`.
- ttt: the public TTt repository at commit c508c14 of 30 December 2026. I read `README.md`, parts of `docs/manual.md`, `deploy/ttt.models.example`, `bin/config-keys.tsv`, and the flag parsing in `bin/ttt`.

Not checked:

- The help text of each command, and the code of the commands.
- The tool record with typed parameters and an effect (read, infer, control). The design prompt names it, and I did not find it in the files that I read.
- “Straight tool definitions” as a second source of MCP capabilities. The manual section that I read describes MCP files only.
- How ttt gets the list of models in the repos.
- The mockups at full size. I saw most of them only as small pictures.
