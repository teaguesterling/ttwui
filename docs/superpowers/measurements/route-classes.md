# Route classes (Task 9b)

Run: `python3 measure/routes.py`. Chromium and Firefox gave the same result in every row (96 rows).
`blocked` means the browser stopped the call. `connect` is a POST, as TTt sends it.

| Page | Method | unlock, connect (account CORS off) | interrupt, start/stream | unlock, connect (account CORS on) |
|---|---|---|---|---|
| file | direct | blocked | 200 | 200 |
| file | serve | blocked | blocked | blocked |
| http localhost | direct | blocked | 200 | 200 |
| http localhost | serve | 200 | 200 | 200 |
| https localhost | direct | blocked | 200 | 200 |
| https localhost | serve | 200 | 200 | 200 |

unlock route default holds for the stub: unlock needs a cross-origin method. A `file` page cannot use `serve`, because `ttwui-serve` sends no CORS header. The https rows with `direct` are not a mixed-content test: the stub is on loopback, which browsers trust.

Measured against the stub only. The class of each route on a real device is not measured.
