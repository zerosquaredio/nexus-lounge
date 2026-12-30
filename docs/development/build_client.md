# The desktop client, and Ultra

*Started 2026-12-26. Built and tried on the test hub.*

The aim: see the world with all a good graphics card has. The browser's 3D
view already draws on the card; what it lacked was anything above High. So
there are two parts, and the second is of use without the first:

1. **Ultra**, a Detail above High, in the hub's own 3D view (any browser on
   a computer).
2. **Cyberclient** ([client/](../../client/)), a Windows program that opens
   a hub in a window of its own and starts it at Ultra.

This follows [build_3d_view.md](build_3d_view.md): a desktop client starts
as a shell round web views. One view is kept up, not two.

## 1. Ultra

What each Detail draws with is one table, `drawsAt` in
`hub/control/web/space_common.js`.

| | High | Ultra |
|---|---|---|
| Dots drawn | the screen's own | twice that each way, to 16.6 million |
| Edges smoothed in the effects | no | 4 samples a dot |
| The sun's shadow picture | 2048 | 8192 |
| Shadows fall on | the place | the place and everything in it |
| Lamps casting shadows | none | the room's 3 biggest |
| Corner shadows' samples | 16 | 32 |
| Pictures seen at a slant | 8× | 16× |
| Better models fetched | when they look big enough | nearly always |

- Offered where the graphics take 16384-dot pictures and the pointer isn't
  a finger (`offersUltra`). Never started at by itself in a browser, and the
  view doesn't step down from a Detail someone chose.
- Corner shadows are worked out at the screen's own dots. At Ultra's, they
  took half the frames.

Measured on an RTX 5070 Ti, the Long Street, full screen at 2560×1440 (the
view 2170×1386, drawn at 4344×2776): Ultra 120 to 132 frames a second,
7.3 GB of graphics memory in use on the whole computer; High 239, the
screen's own limit, 4.3 GB. A 4K screen isn't tried.

## 2. The client

Electron 45.8.2, chosen over Tauri or WebView2 because it brings one known
Chrome, lets the program ask for the fast graphics card, and needs no
compiler. The cost is its size, 358 MB.

- `node client/build.js` makes `D:\Cyberspace\client-build\Cyberclient`.
  It checks Electron's package against the hash written in the script.
- `--hub=ADDRESS` opens another hub for that run (plain http for this
  computer only); `--window` opens it unmaximised. The hub kept is `hub`
  in `client.json`, in the program's own folder under `%APPDATA%`.
- F11 full screen (the world's own, as V), F5 reads the page again, F12
  the developer tools, Alt the menu, where **What draws it…** names the card.

**What pages get** (`client/src/rules.js`, tested): what a browser would
give them and no more. No Node, no preload, sandboxed. A hub's links to
elsewhere open in the computer's own browser. Signing in goes from server to
server over https in the window, whose title then begins with the address.
The microphone, full screen, holding the pointer and copying are the hub's
pages' alone; nothing else is given. Servers aren't told the program's name.

## 3. Larger models: the web's most by default, `3d-ultra` as an extra

*The owner's rule, 2026-12-26: a hub supports, by default, the largest models
and pictures web views can take, web VR among them. Larger ones, for desktop
and VR clients, are an extra the hub's admin turns on. Not built.*

**The web's most is what `3d` is now** ([levels.ts](../../hub/control/src/levels.ts)):
pictures to 4096 a side, files to 32 MB, a room to 300,000 triangles.

- 4096 is the most every device takes: all of those in
  [Web3D Survey](https://web3dsurvey.com/webgl2/parameters/MAX_TEXTURE_SIZE),
  where 8192 is 98% of all and 77% of Android's (read 2026-12-26).
- File size and triangles have no such line: memory sets them, and Meta's
  WebXR pages give no figure. 32 MB stays till a headset is measured; a
  headset would draw the hub's lighter copies, as Medium and Low do.

**The extra, `3d-ultra`, off by default:**

1. A level above `3d`, for models alone, with its own budgets (to start:
   pictures 8192, files 128 MB; triangles to be measured), and a setting,
   `assets.levels.ultra`. Off, the hub takes none and offers none.
2. Always beside a `3d` version, never in its place, as `3d-low` is: so
   every web view still has its own, and nobody is told a thing can't be
   drawn. The hub can make the `3d` one from it by its copying, where the
   server has the memory.
3. Kept on its maker's node, the hub holding its address, size and hash.
   A 4 GB server shouldn't check or cut a 128 MB file: the node does, and
   the hub's own limits (disk, checking) are for what it keeps.
4. Fetched by a client that says it takes them and is at Ultra. A page in
   a browser never asks. (It's what it can draw, not a permission.)
5. The level is in the published records' list of levels, so a release of
   the lexicons; older hubs and views pass over a level they don't know.

The **Ultra detail** (§1) isn't part of this: it draws the web's own files
more finely, costs a hub nothing but downloads, and stays for any browser
on a strong computer.

### A world that comes with a hub

*The owner's, 2026-12-26: a new hub is installed with a default world, a few
of its rooms made for `3d-ultra` and scaling down. With ultra off, only the
scaled-down versions are used. An admin may add more ultra rooms and things.
Not built.*

A new hub has no such world now: the looks that come with it are simple
figures, a door and the library, and its places are the admin's to make.

1. **The world pack**: the places (what `hubctl world export` writes), the
   models at `3d` and the hub's own lighter copies already made, the credits,
   and a list of every file with its hash. Offered at installation, and by a
   command later; never put over places an admin has made.
2. **The ultra pack**: the same rooms' `3d-ultra` files, a download of its
   own, fetched when an admin turns ultra on. The files come made and checked
   by their hashes, so a small server only keeps and sends them. (An
   exception to 3 above: these are kept on the hub, as a new hub may have no
   node. What admins and people add later follows 3.)
3. Turning ultra off stops offering the files; the rooms stay as they are.
4. **Which rooms** (proposed): the entryway, the Long Street, the arcade and
   the apartment. The rest of the public hub's world stays its own.
5. **What may go in**: CC0, public domain and CC BY with its credits, as the
   library's rule is; each file looked at again before others are handed it.

**Where the finer files come from.** Of the originals downloaded, almost none
has a picture over 4096 a side (looked through 2026-12-26). So for them ultra
means less taken away, not larger pictures: the general store is 148 MB as
downloaded, 21 MB as the hub has it. Pictures at 8192 would come from our own
rooms, made again finer, and from Poly Haven's ground and walls (CC0).
**One room both ways** (the apartment, 2026-12-26, in the client at the
Ultra detail, 2560x1440): its light painted again at 8192 a side, for 4096,
its cloth less thinned, round things rounder.

| | As the hub has it | Finer |
|---|---|---|
| File, pictures as JPEG | 12.5 MB | 29.8 MB (121 MB lossless) |
| Triangles | 118,000 | 246,000 |
| Frames a second | 133 to 134 | 131 to 133 |
| Graphics memory in use, whole computer | 7.2 GB | 8.1 GB |

Side by side they are close to the same at a normal distance: a fridge
handle, the wall behind the lamps, a rug's weave are clearer. Larger pictures
alone aren't worth a level of their own for a room like this. What it lacks
is **how it's made**: its light is painted on, so nothing in it shines, or
changes as one moves. So, before the level or the ultra pack is built, the
same room with real materials (roughness, bumps), its lamps lit as it's
drawn, and real reflections: work for the Ultra detail, with web-sized files.
The finer room and its script are in `art-drafts/apartment`.

**The same room of real materials** (2026-12-26; live since that night):

| | Light painted on | Real materials |
|---|---|---|
| File | 12.5 MB | 18.4 MB |
| Triangles | 118,000 | 103,000 |
| Frames a second, Ultra | 121 to 134 | 106 to 121 |
| High and Medium | not measured again | 240, the screen's most |
| Low | the hub's copy | the hub's copy, 61 parts |

It's plainly better, and runs at High and Medium too, with softer
reflections. So such a room needs no `3d-ultra` file: the web's `3d` is the
one file for every detail but Low, and Ultra only draws it better.

How it works (`web/space_light.js`): the model says in its `extras` what it
is, and a model that says nothing is drawn as before.

- A material's `hubSoftLight`: its occlusion picture holds the soft light
  (bounced, from the sky and from strips), as a square root, times this. The
  lamps themselves are drawn live, with shadows, so what's polished shines.
- `hubMirror`: a polished floor, reflecting the room itself at Ultra.
  `hubPane`: a window's glass, which adds only what it reflects.
- `hubWet`: a wet road, on a plain picture's material whose vertex colours
  say in their alpha how dry it is. At Ultra it reflects what stands on it,
  people too: clear in the puddles, drawn out and soft over damp asphalt. A
  node's `hubWetBelow` marks what is under the road to be seen through the
  puddles otherwise (upside-down signs), left out where it reflects. It needs
  no zones. The Long Street has it (`art-drafts/city/tools/same.py`).
- Nodes: `hubLamp` (red, green, blue, candela, how near it starts), and
  `hubZone` with `hubZoneFrom` and `hubZoneTo`: a room within the room, whose
  surroundings are drawn once from its middle for metal and gloss to reflect.
- What it changes in three.js's shaders is held by `test/space_light.test.ts`,
  so another release of three.js can't break it unseen.

Lessons: glass must be clear in the file itself, as Low and other viewers
don't light it; parts using the same pictures should share one material, or
the hub's Low copy is over its 64 parts and Low is sent a far larger file.
The city outside is a picture made from 99.Miles' night towers (CC BY), with
a few real towers nearer. Scripts: `art-drafts/apartment/tools`.

**The bedroom quieter, the view nearer** (live 2026-12-27). The
bedroom's purple was in its maker's pictures as well as its light: the magenta
is taken out of the pictures before the light is worked out, the great pink
lamp is moonlight now, and only the neon lines are pink. Past the window stand
two detailed towers, Alexis' "Procedurally made Cyberpunk building" (1.19
million triangles, stacked twice, its windows lit) and a glass one of
99.Miles', each a cut-out picture on a panel where it would stand, about 125 m
off (`near_towers.py`): 4 triangles that still shift as one walks. The pink
sign by the window reads ギブスン電算.

**A pink moon, and a Low version made by hand** (live 2026-12-27). The moon over the bed is the neon's pink at every level. For Low
the whole room, light and all, is painted into pictures (`room_low.py`):
29,745 triangles, 20 parts and 3.7 MB, against 102,540 and 61 parts in the
hub's own copy. Each material is thinned to a number of its own: thinned
together, the bedroom's wood slats went and the moon's rim was chewed.

## 4. Later

- **The Long Street's light at Low** (the owner asked, 2026-12-27). Reflections
  don't cost it anything there: the real ones are Ultra's alone, and lower down
  it's the upside-down signs under the road. Low has one plain light and no
  shadows, so better light means painting it in, as for the apartment. The
  street has 251,610 triangles, too many for a hand-made Low file (30,000):
  either paint the light into the street's own pictures, or allow such a file
  more for a street.
  Metal no longer draws black there (live 2026-12-27): Low
  has nothing for it to reflect, so it's drawn as painted, its dark parts
  lightened (`plainMetal` in `web/model_load.js`).
- **Neon signs in the hub's lighter copies** keep their letters' outlines
  (live 2026-12-27): the Lucky Cat's had lost 40% of their
  area at Low. Objects with a part that glows are copied again.
- **The dragon gates at Low** (the owner's report, 2026-12-29: they lost their
  detail; live 2026-12-29). The hub's Low copy of the Long Street shared
  one thing's allowance of picture among 53 pictures: the gate's were halved,
  the shopfronts' cut to an eighth. A place now has twice that, its lit signs'
  shrunk last. Its thinning had dragged the blue of the gate's trim into the
  orange beside it: a slip in a picture now counts by how it shows, in metres,
  and lit signs move half as far as the rest. Pictures that glow go in a finer
  kind (UASTC), as thin red letters came out as blots, on things too. The
  street's Low copy: 4.8 MB to fetch, was 3.3; triangles as before. Not done:
  the small gate's glints on its tiles and letters, which Low's one plain
  light doesn't give.
- **The dragon gates' neon** (built 2026-12-30, not live yet). Their letters,
  dragons and blue lines had glow pictures, but thin and dark: paint at Low.
  They're wider now, pale at the core, with the halo painted round them, so it
  shows at every detail; the material's `glow` extra (0.4) takes less of the
  halo High and Ultra add. The street's light is worked out again with the
  gate's red and blue in it. Later: the same for the street's other signs.
- **A thing's own lamp**: a `hubLamp` mark in a thing's model lights it at
  every detail, Low too, and moves and goes with the thing. The first is a
  lamp hung over the Lucky Cat's grill (live 2026-12-27). Then the wok stall
  and the two drinks carts, and with them the nearest lamps lit, two at once
  at Low and four above it, fading from one to the next as one walks (live
  2026-12-27; `art-drafts/city/tools/lamp.py`). Not yet: such
  lamps casting shadows at Ultra.
- **Doors for the arcade** in place of the airlock (the owner's, 2026-12-27).
  Looked at: Liam Moffitt's "Arcade Double Door", two doors made like arcade
  cabinets, is the idea to follow but can't be used: it's a skin for the game
  Rust, on that game's own mesh, which isn't its maker's to license. Offered:
  such a pair of our own, that open; or a neon door from tmk777's "Galactic
  9-Pack" (CC BY).
  *Built and live 2026-12-27:* our own frame, `arcade
  doors` (art-drafts `arcade/tools/doors.sh`; 2,100 triangles, one
  picture): two leaves, each an arcade machine's front, sliding into
  painted housings under a lit sign, all in front of the wall, so it does
  for both sides of the gate. In the opening, a still view of the far
  place (`through to the arcade`, `through to the long street`), which
  costs a phone next to nothing. The housings are solid in both places. A
  gate's fill now stands 26 mm off its wall, not 20: the street's own wall
  was at 20, and the two flickered. A copy with a 4096 picture
  (`arcade-doors-2x.glb`) looked no different at High, even a metre away;
  kept for Ultra, not in the library.
- **Seen through a gate, only what's beyond it** (the owner's report,
  2026-12-27: grey through the small dragon gate until one came close). The
  far place's camera stands as far behind its gate as one is before this
  one, and saw the back of a wall there. Its near plane is now laid along
  the far gate (`cutTo` in `web/space_gateways.js`), at every detail that
  draws the far place. *Live 2026-12-27.*
- **Twigs and grass cut out of High's effects too** (the owner's report,
  2026-12-27: triangles round a dead tree's branches). The glow and the
  corner shadows drew each card whole; both now cut it where its picture is
  (`cutNormals` in `web/space_fx.js`). *Live.*
- **A better dead tree** for the Old Street (the owner's, 2026-12-27): ours
  stands on the tips of its bare roots. The owner chose iGauravRajput's "Low
  Poly Dead Tree" (CC BY) of six: cut level at the ground, 6.5 m tall, in both
  spots, the first moved and turned so its branches miss the house, the sign
  and the road, both solid at the trunk. *Live.*
  Then thinned, being rather full: a third of its limbs broken off (24,034
  triangles, was 34,170). *Live.* CGTrader's free trees
  were passed over: its standard licence forbids handing on the file, and a
  hub sends it to every visitor.
- **A wire-frame telephone pole** (the owner's, 2026-12-27): fifth in the Old
  Street's line, past the barriers, where the street isn't drawn yet. *Live.*
- **Dry grass put right** (the owner's, 2026-12-27): silver and navy blades,
  and dark sheets round them. Its blades were lit from above, and from below
  when seen from behind: each now has a back of its own. Its picture was black
  round the blades. Thin cut-out cards are left out of the corner shadows
  (`isThin` in `web/space_fx.js`; a model marks one-sided ones with `thin` in
  its material's extras). *Live.*
- **"The world has been updated"** (the owner's, 2026-12-27): models change as
  one watches, but a page's scripts only when it's read again. On connecting
  again (the hub restarts for an update) the page asks `/space/page-version`,
  and offers Refresh or Later if it's another (`web/pages/map_update.js`); a
  restart with nothing new says nothing. The chat's own page doesn't ask yet.
  *Live.*
- **Debug draws models as lines** (the owner's, 2026-12-27), not the plain
  shapes for their kinds: each model's light copy filled in the background's
  colour, then its triangles' edges over it, so what's behind is hidden
  (`web/space_lines.js`). The more triangles, the fainter the lines. What has
  no model (boards' doors, the chess table) keeps its plain shape. *Live.*
  Without the boxes round things, so the wires stand out (the owner's,
  2026-12-27). *Live.*
- **Arcade terminals wired to their screens** (the owner's, 2026-12-27): a
  link of its own kind (`cast`, `linksOf` in `src/live.ts`) from each terminal
  to the screen it casts to, in its cable's colour, in 3D, on the map and in
  `/wires`; pulses along it while someone plays. *Live.*
  From the corner of the cabinet's back and top, not through its sign (live).
- **F12 keeps a picture** in the client (the owner's, 2026-12-27): a PNG in
  `Pictures\Cyberclient`; Shift+F12 the developer tools. *Built.*
- **Other rooms made so**: the rooms of the default world.
- **The wet road at High**, so browsers have it too: a smaller mirror there.
  Measured 2026-12-27 on an RTX 5070 Ti at three spots: Ultra 100, 121 and 128
  frames a second without the mirror, 75, 120 and 120 with it; High 240 or near
  it with a mirror of 0.35. To be tried on a lesser card before it's on.
- **A real company's name** (CapitaLand) is on a roof in 99.Miles' tower
  pack. It's painted out of the skyline and of the Long Street's towers, where
  the tower at the street's end now carries a made-up one, Gibson Computing
  (the owner's), written ギブスン電算 so it sits among the other signs (live
  2026-12-26; its letters from M PLUS Rounded 1c, SIL Open Font
  Licence). It's in the
  apartment's view too.
- **The Long Street's Low copy** was refused, at 65 parts for 64, so Low was
  sent Medium's 9 MB: materials alike but for their names are now one, 62
  parts with the sign (live 2026-12-26).
- **`hubctl library import` putting a file right** sets its credit too, as the
  list says now (live 2026-12-27).
- **A place whose Low copy is refused** (over 64 parts) is sent larger files
  with only a line in the log: tell an admin on the Library page.

- **Signing in** through the computer's own browser instead of the window,
  so passwords are typed where the address shows (and saved ones work).
- **Real reflections**: wet ground and metal reflecting what's there. The
  street's are part of its model; metal reflects a studio light made in code.
- **Edges at High**: its effects draw with none smoothed, so on an ordinary
  screen High is rougher than Medium. A few samples would mend it; what
  they cost lesser cards is to be measured first.
- **A finer Earth** (it's 4k).
- **VR** (hub_development_plan.md H56): whether Electron offers WebXR
  is to be found out.
- **Work done on the user's computer** (the owner's, 2026-12-26). The
  drawing always is, in a browser too. What a program there could add: models
  kept on disk, as many as one allows; for its own user's eyes, finer
  pictures made from the web's files; and, for what they upload, the lighter
  copies made there (`cutdown.ts`, by their node), so a small hub needn't.
  What's made for oneself needs no trust; what others will be sent, the hub
  still checks, which is cheaper than making it.
- **Lighter copies made for everyone** (the owner's, 2026-12-26): the hub's
  queue of copies wanted (`hub_cuts.ts`), taken up by users' computers and
  sent back for others.
  - *One's own models first*: a maker may already give their own `3d-low`,
    so their computer's copy asks no new trust.
  - *Others' models*: the hub's check (`checkGlb`) finds a copy safe, not
    that it looks like the original. So the same copy is asked of two
    unrelated people's computers and kept when both give the same bytes
    ([compute.md](compute.md) §6.2), or an admin names whose computers may.
    That needs the copying to give the same bytes on every computer: one
    model did, three runs on one computer under two versions of Node
    (2026-12-26); other kinds of processor are to be tried. Work done on a graphics
    card can't be counted on for it.
  - Opt-in, with limits on time and when, only for models the helper may
    see; the hub makes a copy itself if nobody has after a while.
  - By the node more than the client: it can run when one isn't in the world.
- **Its own settings**: choosing the hub in a window; frame limit.
- **Giving it to others**: an installer, an icon, signing, updates (Chrome's
  security mends come only with a new Electron), Electron's fuses set.
- **A native engine** (Godot, Bevy, Unreal) stays unplanned: it would be a
  second view to keep up with every feature.
