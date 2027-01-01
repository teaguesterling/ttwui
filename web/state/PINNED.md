# Pin of the copied utote.js files

Source: the public repository `teaguesterling/utote`, commit `05d3a96ebfb6f9dbde26c5011a5091313fd1929d` (utote.js 0.15.1), folder `clients/utote.js/`, plus the top-level `LICENSE`.
The copies in `src/` are byte for byte. They are never edited. `utote.classic.js` is generated from them by `tools/wrap_utote.py`.
`tests/py/test_state_pin.py` compares each hash below with the file. It reads no file outside this repository.

## Files and SHA-256

| File | SHA-256 |
|---|---|
| `src/adapter.js` | `2c9049ab98b7ecb0b2297c4f39f4528be5f365750d89aa92eff8edd2b106f042` |
| `src/ring.js` | `6d292c1c68fc1380b37d3f16b480747564cefac3cffe514a9e01611159282f34` |
| `src/pairing.js` | `d667a6ddb49c9eb9e398f9fb01402bc25acbe4bbc4b92e1a9eb98036202072d1` |
| `src/household.js` | `b6a8719b1e3878240337db7a8931c61ae25122b7e73a528c491c1f38f4e7d4e9` |
| `src/unlock.js` | `05cf531e6f8997130c4ef38f30481e5a0f2ae088feed1d5ac1fb5306126c4cca` |
| `src/local-provider.js` | `e71693bc29abb1321b617c602bdfe95f1746f2065f40c3be0c174f6d97f0670a` |
| `utote.classic.js` | `fa46662115c98fdfed40b49b54d8db6a4f28c414e8c831d4aae97e818c5eac7a` |
| `LICENSE-utote` | `aac73b3148f6d1d7111dbca32099f68d26c644c6813ae1e4f05f6579aa2663fe` |

`ring.js`, `pairing.js` and `household.js` are copied too. `unlock.js` imports all three (`unlock.js:3-5`), and the utote guide for app authors says to copy them beside `unlock.js` (section 3a, "What changes when an app takes 0.15.0"). The plan named three files; it does not load without these.

## Key derivation (measured at the pin)

What `unlock.js` derives from the passphrase: PBKDF2-SHA256 at 650000 iterations, XOR with HKDF-SHA-256 of the Secret Key. The key opens the person's copy in the keyring (`deriveUnlockKey`, `unlock.js:93-99`). Each line below is quoted from the copy, and the test checks line and text.

| unlock.js line | What | Text |
|---|---|---|
| 33 | makeSecretKey 20 random bytes | `return 'DS1-' + base32Groups(crypto.getRandomValues(new Uint8Array(20)));` |
| 72 | newAccountId 16 random bytes | `export const newAccountId = () => base64url(crypto.getRandomValues(new Uint8Array(16)));` |
| 78 | passphrase text: NFKC, trim | `const typed = typeof password === 'string' ? password.normalize('NFKC').trim() : '';` |
| 95 | PBKDF2 input | `const passwordKey = await crypto.subtle.importKey('raw', enc(typed), 'PBKDF2', false, ['deriveBits']);` |
| 96 | PBKDF2-SHA256, 650000 iterations, salt | `const a = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc('ds-unlock-v1:' + account), iterations: 650000 }, passwordKey, 256));` |
| 98 | HKDF of the Secret Key | `const b = new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: enc(account), info: enc('ds-unlock-v1') }, secretMaterial, 256));` |
| 99 | XOR of the two, an AES-GCM key | `return crypto.subtle.importKey('raw', a.map((byte, i) => byte ^ b[i]), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);` |

The passphrase is NFKC-normalised and trimmed before use (`typedPassword`, line 78). `ttwui.state.store.checkPassphrase` counts the same text.

## Random values

- The Secret Key is 20 random bytes from `crypto.getRandomValues` (line 33). The account id is 16 (line 72). `setUp` calls `makeSecretKey` at line 485, and `newAccountId` as the default of `account` in its signature at line 477.
- `Math.random` appears once in the copies: `adapter.js:721`, the jitter of a retry delay. It makes no key, id or secret. `tests/js/state.test.mjs` pins that this is the only use.

## What ttwui adds on top (lead defaults, the owner may veto; security conditions)

- The account id and the Secret Key that `setUp` makes are kept unsealed in `kv`; the person types only the passphrase. No emergency kit in version one.
- `setUp` also writes a sealed copy of the Secret Key in the `keyring` collection (the ring of a version 2 account, set up by `setUp`, `unlock.js:477-492`). That is the library's own record. It is sealed under keys that need the passphrase and the Secret Key.
- The minimum passphrase length is 8 characters, counted after NFKC and trim, and a fixed block list of common passwords is refused.
- `accept: []` is passed to `setUp` and `unlock`: no device copy and no device listing, so the person types the passphrase on each visit.

## Unlock text honesty

- A lost passphrase loses the threads. The passphrase can be guessed by someone who holds a copy of the browser storage (PBKDF2 at this cost slows each guess; it does not stop it).
- This is not two-factor protection. The Secret Key sits in the same browser store.

## Known limits of the page (Task 21)

- **The typed passphrase in memory.** The field is cleared and the variable that held it is set to an empty string after `setUp` or `unlock`, on success and on failure. A test proves the field is empty and that the text is in no markup, URL, storage or error. No test can prove that the string is gone from memory: a JavaScript string cannot be wiped, and the engine frees it when it chooses. The text stays readable in memory until then, in this page's memory only.
- **`bases()` reads before `tighten`.** `ttwui.csp.tighten` needs the origins of the saved devices, and a device is one sealed document that holds its address and its key. `state.backends.bases()` opens those documents (the key is decrypted in memory) and returns the origins only. The page calls it, then `tighten`, and only then `get`, `list` or any use of a key. The order-spy test pins that `get` and `list` come after `tighten`; it does not count `bases`.
- **The First run document.** A policy meta cannot be removed. The First run load has the open `connect-src`. When the first device is saved, a second meta closes it at once, and the hash is dropped so a refresh is a normal load. A test shows a fetch to an unlisted origin is blocked right after the save.
- **Firefox on a `file:` page** does not report page-file requests to a Playwright listener. The "no third-party request" and "no manifest request" tests use the device call as the positive control there.
- **The library's own keyring record.** `setUp` seals a copy of the Secret Key in the `keyring` collection (see "What ttwui adds"). The condition-1 test names the collections it covers in `CONDITION_1_COLLECTIONS` (`tests/js/state.test.mjs`); it also shows the Secret Key in the clear in no stored document.
- **Policy violation events, measured (Playwright 1.64, Chromium 1248, Firefox 1555).** A blocked font, image and media load raise `securitypolicyviolation` on all three origins in both browsers. Firefox raises no event on the page for a blocked frame (its console reports the `frame-src` block). A `file:` page cannot start a worker in either browser, so `worker-src` is never asked there. `script-src 'self'` and `style-src 'self'` do not stop the page's own files on a `file:` page in either browser (the page loads and works).
- **A stale extra origin (Low).** `meta/origins` lists the origins of the saved devices. A crash between the two writes of a put or a remove leaves an origin that no saved device uses. The policy then allows a connection to that address, and no key is sent there because no device document names it. It is never a missing origin. A later put or remove of a device at that address corrects it.
- **The `ds-unlock` and `ds-pair` databases.** The library opens both even with `accept: []`. Measured before the delete: no record in either. `store.js` deletes them after each open and in `eraseAll`; this is best effort and no claim rests on it.

A passphrase change (`changePassword` in `unlock.js`) seals the person's keyring copy again under the new passphrase; it does not re-encrypt each collection, because the collection keys do not change.
