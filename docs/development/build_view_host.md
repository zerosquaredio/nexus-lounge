# A View Host: Views Anyone Can Make and Share (H42)

Written up 2026-12-21, **its decisions the owner's the same day** (§7).
Hub plan H42, agreed in outline on 2026-12-10; written up before the
engine trial, so the engine is chosen against it.

**What this is for.** A *view* draws the live model: the hub's 2D map and
3D view are views, and so is the text view in a board's door. The vision
(§8.3, §8.4) wants views anyone can make, packaged with their own code,
models and pictures, and shared and rated like any asset. This document
says how a view made by someone else runs on the hub safely, what it may
see and do, how it's packaged and offered, and what that means for the
hub's own views and for choosing an engine.

"View" here always means a way of drawing the world. What people choose
on `/me` to restyle the hub's pages is their **page theme** (`page_themes.ts`, `views.ts` until step 0),
which keeps its name.

## What there is to build on

- **The live model** (`live.ts`, live_model.md): one WebSocket,
  `/space/live?protocol=space=1.N`, versioned (H33), with lexicons
  (`nexus.cyberspace.space.*`). A viewer gets the whole state on
  connecting, then what changes, already cut to what they may see (who
  they muted, who hides their presence, who an admin blocked). They send
  their own acts over it (walk, go, use, edit and the rest), each checked
  by the hub.
- **The map page as a host already.** The 3D view (`space_3d.js`) runs
  in the map's page and draws from the map's state through
  `window.hubMap`: about 60 calls (`state`, `zone`, `posAt`, `send`,
  `edit`, `select`, `detail`, `wires`...). That is the host API in all but
  name; it's in-page, untyped and unversioned.
- **Files by hash** from the hub's store, boards' manifests (H34) and
  nodes; levels and budgets (H35); review and ratings for models; the
  gallery format (H47) for listing things to choose.
- **A strict page policy**: the hub's pages run only the hub's scripts,
  fetch only from the hub, and allow WebAssembly and workers only where
  models are drawn (`modelPagePolicy`).

## 1. Two kinds of shareable view

As agreed in outline:

- **Full views** are code and graphics: a renderer of the live model. One
  runs wherever a browser sandbox does: the browser, and a desktop shell
  around web views (Tauri or Electron). This document is mostly about
  these.
- **Data views** are things any client applies without running anyone's
  code: models and looks (H35), style sheets (vision §8.8, a format still
  to come), and scripts in an interpreter the hub approves (the
  WebAssembly programs of H24). A native client can use these.

Native code can't be sandboxed the way a browser frame can, so a native
client runs only its maker's own full view and others' data views, never
others' full views.

A full view only ever changes what its own viewer sees: it's **personal**
(vision §8.4). Changing what everyone sees (a place's colours, its
environment) is **shared**, needs the place's owner, and is done with data
(style sheets, looks, building), not by a view.

## 2. How a full view runs

### 2.1 In a sandboxed frame

The view runs in an `<iframe>` in the hub's page, its own document,
**sandboxed with an opaque origin** (`sandbox="allow-scripts
allow-pointer-lock"`, without `allow-same-origin`). So it:

- can't read the hub's cookies, storage or pages, or call the hub as the
  viewer (its origin is no one's, and its policy, below, lets it fetch
  nothing but its own package's files);
- can't reach the page around it except by the messages below;
- keeps nothing between visits by itself (no cookies or storage of its
  own; the host keeps its settings, §2.4).

Its document and files are served by the hub from its store by hash
(`/view/<package hash>/<path>`), under a policy of their own:

- `default-src 'none'`;
- scripts, styles, pictures, fonts and media from the package's own path
  only, and `blob:`;
- WebAssembly allowed (`'wasm-unsafe-eval'`), and workers from `blob:`
  and the package (an engine built to WebAssembly needs both);
- **no network** (`connect-src 'none'`): everything it needs beyond its
  package comes through the host. `webrtc 'block'` is there too, for calls
  between browsers, which `connect-src` doesn't cover; Chrome
  doesn't know it yet (tried 2026-12-24) and passes it over, so a view
  could still send out what it's given that way. Until browsers do, what
  keeps that in hand is who may offer views, and what a view is given;
- `frame-ancestors` the hub alone, so it can't be shown elsewhere as if
  it were the hub.

The frame is given what a renderer needs and nothing else: full screen,
pointer lock, gamepads, and WebXR (`allow="fullscreen;
xr-spatial-tracking; gamepad"`). No camera, microphone, location,
clipboard reading, downloads, pop-ups or top-level navigation. Voice stays
the page's own: the view never touches the microphone, and is told who is
speaking (§2.2).

### 2.2 The host API: messages over one channel

The host and the view talk over a `MessageChannel` given to the frame
when it loads. The messages are a protocol of their own, **`view` 1.0**,
with lexicons (`nexus.cyberspace.view.*`) and its version in the hub's
manifest, as the others are (H33). A view says which versions it speaks;
the host refuses one it can't serve, with the reason.

**To the view:**

- **hello:** the versions agreed; the viewer's own settings that a view
  should follow (detail level, reduced motion, labels and their size,
  light or dark, wires on or off); the space extensions this hub serves.
- **state, then changes:** the live model exactly as this viewer's
  stream has it (already cut by muting, presence and blocks), passed on
  from the page's own stream. A view sees nothing its viewer couldn't.
- **assets:** the bytes of a model, picture or sound it asked for by the
  reference the state gives (a look, a board's file, a node's file), each
  fetched by the host as the viewer, checked as the hub checks it, held to
  the view's declared budget, and handed over as an `ArrayBuffer`.
- **speaking:** who is talking now, for mouths and rings (no audio).
- **notices:** what the hub said to this viewer (couldn't go there,
  can't build here), for the view to show or leave to the host.

**From the view:**

- **acts:** the viewer's own acts, as space messages (walk, go, approach,
  use, take, throw, edit...). Only the kinds its manifest declares; the
  host refuses the rest, then sends them on its own stream, where the hub
  checks each as always. A view can do nothing its viewer couldn't do by
  hand.
- **open:** ask the host to open something in its own panels: a board,
  an object's page, a person's card, a deck. The host decides how; the
  view never navigates.
- **select:** what the viewer picked in the view, for the host's panels
  (the build panel, a person's card).
- **coping:** its frame rate and whether it's struggling, so the host
  can offer a lighter level (H35 decision 9).
- **settings:** a small store of its own settings (§2.4).

### 2.3 What stays the host's, always

Some things are never a view's, so no view can hide or fake them:

- signing in, and everything about the viewer's account;
- the chat, the list of who's there, a person's card, **blocking,
  muting and reporting**, and moderators' acts;
- the build panel and bar, and house rules at a door;
- the voice controls and microphone.

The view fills its frame; the host's controls stay around it (and over
it, in full screen, as a bar the view can't cover).

**A view's own look for them** (the owner's, decision 6): a view's
package may carry a **page theme** (`page_themes.ts`: data,
not CSS: colours for the page's slots and fonts from the approved list),
which the host applies to its own controls while that view is in use, so
they match it. A theme can restyle but never hide, move or fake anything,
and its text is checked for contrast, as people's themes are. The viewer
can keep their own theme instead, and the view's goes when they leave
it.

### 2.4 What a view keeps

A view may keep up to 64 KB of its own settings per viewer, through the
host (kept on the viewer's device under the view's package name, not
shared with other views or the hub). Nothing else persists.

## 3. A view's package

A view is a **package**: a manifest and its files, published like a look.

**The manifest** (`view.json`, checked against a lexicon):

- name, words, version, its author (a DID), credit and licence;
- the entry document (`index.html`);
- the protocols it speaks: `view` and `space` version ranges; space
  extensions it uses, and those it needs;
- **what it needs to run** (vision §8.3): the runtime (Canvas 2D, WebGL2,
  WebGPU, WebXR), its download size, and its rendering budget (triangles,
  texture memory, draw calls), so the host can say "should run well",
  "may be choppy" or "can't run here" before loading it;
- **what it does:** the acts it may send (move, use, carry, build, chat
  by typing), shown to the viewer before they try it ("this view can move
  you, use things and build"); the assets it asks for;
- its level, where it is one of the hub's levels (H35: 2D, 3D Low, 3D),
  so it can stand in for that level;
- optionally, a page theme for the hub's controls around it (§2.3).

**Its files**, each by hash, held to limits like a board's files (64 MB
in all and 1,000 files by default, the owner's, decision 7; for the hub's
admin to change). The hub checks the
manifest and the limits; it can't check code beyond that, which is why
the sandbox carries the weight.

**Where packages come from:** the hub's library; a board's manifest
(H34), beside its looks; a person's node; and a file on one's own device,
to try (as `/looks/preview` lets one try a model).

## 4. Trying, offering and choosing

- **Trying** a view from one's own device, or one shared with them, is
  always allowed: it's personal, and the sandbox holds it. The host says
  first what the view may do (from its manifest) and runs it for that
  visit.
- **Offering** a view to others (listed for anyone to choose) needs a
  review by the hub's admins or curators, as library models do: not of
  its code line by line, but of what it shows and asks to do. A view can
  still draw anything in its frame, including something misleading or
  objectionable, so it's reviewed and rated like art, and can be blocked.
- **Choosing:** on `/me`, a view for each level the viewer uses (the
  hub's own by default), and on the map, a switch between those offered,
  as the 2D and 3D switch is now. Lists of views use the gallery format
  (H47), with ratings.

## 5. The hub's own views on the same host

The map's 2D view and the 3D view move onto the same host API:

- `window.hubMap` becomes the host's API, versioned and written down, with
  the same messages as §2.2 (calls in the page, not posted messages).
- **The hub's own views run in the page, not in a frame**: they're the
  hub's code, served under its own policy, and stay as fast as now; but
  they use only the host API, so a view written against it works framed
  or not. The text view in a board's door is a client of the live stream
  of its own and isn't affected.
- What the map page does for every view (the list of who's there, the
  "you're by" line, clicks to go, chat) stays in the page, so each view
  only draws and sends. That is the "keep views thin" rule from the
  Resonite review.

## 6. What it means for choosing an engine

- **In the browser, the engine is chosen view by view.** three.js (ours),
  Babylon.js, PlayCanvas, or Bevy built to WebAssembly all run in a frame,
  with WebGL2, WebGPU and WebXR. So a Bevy view is one view among others,
  not a choice made for everyone.
- **The Bevy trial** (the next step after this) is a view in the host:
  the same room drawn by Bevy, compared with ours on download size,
  start time, frame rate in a furnished room, on a phone and a desktop,
  WebGPU and WebGL2, and WebXR. It also tests the host: whether an engine
  that owns its own loop and canvas fits the API.
- **On the desktop,** a shell around web views keeps all of this (others'
  full views sandboxed as in the browser). A native Bevy client, if one is
  ever wanted, would be a first-party view beside the web ones, running
  data views only.

## 7. Decisions (the owner's, 2026-12-21)

1. **The sandbox: a frame with no origin of its own** (sandboxed without
   `allow-same-origin`), not a domain per view: as cut off as a separate
   domain, with no extra domains or certificates. A view keeps no storage
   of its own; the host keeps its settings (§2.4). (Asked first what
   "acting as you" means: code running as the hub's site gets the
   viewer's session cookie with its requests, so it could post, change
   or delete as them, use their powers, and read what the hub shows them
   alone; either wall stops that.)
2. **No network for views for now.** Everything through the host. Later,
   a view may declare outside addresses it needs, allowed only where the
   hub's admin and the viewer each opt in, as outside services are.
3. **A view may send any of its viewer's own acts its manifest
   declares, building included**, shown to the viewer before they try
   it; the hub checks each as always. (Asked first whether views are
   display-only: no; a 3D or VR view must take the viewer's input, since
   only it knows what's under the pointer or where they look.)
4. **Offering a view to everyone needs a review** by the hub's admins or
   curators (what it shows and asks to do); trying one needs none.
5. **The hub's own views stay in the page**, on the same API.
6. **Chat, the people list, cards, blocking, muting, reporting,
   moderators' acts, the build panel, house rules, sign-in and voice are
   always the host's**, in their places; **a view may bring a page theme
   that styles them** while it's in use (§2.3), the viewer able to keep
   their own.
7. **Limits:** 64 MB and 1,000 files a package (larger than first
   proposed, for heavier engines such as a Bevy build with its assets);
   64 KB of settings per viewer; each the hub's admin's to change.
8. **Names:** the protocol `view` (lexicons `nexus.cyberspace.view.*`),
   the manifest `view.json`, files at `/view/<hash>/`; and the code's
   page themes renamed from "views" (`views.ts`) to "themes", so "view"
   means one thing everywhere.

## 8. Steps

0. **The rename** (decision 8): page themes' code from "views" to
   "themes", with nothing people see changing. **Done 2026-12-21:**
   `views.ts` became `page_themes.ts` (`themes.ts` was taken, by people's
   own themes) and its names `PageTheme`, `PageThemes`, `ThemeColours`,
   `pageThemeCss` and the rest; choosing one moved from `/view` to
   `/theme` (`/view` still taken from pages opened before). Kept as they
   were, as browsers and the server's config hold them: the cookie
   `hub_view` (the edge strips it from what boards are sent, generate.ts)
   and the column `theme_choice.view`.
1. **The host API, written down,** from `window.hubMap`: the messages of
   §2.2 as calls, versioned (`view` 1.0) with lexicons; the 3D view moved
   onto it alone, with nothing visible changing. Tests that the 3D view
   uses nothing else. **Built 2026-12-21** (the lexicons wait for step 2,
   when the calls become messages): `web/view_api.js`, `view` 1.0, 51 calls
   by what they're for: **reading** the live model as the viewer has it
   (`state`, `you`, `zone`, `standing`, `here`, `peopleAt`, `mobsAt`,
   `objectsOf`, `nameOf`, `describe`, `emblemOf`, `posAt`, `physicsOf`,
   `walkingHere`, `speaking`, `expressions`, `mouths`, `kindSizes`); the
   viewer's **settings** (`detail`, `detailFound`, `foundSlow`, `labels`, `labelSize`, `wires`,
   `backdrop` and their setters, `coarse`, `holdMs`, `keyTurn`, `isFull`,
   `toggleFull`, `keysOn`); **acting** as the viewer (`send`, `walkTo`,
   `setYaw`, `useAim`, `useOn`, `throwAim`, `throwAt`, `sitOn`, `edit`,
   `buildAt`, `select`, `wheelOn`, `ownWheel`); **opening** in the page's panels (`openBoard`,
   `openObject`, `openIface`, `openDeck`, `enterPortal`); **build mode**
   (`building`, `armed`, `selected`); and the page's **drawing**
   (`onDraw`). `viewApi(window.hubMap)` gives the view an object with these
   alone (frozen; a value read when asked; one the page lacks left out, so
   a view can tell), and the map page hands the 3D view that, not
   `window.hubMap` (whose other calls, such as `controls` and `inWorld`,
   are the page's own). A test holds the list to exactly what the 3D view
   uses, and the page to having each. Tried in a browser: the 3D view
   drew, walked by click and keys, went into build mode and selected a
   thing, full screen and back, 2D and back, with no script errors.
2. **The frame:** serving a package by hash under its policy, the
   channel between page and frame carrying the same API as messages,
   the act list enforced, assets passed through. **A sample view** in the
   repo, small and plain (a top-down Canvas 2D view of the room), as the
   example for others and the host's test. Trying a view from one's own
   device on the map. A view's page theme applied to the host's controls.
   **Built 2026-12-21:**
   - **Packages** (`src/view_packages.ts`): `view.json` checked (name,
     entry, `view` versions, `runtime`, `acts` of move, use, carry,
     build; `level`; `theme`), files of the kinds a view may have, 64 MB
     and 1,000 files; known by a hash of their files; the hub's own from
     `hub/control/views/<name>/`, and one tried from a ZIP (`POST
     /view/try`, signed in, from the hub's own pages; a ZIP reader added
     to `zip.ts`, refusing names that aren't plain paths and holding
     sizes as it inflates), kept 6 hours (50 at most), listed for the one
     trying it, its address working for anyone with the hash.
   - **Served** at `/view/<hash>/<path>` with its own policy: its own
     files and nothing else (scripts, styles, pictures, fonts, workers,
     and `connect-src` its own path), WebAssembly allowed, sandboxed
     (`allow-scripts allow-pointer-lock`), framed by the hub alone,
     `Access-Control-Allow-Origin: *` (its frame's origin is no one's),
     cached for good. The space page allows frames from `/view/` alone.
     `GET /views.json` lists one's views.
   - **The host** (`web/view_frame.js`): the frame
     (`sandbox="allow-scripts allow-pointer-lock"`, `allow="fullscreen;
     xr-spatial-tracking; gamepad"`), a `MessageChannel` handed over on
     load (once: a frame that goes on to another page, or reloads itself, is
     closed), and the protocol in the file's header: the live state as the
     viewer has it (at most 10 a second), people's positions (15 a second
     while anyone moves), who's speaking; acts checked against the
     manifest (`view_api.js` `actOf`: move covers go, approach, walk,
     jump, head, stop, face, express; use covers use and the everyday
     edits; carry take, drop, home, throw; build typed commands and every
     other edit; `at` none: the host's) before the page sends them;
     opening the page's panels; the hub's files by hash fetched as the
     viewer (`/assets/<hash>`, `/node/files/<hash>` alone); 64 KB of
     settings per view, kept by the page.
   - **The sample view**, Top down (`views/topdown/`): the room from
     above, click to walk or go through an exit, `acts: ["move"]`, a dark
     page theme; and `view_client.js`, the protocol from a view's side,
     for view makers to copy.
   - **The map page:** a Views button beside 2D and 3D listing the hub's
     own and those one tries, with what each can do; Try a view from
     your device (a .zip), saying what it will do before it runs; the map
     moved aside as for 3D; a view's page theme on the page's controls
     while it's in use (checked by the same code as people's themes:
     `themeFromForm`, contrast included; one that fails left off, the
     view still taken), with "Keep my own page theme".
   - **Tried in a browser:** the sample listed, drawn and walked in; from
     inside the frame, the page, cookies, storage and fetching `/me`,
     `/views.json` or an outside site all refused, its origin `null`; a
     test view declaring `move` alone had building (by edit and by
     command), carrying and opening a board refused, none reaching the
     page's send, nothing built; it got a model by hash through the
     host, and was refused `/me`; its settings kept; the view's theme on
     while shown and gone after.
3. **Packages from elsewhere:** the manifest's lexicon and checks;
   packages from the library, boards (H34) and nodes; review and
   offering; choosing on `/me` and the map's switch; ratings.
4. **The Bevy trial** as a view in the host (§6).
5. **Later:** declared network for views (decision 2), a desktop shell,
   data views' style sheets (vision §8.8, a design of its own). (1.1, 2026-12-21: `gridOf` and `playMove`, for chess in 3D, H49; the frame protocol stays `view` 1.0: a framed view reads a chessboard from the state and sends `use`) (1.2: `onUse` and `moveHints`; 1.3, 2026-12-21: `bound`, whether a key is one the person chose for an act on Controls, so the view's own keys, full screen, first person and throw, can be changed there) (1.4, 2026-12-21: `onAim`, E and F on what the pointer is over, or the middle of the view in first person, within 2.5 m, before what one stands by)

## 9. Not in this round

- Style sheets and shared restyling (data views): their own design.
- A native client.
- Views for Overte or Resonite: those clients draw from their own
  worlds; a bridge is its own idea (hub plan, ideas from the reviews).
- Others' views inside a board's door: the door is a terminal.
- Paying for views, or selling them.

## 10. Open questions

- Whether some engines need `SharedArrayBuffer` (threads), which needs
  cross-origin isolation of the whole page; the Bevy trial will say.
- How much of the live model a view may ask to have left out, to save
  its own work (only what's near, or no positions at all).
- Whether a view may draw over the host's controls in full screen in
  WebXR, where there's no page around it (the host's bar inside the
  headset instead).
