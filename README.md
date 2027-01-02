# ttwui

A web page for Tiiny devices. It gives, in a browser, the chat path of the `ttt` command line: First run, Unlock, Chat thread, Confirm a load, Options, Devices, Settings and Errors.

Status: version one is built and under review. It is not released. The Status dashboard, Tools and Manage come later. Nothing here was run against a real device: the tests use a stub device. See "What was measured" below.

## Open the page

- **From disk.** Open `web/index.html` in a browser. There is no build step and no download: the page loads only its own files.
- **From a static file server.** Serve the `web/` folder, for example `python3 -m http.server --directory web`, and open it on `http://localhost`.
- **With `ttwui-serve`.** `python3 bin/ttwui-serve` serves the page and relays the requests of the page to a device. It listens on `127.0.0.1:8080` by default. Run `python3 bin/ttwui-serve --help` for the options.

On the first visit the page asks for the address of a device, its key and a passphrase. The key is sealed under the passphrase in the storage of the browser. The page sends the key only to the address you saved. A forgotten passphrase loses the saved threads; there is no recovery.

## `ttwui-serve` notes

- **`--allow-target URL` (repeatable) lists the devices the server may reach.** A listen address that is not loopback needs at least one (and `--cert`, `--key-file` and `--password-file`); without it the server exits with code 2 before it binds. A request whose `X-Ttwui-Target` is not in the list gets 403, and the server makes no outbound request. The whole target must match: scheme, host and port, compared after normal form (host in lower case, one trailing dot dropped, IPv6 in its short form, the default port 80 or 443 filled in). There is no prefix or suffix match. On a loopback listen the list applies whenever you give it; with no list, the target is free (next note). Example: `python3 bin/ttwui-serve --host 192.0.2.7 --cert cert.pem --key-file key.pem --password-file page-password --allow-target http://kitchen:8080`
- It answers only to `Host` names it knows (DNS-rebinding guard): `localhost`, `127.0.0.1` and `[::1]` on a loopback listen, the listen host, and each `--allow-host NAME` (repeatable). Any other `Host` gets 403.
- **With no `--allow-target`, the target host is free** (loopback listen only). The page names the device in `X-Ttwui-Target`, and the server connects to any host and port it can reach, then returns the answer. Anyone who holds the page password (or anyone who can reach a loopback server that has none) can use the server to reach anything the server's machine can reach. A redirect is followed only for a keyed request (one that carries a device key), and only to the same scheme, host and port, at most three times. A request without a key is not followed: the 3xx answer and its `Location` go to the browser as they are.
- It keeps no key after a request. The log holds method, backend id, path (no query), status and byte count. No header, body or query is logged.
- A request body over 1 MiB gets 413. A client that stalls for 60 s is dropped.
- It sends no CORS header, so a page opened from disk cannot use it. `docs/superpowers/measurements/route-classes.md` shows what was measured, against the stub only.

## Run the tests

You need Python 3.10 or later with `pytest` and `playwright` (Python), and Node 18 or later. The page tests need browser builds that match your Playwright version: `python3 -m playwright install chromium firefox`. Put them off a small system disk with `PLAYWRIGHT_BROWSERS_PATH=<folder>`.

```
node --test tests/js/
python3 -m pytest tests/py -q
python3 -m pytest tests/page -q
```

The page tests run in Chromium and in Firefox, each on three origins of the page: a `file:` URL, a plain static server and `ttwui-serve`. They take several minutes in one run. Read the summary line: a green run that skips or collects nothing is not a pass. Each test starts a new browser context, so no profile is left behind.

## What was measured

Against a stub device on `127.0.0.1`, in Chromium and Firefox. Not measured: a real device, the route classes of a real device, Safari, a host app and a Tiiny app as ways to reach a device.

## Layout

- `web/` is the page: classic scripts, no modules, no build step. `web/state/` holds the unedited copies of utote (Apache-2.0) and the wrapper that loads them.
- `bin/ttwui-serve` is the relay. `tests/stub_device.py` is the stub device.
- `docs/superpowers/` holds the design, the plan and the measurements. `docs/design/layouts/` holds the layouts as they came from the design.

License: MIT. The copied utote files keep their own license (`web/state/LICENSE-utote`).
