# ttwui

A web app for Tiiny devices. It gives, in a browser, the tools and settings of the `ttt` command line.

Status: proof of concept. The design is in `docs/superpowers/specs/2026-12-29-ttwui-design.md`. No code yet.

- Static mode: open the page from disk or `http://localhost`. It calls a device's model routes directly.
- Server mode: `ttwui-serve`, a small Python proxy, adds the system routes, https and phone use. It keeps no keys.
- State, including sealed device keys, lives in a utote store.

License: MIT.
