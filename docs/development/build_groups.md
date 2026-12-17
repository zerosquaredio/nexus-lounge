# Build spec: groups, one way to name a set of people

Status: stage 1 built and deployed (2026-12-01: `groups.ts`, `hubctl group`, schema 19); stages 2 (Bluesky lists) and 3 (more permissions) built 2026-12-02
Last updated: 2026-12-01

Permissions are starting to name people in several places: a mob's
handlers ([build_mobs.md](build_mobs.md) §9), which visiting mobs a room
takes, who may use an object's actions
([build_object_actions.md](build_object_actions.md) §2), and later who
may enter a board's room. Each could invent its own way of saying who.
This spec gives them one: a **set** of people, written the same way
everywhere, checked by one function ("is this person in this set?").

Today the hub has fixed sets, each made for one purpose: the admin
(whoever runs `hubctl`), each board's sysop (from registration), each
board's members (from the boards' reports), and `space.vouchedFrom`
(boards whose members without an AT account are shown). No named groups,
no lists.

## 1. Decisions

1. **One vocabulary.** Wherever a permission names people, it takes a
   list of up to 10 **sets**, a person being allowed when in any of them
   (§2). The forms are the same in `hub.json`, in a board's or keeper's
   record, and in `hubctl`.
2. **Three sources of sets:** groups the hub works out for itself
   (built in), groups the admin keeps (`hubctl group`), and lists people
   keep themselves, as **Bluesky lists**, read by the hub.
3. **A person's list never grants power over the hub.** A Bluesky list,
   or anything a board or keeper names, only ever gives people rights over
   that owner's own things (their mob, their room). The hub's own powers
   (moderating, approving, the admin's settings) stay with the admin, and
   the admin's groups.
4. **Conditions on time**, on any set: how long someone's AT account has
   existed, how long since they first came to this hub, how long they've
   been a member of a board. Against throwaway accounts, mainly: waiting is
   the one thing a throwaway can't skip.
5. **People without an AT account** are a set of their own, `guests`,
   and in none of the others unless a set says so: they're shown only
   where the hub allows them (`space.vouchedFrom`), known only by their
   board and local name (`alice@coolbbs`), and can't be named one by one.

## 2. The forms

| Form | Who |
|---|---|
| `did:plc:…`, `@ana.example.com` | one person (a handle is turned into its DID when the setting is made, and kept as the DID) |
| `group:everyone` | anyone in the world (who may talk: signed in, or confirmed at their board), guests included where allowed |
| `group:signed-in` | anyone in the world with an AT account (everyone but guests) |
| `group:guests` | people in the world without an AT account, shown through a board the hub vouches for (`alice@coolbbs`) |
| `group:sysops` | the sysops of the hub's registered, active boards |
| `group:moderators` | the hub's admins (`admins.root` and the `admins` group). The moderators below them, since 2026-12-16, are a group of their own, `group:mods` (`admins.moderators`; build_voice.md §2f part 5) |
| `board:coolbbs` | coolbbs's members (as its reports say), guests among them only if coolbbs is vouched for |
| `board:coolbbs/sysop` | coolbbs's sysop |
| `group:NAME` | a group the admin keeps (§3) |
| `list:at://did:plc:…/app.bsky.graph.list/…` | the members of a Bluesky list (§4) |

**Time conditions**, after any form but a single person, as `?` and
`&`-joined pairs, each a whole number of days from 1 to 3650:

| Condition | Met when |
|---|---|
| `accountDays=N` | their AT account was created N or more days ago (from its first PLC operation, as registration's minimum age checks) |
| `hubDays=N` | they first signed in to this hub N or more days ago |
| `memberDays=N` | (with `board:`) they have been that board's member N or more days |

So `group:signed-in?accountDays=30&hubDays=7`: anyone with an AT account
a month old who first came here a week ago. Guests meet no `accountDays`
or `hubDays` (they have neither); `memberDays` works for them.

## 3. The admin's groups

```
group list                     the admin's groups, with how many each
group show NAME                its members
group add NAME WHO... [--note TEXT]
                               WHO: @handles or DIDs, up to 500 a group
group remove NAME WHO...
group delete NAME
```

`NAME`: `[a-z][a-z0-9-]{0,23}`, not one of the built-in names. Kept in
the hub's database, read again every half minute as the other admin
settings are, each change in the moderation log with who made it. A
group used by a setting can't be deleted until the setting stops naming
it (the command says which).

## 4. Bluesky lists

People already keep lists in the Bluesky app (`app.bsky.graph.list`,
curation lists): public records in their own account. A keeper naming one
as their mob's handlers manages it there, with nothing new for the hub to
store or for them to learn.

- **Only the owner's own lists,** for the owner's own things: a list
  named in a record must be in the same account as the record (decision 3).
  The hub's admin may name anyone's list in `hub.json` or a group.
- **Read, not trusted live:** the hub reads a named list when the setting
  is first seen and again hourly, keeping only members it knows (signed
  in here, or its boards' members), up to 500; a list it can't read
  holds no one until it can.
- **Public:** a Bluesky list's members are visible to anyone. Right for
  "who may look after my pet", wrong for anything that should be private;
  the docs say so where they offer it.
- Moderation lists (`modlist`) aren't used: those are for muting and
  blocking, and mean something else in Bluesky.

## 5. Limits

10 sets a permission; 500 members an admin's group, 50 groups; 500
members read from a list, 100 lists read in all, each hourly. The check
itself only consults what the hub already holds (presence, boards'
members, profiles, its groups, the lists read), never fetching while
someone waits.

## 6. In the hub

- `groups.ts` (new): parsing a set, `inSet(person, set)` and
  `inAny(person, sets)`, the admin's groups (store), and the list reader.
  A person here is what the world already knows of someone: their DID if
  they have one, their board and local name if a guest, their boards.
- `registry.ts`: `hub_group (name, note, created_at)` and
  `hub_group_member (name, did, added_at)`; `profile.created_at` is
  already when someone first signed in (for `hubDays`); boards' members'
  first-seen dates for `memberDays` are kept from the boards' reports.
- `cli.ts`: the commands.
- First users: a mob's handlers (build_mobs.md §9: `handlers` becomes a
  list of sets), and rooms' `mobs.visitors` and `items` (§5, §8 there),
  which gain the sets as a fourth choice beside `none`, `own` and `any`.

## 7. Stages

1. The forms and the check, the built-in groups, the time conditions,
   the admin's groups and their commands, with tests. **Built
   2026-12-01.** As built: an account's age is kept in `account_age`,
   looked up a minute at a time in the background for the accounts the
   check was asked about (so the first check of someone new says no), and
   tried again after a week if the directory couldn't say; `board:` sets
   count a member unless they denied it, on an active board; a list parses
   but holds no one until stage 2; `hubctl group check SET WHO` answers
   one check, for the admin.
2. Bluesky lists. **Built 2026-12-02.** As built: a list asked about is
   read in the background (`learnLists`, five a minute), from its
   owner's account: the list record (a curation list, else no one) and
   its `listitem` records naming it; **only the members the hub knows**
   (signed in here, or reported by one of its boards) are kept, up to
   500, so no one else's DID is held (decided 2026-12-02); kept in
   memory, read again hourly, and until first read it holds no one.
   Someone the hub didn't know when a list was read, asked about, has
   it read again within ten minutes. One that
   can't be read keeps what it held and is tried again in ten minutes.
   At most 100 lists held. A list in a board's record must be the
   board's own (`mob.handlers` already checks it).
3. Each permission that names people taking sets, as each is built
   (mobs first). **Built 2026-12-02** for: a mob's handlers (stage 1);
   a place's `mobs.visitors` (a list of sets beside `none`, `own` and
   `any`: a mob whose keeper is in one, in `hub.json`, DIDs not handles);
   a board's room's `enter` (who may go in; its sysop and the hub's
   admins always may); and an object's `who` (`{ ACTION: [sets] }`, in
   place of its program's level for that action, shown as `listed`; its
   board's sysop and the hub's admins always may). In a record, sets are
   checked once (`recordSets`): no handles, and a list only the record's
   own account's. The fork publishes `enter` and `who` (`8da55d3a`).
