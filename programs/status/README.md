# Status (is a page up?)

Whether a web page answers: a live object program of the shared `status`
type ([value types](../../docs/development/build_value_types.md) §2.1),
the framework's second, after the [weather](../weather/README.md).

**Input** (in the object's record): the page, `{ "url": "https://example.org/" }`.
Only `https://`, at most 500 characters.

**Values** (the shared `status` type):

| Reply | `text` | `state` |
|---|---|---|
| Any status below 400 (a redirect, too) | `Up` | `good` |
| 400 or above | `Down: HTTP 503` | `bad` |
| None in time, or the site unreachable | `No answer` | `bad` |
| The hub refused the fetch | `Not allowed to check this site` | `neutral` |

`since` is when the state last changed: the program keeps the state
between updates, so a page that stays up keeps its first `since`.

**Which sites it reaches** is up to whoever publishes it: the program
checks any `https://` page, but the hub fetches only from host names in
the program record's manifest (`fetch`) and in the hub's own
`compute.fetch` list. So a board publishing it lists the sites its objects
check, and the hub's admin allows them. A page bigger than the hub's
per-step fetch size still counts as an answer: the hub gives the status
without the body.

**Build** (reproducible: the same source and compiler give the same bytes):

```
npm ci --ignore-scripts
npm run build
```

AssemblyScript 0.28.20 with `--runtime stub --use abort= --maximumMemory 16
--exportStart _initialize`, as the weather program. The build of this
source has SHA-256
`cc419e31359c4d2de40cf52e713ea3159728ec3ca773b09e6f120c977bfdbbb8`, which
the hub's tests check, building it with the hub's own source check too
(`hub/control/test/status_program.test.ts`). `json.ts` is the weather
program's, unchanged.

**Licence:** BSD 2-Clause, as the rest of this repository.
