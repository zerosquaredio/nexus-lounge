# transformers.js and ONNX Runtime Web: their licences, and what the hub installs

Spoken lines (`voice/space_words.js` and `voice/words_worker.js`,
[build_voice.md](../../../../docs/development/build_voice.md) §2b) are
written down in the speaker's own browser by Whisper, run with
transformers.js on ONNX Runtime Web.

None of the engine is in git: the hub's admin installs it with the
models (`hubctl voice install`), each file checked against the hash
recorded in `src/voice_words.ts` (and below), and the hub serves it from
its own address, under `/voice/engine/`. (The library's minified
JavaScript also sets off GitHub's secret scanning, on a model's name, so
it can't be pushed as it is.) The worker tells transformers.js to fetch
only from the hub (`allowRemoteModels` off), and its own policy lets it
reach nothing else. This folder holds the two licences.

| | |
|---|---|
| Package | [`@huggingface/transformers`](https://www.npmjs.com/package/@huggingface/transformers) on npm |
| Version | **4.3.2** |
| Licence | Apache 2.0: see `LICENSE`, copied from the package |
| Tarball | `huggingface-transformers-4.3.2.tgz`, SHA-256 `5414fb47b11ae2a8c10a3aac68f833e6fb6e9bde03e9e612ad7da3ea9e9d2663`, npm's own `shasum` `142bfe0babf44f07528c3d15a47a2f9bdc7d3f7c` |
| Package | [`onnxruntime-web`](https://www.npmjs.com/package/onnxruntime-web) on npm, the build `transformers.min.js` carries the JavaScript of |
| Version | **1.31.0-dev.20260911-2a43ec07e** |
| Licence | MIT (Microsoft), as its `package.json` says; `LICENSE-onnxruntime` |
| Tarball | `onnxruntime-web-1.31.0-dev.20260911-2a43ec07e.tgz`, SHA-256 `e33ba69d16127f55d7081da9c02f7ba5430b415b74bb7a71ce308e1dd3b4565d`, npm's own `shasum` `c0ad5acdda039e0fdf222a1b94e4e9d583de5aa2` |
| Copied | 2026-12-15 |

## The files

| File | What it is | SHA-256 |
|---|---|---|
| `LICENSE` | transformers.js's licence (in git) | `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30` |
| `LICENSE-onnxruntime` | ONNX Runtime's licence (in git) | `2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c` |
| `engine/transformers.min.js` | transformers.js for browsers, ONNX Runtime Web's JavaScript inside it (`dist/` in its package), installed | `8b5a3171f8876bab2b1820a7d65eb87628e3d30bb5ea85b9dd398e76eb34decb` |
| `engine/ort-wasm-simd-threaded.asyncify.mjs` | ONNX Runtime's loader for its WebAssembly (`dist/` in its package), installed | `134a6762affdbcd869e0671782d68c9d832c23997697b2fa21d39f9b9d7b47eb` |
| `engine/ort-wasm-simd-threaded.asyncify.wasm` | ONNX Runtime's WebAssembly (`dist/` in its package), installed | `176f28db8187735fe7695cae57f743e7e2ba650788509fa357ae91402daf3244` |

jsDelivr serves the same bytes as npm's tarballs (checked 2026-12-15),
so `hubctl voice install` fetches from there.

## Updating

Both packages together, as transformers.js names the ONNX Runtime build it
carries (`1.31.0-dev.…` in `transformers.min.js`): its loader and
WebAssembly must be that build's. Record the new hashes here and in
`src/voice_words.ts`, and admins install again.
