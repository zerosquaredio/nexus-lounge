# Build spec: a direct message to the admin when something waits

Status: built 2026-11-30 (several admins, and who did what, added the
same day); deployed 2026-12-01 (hub `3447335`). Bluesky's chat service
granted the narrow permission (`granular`), and the test DM arrived once
the admin followed the hub's account (their chat setting: people they
follow).
Last updated: 2026-11-30

When a board's objects name a program the hub hasn't approved, or a type
that board must have approved, the hub notes it in the waiting list
([build_compute_grants.md](build_compute_grants.md)). Today the admin
only learns of it by running `hubctl compute waiting`. This slice has the
hub send the admins a Bluesky direct message when something new waits,
and has the moderation log say which admin made each change.

The message only tells: what waits and how to look at it. It carries no
link or button that approves anything; approving stays `hubctl` over SSH
(decision 5 there: no admin web page).

## 1. Decisions

1. **From the hub's own AT account, to each admin listed.** The hub
   already keeps an OAuth session for its account (`hub-account
   connect`). Sending a DM needs that session to hold chat permission too,
   so no new secret or app password: the admin connects the hub account
   again and approves the wider permission. The admins' accounts are
   listed in `hub.json` by handle or DID (up to 10); each must accept DMs
   from the hub's account (follow it and allow DMs from people you follow,
   or allow them from everyone). Someone listed needn't have access to the
   server: they hear of it, and an admin with SSH decides.
2. **Off unless set.** With no admin listed in `hub.json`, the hub asks
   for no chat permission and sends nothing, as now.
3. **The narrowest permission that works.** The hub asks for the two chat
   methods it uses, on Bluesky's chat service only:
   `rpc:chat.bsky.convo.getConvoForMembers?aud=did:web:api.bsky.chat%23bsky_chat`
   and the same for `chat.bsky.convo.sendMessage`. Whether Bluesky's chat
   service accepts such narrow permissions yet isn't documented; if it
   doesn't, `notices.chatScope: "transition"` asks for
   `transition:chat.bsky` instead (all of the account's chats: wider, and
   so not the default). We find out which works when the account is
   connected again, with `hubctl notices test`.
4. **Each new waiting item once.** A waiting item is noticed when first
   seen; the hub never sends about it again, however long it waits. Items
   seen within the same half minute go in one message. At most one message
   every 10 minutes: more waits until the next, gathered together; a
   message names at most 10 items, then "and N more".
5. **Plain words, the board's own words marked.** The message gives the
   kind, the first 12 digits of the hash, the board, and the name the
   board gave it, quoted, made plain (`plain()`) and cut to 60 characters:
   a board chooses that name, so it is never presented as the hub's.
   No links. For example:

   > nexus hub: 2 waiting for you.
   > program af329129b4c0 named by test2 ("The pond")
   > type 7bf66e5b91a2 named by test2 ("Fishing")
   > See them with: hubctl compute waiting

6. **Failure isn't loud.** A message that can't be sent (the account not
   connected, no chat permission, an admin not accepting DMs, Bluesky
   down) is logged once per admin and cause. Sent to at least one admin,
   the items count as told; sent to none, they stay untold and are tried
   again at the next window. The waiting list itself is unaffected.
7. **Who did what.** Several admins means the moderation log should say
   which made each change. `hubctl` runs as the hub's user, so the wrapper
   ([hubctl.sh](../../hub/control/hubctl.sh)) passes on the admin's own
   login (`SUDO_USER`) as `HUB_ADMIN`; each entry keeps it as
   `hubctl:<login>`, and `hubctl space log` shows it. Entries the hub makes
   itself have none. Each admin has their own login, allowed to run
   `hubctl` and nothing else as root (running_a_hub.md).

## 2. `hub.json`

```json
"notices": {
    "dmTo": ["admin.example.com", "other.example.com"],
    "chatScope": "granular"
}
```

`dmTo` lists handles or DIDs (a single one may be a string), none by
default (off). `chatScope` is
`granular` (the default) or `transition`. Changing either needs the hub
restarted, and a changed scope needs `hub-account connect` again.

## 3. The database (schema 18)

```sql
ALTER TABLE compute_waiting ADD COLUMN noticed_at TEXT;  -- NULL: not yet sent
ALTER TABLE moderation_log ADD COLUMN actor TEXT NOT NULL DEFAULT '';  -- hubctl:<login>
```

## 4. `hubctl`

```
notices              whether DMs are on, to whom, the hub account's
                     permission, and how many items are unsent
notices test         send each admin a test message now
```

## 5. The hub

- `hub_account.ts`: the scope gains the chat permissions when
  `notices.dmTo` is set; `request()` takes a proxy header (the chat
  service, `did:web:api.bsky.chat#bsky_chat`) and GET for queries.
- `admin_notices.ts` (new): resolves `dmTo` to a DID, finds the
  conversation (`getConvoForMembers`), builds the message from the unsent
  waiting items, sends it (`sendMessage`), and marks them sent.
- `compute_grants.ts`: `unnoticed()` and `markNoticed(items)`.
- `main.ts`: after each half-minute refresh, the notices sent when the
  10-minute window allows.
- `cli.ts`: the commands; the moderation log's actor from `HUB_ADMIN`.
- `moderation.ts`: each entry keeps its actor.
- `hubctl.sh`: the server's wrapper, in the repository, passing on the
  admin's login.

## 6. Stages

1. The scope, the sender, the commands, with tests (the chat calls stood
   in for).
2. Deployed (the database backed up first: a schema change), the new
   wrapper installed, the admins listed in `hub.json`, the hub account
   connected again, and a test
   message sent: if the narrow permission is refused, `chatScope:
   "transition"` and connect again.
