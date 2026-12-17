# The phonemizer: eSpeak NG in the browser

Typed lines are turned into their sounds before Kokoro speaks them, by
eSpeak NG compiled to WebAssembly, in xenova's phonemizer package. It is
one file, with eSpeak NG's program and data inside; it fetches nothing.

| | |
|---|---|
| Package | [`phonemizer`](https://www.npmjs.com/package/phonemizer) on npm, by Xenova ([source](https://github.com/xenova/phonemizer.js)) |
| Version | **1.2.1**, `dist/phonemizer.js` |
| SHA-256 | `193481f474f7c1ea81df3195d18b45df8ef7254dbdccb3f193d60215c4897bec` (1,322,380 bytes) |
| Licences | The package says Apache 2.0 (`LICENSE`, copied from it). What it carries, **eSpeak NG, is GPL 3** (`COPYING-espeak-ng`, from eSpeak NG's own repository); [eSpeak NG's source](https://github.com/espeak-ng/espeak-ng) |
| Copied | 2026-12-16 |

The hub sends this file to browsers, which is distributing it: so it is
served as a file of its own, never joined with the hub's code, with these
licences and the links to both sources beside it (the owner's decision 4.2,
build_voice.md §2e). It isn't in git (`hubctl voice install kokoro` installs
it, checked against its hash), and the hub's pages link to this README.
