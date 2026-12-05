# Build: resource nodes, step 2 (the owner's sites and accounts)

Status: planned 2026-12-05; decisions 1 to 5 and 8 accepted the same day
(6 and 7, for 2b, wait for its planning). **2a built** the same day (steps
1 to 3, below), deployed and **walked through** with the owner's node: a
news feed and an airport webcam shown under "Sites" in its panel. WebP
pictures and a site's description followed, deployed. **2b built**
(Dropbox, with the hub's limits for nodes and the accounts' state on the
map), deployed, and **walked through** on 2026-12-05 (below). The second step of the
[resource node spec](resource_node.md) (§9, step 2). Hub plan H21. Step 1
([build_resource_nodes.md](build_resource_nodes.md)) is done.

Step 1 gave a node one job: its owner sees files from their own machine in
the space, and nobody else does. This step adds **what the node reaches on
the internet for its owner**: sites it may fetch from, and the owner's own
sign-ins to services (spec §6.2), shown to the owner alone, beside their
files. Sharing with others is step 3.

## What there is to build on

- **The node program** (`node/`): `node.json` (name, hub, owner, port,
  folders), a server on 127.0.0.1 answering only for its own name under
  the hub's domain, `/_node/files.json` and `/_node/files/<sha256>`.
- **The hub's fetcher** (`node_files.ts`): reads a node's list every three
  minutes through frps's vhost port, fetches and checks files by form,
  caches them by hash (least recently used out first), and serves them at
  `/node/files/<sha256>` to their owner alone.
- **The panel** on the map (`map_page.ts`): the node's mark beside the
  owner's dot, and a panel listing its files, refreshed every 20 seconds
  while open.
- **The hub's own checks for fetching from addresses others choose**
  (`net.ts`): https only, private addresses refused, checked at the moment
  of connecting so DNS can't be switched underneath, with limits on size
  and time. The node needs the same on its side, and can start from these.

What's missing:

- The node fetches nothing from the internet, and has no secrets.
- The node has no settings page: everything is in `node.json`.
- Nothing on the hub shows anything but files from a node.

## 1. Decisions

1. **Sites first, then accounts, as two halves of this step.** 2a: sites
   the owner lists, fetched by the node, shown in the panel. 2b: one kind
   of account, signed in on the node. Each half is deployed and walked
   through before the next. *Recommended:* sites need no third party's
   permission and settle the fetching, checking and showing that accounts
   then reuse.
2. **What a site shows.** A **feed** (RSS or Atom: each item's title,
   date and link) and a **picture** (a JPEG or PNG at an address, fetched
   again on a schedule, such as a webcam or a chart). Not web pages:
   showing another site's HTML safely means rewriting it, and a link that
   opens the site itself does the job. *Recommended.*
3. **The node fetches, never the hub.** Requests leave from the owner's
   machine, with its address, under the node's checks (spec §6.2: https
   only, names on the owner's list, private and local addresses refused
   wherever a name resolves to, the address pinned, each redirect checked
   again, a size and time limit). The node sends the hub what it got: a
   feed as plain fields it parsed, a picture as a file named by its hash,
   as step 1's files are. The hub checks both again and keeps the last of
   each, so the panel shows them while the node is off. *Recommended:* the
   hub never becomes a proxy for anyone's list of sites.
4. **Shown to the owner alone, in the node's panel,** under "Sites", beside
   "Files": a feed as its latest items, each linking out (opening the site
   itself, in a new tab); a picture as itself, with when it was fetched.
   Feeds are read every 15 minutes, pictures every 5, at most; at most 20
   sites. *Recommended.*
5. **Sites are listed in `node.json`** for 2a, as folders are: each a
   name, an address and a kind (`feed` or `picture`). The settings page on
   loopback (spec §3) comes with 2b, where signing in to a service needs a
   browser on the owner's machine anyway. *Recommended.*
6. **The first account (2b): Dropbox, decided** (2026-12-05). Twitch
   later, within its rules: the official API for who you follow and who's
   live, and only Twitch's own player (its developer agreement allows no
   other), so a stream opens on Twitch or in its player's frame, and in
   the world only as the viewer's own tab, captured. Video a whole room
   watches suits open platforms (Owncast, PeerTube). The options were: **Dropbox** (its files
   shown as another folder; sign-in with PKCE, so the node needs no
   secret, only an app key the project registers once); **Twitch** (who
   you follow and who is live; watching a stream would embed Twitch's
   player, from Twitch, in the hub's page, which the hub's pages don't
   allow today); **Mastodon** (your home timeline as a feed; each server
   registers apps itself, so nothing to register ahead). *Recommended:*
   Dropbox, as storage is what a node is for.
7. **Where 2b keeps a sign-in's tokens: decided** (2026-12-05), as
   recommended below. The spec says the
   system's own key store (DPAPI on Windows, the keyring on Linux and
   Mac). Node has no built-in way to reach it, so the node would call the
   system's own tools (PowerShell's DPAPI, `secret-tool`, `security`).
   The alternative is a key in a file beside `node.json` that only the
   node's user can read. *Recommended:* the key store where its tool is
   there, the key file where not, saying so in the node's log.
8. **Nothing new on the hub's side of the tunnel.** Sites and accounts
   travel as files and lists over the `/_node/` paths step 1 opened; the
   frp hook, registration and the agent config stay as they are.

## 2. What's added

- **The node:** `sites` in `node.json`; a fetcher with the checks of
  decision 3; feed parsing (RSS 2.0 and Atom, plain text fields only, up to
  20 items, each field cut to a limit); `/_node/sites.json` (each site's
  name, kind, when fetched, its items or its picture's hash and size) and
  pictures among `/_node/files/<sha256>`.
- **The hub:** `node_sites.ts` beside `node_files.ts`: reads
  `/_node/sites.json` with the file list, checks each feed's fields again,
  fetches and checks pictures as files, keeps the last of each per node;
  `/node/sites.json` to the owner alone.
- **The panel:** a "Sites" section.
- **2b** adds the settings page, the account's sign-in and tokens, and the
  account's content in the panel; planned in detail once 2a is in.

## 3. Steps

2a:
1. The node's fetcher and checks, feed parsing, `/_node/sites.json`;
   tests against stand-in sites (a private address, a redirect to one, a
   name that changes address, too large, too slow, not a feed).
2. The hub's reading and keeping of sites, `/node/sites.json`; tests.
3. The panel's "Sites"; tried in a browser.
4. Deploy, and walk through with a feed and a webcam on your node.

2b, Dropbox (planned 2026-12-05):

- **The settings page** (spec §3): the node serves it on its own loopback
  port, apart from the port its tunnel reaches (so nothing of it is
  reachable through the hub), and prints a link carrying a token when it
  starts. Every request needs that token (kept in a cookie for the
  page), a `Host` of `127.0.0.1` or `localhost` with that port, and, for
  changes, a `POST` whose `Origin` is the page's own. It shows the node's
  folders and sites (read from `node.json`, as now) and its accounts,
  with a button to connect or disconnect Dropbox.
- **Signing in:** the OAuth code flow with PKCE, so the node holds no
  secret, only the app key, which is public; `token_access_type=offline`
  for a refresh token. Dropbox sends the browser back to the settings
  page's address, which must be registered with the app exactly, port and
  all, so the page's port is fixed by default (8831, registered as
  `http://localhost:8831/accounts/dropbox`); a node set to another port
  shows the code for the owner to paste instead (Dropbox's flow without a
  redirect).
- **Keeping the tokens** (decision 7): the refresh token only, encrypted
  with the system's key store (Windows' DPAPI through PowerShell, the
  Linux keyring through `secret-tool`, the macOS keychain through
  `security`), or a key file only the node's user can read where the tool
  isn't there, saying so in the log. Access tokens live in memory and are
  refreshed when they expire. Disconnecting deletes the token and revokes
  it at Dropbox.
- **Its reach: the owner chooses** (decided 2026-12-05). Dropbox fixes an
  app's access when it's registered, so there are two apps, both with
  only `files.metadata.read` and `files.content.read`: one with "App
  folder" access, reading only `Apps/<the app's name>/` (offered first:
  even a stolen token reads nothing else), and one with "Full Dropbox"
  access, reading everything, where the owner then picks on the settings
  page which folders the node shows (none until they do). The settings
  page says plainly what each choice lets the node read. A full-access
  app gets a stricter review from Dropbox before production.
- **What it shows:** Dropbox's files as another folder in the node's list,
  `@dropbox/<path>`, so the hub, the panel and the map need no change.
  The hub names files by their SHA-256, which Dropbox doesn't give, so the
  node downloads the files of the kinds the hub opens (within each kind's
  limit) to a cache of its own, hashes them, and keeps them until they
  change (Dropbox's `content_hash` says when); other files are listed
  without being fetched. Changes are followed with Dropbox's list cursor,
  read when the hub reads the list. The cache has a limit (1 GB by
  default, in `node.json`).
- **Your task first:** register the app in Dropbox's App Console (an app
  key and its redirect address; it stays in development, for up to its
  first users, until there's reason to apply for production).

Steps:
5. The settings page and its guards; tests (a wrong token, a wrong `Host`,
   a foreign `Origin`, a changing `GET`).
6. Token keeping: the key store on each system, the key file otherwise;
   tests with stand-ins.
7. Dropbox's sign-in, refresh and revoke; the listing, the cache and the
   files; tests against a stand-in Dropbox.
8. Tried with your Dropbox, then the privacy notice (a node's accounts
   stay on its machine), deploy if the hub changes, and a walkthrough.

**From the review of 2b** (2026-12-05), two more:

9. **The admin sets the limits.** The most of each kind of file the hub
   opens from a node (pictures, text, ANSI art, models) is set on the
   admin page's systems page or with `hubctl node limits` (the same code;
   build_admin_page.md decision 6, amended), in KB, within a ceiling the hub can hold in
   memory (16 MB, 4 MB, 1 MB, 64 MB); the defaults are as before. Kept in
   the registry's new settings table (`hub_setting`, schema 28), logged as
   the admin's. The hub tells each node its limits when it reads the
   node's list (`files.json?max=image:N,text:N,ansi:N,model:N`), and the
   node fetches nothing larger from its owner's accounts. A file over its
   limit stays listed but doesn't open.
10. **The owner is told when an account isn't well.** The node says how
    each account is (`/_node/accounts.json`: working; not answering, and
    since when; or withdrawn at Dropbox, needing to be connected again),
    the hub keeps it with the list (`node_list.accounts`), and the owner
    sees it in the node's panel under "Accounts", with a mark on their
    node's diamond on the map. What's cached keeps being served while
    Dropbox doesn't answer, and the node keeps trying every 5 minutes.
    Later, perhaps: a message to the owner (as admin notices are sent),
    if they ask for one.

### As built (2b, steps 5 to 7; 9 and 10)

- **The node:** `secrets.ts` (DPAPI through PowerShell, tried for real on
  Windows; `secret-tool`; the macOS keychain through `security -i`; a key
  file with AES-256-GCM otherwise; a secret always on stdin);
  `settings.ts` (the page on 8831 and `::1`, its token, Host, Origin and
  `Sec-Fetch-Site` checks, `SameSite=Lax` so Dropbox's return carries the
  cookie, a CSP with no scripts); `dropbox.ts` (PKCE, the refresh token
  sealed, renewed on a 401, forgotten on `invalid_grant`; the whole
  listing read every 5 minutes rather than followed with a cursor, which
  is simpler and costs little at these sizes; the files the hub opens
  downloaded and hashed, fetched again only when Dropbox's `content_hash`
  changes; saves queued one after another); `node.json` gains
  `settingsPort`, `dataDir`, `dropbox` and `dropboxCacheMB`.
- **The hub:** `node_limits.ts` and the admin page's form (9);
  `node_accounts.ts`, the panel's "Accounts" and the map's mark (10); a
  site's description now reaches the panel (it was left out of
  `/node/files.json`).
- Tests: the node's `test/accounts.test.ts` (the stores, the page's
  guards, a stand-in Dropbox: sign-in, renewal, withdrawal, full access's
  folders, the cache's limit, not answering and answering again, the
  hub's limits); the hub's `node_files.test.ts` and `admin_page.test.ts`.

**Walked through** (2026-12-05), with the owner's node and both of its
Dropbox apps:
- *Its own folder:* connected from the settings page, the sign-in sealed
  with DPAPI; 18 files (ANSI, text and JPEGs) shown as `@dropbox/…` in the
  panel, matching the copies in the local folder, and "Dropbox, its own
  folder, 18 files shown" under "Accounts".
- *All of Dropbox, read-only:* connected after disconnecting the first;
  `/ANSI`, `/cyberpunk` and `/glb_models` ticked, `/Apps` left out, and
  only their files shown. A 48 MB model was left out until the hub's
  model limit was raised to 64 MB (`hubctl node limits model=65536`),
  then fetched and shown.

Found on the way, and fixed:
- The page's forms were refused ("Only this page may change its
  settings"): under `Referrer-Policy: no-referrer` a browser posts a
  page's own forms with `Origin: null`. Now `same-origin`, which still
  tells Dropbox and other sites nothing. The tests had set `Origin`
  themselves; a real browser was tried on spare ports.
- A raised limit waited for the node's next look (up to five minutes)
  before the files it had left out were fetched; the node now looks
  again as soon as the hub raises one.

Learned about Dropbox, for the README: an app's access (its own folder or
all of Dropbox) is fixed when it's made, so the two kinds are two apps,
each with the two read permissions and the redirect address; a
permission added after connecting needs connecting again; and its own
folder, `Apps/<name>/`, is made when the app is first connected.

**From the review** (2026-12-05): the owner asked whether the node, knowing
when to fetch, passes what it got to the hub, which makes it available as
a defined object or an event. It does: the node fetches on its own
schedule and holds the latest; the hub reads it on its own (every three
minutes, as files), never connecting to anything but the tunnel, and
keeps each site as a defined record (a feed's items, a picture's file).
In 2a only the owner's panel shows it. Step 3 makes it the object and the
event: a live object whose values come from the node's site, in a room
for others, with a change through the live model when it updates.

### As built (2a)

- **The node** (`node/src/net.ts`, `feeds.ts`, `sites.ts`): `sites` in
  `node.json`, up to 20, each a name, a plain `https://` address and
  `feed` or `picture`; a node may now have sites and no folders. Fetched
  when due (a feed every 15 minutes, a picture every 5), one at a time:
  only the names listed, a DNS lookup that refuses any private answer (the
  address connected to is the one checked), up to three redirects each
  checked as a new request, 1 MB for a feed, 2 MB for a picture, 15
  seconds. A feed is read by a small reader of its own (RSS 2.0 and Atom;
  a DOCTYPE refused, so no entities of its own): its title, and up to 20
  items' titles, links (http and https only) and dates, plain text cut to
  limits. A picture is taken only as a PNG, JPEG or WebP by its first bytes. The
  last good answer stays, with what went wrong lately. `/_node/sites.json`
  lists them; a site's picture is listed among the files as
  `@sites/<name>.png`, `.jpg` or `.webp` (no folder's name starts with `@`) and
  served from memory.
- **The hub** (`node_sites.ts`): reads `/_node/sites.json` after the file
  list, checks every field again (`sitesOf`), and keeps the result in
  `node_list.sites` (registry schema 27); a node that can't answer keeps
  what it said last, and one from before sites keeps none. The pictures
  are fetched, checked, cached and served as any file. *A departure from
  §2:* no `/node/sites.json` of its own; each node's sites ride in
  `/node/files.json` beside its files, the one request the panel makes,
  and its `@sites/` files are left out of the files there.
- **The panel:** "Sites" under the files: each site's name linking to its
  address, its kind, when it was fetched and what went wrong lately; a
  feed's title and items, each opening the site itself in a new tab
  (`noopener noreferrer`, http and https only); a picture as itself.
- Tests: `node/test/sites.test.ts` (feeds; the checks against stand-in
  sites: an unlisted name, a private address, a redirect to the cloud
  metadata address, a redirect loop, an error; the schedule and the last
  good answer; `node.json`; what the node serves) and the hub's
  `test/node_files.test.ts` (each field checked again, the last read kept).

## 4. Later

- Sharing a site's feed or picture with others, or the room (step 3): a
  live object fed by the node's site, changes sent through the live model.
  The first such object: **a picture frame** hung on a wall, showing a
  site's picture (a webcam, refreshed as the node fetches it), its
  description as its label; later, a video feed in the same frame.
  A feed's object: **a display scrolling its headlines**, raising an event
  in the place when the feed has something new (for other objects to
  react to). Choosing a headline asks first, naming where it goes, then
  opens the article in a new tab of the viewer's own browser; in an
  immersive view, it also shows on a display attached to their avatar,
  for them alone. Most sites refuse to be framed, and a headset can't
  show a web page in the scene, so that display offers both (decided
  2026-12-05): a **reader view** first (the article's text and pictures,
  fetched by the viewer's node and cleaned, as "web pages rewritten
  safely" below), then **the viewer's own tab**, captured with their
  permission and shown as a moving picture to them alone (as
  screencasting, below, but to themselves).
- **Screencasting** (from the review): the owner shows their browser or
  desktop in the world, streamed from their machine straight to each
  viewer (spec §6.2), permissions and bandwidth permitting; for whole web
  pages, rather than the hub rewriting them.
- Web pages, rewritten safely, if feeds and pictures aren't enough.
- More accounts.
