# Browser reach measurement

`reach.py` measures what a browser page can do against one device, in Chromium
and Firefox, on a `file://` page and an `http://localhost` page.

Set two variables, then run `python3 measure/reach.py`:

- `TTWUI_REACH_DEVICE`: host or host:port only, plain http (no scheme, path, user name, query or space).
- `TTWUI_REACH_KEY`: the device key.

It prints one JSON line per case: `browser`, `page`, `secure_context`,
`crypto_subtle`, `module_script_loads`, `module_script_error` (why it did not load, or null), `chat_status`, `sse_first_event`.
The address and key never appear in the output, in a file, or in the page source.

Rows run on the stub prove the harness, not the device.

Run only by the person the lead names; the executor of this plan runs it against the stub only.

If `module_script_loads` is false in either browser on the `file` page, phase 1
stops (design 3, goal 1). Design 4 says the design then comes back.
