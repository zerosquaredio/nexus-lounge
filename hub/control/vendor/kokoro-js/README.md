# kokoro-js: the normaliser the hub keeps

Typed lines spoken (`voice/kokoro_text.js`, `voice/speak_worker.js`,
[build_voice.md](../../../../docs/development/build_voice.md) §2e) use
Kokoro-82M through transformers.js, the engine Whisper already uses. The
kokoro-js package itself isn't served: it fetches its voices from
huggingface.co and knows only its own voice names. The hub keeps one part
of it, its text normaliser, in `voice/kokoro_text.js`, as published but
for its import (the hub's copy of the phonemizer).

| | |
|---|---|
| Package | [`kokoro-js`](https://www.npmjs.com/package/kokoro-js) on npm, by hexgrad ([source](https://github.com/hexgrad/kokoro)) |
| Version | **1.2.1** (`dist/kokoro.js`, from `function o(e)` up to `function p(e,a=!0)`) |
| Licence | Apache 2.0: `LICENSE`, copied from the package |
| Copied | 2026-12-16 |

The model (Kokoro-82M, hexgrad, Apache 2.0) and its voices are installed
by the admin (`hubctl voice install kokoro`), each checked against its
hash in `src/voice_words.ts`: onnx-community/Kokoro-82M-v1.0-ONNX at
commit `1939ad2a8e416c0acfeecc08a694d14ef25f2231`, `onnx/model_quantized.onnx`
(SHA-256 `fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478`).
