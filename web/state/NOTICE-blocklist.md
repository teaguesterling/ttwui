# Block list of common passwords

`blocklist.js` holds the 1000 most common passwords, one string each. It is a screen: it refuses the passwords that guessing programs try first. It does not make a passphrase strong.

- Source: `Passwords/Common-Credentials/Pwdb_top-1000.txt` in the public repository `danielmiessler/SecLists`, commit `f79c915b715cd42f08358999605e04fa0874dfe3`.
- SHA-256 of that file: `9a648a4f30a399af3fed0ff097d7c4f98a73e2e043ba9748d84a1c49f23c0725` (1000 lines).
- Licence: MIT, Copyright (c) 2018 Daniel Miessler (the licence of the SecLists repository).
- Downloaded once, at build time. The page and the tests fetch nothing.

```
MIT License

Copyright (c) 2018 Daniel Miessler

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
