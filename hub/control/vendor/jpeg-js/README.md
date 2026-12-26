# jpeg-js's decoder, changed to take less memory

The hub reads a model's JPEG pictures to make its lighter copies
(`src/cutdown.ts`, in a worker thread). jpeg-js keeps each block of 8 by 8
pixels as an array of its own, which for a picture 4096 a side at full
colour came to some 600 MB; the server has 4 GB in all. This copy keeps a
row's blocks in one array of 16-bit numbers, and lets each row go once its
pixels are made. The pixels are the same, byte for byte
(`test/hub_cuts.test.ts` compares them). Pictures are still written with
jpeg-js itself.

| | |
|---|---|
| Source | [jpeg-js](https://github.com/jpeg-js/jpeg-js) 0.4.4, `lib/decoder.js` from the npm package (SHA-256 `a3f175fd6f62d142aad94d3bd90f3a30be4e076baf9b6a6fa31c8e84d9d4aa9f`) |
| Licence | BSD-3-Clause for the package (`LICENSE`); the decoder's own heading: Apache-2.0, notmasteryet |
| Copied | 2026-12-26 |
| Changed | the places marked `(hub: ...)`, and the calls of `blockAt` |
