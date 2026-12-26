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

## 3. Later

- **Signing in** through the computer's own browser instead of the window,
  so passwords are typed where the address shows (and saved ones work).
- **Real reflections**: wet ground and metal reflecting what's there. The
  street's are part of its model; metal reflects a studio light made in code.
- **Edges at High**: its effects draw with none smoothed, so on an ordinary
  screen High is rougher than Medium. A few samples would mend it; what
  they cost lesser cards is to be measured first.
- **A finer Earth** (it's 4k) and heavier originals: `3d` allows 32 MB and
  4096-dot pictures, so Ultra can't show more than that. A level above it
  would need the hub to keep a second, larger file.
- **VR**, once the desktop view has settled: whether Electron offers WebXR
  is to be found out.
- **Its own settings**: choosing the hub in a window; frame limit.
- **Giving it to others**: an installer, an icon, signing, updates (Chrome's
  security mends come only with a new Electron), Electron's fuses set.
- **A native engine** (Godot, Bevy, Unreal) stays unplanned: it would be a
  second view to keep up with every feature.
