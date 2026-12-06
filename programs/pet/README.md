# Robot dog (a pet that moves)

A small robot dog: the framework's first **mob**, a live object that moves
about the hub's places ([build_mobs.md](../../docs/development/build_mobs.md)).
An original design, not any game's character.

It wanders its rooms now and then and naps when nobody is about. It
greets someone it isn't standing by, and sits when someone standing by it
pets it (the map and chat walk you up to it first). Called, it comes:
straight over in its own room, or from the next room, a room at a time
(the hub tells its program where the caller is), going up to them when
it arrives, and giving up if they've gone. It fetches a ball thrown for
it: the hub throws a real ball from the thrower's hand, aimed near the
far side of the room, which every view sees fly and land (it bounces, or
glides where a place is weightless; build_places_physics.md); the dog
runs to where it lands and picks it up, and on its next run races it back
to them. Its keeper (its board's sysop) may set it following them, room
by room, or tell it to stay.

It asks the hub to move it (`move`) and says what it does (`emote`); the
hub decides whether it may (the three yeses, and a minute between rooms
and between emotes), so a move refused simply isn't made, and its next
run sees where it really is.

**Its type** (`pet.type.json`, a board type in the `game` category):
`doing` (`idle`, `wandering`, `following`, `sitting`, `fetching`,
`sleeping`), `mood` (`happy`, `curious`, `sleepy`) and `since` (a time).

**On a board** (ENiGMA½, `atProto.publishing`), the type, then the
program naming it, then the object, with its `mob`:

```hjson
assets: [
    {
        type: "/enigma-bbs/config/programs/pet/pet.type.json"
        name: "Robot dog"
        description: "What the robot dog is doing, and how it feels"
        themes: [ "pets" ]
        licence: { id: "CC0-1.0" }
    }
    {
        program: "/enigma-bbs/config/programs/pet/pet.wasm"
        source: [
            "/enigma-bbs/config/programs/pet/pet.ts"
            "/enigma-bbs/config/programs/pet/json.ts"
        ]
        name: "Robot dog"
        licence: { id: "BSD-2-Clause", url: "https://opensource.org/license/bsd-2-clause" }
        manifest: {
            fetch: []
            values: { type: "/enigma-bbs/config/programs/pet/pet.type.json" }
            actions: [
                { name: "pet", label: "Pet it", who: "near", say: "{by} pets {object}" }
                { name: "call", label: "Call it", who: "anyone", say: "{by} calls {object}" }
                { name: "throw", label: "Throw a ball", who: "here", say: "{by} throws a ball for {object}" }
                { name: "follow", label: "Follow me", who: "owner", say: "{by} tells {object} to follow" }
                { name: "stay", label: "Stay", who: "owner", say: "{by} tells {object} to stay" }
            ]
            build: {
                compiler: "assemblyscript@0.28.20"
                entry: "pet.ts"
                options: [ "-O3", "--runtime", "stub", "--use", "abort=", "--maximumMemory", "16", "--exportStart", "_initialize" ]
            }
        }
    }
]
objects: [
    {
        name: "dog"
        title: "The robot dog"
        program: "/enigma-bbs/config/programs/pet/pet.wasm"
        input: {}
        interval: 300
        mob: {
            home: "garden"
            roams: [ "garden", "entry" ]
            short: "A small robot dog is sniffing around here."
            long: "A knee-high robot dog with felt ears and a tail that never stops."
        }
    }
]
```

The hub runs it every few minutes on its interval, and sooner as it asks
(every 15 to 60 seconds while someone is in its room). The hub's admin
puts the board in `space.ownMobsFrom`, and approves the program and the
type, as any.

**Build** (reproducible):

```
npm ci --ignore-scripts
npm run build
```

AssemblyScript 0.28.20 with `--runtime stub --use abort= --maximumMemory 16
--exportStart _initialize`, as the other programs. The build of this
source has SHA-256
`1eca6c91f47552d92c638726438592ec2aacbf91998afb014ddd3f43790c6110`, which
the hub's tests check, building it with the hub's own source check too
(`hub/control/test/mobs.test.ts`). The type's file has SHA-256
`1f8b99ce742a614bc7472b887b97a1bb89d194611fa0648d2183b8edb840828a`.
`json.ts` is the weather program's, unchanged.

**Licence:** BSD 2-Clause, as the rest of this repository; the type's file
CC0.
