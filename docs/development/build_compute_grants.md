# Build spec: what boards may run, set by the admin

Status: built and deployed 2026-11-30 (hub `6dcabe8`)
Last updated: 2026-11-30

Which boards may publish live objects, which may use value types of their
own, and which programs and types the hub has approved were all lists in
`hub.json` (`compute.owners`, `compute.boardTypes`, `compute.programs`,
`compute.types`), changed by hand and taking effect only on a restart.
This slice lets the admin change them with `hubctl`, kept in the hub's
database and taking effect within half a minute, as blocking art does, and
lists what boards have published that waits for the admin's say.

## 1. Decisions

1. **`hub.json` stays the base; the database adds to it.** What `hub.json`
   lists still holds. A board's setting in the database overrides
   `hub.json`'s for that board, either way (a board `hub.json` lists can
   be turned off), until the admin clears it. Programs and types approved
   in the database add to `hub.json`'s lists; one approved in `hub.json`
   is taken off there, as now.
2. **Read again every half minute**, beside the art blocks; a change that
   lets more in (a board turned on, a program approved) has the hub read
   the boards' objects again at once, so it is taken without waiting for
   the hourly read.
3. **What waits is kept.** When the hub meets a program it hasn't approved,
   or a type a board in `approve` must have approved, it notes it (what,
   its hash, which board's object names it, its name, first and last seen)
   instead of only logging it. `hubctl compute waiting` lists them; a hash
   approved, or no longer named for a week, leaves the list.
4. **Each change goes in the moderation log**, as blocks do, with who ran
   it (the command line) and a note if given.
5. **No admin web page (decided 2026-11-30).** Changing what the hub runs
   stays on the server, through `hubctl` over SSH, as the other admin
   commands: the server's key is a far stronger guard than a web sign-in,
   and an admin page would be a large new surface (a stolen session or one
   forged request could have the hub run an unvetted program) for little
   gain on a hub its admins already reach by SSH. What may come instead
   adds no power to the web: a notice to the admin when something waits,
   and boards asking at registration, a request that lands in the waiting
   list for the admin to decide with `hubctl`.

## 2. The database (schema 17)

```sql
--  a board's settings for live objects, over hub.json's
CREATE TABLE compute_board (
    bbs        TEXT PRIMARY KEY,
    objects    INTEGER,            -- 1, 0, or NULL: as hub.json says
    types      TEXT CHECK (types IN ('none', 'approve', 'free')),  -- or NULL
    note       TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
);
--  programs and types the admin approved, beside hub.json's
CREATE TABLE compute_vetted (
    kind      TEXT NOT NULL CHECK (kind IN ('program', 'type')),
    sha256    TEXT NOT NULL,
    note      TEXT NOT NULL DEFAULT '',
    vetted_at TEXT NOT NULL,
    PRIMARY KEY (kind, sha256)
);
--  what boards' objects name that waits for the admin
CREATE TABLE compute_waiting (
    kind       TEXT NOT NULL CHECK (kind IN ('program', 'type')),
    sha256     TEXT NOT NULL,
    bbs        TEXT NOT NULL,
    did        TEXT NOT NULL,      -- the account publishing it
    name       TEXT NOT NULL DEFAULT '',
    first_seen TEXT NOT NULL,
    last_seen  TEXT NOT NULL,
    PRIMARY KEY (kind, sha256, bbs)
);
```

## 3. `hubctl`

```
compute                      each board's settings, and what is approved,
                             saying which come from hub.json
compute board NAME [--objects on|off] [--types none|approve|free]
                   [--note TEXT]
compute board NAME --reset   back to what hub.json says
compute waiting              programs and types waiting, by board
compute approve program|type SHA256 [--note TEXT]
compute unapprove program|type SHA256
```

`SHA256` may be its first 12 or more digits, of something waiting or kept.
Approving a program is still a judgement: check its source first
(`hubctl program check`).

## 4. The hub

- `compute_grants.ts`: the store (`ComputeGrants`): the three tables, the
  effective settings (`objectsFor(bbs)`, `typesFor(bbs)`,
  `programApproved(sha)`, `typeApproved(sha)`), `refresh()`, `note()` for
  what waits, and the commands' changes.
- `board_objects.ts`: asks the store, not `config.compute` directly, and
  notes what waits.
- `main.ts`: the store read again every half minute, the boards read again
  when more is let in.
- `cli.ts`: the commands; `programs` says vetted by either.

## 5. Stages

1. The store, the hub using it, the commands, with tests.
2. Deployed (the database backed up first: a schema change).
