# Browser reach measurement

`reach.py` measures what a browser page can do against one device, in Chromium
and Firefox, on a `file://` page and an `http://localhost` page.

Set two variables, then run `python3 measure/reach.py`:

- `TTWUI_REACH_DEVICE`: host or host:port only, plain http.
- `TTWUI_REACH_KEY`: the device key.

One JSON line per case: `browser`, `page`, `secure_context`, `crypto_subtle`,
`module_script_loads`, `module_script_error`, `classic_script_loads`, `chat_note`,
`chat_status`, `sse_first_event`. The address and key never appear in output, files or the page.

The chat call uses a model that is already running. With none running it sends nothing and says so. It gives up at 120 s (first event) or 300 s (whole call).

Rows run on the stub prove the harness, not the device. Run only by the person the lead names.

`classic_script_loads` false on a Chromium `file` page stops phase 1 (design 5 note).
