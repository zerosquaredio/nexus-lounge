# AwakeMUD CE beside a board

[AwakeMUD CE](https://github.com/luciensadi/AwakeMUD) (Shadowrun, C++, from
CircleMUD and DikuMUD), run beside a board on the board's own server, for
the board's members to reach through a door. The trial runs it beside test2
on the hub's server; the plan is
[docs/development/build_mud_trial.md](../../docs/development/build_mud_trial.md).

- `Dockerfile`: builds an unmodified pinned commit, without the GitHub
  integration, and runs it as a plain user (uid 10000) in Pacific time.
- `mud.sh`: builds, starts and looks after it on the server (run as root).
  `scripts/deploy.sh mud CMD` uploads this folder and runs it there.

## How it's laid out

| What | Name (trial) | Notes |
|---|---|---|
| Network | `test2mud` | `internal`: no way out to the internet, no published ports |
| Database | `test2mud-db` | MySQL 8.4 (pinned digest), 384 MB, its data in the volume `test2mud-db` |
| MUD | `test2mud-mud`, alias `awakemud` | port 4000 on the network only, 512 MB, read-only apart from the volume `test2mud-lib` at `/app/lib` |
| Board | `test2bbs` | joins `test2mud`; its door connects to `awakemud:4000` |
| Home | `/srv/test2mud` | `secrets.env` (root only), `src/` (the source), `kit/` (this folder), `backups/` |

Both containers drop all capabilities, can't gain privileges, and have a
process limit. The database runs as its own user (999).

## The database password

`secrets.env` holds the database's root and game passwords, made by the
first `build`. AwakeMUD compiles its database password into the binary
(`src/mysql_config.cpp`), so the image is built on the server, takes the
password as a build secret, and is never pushed anywhere. Changing the
password means a rebuild.

## The staff contact address

AwakeMUD shows a staff address on its login screen and in its frozen,
banned and policy messages. It's compiled in, and set by `STAFF_EMAIL=` in
`/srv/test2mud/settings.env` (not in this repo). After changing it, `build`
and then `start`, which replaces the running MUD with the new build.

## Using it

From a checkout of this repo:

```
HUB_SSH=ubuntu@15.204.57.9 bash scripts/deploy.sh mud build    # fetch the pinned commit, build awakemud:26aad8d
HUB_SSH=ubuntu@15.204.57.9 bash scripts/deploy.sh mud start    # database, MUD, and connect test2bbs
HUB_SSH=ubuntu@15.204.57.9 bash scripts/deploy.sh mud check    # the board reaches it; it can't reach out
HUB_SSH=ubuntu@15.204.57.9 bash scripts/deploy.sh mud status
```

The first `start` loads AwakeMUD's schema with the project's own script
(`docker/db/init-db.sh` in its source), which applies its migrations
best-effort.

**The first staff character:** make a character through the door, quit
out of the game, then `deploy.sh mud staff NAME` (rank 10, the highest, as
AwakeMUD's README says), and log in again.

**Backups:** the hub server's nightly backup (`hub-backup`) holds a
database dump, a copy of the `lib/` volume (player houses, storage,
vehicles, the game's own files) and `/srv/test2mud`'s settings. By hand,
`deploy.sh mud backup` writes the first two to `/srv/test2mud/backups/`.
Take one before any update.

**Updating:** change `COMMIT` in `mud.sh`, back up, `build`, then
`stop`, `docker rm test2mud-mud`, and `start`. The `lib/` volume keeps the
old copy of the game's files; if the new commit changes the world files,
copy them in from the new image by hand. Look in the source's
`SQL/Migrations/` for database changes to apply.

**Replacing the board's container** (`deploy.sh board`) joins the new one
to `test2mud` again.

## Its licences

AwakeMUD CE's, AwakeMUD's, CircleMUD's and DikuMUD's terms apply
(`LICENSE.txt` in the source, and the game's `credits`):
- no material profit: no fees, and no paid perks;
- the login screen and `credits` stay as they are;
- the source stays public; changes to it would go in a public fork;
- DikuMUD asks to be told of a new MUD on its code. We'd tell them when it
  opens beyond a closed trial.
