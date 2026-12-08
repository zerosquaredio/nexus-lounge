# Robot cat (the walkthrough's static object)

The robot dog's program ([../pet](../pet)) with a cat's words: it pads,
slinks and blinks where the dog trots, bounds and wags. Its moves, its
actions and its type (`../pet/pet.type.json`) are the dog's.

It's here for the board manifest walkthrough
([build_board_manifest.md](../../docs/development/build_board_manifest.md)
step 9): a board's object whose program the hub hasn't approved, shown
static with its note until the admin approves it, then moving.

**On a board**, as the dog is (see its README), naming `cat.wasm`, its
sources `cat.ts` and `json.ts`, and the dog's type file, with the same
build: `assemblyscript@0.28.20`, entry `cat.ts`, the same options. Build
with `npm run build` (or the dog's `node_modules/.bin/asc` with the same
options).
