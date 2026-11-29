# AT Protocol Review

Status: Done (2026-11-28), for decisions on what to take up
Last updated: 2026-11-28

A look through AT Protocol's specs, guides, proposals and recent changes
for what the framework should use, and anything that affects the final
record names before they become permanent
([record_names.md](record_names.md)). Five areas were read in parallel:
service authentication; Lexicon publishing and validation; private data;
labels and moderation; sync, references and the roadmap. Sources are
linked with each finding. "Confirmed" means read in a spec or the
reference code; "unconfirmed" means it wasn't.

## 1. Summary

- **Nothing found changes the record shapes or names.** The switch can go
  ahead as planned. Two things about it are easier than we thought, and
  one is a new dependency (§2).
- **One gap to fix in the hub:** it keeps showing the records and files of
  accounts that are deactivated, taken down or deleted, which AT asks
  services not to do (§3.1).
- **Three things worth building later:** boards proving who they are to
  the hub with AT's service authentication instead of the hub token
  (§4.1); the hub publishing its moderation decisions as AT labels (§4.2);
  members-only data with AT's coming "Spaces" (§4.3).

## 2. For the record names switch

1. **The permission set trial will be quick.** Bluesky's account host
   looks permission sets up again every 5 minutes, not once a day
   (`LEXICON_REFRESH_FREQUENCY` in the reference code), so the trial's
   second half should show within minutes. *Confirmed in code; Bluesky's
   own hosts' setting unconfirmed.*
2. **A set that can't be looked up stops boards connecting.** If the
   project account's host or the `_lexicon` DNS record is unreachable when
   a board connects, and the host hasn't the set cached, the sign-in
   fails ([permissions spec](https://atproto.com/specs/permission)).
   Boards already connected carry on. So the project account and the
   project's DNS become something boards depend on; the fork keeps asking
   for names one by one as its fallback. *Confirmed.*
3. **Hosts don't check our records against our schemas, yet.** Bluesky's
   host checks only its own built-in schemas; for ours it answers
   `validationStatus: "unknown"` and stores the record. It has the code to
   look schemas up, and a note to use it for validation later
   ([prepare.ts](https://github.com/bluesky-social/atproto/blob/main/packages/pds/src/repo/prepare.ts),
   [context.ts](https://github.com/bluesky-social/atproto/blob/main/packages/pds/src/context.ts)).
   So a record that doesn't fit is accepted today and may be refused one
   day: what the fork writes must fit (stage 2 made it), and the fork must
   never ask hosts to validate (`validate: true` fails for every schema
   they don't know). *Confirmed.*
4. **Our file hashes and AT's are the same number.** A blob's CID is
   SHA-256 of its bytes, so our `sha256` in a `fileRef` equals the CID's
   digest ([blob spec](https://atproto.com/specs/blob)). Nothing to
   change; the `defs` schema's description can say so. *Confirmed.*
5. **Bluesky's `goat` tool can check a schema change won't break
   anything:** `goat lex lint` and `goat lex breaking`, as well as
   `publish`. Worth running before each publish, beside our own check.
   *Confirmed in its source.*
6. **The style guide's other advice** (wrap list items in objects; be
   generous with limits) was weighed. Our lists of words match Bluesky's
   own (a post's `langs` and `tags` are lists of strings), and our limits
   are the hub's, which have held so far. No change recommended; say if
   you want any limit raised before it's permanent.

## 3. To fix

### 3.1 Accounts that are deactivated, taken down or deleted

AT asks a service not to redistribute anything of an inactive account:
records, things made from them, files and thumbnails; to hide it while an
account is deactivated, and remove it when deleted
([account spec](https://atproto.com/specs/account)). The hub ignores
Jetstream's account events and never asks an account's status, so it would
keep showing a deleted board's listing, art and objects from its own
copies. **Recommended:** follow account events, check status in the hourly
sweep (`getRepoStatus`), hide while inactive and delete on `deleted`.
Added to [known_bugs.md](known_bugs.md). *Confirmed.* **Fixed
2026-11-28** (`account_status.ts`), not yet deployed.

### 3.2 Accounts that move host

An identity event means a DID may have changed, including its host. The
hub should look the DID up again on each one, so a board that moves to
another host keeps being read ([sync spec](https://atproto.com/specs/sync)).
*Confirmed.* **Already so:** the hub doesn't cache DID documents, so it
looks each account's host up afresh every time it reads from it.

### 3.3 Jetstream v2

Jetstream v2 has run since August 2026 and is recommended for new
projects: a resumable cursor, account and identity events by filter, and
a replay archive; v1 runs "for a while"
([announcement](https://atproto.com/blog/introducing-bluesky-protocol-services)).
**Recommended:** move to it with 3.1. *Confirmed.* **Done 2026-11-29**
(`jetstream.ts`), not yet deployed. The live stream was checked on the day:
the address is `wss://<host>/xrpc/network.bsky.jetstream.subscribeEvents`
with the subprotocol `xrpc.v1.json`; the filters are `kinds`,
`collections` (commits only) and `dids` (every kind); each frame is
`{"$type": "message", "payload": {"$type": "…#commit", did, seq, time, …}}`;
the cursor is the event's `seq`, and a v1 cursor (a time in microseconds)
is still taken, so the hub's carries over; a cursor older than the stream
keeps (about 36 hours) is refused before the socket opens, with
`CursorTooOld` over HTTP. The hub now follows account events on a second
socket, of only the accounts it holds something of (v1 sent everyone's),
and takes identity events with its records only to keep its cursor
current.

## 4. Worth building later

### 4.1 Boards proving who they are, without the hub token

AT's service authentication: a board asks its own account host for a
short-lived token naming the hub (`getServiceAuth`), and the hub checks it
against the board's DID document. No shared secret, nothing for the board
to keep. OAuth clients can do it with an `rpc:` permission naming the hub
([XRPC spec](https://atproto.com/specs/xrpc),
[permissions spec](https://atproto.com/specs/permission)). The hub's DID
document would gain a service entry (a change to its identity, which wants
the hub account's recovery key, on your to-do list). It also answers the
open question in record_names.md (decision 2): an `rpc:` permission can
join the boards' permission set later, without a reconnect. It wouldn't
replace the tunnel's own login, only how a board proves itself when it
registers and connects. *Confirmed for the spec; support on hosts other
than Bluesky's is uneven.*

### 4.2 The hub's moderation as labels

A hub can run a labeler: signed labels on accounts and records (blocked,
taken down, a rating the hub gives), with expiry and withdrawal, that
other hubs and AT apps subscribe to and check, each choosing whose labels
to trust ([label spec](https://atproto.com/specs/label)). It could also
take AT's standard reports (`createReport`) beside its own form. Labels
carry a short word, not a reason, so they suit decisions, not the
observed status, which stays a record. Worth it when there is a second
hub to share with. *Confirmed.*

Also from this area: our ratings' self-labels are right (`nudity`,
`graphic-media` for mature; `sexual`, `porn` for adult); `gore`, which the
hub maps to mature, isn't one AT uses, harmlessly; an adult listing could
also carry `!no-unauthenticated`, which asks apps not to show it to
people not signed in. **Done 2026-11-29** in the fork (`36eb4a83`); the hub
ignores labels it doesn't rate on listings, and skips `!` labels on
profiles, so nothing changes there.

### 4.3 Members-only data: AT "Spaces"

Everything in an AT repository is public. AT's answer, "Spaces"
(permissioned data, proposal 0016), stores records only those allowed can
read, each person's on their own host, with access decided by the space's
owner (a board could be one): a members-only board, its members' art,
settings seen by a few. Alpha since August 2026, public beta from
1 December 2026, for end users early 2027
([alpha](https://atproto.com/blog/atproto-spaces-alpha),
[proposal](https://github.com/bluesky-social/proposals/tree/main/0016-permissioned-data)).
It is access control, not encryption: hosts see the data, so it isn't for
anything like a location. **Recommended:** keep private data off AT, on
the board or the hub, for now; shape it as Spaces would (one kind per
schema, the board as the owner) so it can move later; try it once it's in
beta. *Confirmed design; dates may slip.*

### 4.4 Smaller things

- **Tap**, Bluesky's tool for following chosen accounts with every record
  checked against its signature and history backfilled
  ([introducing Tap](https://atproto.com/blog/introducing-tap)). Not
  needed while the hub reads records straight from each board's own host,
  which is as trustworthy as that host; worth it if the hub ever relies on
  someone else's feed for anything that matters.
- **Blobs go when their last record does**, and an uploaded file no record
  names is deleted after an hour or so. The fork writes the record right
  after uploading, which is right; the hub keeps its own copies, which is
  right too.
- **The Lexicon Community** keeps shared schemas (`community.lexicon.*`),
  among them the calendar events publishing.md §3.2 means to use.
- **Bluesky's DMs** can't carry messages between boards: they're
  Bluesky's own service, not end-to-end encrypted, and Bluesky users only.

## 5. Proposed order

1. **Now, with the switch:** nothing beyond §2's notes (the fallback kept,
   `goat lex` before publishing).
2. **Next in the hub:** §3 (account status, moves, Jetstream v2), before
   any board outside the project is listed.
3. **Later:** §4.1 when the hub's account has its recovery key; §4.2 with
   a second hub; §4.3 once Spaces is in beta.
