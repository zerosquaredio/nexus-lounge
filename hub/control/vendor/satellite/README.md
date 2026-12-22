# satellite.js's SGP4, as copied into the hub

Satellites in their real orbits ([hub_development_plan.md](../../../../docs/development/hub_development_plan.md)
H50, step 2): the hub fetches each satellite's published elements, and both
the 3D view (`web/space_globe.js`) and the hub itself (`src/orbits.ts`, for
`/orbits` in text) work out where each one is with SGP4, the standard model
those elements are made for. This folder is a copy of the part of
satellite.js that does that: reading elements, propagating them, and
turning a position into latitude, longitude and height. Nothing here is
fetched from a CDN or built: browsers and the hub run the files as they
are. The copy imports nothing outside this folder, makes no code from
strings, and fetches nothing; the package's WebAssembly bulk propagator,
its Doppler, sun and shadow sums and its index are not copied.

The `.d.ts` files beside the scripts are the package's own types, for the
hub's TypeScript; they aren't served.

| | |
|---|---|
| Package | [`satellite.js`](https://www.npmjs.com/package/satellite.js) on npm |
| Version | **7.2.0** |
| Licence | MIT: see `LICENSE`, copied from the package |
| Tarball | `satellite.js-7.2.0.tgz`, SHA-256 `eebc66f7d16609a9cd67552facb67fa919cb471adbc6823001348195e912a6d2`, npm's own `shasum` `e2004b48b51ef6caf024f3d21059d8f4d89faf2d`, its integrity matching npm's |
| Copied | 2026-12-22, from the package's `dist/` |

## The files

| File | What it is | SHA-256 as copied |
|---|---|---|
| `LICENSE` | The licence | `1432ff8b94b91db9f242d908e09f2ecb1a0804a03f76ba844cf052c7bb614d9e` |
| `constants.js` | The constants SGP4 uses | `39efed0e8259640b7132afefd116197a6eee4171479143b363829e4f04237df1` |
| `ext.js` | Julian days, for SGP4's times | `713607c9f084a46e886cf089aade527cbfe5d680c539a6728fe52a392edf7194` |
| `io.js` | Reading a satellite's elements (json2satrec) | `2cf2254f776eb35aee60f1d914edf7be257bb390edb9f8d21ef4ce3c8a59923d` |
| `propagation.js` | SGP4 and sidereal time, gathered | `98bffd4671df7ba2550f65c2cd4c2a3e100ed59cf6861044352462b9ec98ba06` |
| `transforms.js` | Positions as latitude, longitude and height | `21666598552a4bba263b1f315d989f116d89d99f33385e94d3cabf676b504ece` |
| `propagation/SatRec.js` | A satellite's record, and its errors | `edcffa5f13d8960b4480ff844286ca76ca9d2952e989d9f32fad82c14aa6fd7b` |
| `propagation/check-for-decay.js` | Whether one has come down | `cd13c5ca230657ae6f94f47cac8cc2201d60a5f23f8ddf6a79bf93f580844ee1` |
| `propagation/dpper.js` | Deep space: periodic terms | `ccd5dbde780f132298da240369e685a0654f6feeca2ca99e8c1234206e632b20` |
| `propagation/dscom.js` | Deep space: common terms | `4163f176bb7bc196c46f05d5f485fbb64c759fd47ce9fd3c82362b746c641d4d` |
| `propagation/dsinit.js` | Deep space: starting | `5d7ebdc2a28eefcb10e1d857c86cfee4b3db2443541d11d55fcb6a79a561e9ec` |
| `propagation/dspace.js` | Deep space: resonance | `5b34f0cd64c12080583b1b75d1d7a48100aaddbfaad267daa45cb3538e22ae17` |
| `propagation/gstime.js` | Greenwich sidereal time | `a84b7910bec97f8c07723d0054ee4d29ef1c3e9a0c746e848529b627bcc8d7cf` |
| `propagation/initl.js` | SGP4: starting | `fe57ab8af951bccfd95f8e6166f1d5374a9dd126291fda183b658ddfa9523ac7` |
| `propagation/propagate.js` | Where one is at a time | `e937521a49439d9881b46b5c015f9d8e4716ae9646797b34a3a55f4f00ce7ee4` |
| `propagation/sgp4.js` | SGP4 itself | `9dd959b01f49395996e93bf483f906696d20b7bb64d4ba1e61d1d73c1c2d7f04` |
| `propagation/sgp4init.js` | SGP4: a record made ready | `cc47b4efcf8bf9ecca73f40e7a922e18668d0de7082f942b4bdedddaca182b78` |
