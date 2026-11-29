# Counter (people add to it)

A counter that people change: a live object program of the shared
`counter` type ([value types](../../docs/development/build_value_types.md)
§2.1), and the framework's first with **actions**
([build_object_actions.md](../../docs/development/build_object_actions.md)).
It is the test of actions stage 1, before the chessboard.

**Input** (in the object's record), optional: what it counts,
`{ "label": "Visitors", "unit": "people" }`.

**Actions** (its manifest declares them; the hub checks who may and the
arguments before the program runs):

| Action | Arguments | What it does |
|---|---|---|
| `add` | `amount`, a number (1 if not given) | Adds it. Refused past a billion either way |
| `reset` | none | Back to 0. Refused if it's at 0 already |

A manifest for it:

```json
{
  "fetch": [],
  "values": "counter",
  "actions": [
    { "name": "add", "label": "Add one", "who": "near",
      "args": { "amount": { "kind": "number", "min": -100, "max": 100 } },
      "say": "{by} adds {amount} to {object}" },
    { "name": "reset", "label": "Reset", "who": "near", "confirm": "Back to 0?",
      "say": "{by} resets {object}" }
  ]
}
```

**Values:** `value`, and `label` and `unit` from its input. It keeps its
count as its working state, so the count holds between actions and
across the hub's restarts. Give its object record **no interval**, and it
runs only when someone acts (and once when the hub takes it, for its
first values).

**Build** (reproducible: the same source and compiler give the same bytes):

```
npm ci --ignore-scripts
npm run build
```

AssemblyScript 0.28.20 with `--runtime stub --use abort= --maximumMemory 16
--exportStart _initialize`, as the weather and status programs. The build
of this source has SHA-256
`7d22e72a6d8813e2267b133d7c8930a81baa155298f9a33fcebee4f9ec62d406`, which
the hub's tests check, building it with the hub's own source check too
(`hub/control/test/object_actions.test.ts`). `json.ts` is the weather
program's, unchanged.

**Licence:** BSD 2-Clause, as the rest of this repository.
