# Resource node

A resource node is a small program you run on your own machine. It
connects out to a Cyberspace Framework hub and serves files from folders
you choose. The hub shows them to you, on its **Your node** page and beside
you on its map, and to others only where you share a folder. Nothing on your
machine is opened to the internet: only the hub reaches the node, over the
connection the node made.

This guide is for setting one up and running it. For using the hub's page,
see [Your Node](../docs/user/your_node.md). A node can also share folders, offer
radio stations, and run small programs for screens in the world; agents come
later ([the spec](../docs/development/resource_node.md),
[the build plan](../docs/development/build_resource_nodes.md)).

## What you need

- [Node.js](https://nodejs.org/) 24 or newer.
- A way to connect. Where the hub's admin has turned on direct connections,
  as on hub.cyberspace.nexus, the node [connects by itself](#without-the-tunnel-agent-on-trial)
  and needs nothing more: skip every step about `frpc`. Elsewhere, the tunnel
  agent, **frpc**, the same version the hub runs; how to get it is below.
- A node on the hub: sign in to the hub's site with the account that will
  own the node, open **Register**, and ask for one under **A resource
  node**. Once the hub's admin approves it, press **New token** on **Your
  node** (`/node`). It gives you two files for this folder: the
  token, `node-token.txt`, and the `node.json` to start from. For the tunnel
  agent, save the agent config, `NAME-agent.toml` (your node's name), in
  place of the token. Either holds your node's password on the hub: keep it
  private.

## Getting frpc

frpc comes from [frp's releases](https://github.com/fatedier/frp/releases),
as one file in a zip or tar for each system. Put it in this folder.

**Windows** (PowerShell, in this folder):

```powershell
$zip = "$env:TEMP\frp_0.72.0_windows_amd64.zip"
Invoke-WebRequest -Uri "https://github.com/fatedier/frp/releases/download/v0.72.0/frp_0.72.0_windows_amd64.zip" -OutFile $zip
Expand-Archive -Path $zip -DestinationPath "$env:TEMP\frp" -Force
Copy-Item "$env:TEMP\frp\frp_0.72.0_windows_amd64\frpc.exe" -Destination .
Remove-Item $zip, "$env:TEMP\frp" -Recurse -Force
.\frpc.exe -v
```

The last line prints `0.72.0`. If it says **Access is denied**, Microsoft
Defender has blocked it (see below).

**Linux** (on a Mac, use `darwin_arm64`, or `darwin_amd64` on an Intel Mac):

```sh
curl -LO https://github.com/fatedier/frp/releases/download/v0.72.0/frp_0.72.0_linux_amd64.tar.gz
tar -xzf frp_0.72.0_linux_amd64.tar.gz
cp frp_0.72.0_linux_amd64/frpc . && rm -r frp_0.72.0_linux_amd64*
./frpc -v
```

### If Microsoft Defender blocks frpc

Defender classes frp as **PUA:Win32/FRProxy**, a "potentially unwanted
application" (low severity): tunnel tools are legitimate, but malware uses
them too, so Defender stops them unless you say otherwise. Running it gives
"Access is denied", and Defender may remove the file.

Allow **this one detection** only; leave Defender on for everything else.
Either:

- **Windows Security → Virus & threat protection → Protection history**:
  open the entry for **PUA:Win32/FRProxy**, then **Actions → Allow on
  device**; or
- **PowerShell, run as administrator:**

  ```powershell
  $t = Get-MpThreat | Where-Object ThreatName -eq 'PUA:Win32/FRProxy'
  Add-MpPreference -ThreatIDDefaultAction_Ids $t.ThreatID -ThreatIDDefaultAction_Actions Allow
  ```

Then check with `.\frpc.exe -v`; if the file is gone or still blocked,
copy it out of the zip again. Get frpc only from frp's own releases page,
as above.

To see whether this is what happened:

```powershell
Get-MpThreat | Where-Object { $_.ThreatName -match 'FRProxy' } | Select-Object ThreatName, ThreatID
```

## Setting it up

1. Get this folder (`node/` in the repository). It needs nothing installed
   besides Node.js.
2. Write `node.json` beside it (the **New token** page shows yours, filled
   in):

   ```json
   {
       "name": "anasnode",
       "domain": "hub.cyberspace.nexus",
       "owner": "did:plc:your-did",
       "folders": [
           { "name": "art", "path": "D:/Art" },
           { "name": "models", "path": "D:/3D/Exports" }
       ]
   }
   ```

   - `name` is your node's name on the hub, and `domain` the hub's.
   - `owner` is the DID of the account that owns the node on the hub, the
     one you were signed in with when you asked for it. Files are shown to
     that account alone: the hub leaves out anything listed for anyone else.
   - Each folder has a short name, shown before its files' paths, and its
     path on your machine (on Windows, `/` or `\` between folders). The
     node only reads them, but for a folder with `"uploads": true`: you can
     add files to that one from **Your node** on the hub (below).
   - `port` (8830 unless you say) is where it listens, on 127.0.0.1 only.
     If you change it, give the same port to the agent config
     (`localPort`). `rescanSeconds` (60) is how often it looks at the
     folders again in any case. It also watches them, so a file you add,
     change or remove reaches the hub's pages within seconds: a burst of
     changes (a folder copied in) is gathered until things have been
     quiet for 5 seconds, then looked at once, and the hub reads your
     list again at most every 10 seconds (node 1.6).
   - `sites` (optional) lists sites the node fetches for you, shown in
     your node's panel on the map beside your files, to you alone:

     ```json
     "sites": [
         { "name": "news", "url": "https://example.org/feed.xml", "kind": "feed" },
         { "name": "harbour", "url": "https://example.org/webcam.jpg", "kind": "picture",
           "description": "The harbour, looking west" }
     ]
     ```

     A `description` (optional, up to 300 characters) is shown under the
     site's name.

     A `feed` is RSS or Atom: its latest 20 items, each linking to the site
     itself. A `picture` is a PNG, JPEG or WebP at an address (a webcam, a chart),
     up to 2 MB. The node fetches feeds every 15 minutes and pictures every
     5, from your own machine; the hub never fetches them. Addresses are
     `https://` only, and the node reaches only the names you list here:
     never your router or anything else on your own network, even if a
     name points there, and a redirect elsewhere is refused. Up to 20
     sites.

     A `station` is a radio stream your node offers to rooms in the
     world, for a radio there to play:

     ```json
     { "name": "nightride", "kind": "station", "url": "https://radio.example/live.mp3",
       "nowPlaying": "https://radio.example/api/nowplaying/1",
       "credit": "Example Radio", "rooms": ["workshop", "with me"] }
     ```

     `rooms` are the hub's places it's offered in; `with me` offers it
     wherever you are in the world, your deck. The room must let your node
     offer things there, and the hub's admin must allow the stream's site;
     otherwise it isn't offered. The node never fetches the stream: each
     listener's browser plays it straight from the station. If you give
     `nowPlaying` (an AzuraCast or Icecast status address, in JSON), the
     node reads it once a minute to show what's on and whether the
     station is live. Offer only stations you're allowed to share.

     A station can also be **your own tracks**: Ogg audio files (`.opus`
     or `.ogg`) in one of your folders, with a `tracks.json` beside them
     saying each one's title, artist and licence, in the order they play:

     ```json
     { "name": "neon", "kind": "station", "tracks": "music/neon",
       "rooms": ["workshop"], "download": true }
     ```

     ```json
     { "default": { "artist": "Ana", "licence": "CC-BY-4.0" },
       "tracks": [ { "file": "first.opus", "title": "First",
                     "url": "https://...", "credit": "Ana, 2026" } ] }
     ```

     A track is played only under a licence that lets it be passed on
     (`CC0-1.0`, `CC-BY-3.0`, `CC-BY-4.0`, `CC-BY-SA-3.0`,
     `CC-BY-SA-4.0`, or `own` for your own work); anything else is left
     out, and the node's log says why. The hub serves your tracks to the
     listeners in the room, so it plays them only if its admin lets your
     node share audio. `download` lets listeners keep them, credited.

     A **screen** is what a screen in a room shows, offered like a
     station: `{ "name": "wall", "kind": "screen", "rooms": ["workshop"],
     "words": ["Wake up"], "wordsFrom": "news" }`. Viewers draw it as
     falling glyphs (`style`: `rain`), your words lit across it now and
     then: those listed, then the latest titles of one of your feeds.
     With `"program": "programs/screen.wasm"` (a WebAssembly file in one
     of your folders; programs/screen in this repository is one), your
     node runs that program for the screen, metered and sandboxed as the
     hub runs programs: it chooses which word everyone sees, and its
     wire pulses with how hard it works.
   - `rules` (optional) share a folder with others: `[{ "who": "anyone",
     "resource": "folder:music", "do": ["read"] }]` lets anyone signed in
     to the hub read the folder `music`; `"who"` can instead be a list of
     people's DIDs. The hub shows those files to them only where its
     admin lets your node share, and serves them itself.
   - `inbox` (optional) names one of your folders where copies of files
     others share with you arrive, when you ask for one on the hub
     (`/copy`, or *Copy to my node* in a deck's panel). Each lands in a
     folder named for the node it came from, beside a `.from.txt` note of
     where it came from, never over a file already there. `receiveMB`
     (default 64) is the largest copy it takes.
   - `compute` (optional) says which programs may run here:
     `{ "stopped": ["wall"], "everySeconds": 10 }` stops the program of the
     screen `wall`, and leaves at least 10 seconds (2 unless you say, up to
     3600) between any program's runs.
   - `dropbox` (optional) holds the keys of the project's two Dropbox
     apps, to connect your Dropbox on the settings page (below):

     ```json
     "dropbox": { "appFolderKey": "...", "fullKey": "..." }
     ```

     App keys are public; never put an app's *secret* here (the node
     doesn't need one). `dropboxCacheMB` (default 1024) is the most the
     node keeps of Dropbox's files on your machine.

   A node needs at least one folder, site or Dropbox key. Two more
   settings, rarely needed: `settingsPort` (default 8831) and `dataDir`
   (default `node-data`, beside `node.json`), where the node keeps its
   sealed sign-ins, its Dropbox listing and its cache.
3. Start the node, then the tunnel agent, each in its own window, both in
   this folder:

   ```sh
   node src/main.ts node.json
   ```

   ```powershell
   .\frpc.exe -c NAME-agent.toml
   ```

   (`./frpc -c NAME-agent.toml` on Linux or a Mac.) The node says how many
   files it found and that it's listening; frpc says it logged in and
   started the proxy `node`.

Within a few minutes, **Your node** on the hub says how many files it
listed, and the map shows a small diamond beside you that opens them.

## The Windows installer (on trial)

One file sets all this up on Windows 10 or 11 (64-bit), with its own copy of
Node.js, and needs no administrator. It isn't offered for download yet. It
asks for the two files from **New token**, the folder to show, whether to
start when you sign in, and a drive letter for the folder if you'd like one.
An icon by the clock then opens the node's settings, and stops it.

- The program is in `%LOCALAPPDATA%\Programs\Cyberspace Node`; your settings,
  token and log are in `%LOCALAPPDATA%\Cyberspace Node`, and a newer version
  leaves those alone.
- Remove it in Windows' **Settings → Apps**. It asks whether your node's
  settings should go too; the files you share always stay.
- After setting up, delete the downloaded `node-token.txt`: your node has its
  own copy.

To make it, with [Inno Setup](https://jrsoftware.org/isinfo.php) 6.7 or later:

```powershell
node windows\installer\build.ts --inno "C:\path\to\Inno Setup" --out "C:\path\for\it"
```

## Starting with Windows

(For a node set up by hand; the installer sees to this itself.)


With the node connecting by itself (below), this has it start whenever you
sign in, in a small window on the taskbar. It needs no administrator. In
PowerShell, in this folder:

```powershell
powershell -ExecutionPolicy Bypass -File windows\start_at_signin.ps1
```

Add `-Remove` to stop that; it's also in Windows' own **Settings → Apps →
Startup**. To start the node now, open `windows\run_node.cmd`. Closing the
window stops it, and it starts again by itself after a fault. Its log is
`node-data\node.log`.

## Without the tunnel agent (on trial)

A node can connect to its hub by itself, with no `frpc` beside it, where the
hub's admin has turned this on (`nodes.direct`).
Put the node's token by itself in a file, `node-token.txt` (keep it private,
like the agent config), and name it in `node.json`:

```json
"direct": { "tokenFile": "node-token.txt" }
```

Then start the node alone. It connects to the hub's site over https, like a
browser, and answers the hub over that one connection; it opens no port for
the hub on your machine, and `port` isn't used. If the connection drops it
connects again by itself. If the hub refuses the token, the log and the
settings page say so, and the settings page has a box to paste a new one
into: the node keeps it in the token file and connects at once.

## The settings page and Dropbox

When it starts, the node prints a line like

```
settings: http://localhost:8831/?t=…
```

Open that link in your browser on the same machine, or open the file
`open-settings.html` in the node's data folder (`node-data`), which goes to
it. The link is new each time the node starts, but a browser that has opened
it once is remembered: after that `http://localhost:8831/` is enough, until
it hasn't been used for a month. **Forget the others**, at the end of the
page, ends that for every other browser. The page opens only on this
machine, and nothing of it is reachable through the hub.

What you change there takes effect at once, with no restart:

- **Folders:** add one (choose it, or type its path) or stop showing one.
  Your files are never changed or deleted. A whole drive, your whole home
  folder, and any folder holding the node's own files are refused.
- **Who can see each folder:** only you, people you name, or anyone signed
  in to the hub. You name people by handle (`ana.example`): the node asks
  that handle's own domain whose it is, and keeps the person's DID, so
  someone who takes over the handle later gets nothing. Others see a
  folder only where the hub's admin lets your node share.
- **Adding files from the hub's page:** off for every folder until you allow
  it here; the hub can't turn it on. See below.
- **Copies sent to you:** which folder they go into, and the largest to take.
- **Programs that run here:** which of your screens' programs may run, and
  the least time between runs.

It's all kept in `node.json`: the page changes only the part you changed,
and never writes a file the node couldn't start with. The file as it was
is kept beside it as `node.json.last`, for **Undo the last change made
here**. You can still change `node.json` yourself: then press **Read it
again**. Sites, Dropbox's keys and the node's own name and ports are set
only in the file, and need a restart; the page says when one is waiting.

**Connecting Dropbox:** choose how much the node may read.

- **Its own folder:** only `Apps/<the app's name>/` in your Dropbox. Put
  there what you want to show. Even a stolen sign-in reads nothing else.
- **All of Dropbox, read-only:** everything, but the node shows only the
  folders you then tick on the settings page (and press **Save**). Only
  the folders at the top of your Dropbox are listed; ticking one shows
  everything inside it. Nothing is shown until you tick one.

Dropbox asks you to sign in and allow it, and sends you back to the page.
(Dropbox makes `Apps/<the app's name>/` when you first connect; your own
sharing settings, "only me" and the like, don't change what the node can
read.) Within a few minutes its files show in your node's panel as
`@dropbox/...`: the pictures, text, ANSI art and models the hub can open,
each within the hub's limit (a file over it is left out without a word;
the hub's admin sets the limits). The node downloads them to its cache,
looks at Dropbox again every 5 minutes (or when you press **Look again
now**), and fetches only what changed.

**The sign-in** is kept sealed with your system's own key store: DPAPI on
Windows, the keyring on Linux (`secret-tool`), the keychain on a Mac.
Where there's none, it's sealed with a key file in `node-data/secrets/`
that only your user should be able to read; the node's log says which.
**Disconnect** cancels the sign-in at Dropbox, deletes it here and empties
the cache.

If you change `settingsPort`, Dropbox can't send you back to the page (it
only knows the address on 8831): it shows a code instead, which you paste
into the page.

## Adding files from another device

At the computer your node runs on, just copy files into its folders. From a
phone or another computer, sign in to the hub, open **Your node**, open a
folder that allows it, and choose or drop the files there. Your node takes no
connections from outside, so each file goes through the hub, which passes it
on and doesn't store the upload.

- Only you can add files, and only to folders you allowed on the settings
  page. Your node checks both itself, whatever the hub says.
- Only kinds the world uses: pictures and textures, text, ANSI art, sounds
  and voices; models and what they're made from (`.glb`, `.vrm`, `.gltf`,
  `.fbx`, `.obj`, `.blend` and others); animations (`.vrma`, `.bvh`); and
  objects' programs (`.wasm`, their `.ts` source, `.json`). Nothing your
  computer would run by a double click, no shortcuts, no archives: unpack a
  zip first.
- An object's program runs only where `node.json` names it, metered and
  shut in. Blender can keep scripts inside a `.blend`: leave its **Auto Run
  Python Scripts** off, as it is to begin with.
- Nothing is replaced or deleted: a name that's taken gets a number.
- Each file is checked against its size and hash. On Windows it's marked as
  come from the internet, like a browser's download.
- The most one may be is the smaller of the hub's limit (64 MB unless its
  admin says otherwise) and yours (**Copies sent to you**). The node takes
  none that would leave less than 2 GB free on the disk.
- Whoever can see the folder sees the new files too.

If you think someone else has used your account, turn it off for the folder
on the settings page: that takes effect at once.

## Moving, renaming and deleting from another device

On your own computer, use Explorer or Finder as always. To do it from the
hub's **Your node** page, on any device you're signed in on, first allow it
for each folder on the settings page ("Move, rename and delete its files from
the hub's page", or `"manage": true` in `node.json`). It's separate from
adding files, and off to begin with.

- Nothing is ever replaced: a moved file whose name is taken gets a number,
  and a rename to a taken name is refused.
- What you delete goes to a bin, a hidden folder `.node-bin` in the shared
  folder it was in. Put it back from the page. Only the settings page, on
  this computer, can empty it; until then it takes up room on your disk.
- A file keeps its ending (`.png`), so nothing can be turned into a program.
- What your node's settings use (a screen's program, a station's tracks)
  stays where it is, and so do the shared folders themselves.
- A file's title, maker, licence and description from a `CREDITS.md` go with it when it
  leaves that folder. Its picture doesn't: choose both.

## Tags and credits

Your node works out what each file is, however it got into your folders, and
tells the hub with the list, so **Your node** can show it and find it:

- **Any file's** title, maker, licence and description, from a `CREDITS.md`
  beside it, with where it's from (a link on the `Work`) and what was changed:
  a table with the headings `File`, `Work`, `Maker`, `Licence`, `Changes` and
  `Description`. Leave out those you don't need.
- **A folder's** description, from a paragraph in its `CREDITS.md` that begins
  `Description:`, before the table.
- **A model's** title, maker, licence, triangles and movements, read from the
  file, where the `CREDITS.md` doesn't say.
- **Tags** suggested from the names of its folders, its own name and title,
  and its kind.

What it read is kept in `node-data/about.json`, so each file is read once.

**To change any of it**, press **Edit** beside a file on **Your node**: its
title, maker, licence, description and tags. To be rid of a tag altogether, click it, then
**Hide the tag everywhere**; the hidden ones are listed under the files, to
show again. What you say comes before what the node works out, and is never
written over. It's kept on your node, in `node-data/corrections.json` (the
one before beside it, `.last`), and follows a file you move or rename. Back
it up with your files if it matters to you. The files themselves aren't
changed.

## What it serves, and what it leaves out

- Every file in your folders and the folders inside them (up to 16 deep,
  and 10,000 files), named by its SHA-256.
- **Left out:** hidden files (names starting with `.`), system files
  (`desktop.ini`, `Thumbs.db`), and anything reached through a link or
  shortcut, so nothing outside your folders is served.
- The hub opens PNG, JPEG and WebP pictures (up to 2 MB), text (256 KB), ANSI
  art (`.ans`, 64 KB), GLB and VRM models (8 MB), Ogg audio for your own
  stations, and Kokoro voice files (`.kokoro`, 522,240 bytes): a voice to
  speak your typed lines in, chosen on your profile on the hub (whoever
  hears you fetches it from the hub, so share only one you may, and none
  made to sound like a real person). Other files are listed but can't be
  opened yet.
- The hub keeps copies of files you've opened, and of small ones, in a
  cache of its own, so they still open while your machine is off. A file
  you remove from your folders leaves the hub's cache within a few minutes
  of the node's next look; removing your node on **Your node** deletes
  everything the hub kept of it.

## Tests

```sh
npm test
```
