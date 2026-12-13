# three.js, as copied into the hub

The hub's 3D model viewer (`web/model_viewer.js`) draws with
[three.js](https://threejs.org/). This folder is a copy of the parts of it
the viewer uses, served by the hub from its own address. Nothing here is
fetched from a CDN or built: the browser runs these files as they are.
It is the hub's only third-party script
([build spec](../../../../docs/development/build_3d_slice.md), decision 1).

| | |
|---|---|
| Package | [`three`](https://www.npmjs.com/package/three) on npm |
| Version | **0.187.0** (release r187, published 2026-10-30) |
| Licence | MIT: see `LICENSE`, copied from the package |
| Tarball | `three-0.187.0.tgz`, SHA-256 `ff540832ded0cfe919764d24a3d88f3e2a05f23303f876423e4f893841e90728`, npm's own `shasum` `face29ee2de9bcc31a1b573a76f224e35e0b2894` |
| Copied | 2026-11-26 |

## The files

Each file is at the same path here as in the package, under `package/` in
the tarball.

| File | What it is | SHA-256 as copied |
|---|---|---|
| `LICENSE` | The licence | `8b378ebe60e2fe500158cb0ac71cb5e8b7d92953c2abcc63a0eb90499653b5bc` |
| `build/three.module.js` | The library as a module (the WebGL renderer). Imports `./three.core.js` | `104f56145899722094556490d787aae0617cc2fc3382f31df02d724ea1aee341` |
| `build/three.core.js` | The rest of the library, which the file above imports | `613e370f76638fdef83926642bf256dc9615684922de1ce1f63a8583e5d78578` |
| `examples/jsm/loaders/GLTFLoader.js` | Reads `.glb` models | `008ec07cc51409a175fe6f9e24d9998a97069e1de0a42298cd9fdad93bf2bc22` |
| `examples/jsm/controls/OrbitControls.js` | Turning and zooming with mouse and touch | `c7980ea949c527a829cf7416afa8f4dcf50aff31079685e6827d188d3635cc34` |
| `examples/jsm/utils/BufferGeometryUtils.js` | Imported by the loader | `fa8b3930d2c5bc6366516c636dee51fedcaecf51bfd3c245b350bda655fe194b` |
| `examples/jsm/utils/SkeletonUtils.js` | Imported by the loader | `9e53f7de94e1a632b88113536c1c404e243dac973bad2e8e6d514ff49b569e65` |
| `examples/jsm/environments/RoomEnvironment.js` | A room's soft light made in code, for the 3D view's environment at Standard and Full detail (build_looks_content.md decision 7); added 2026-12-11 from the same tarball | `a5090a8742dd40ba17acf5b1b8a76e49c2044db591d2f7286149cc1625ff487d` |
| `examples/jsm/loaders/KTX2Loader.js` | Reads KTX2 textures, which the hub's own lighter copies of models have (build_asset_levels decision 10); added 2026-12-12 from the same tarball, with the change below | `970f9774285b3651f9aba5cd7c19437a4926d1ce1e86fefc7a256714188c4e5b` |
| `examples/jsm/utils/WorkerPool.js` | Imported by the KTX2 loader: the workers it transcodes in | `5ac7095fd566bc9ae48376055fd66edf27cb9ebbf9e1269dc206bfd4933ae9eb` |
| `examples/jsm/libs/ktx-parse.module.js` | Imported by the KTX2 loader: reads a KTX2 file's parts | `f40c491f6c44dde511268121f778a0050e73b1a15fd844c1ae2c78c73213eafc` |
| `examples/jsm/libs/zstddec.module.js` | Imported by the KTX2 loader: Zstandard, which the hub's copies don't use (their textures are BasisLZ), so it's never started | `5cbf818e842628a4464e748594a6deae18ceddda3c2f541e7b3a0ff5fc7611e2` |
| `examples/jsm/math/ColorSpaces.js` | Imported by the KTX2 loader; with the change below | `f2f73ec9d4ba7831cf618ae93739896471701e2c4cbb6d8bc693b3e937e5ad8f` |
| `examples/jsm/libs/basis/basis_transcoder.js` | Basis Universal's transcoder (Apache-2.0, Binomial), which the KTX2 loader fetches and runs in its workers: **not the package's** but built by the hub, below | `24ef1b0c2d32eeee8b21d7d42d5f5c0b8ba391b69743164728d67fe292160577` |
| `examples/jsm/libs/three-vrm.module.min.js` | pixiv's [three-vrm](https://github.com/pixiv/three-vrm) 3.6.1 (`@pixiv/three-vrm` on npm, tarball SHA-256 `d0d05ac76ba315e5979697ac06129c249380f8959f2399cf990881ad26e8b31f`; MIT, see `three-vrm.LICENSE`), its `lib/three-vrm.module.min.js`, for avatars in VRM (H43; build_avatars.md); added 2026-12-12, with its 57 imports of `three` changed as below | `3bb1eeaf34562993c4b9856941f28d3b66aecde47f18fdc8faf3966f4145eb2c` |
| `examples/jsm/libs/three-vrm.LICENSE` | three-vrm's licence, from the same package | `279ec82987aec7e72ecb9850bb704a87e352d577bc7581454c30f3551a88ea92` |
| `examples/jsm/libs/three-vrm-animation.module.min.js` | pixiv's three-vrm-animation 3.6.1 (`@pixiv/three-vrm-animation` on npm, tarball SHA-256 `0eb3ff2d9eb71bffd2dcbd9339fd1774a09649a3807b0832694c9be4c13a2b21`; MIT, see `three-vrm-animation.LICENSE`), its `lib/three-vrm-animation.module.min.js`: plays VRM Animation clips (.vrma), the hub's shared clips, on any VRM avatar (H43 step e); added 2026-12-12, with its 20 imports of `three` changed as three-vrm's are | `b4a46d2e37f6f978f56daadc68467304786340a83e4afa93c4011ff8720b5c47` |
| `examples/jsm/libs/three-vrm-animation.LICENSE` | its licence, from the same package (the same text as three-vrm's) | `279ec82987aec7e72ecb9850bb704a87e352d577bc7581454c30f3551a88ea92` |
| `examples/jsm/libs/basis/basis_transcoder.wasm` | The transcoder's WebAssembly, built with it | `ee5bd7f0833df45683de55d43cbb7e7d7c74d45806ed0c62779d47a3f1dc1048` |

This release of the package has no minified build (`build/` holds only
the full files), so the full ones are copied: about 2.1 MB together
before the web server compresses them.

## The one change

The files under `examples/jsm/` that import the library (all but the
KTX2 loader's helpers in `utils/WorkerPool.js` and `libs/`) import it by
its package name, which a browser cannot follow without an import map or
a build step, and the hub's pages have neither. In each, that one line:

    } from 'three';

is changed to:

    } from '../../../build/three.module.js';

Nothing else is changed. `LICENSE`, the two files under `build/`, `utils/WorkerPool.js` and the
files under `libs/` but the transcoder's two, three-vrm and three-vrm-animation (their
imports of `three` changed as above, 57 and 20, each in its one line) are byte for byte
the package's (the package's `libs/basis/README.md` isn't copied). The line
ends are the package's (LF), which the repo's `.gitattributes` keeps.

## The transcoder, built by the hub

The package's `libs/basis/basis_transcoder.js` makes functions from
strings as it starts (Emscripten's embind does, unless told not to), which
a page may only allow with `'unsafe-eval'`, and the hub's pages don't. So
the two files there are built by the hub instead, from Basis Universal's
own source at tag `v2_50` (the tarball
`https://github.com/BinomialLLC/basis_universal/archive/refs/tags/v2_50.tar.gz`,
SHA-256 `216e49e1f4213d4bfa4afaa07527e16bac28533dddd444197d3aa19230ac130c`),
by `vendor/basis/build_transcoder.sh` with Emscripten 7.0.5: the
repository's own flags for its transcoder, with `DYNAMIC_EXECUTION=0`.
Built twice, the same bytes. Its API is the one the KTX2 loader of this
release calls (`KTX2File`, `initializeBasis`). The pages then need
`'wasm-unsafe-eval'`, to compile the WebAssembly, and `worker-src blob:`,
for the loader's workers (`src/model_files.ts`), and nothing more.

To rebuild: unpack the tarball outside the repo, install the
[Emscripten SDK](https://emscripten.org/docs/getting_started/downloads.html),
run `EMSDK=<its folder> vendor/basis/build_transcoder.sh <source> <out>`,
copy the two files here, and put their hashes in the table.

## Checked by a test

`test/viewer_files.test.ts` fails if a file here does not match its
SHA-256 above, if a file is here that the table does not list, if any
import names a package or an address and not a file in this folder, or if
any of the code names a web address to fetch from.

## Updating

1. Choose a stable release at least two weeks old, and read its
   [migration notes](https://github.com/mrdoob/three.js/wiki/Migration-Guide)
   for the loader, the controls and the renderer.
2. In a scratch folder outside the repo: `npm pack three@<version>` and
   unpack the tarball. Do not add the package to `package.json`.
3. Copy the files in the table from `package/` to the same paths here.
   See what the copied files import (`grep -n "^import\|^} from"`) and
   copy anything new they ask for; remove anything no longer imported.
4. Make the one change above in each file under `examples/jsm/`.
5. Put the new version, date, tarball hash and each file's SHA-256
   (`sha256sum`) in this file, and update the list of files in
   `test/viewer_harness.ts` if it changed.
6. Run `node --test test/viewer_files.test.ts`, then try every sample
   model in a real browser with `node test/viewer_harness.ts 8917`.
7. Update the version in `docs/admin/related_tools.md`.
