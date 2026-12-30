# ttwui

A web app for Tiiny devices. It gives, in a browser, the tools and settings of the `ttt` command line.

Status: proof of concept. The design is in `docs/superpowers/specs/2026-12-29-ttwui-design.md`. No code yet.

- Static mode: open the page from disk or `http://localhost`. It calls a device's model routes directly.
- Server mode: `ttwui-serve`, a small Python proxy, adds the system routes, https and phone use. It keeps no keys.

## `ttwui-serve` notes

- It answers only to `Host` names it knows (DNS-rebinding guard): `localhost`, `127.0.0.1` and `[::1]` on a loopback listen, the listen host, and each `--allow-host NAME` (repeatable). Any other `Host` gets 403.
- **The target host is free.** The page names the device in `X-Ttwui-Target`, and the server connects to any host and port it can reach, then returns the answer. Anyone who holds the page password can use the server to reach anything the server's machine can reach. Give the password only to people you trust with that.
- The log holds method, backend id, path (no query), status and byte count. No header, body or query is logged.
- A request body over 1 MiB gets 413. A client that stalls for 60 s is dropped.

- State, including sealed device keys, lives in a utote store.

License: MIT.
