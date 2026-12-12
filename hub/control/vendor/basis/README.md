# Basis Universal's encoder, as copied into the hub

The hub's own lighter copies of models (`src/cutdown.ts`,
[build_asset_levels.md](../../../../docs/development/build_asset_levels.md)
decision 10) encode their pictures as Basis Universal textures in KTX2
files. This folder is Binomial's own WebAssembly build of the encoder,
run by the hub in Node inside a worker thread (`src/cutdown_worker.ts`).
It never reaches a browser.

| | |
|---|---|
| Source | [BinomialLLC/basis_universal](https://github.com/BinomialLLC/basis_universal), tag `v2_50` (release v2.50, published 2026-08-03) |
| Licence | Apache-2.0: see `LICENSE` and `NOTICE`, copied from the repository at that tag |
| Copied | 2026-12-12 |

## The files

| File | What it is | SHA-256 as copied |
|---|---|---|
| `basis_encoder.cjs` | `webgl/encoder/build/basis_encoder.js` at the tag, renamed `.cjs` so Node reads it as CommonJS inside the hub's ES-module package; otherwise unchanged | `d225ce1e7012609bcfbe338351c8778d95eb1c19d404314d513b2b2df94a6ffb` |
| `basis_encoder.wasm` | `webgl/encoder/build/basis_encoder.wasm` at the tag (the single-threaded build) | `48d4e39ccaa1e290a17d00c13b353a728227bb439108d5e6c944fe6ab80552db` |
| `LICENSE` | The licence | |
| `NOTICE` | The notice the licence asks to be kept | |

The encoder reads PNG and JPEG itself, but the hub hands it raw pixels
(decoded with `pngjs` and `jpeg-js` and made smaller first), since this
build refuses pictures much over 2048 square and encoding the full size
only to drop it would take four times as long.

## The transcoder

The browser side, which turns these textures into the graphics card's
formats, is in `vendor/three/examples/jsm/libs/basis/`: built by the hub
from the same tag's source, without string evaluation, as its README in
`vendor/three` says.

## Updating

1. Choose a tagged release; read its notes for changes to ETC1S or KTX2.
2. Download `webgl/encoder/build/basis_encoder.js` and `.wasm`, `LICENSE`
   and `NOTICE` at the tag; rename the `.js` to `.cjs`.
3. Record the tag, date and the two hashes (`sha256sum`) here.
4. Rebuild the transcoder from the same tag (see `vendor/three/README.md`).
5. Run `node --test test/hub_cuts.test.ts`, then look at a copy in a
   browser at Low Detail.
