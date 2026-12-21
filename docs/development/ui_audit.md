# Hub web interface: UI audit (2026-12-17)

Audit only. Nothing in the code was changed. It was done on the local test hub (127.0.0.1:7777), signed in as `cara` (root admin), `me` (owns the Garden) and signed out. It used Playwright at three sizes (phone 390×844, tablet 820×1180, desktop 1440×900), both colour schemes, and the BBS and Pink page themes. The paths below are under `hub/control/`.

## 1. Summary

The hub's pages share one small, sound base: one page shell, six colour variables, a monospace heading face and one button style (`src/html.ts:12-55`). Light and dark both read well on plain pages. Everything built since then has added its own inline `<style>` block (map, chat, people panel, places, admin, previews). Each block picks its own sizes, spacings and colours. The result is the "janky" feel. There are seven button sizes and many font sizes. There is no primary or danger button. Native selects and number inputs are unstyled and sit beside styled ones. The same setting (room sound) has three different forms. The world page (`/space`) is the worst-hit page. It is one long column of stacked bars (places, view switch, voice, people, room sound, a help paragraph) above the map. The 3D toolbar has no solid background, so it is unreadable over a light scene and is covered by name tags. The build bar's Floor & walls controls crush the tool buttons and run off the edge in 3D. Full-screen 3D drops voice, people, chat and the place's text entirely. On a phone the 2D map's text is drawn at about 5 px. The house palette (mint #00ff9f and the board and people colours) is not used on any page; the accent is a teal (#0a6b5a / #4fd1b0). The base is worth keeping. What's missing is a small design system (tokens plus six components) that every pane uses, and a layout for `/space` built around the view, with bars docked to it.

## 2. Cross-cutting findings: the de-facto design system

### 2.1 What exists

| Part | As found | Where |
|---|---|---|
| Colours | `--bg --fg --dim --line --accent --warn`, light and dark by `prefers-color-scheme`. Light: #f6f6f2 / #1b1b1b / #666 / #ccc / #0a6b5a / #8a3b00. Dark: #0f1214 / #e4e4dc / #9a9a92 / #333 / #4fd1b0 / #ffb070 | `src/html.ts:13-14` |
| Page themes | Hub (the above), BBS (black, cyan, VGA font), Pink. They set the same six slots and are checked for WCAG AA contrast | `src/views.ts:47-103,153-189` |
| Type | Body 16px/1.5 system-ui. h1 1.4rem mono accent. h2 1.1rem mono. **h3 is not set** (browser default 1.17em, sans) | `src/html.ts:16-20` |
| Layout | `main` 44rem max, 1rem side padding. `/space` widens it to 80rem | `src/html.ts:17`, `src/space_page.ts:30` |
| Buttons | One style: transparent, 1px accent border, accent text, `margin-top: 1rem`, padding .5rem 1rem | `src/html.ts:25` |
| Inputs | Only `input[type=text]` and `textarea` are styled | `src/html.ts:23-24` |
| Notices | `.hint/.dim` (grey, .9rem), `.error` (warn colour), `.warn` (left rule) | `src/html.ts:26-28` |
| Header | h1 left; signed-in name, Sign out and nav (links joined by " · ") right | `src/html.ts:38-46,72`, `src/site.ts:1758-1785` |

### 2.2 Where it breaks down

- **The house palette is absent.** No page uses #00ff9f, #00b8ff, #001eff, #bd00ff, #d600ff or #ff9f00. The only uses are in `web/space_screens.js:17,252-253` (screen art). The accent is teal. The build colour is an unrelated orange, `#d96a00` / `#ff9a3c` (`src/map_page.ts:56-57`).
- **Colours outside the theme slots.** `--build`, `--caution` and `--bad` are set per component and keyed to the OS scheme, not the page theme (`src/map_page.ts:56-57,124-125`). With the BBS theme on a light-scheme OS, build mode draws light-scheme orange on black. Admin notices use the CSS keywords `green` and `red` (`src/admin_page.ts:366-367`). The chessboard, ANSI art and 3D labels hard-code their own colours (`src/html.ts:52-54`, `src/chat_page.ts:52`, `web/space_3d.js:427`).
- **Type sizes.** In the CSS: .85rem ×12, .9rem ×6, .8rem ×6, 12px ×5, 11px ×5, .75rem ×3, 16px, 13px, 1rem, 1.05rem, 1.1rem, 1.3rem, 1.4rem, 0.9em, .85em, .8em, plus the theme sizes (32/24/16px). That is about 18 distinct sizes with no scale.
- **Headings.** h2 is mono at 1.1rem (17.6px). h3 falls back to the browser default, sans at about 18.7px. So on `/me` "Your height" (h3) is bigger than "Voice" (h2), in a different face (`me-desktop-dark.png`). `article h3` and `.space-list h3` patch this locally at different sizes (1.05rem, 1rem).
- **Buttons.** There are seven paddings (`.5rem 1rem`, `.2rem .8rem`, `.2rem .6rem`, `.1rem .6rem`, `.1rem .5rem`, `.05rem .5rem`, `.4rem`). Sizes run from .75rem to 1rem. Opacity is sometimes .85 or .9. So a "big" Voice (42px tall) sits beside 24px place buttons, and both sit above a 22px Build button. The global `margin-top: 1rem` is undone in about 20 places (`margin: 0`, `margin-top: 0`). Where it isn't undone (the person card, room sound, places cards), rows get uneven gaps.
- **No button hierarchy.** Primary (Sign in, Save, Send), secondary (Close, Pop out) and destructive (Remove it and sign out, Block from the space, Remove, Discard, Ban…) all look the same. Pressed state is only `font-weight: bold` (`src/map_page.ts:69,116,181,186,201`). Disabled looks almost the same as enabled ("You wear this one" on `/me/look`).
- **Form fields.** Untyped `<input>`, number, file, range and every `<select>` get the browser's look: small, grey-filled and system font (`personcard-panel-desktop-dark.png`, `admin_places-phone-dark.png`, `roomsound-tablet-light.png`). Range sliders are the browser's blue, not the accent, because there is no `accent-color`. The view-picker styles for selects (`src/html.ts:40`) and the chat's (`src/chat_page.ts:47`) are local copies.
- **Labels.** Block labels with a 0.8rem top margin are the default (`src/html.ts:22`). Panels override this with inline labels, `.trio` rows, `.sr`-hidden labels or wrapping labels. One form (the thing panel) uses all four.
- **Panels.** Four kinds of panel with no shared class:
  - `.who-panel` and `.place-card`: a 1px line, radius 6px.
  - `.space-object`: the same, with other padding.
  - `.build-bar` and `.build-panel`: a 5px orange left rule.
  - The 3D overlays: absolute position, opacity .85-.95, the `--bg` fill.
- **Notices.** Ok and error messages show as `.hint` (grey) or `.error` (warn text) on member pages (`src/site.ts:2207,2272,2308`). They show as a `.notice` with a 4px green or red rule on admin pages (`src/admin_page.ts:366-374`). `.notice` has no style on the preview page (`src/site.ts:3129,3231`). Live statuses ("Voice could not reach its server") are grey `.dim` text. So failures look like hints.
- **Nav.** Links joined by " · " wrap anywhere on a phone (the "Admin" link drops to its own line). The admin sub-nav is a plain `<p>`, not a `<nav>` (`src/admin_page.ts:372`). It calls `/admin/people` "Blocks". The view-picker header styles (`src/html.ts:39-41`) are dead: the picker now lives only on `/me` (`src/site.ts:2876`).
- **Inline `style=`.** There are a few, e.g. `style="width:6em"` on the height field (`src/site.ts:2621`).

## 3. Per page and view

Severity: **high** = blocks or badly confuses a common task; **medium** = clearly rough or inconsistent; **low** = polish.

### `/space`: the world page (map, chat, 3D)

1. **High. The view is buried under stacked bars (all sizes).** Above the map, in this order: the status ("Live"), place buttons, the View 2D/3D switch, Voice, people chips, Room sound, then (3D only) a 3-line help paragraph. On desktop the map starts at y≈433, so half the first screen is bars (`space2d-desktop-dark.png`). On a phone the map starts below the fold. Suggestion: one header strip for the place (name, places menu, 2D/3D segmented switch). Then the view. Then one docked bar under or over the view: Voice, Mic, people, Room sound. Move the help into a "?" popover.
2. **High. The 3D toolbar can't be read (light 3D background, both schemes).** The buttons are transparent with opacity .85 (`src/map_page.ts:199-200`, `src/html.ts:25`). Dark-scheme accent #4fd1b0 on the light stage is about 1.7:1. Your own name tag (a world-space sprite drawn on top, `web/space_3d.js:417-439`) sits right behind the toolbar and hides it (`space-me-garden-tablet-light.png`). Suggestion: give overlay bars a solid `--surface` fill with a border. Keep name tags a fixed screen size and out of a top safe area.
3. **High. The 3D toolbar covers the view on a phone.** Nine tool buttons wrap into three rows over a 230px-tall canvas (`space-phone-dark.png`). Suggestion: on narrow screens keep two or three buttons (Full screen, First person, More ▾) and put the rest in a menu.
4. **High. Full-screen 3D (and full-screen 2D) leaves everything else behind.** Only the tools and the canvas go full screen (`.stage` is the fullscreen element). Voice, Mic, people, room sound, chat and the place's text are gone (`space3d-fullscreen-desktop-dark.png`). This is the main obstacle to the wished-for text panel. Suggestion: make one "world stage" container the full-screen element. It holds the view, the docked voice/people bar and the text panel, so all of it goes full screen together.
5. **High. On a phone the 2D map text is about 5 px.** SVG text is 11-13px in an 800-unit viewBox (`src/map_page.ts:28`) scaled by 0.43 (`space2d-phone-light.png`). Even at desktop, names around the room's middle overlap ("red chair", "The Entryway", "@cara.example"). Most of the 800×520 box is empty. Suggestion: scale text by the inverse of the zoom, or fit the viewBox to what's in the room. Lay out labels so they don't collide; drop the furniture labels when zoomed out.
6. **Medium. 3D name tags are huge and overlap** at close camera distances. "@cara.example" and "@ben.example" overlap across a third of the screen (`space-desktop-default-cara.png`). Suggestion: a screen-space size with a cap, and fade or stack on overlap.
7. **Medium. The same tools are placed differently in 2D and 3D.** 2D: Build top-left and Full screen top-right, over the map. 3D: Build is the first of nine buttons in a row. In build mode the Build button vanishes; you leave with "Stop building", which sits at the end of a long bar. 3D swaps "First person" for "Back to me" in build mode. Suggestion: one toolbar component for both views, with the same order. Build should be a toggle that stays where it was and shows pressed.
8. **Medium. Light background in 3D ignores the scheme.** On a dark page the 3D stage is near-white by default (`space-phone-dark.png`), so the view flashes bright in dark mode. Suggestion: default the 3D backdrop to the page scheme.
9. **Medium. The chat pane shows a large empty box when not connected.** It is 26rem (20rem on phone), next to an empty "Here now" column (`src/chat_page.ts:30-31,40`). On a phone, below 60rem, chat stacks under the map, about 1,300px down (`space-phone-dark.png`). Suggestion: when not joined, show one line and a Join button. Size the log to the content up to a max.
10. **Medium. Status words are weak.** "Live", "Connecting…" and "Reconnecting…" are small grey text with no colour or icon (`src/map_page.ts:218`, `src/chat_page.ts:59`). Suggestion: a status chip (ok, working, problem) from the colour roles.
11. **Low. Boards on the 2D map can't be activated.** The online board "coolbbs" is drawn like a button (a solid accent border) but is a plain `<g>`, with no `go` class or tab stop. Offline "quietbbs" is dashed. Suggestion: if a board can't be opened from here, don't draw it like a control.
12. **Low. Two "Pop out" links sit far right.** On tablet they wrap under the site nav, so the header and the first pane head read as one jumble (`space-me-garden-tablet-light.png`).

### Build mode (2D and 3D)

1. **High. Floor & walls opens inside the build bar.** It squeezes the tool buttons into narrow tall boxes ("Name / a / spot" on three lines). In 3D in a pane, the Sky colour and its "none" button are cut off at the right edge (`build-floorwalls-desktop-dark.png`, `build3d-desktop-dark.png`). Suggestion: Floor & walls should open in the build panel (the same place as a thing's panel), not in the bar.
2. **High. The bar is 15 look-alike buttons with no grouping.** There are three kinds of thing in it:
   - Kinds to place: Decoration, Sign, Seat, Light.
   - Tools: Paint gun, Inflator, Grabber.
   - Actions: Name a spot, New exit, Paint, Resize, Upload a look, Floor & walls, Undo, Stop building.

   The kinds buttons touch with no gap; the rest have gaps. Pressed is bold only. Suggestion: three labelled groups ("Add", "Tools", "Room"), and Undo and Done at the right end. Done should be a primary button. Show the tool in use as a filled button.
3. **High. The selected thing's panel is a 760px flat form.** It has about 30 fields with mixed layouts: block labels, inline trios, unlabelled reaction selects. Save is at the bottom left next to Remove and Close, all styled the same (`buildpanel-thing-desktop-dark.png`). In a pane it pushes the map off screen. In 3D full screen it is capped at 40% height. Suggestion: sections that open and close (Name & look, Size & place, Physics, Seats, Reactions, Who may…). A sticky footer with Save (primary), Close, and Remove (danger, apart from the others). Saving on change where safe.
4. **Medium. The build status is said twice.** "Build mode: what you change goes straight into The Entryway, for everyone." shows in the map status line and again in the bar (`build-floorwalls-desktop-dark.png`). In 3D there is also a 3-line help paragraph above the bar. Suggestion: say it once, in the bar, short ("Building in The Entryway: changes are live").
5. **Low.** Build mode's frame is an orange outline that differs in 2D (5px outline on the map) and 3D (5px outline on the canvas plus the bar's left rule). The orange is not in the palette.

### Voice bar and Room sound

1. **High. A failed join looks like success.** After Voice fails, the button stays pressed and bold. Mic appears. The error is grey hint text ("Voice could not reach its server") (`voice-desktop-dark.png`). Suggestion: three states: joining, on, failed. Failed shows a red notice with "Try again", and Voice is not pressed. Don't show Mic until connected.
2. **Medium. Voice and Mic are the biggest buttons on the page.** Default padding makes them about 42px tall, while the other world controls are 22-26px. Mic's state is only bold text; the Talk key hint is only in a `title`. Suggestion: a compact voice bar with mic icon states (on, off, talking) and a visible "Hold Z to talk".
3. **Medium. Room sound comes in three forms.**
   - Map: a select of 100/70/50/30/10%, a "Voices off" checkbox, a "For" select and "Set for everyone here" (`src/map_page.ts:227-234`).
   - All places: a slider, a checkbox, a select, "Set its sound" and "As it is" (`src/places_page.ts`).
   - People's cards: Here, In all your places, On the whole hub.

   On the map, "For" and its select sit on separate lines with a big gap (`roomsound-tablet-light.png`). Suggestion: one room-sound component (slider plus "voices off" plus duration plus Apply), used in both places.

### People panel and a person's card

1. **High. The card opens far from where you pressed.** It is in the page after the map's list, so the page jumps about 600px. On a phone it is further still. The chip you pressed is off screen. `role="dialog"` is set, but it is not modal and not near its trigger (`src/moderation_page.ts:73`, `personcard-desktop-dark.png`). Suggestion: a popover anchored to the chip (desktop) or a bottom sheet (phone), returning focus to the chip on close.
2. **High. Three different mutes, all looking the same.**
   - "Mute their sound": just you, sound only.
   - "Mute": hide them from you.
   - "Turn their sound off: Here / In all your places / On the whole hub": for everyone, with a duration and a reason.

   The admin actions "Send to the entryway" and "Block from the space" sit in the same style next to "Unblock". Suggestion: group by who it affects. "For you": a volume slider, plus a toggle each for Mute sound and Hide them. "For everyone here (owner)": sound off with scope and duration. "As admin": send away, block. "Report". Show destructive and everyone-wide actions in danger style, and confirm them.
3. **Medium. Browser-styled fields in the card.** The duration selects and the "Why" input are the browser's tiny grey style, at about 18px tall. The slider is browser blue.
4. **Low. The people chip shows "(you)" but is not a button,** while the others are. That's fine, but it should look clearly inert.

### `/space/chat`

1. **Medium.** The same empty-log issue as above. "Leave the chat" is a 42px button with its explanation as wrapping grey text beside it (`space_chat-phone-dark.png`). There is no link to show the map beside the chat on this page, only "The whole space" at the bottom.
2. **Low.** The "Here now" list is a separate 11rem column on desktop. On a phone it moves below the input, under its heading, with nothing in it.

### `/me` (profile)

1. **Medium. The heading sizes are upside down** (h3 > h2, see 2.2). The page is a long single column of about 12 sections with no in-page index (`me-desktop-dark.png`).
2. **Medium. Button sizes jump between sections.** "Stop showing me" and "Test my mic" are 42px. "Set my height", "Sound only", "Text only" and "Don't write down what I say" are small. Suggestion: one size per role.
3. **Medium. "Remove it and sign out" looks like every other button.** Suggestion: danger style plus a confirm step.
4. **Medium. On a phone the page scrolls sideways (379 > 375).** The account table's DID cell does not wrap (`me-phone-dark.png`). Suggestion: `overflow-wrap:anywhere` on table cells, or stack the table on narrow screens.
5. **Low.** The height field is browser-styled grey (`src/site.ts:2621`). The mic meter is a bare grey bar. Mic and Speakers are browser-styled selects. "Typed lines spoken" did not show (Kokoro isn't installed on the test hub), so that section was not seen.

### `/me/look` (choosing a look)

1. **Medium.** The 14 looks are in a single horizontal strip cut off at the right edge, with no hint that it scrolls (`look-chooser-desktop-dark.png`). The "You wear this one" button (disabled) looks enabled and sits above the list, before you have chosen. The animation buttons (idle, interact, pickup, throw…) take more space than the choice itself. Suggestion: a wrapping grid of cards. Fix a "Wear this look" primary button to the preview. Put the animations in a small select.

### `/listen`

1. **Low.** Clean. The Volume slider is browser blue. The long explanatory paragraph sits after the controls; most of it is a hint, not needed every time.

### `/space/places` and `/space/everyone`

1. **Medium.** Each place card repeats a slider, checkbox, select and two full-size buttons ("Set its sound", "As it is") (`space_places-desktop-dark.png`). "As it is" doesn't say what it does. Suggestion: the shared room-sound component, with "Reset" as a secondary text button.
2. **Low.** The cards' h2 is mono 1.1rem; the `.place-card h2` override repeats the base.

### `/admin` and its pages

1. **Medium. Every admin page's title and h1 is "Admin".** Browser tabs and history can't tell them apart. The sub-nav is a `<p>` and names `/admin/people` "Blocks" (`src/admin_page.ts:372`). Suggestion: "Admin: Places" etc. as title and h1. Make the sub-nav a `<nav>` with `aria-current`, using names that match the URLs.
2. **Medium. `/admin/places` has five forms and four Save buttons per place.** Owners show as raw DIDs. The fields are browser-styled and overflow the phone width (`admin_places-phone-dark.png`, page is 389px wide on a 375px viewport). Suggestion: one form per place with one Save, handles instead of DIDs, and fields at 100% width.
3. **Low. `/admin` (What waits)** lists seven empty sections, each with its own "(0)" heading and "No … waiting" line. Suggestion: when nothing waits, show one line, and list only the sections that have items.
4. **Low.** Admin notices use `green` / `red` keywords (see 2.2). The boards page mixes a free "Reason" input with a "Suspend…" button that looks the same as harmless buttons.

### `/` directory, `/register`, `/signin`

1. **Medium. `/register` signed out shows the Sign in page,** with h1 "Sign in", while the nav highlights "Register". `/space` signed out redirects there too, with no word about what the space is. Suggestion: a Register page that says what registering is and links to Sign in. A short "sign in to enter the space" note when redirected.
2. **Low.** The directory's h1 is the hostname ("hub.localhost"). Signed out it is a short, tidy page. The Sign in button is not marked as primary.

### `/looks/preview`, `/space/library`, `/bbs`

1. **Low. The preview page shows internal doc names to users:** "(build_asset_levels.md decision 7)" (`src/protocols.ts:302`). "It's" and its select are split across lines. Two black canvases show with no "choose a file" message (`looks_preview-desktop-light.png`).
2. **Low.** On the library page, a stray "Cyberspace" line looks like a leftover link. `/bbs` for a person with no systems shows one line and "Register another system", but "another" is wrong when they have none.

### Page themes

The BBS and Pink themes apply cleanly to plain pages and the 2D map (`space-desktop-bbstheme.png`, `me-desktop-pinktheme.png`). The build orange, caution and bad colours don't follow the theme (2.2). The 3D view reads some CSS variables once, at start (`web/space_3d.js:400-413`), so switching scheme while open won't recolour it.

## 4. Keyboard and screen reader

- **Focus is visible** on links, buttons and fields, using the browser's default outline. No element removes it except the map's places and doors (`src/map_page.ts:34,178`). Those thicken their stroke instead, which is hard to see at phone scale. There is no `:focus-visible` style of our own: the default ring is thin, and on the transparent 3D buttons over a light scene it is nearly invisible.
- **No skip link.** On `/space` there are six header stops before the first place button. The `header` and `nav` are inside `<main>` (`src/html.ts:71-72`), so there is no banner landmark and the nav is counted as main content.
- **Tab order on `/space` doesn't follow the screen.** Full screen and Build are visually at the top of the map but come after every item inside the map. In 3D the tools come after the canvas. After the map, focus goes back up to the second "Pop out" and the chat.
- **The map is `role="img"` with buttons inside** (`src/map_page.ts:241`). Chrome exposes them, but an image with interactive children is invalid ARIA, and some readers flatten it. Suggestion: `role="application"` or `group` with a label, and the doors and things as a list of buttons.
- **Escape** closes the person card, but focus drops to `<body>` instead of returning to the chip you pressed. Escape also leaves full screen. Build mode has no Escape to leave.
- **Live regions are good in places.** The map status, voice status, build status and room-sound replies are `role="status"`, and the chat log is `role="log"`. But `#space-list` is `aria-live="polite"` over the whole room list (`src/map_page.ts:248`), so every presence change re-reads it.
- **Labels.** The fields checked (`/me`, `/admin/people`, `/admin/places`, `/space/places`, the preview, the person card) all have accessible names. The person card's labels are visually hidden (`.sr`) with a placeholder standing in. In the thing panel, the reaction selects have no label, and "Its look's front, degrees round" isn't tied to its field.
- **Buttons vs links are used correctly** (actions are buttons; pages are links). Place switching and the 2D/3D switch use `aria-pressed`. A radio group or tabs would say "one of four" better.
- **The person card** is `role="dialog"` but not modal, with no focus trap, and is not near its trigger (see above).
- **Headings.** `/me` has h3s under h2 "Voice" that look bigger than it. Each admin page's h1 is "Admin". The `/space` panes use h2 and the room list uses h3. That's sensible.

## 5. The worst flows

### Joining voice

1. Open `/space`. Voice is a large button among the bars; on a phone it is the third bar down.
2. Press Voice. The button turns bold, and Mic appears at once.
3. If the server can't be reached, the only sign is grey text: "Voice could not reach its server: try again in a moment". Voice still looks on.
4. To talk, find Mic, or know (from a tooltip) to hold Z.
5. Choosing a microphone is on another page (`/me`, "Your mic and speakers").

**Where it hurts:** steps 3 and 5. A failure looks like success, and setup is split across two pages. In full-screen 3D you can't reach Voice or Mic at all.

### Muting someone

1. Find their name chip (under the voice bar) or their name in the room list.
2. Press it. The page jumps down to a card under the map list; on a phone it's far below.
3. Choose between a volume slider, "Mute their sound", "Mute", and "Turn their sound off: Here / In all your places / On the whole hub". As admin there are three more buttons in the same style.
4. Read the hint at the bottom to learn which mute does what.
5. Escape or Close. Focus is lost, and you must scroll back up to the world.

**Where it hurts:** step 2 loses your place. Step 3 offers three meanings of "mute" with no grouping by who it affects, and the actions that affect everyone look like the private ones.

### Building

1. Press Build: top-left on the 2D map, or the first 3D tool.
2. The bar shows 15 buttons. Its status repeats in the line above; in 3D there is also a help paragraph.
3. To change the floor, press Floor & walls. The bar itself grows and crushes the other buttons. In a 3D pane, the Sky controls are cut off.
4. Click a thing. A 760px form opens below the map, so the map scrolls away. Every setting is at the same level, and Save sits next to Remove.
5. To leave, find "Stop building" at the end of the bar. The Build button is gone.

**Where it hurts:** steps 3 and 4. You lose sight of what you're editing, and a misclick can remove the thing.

### Choosing a look

1. `/me`, then "Choose your look", which goes to `/me/look`.
2. A large preview with eight animation buttons and four view buttons comes first.
3. Then "You wear this one" (disabled, but it looks like a button you can press).
4. Then a single row of looks running off the right edge.
5. Pick one. The preview changes; you then press the wear button above the list.
6. Your height is on a different page (`/me`, "Your height"), and the size check (beside a door) is on a third (`/looks/preview`).

**Where it hurts:** steps 4 and 6. Choice, height and size check are split across three pages.

## 6. What a design system for this hub should define

Keep the six-slot theme model (`src/page_themes.ts`, called `views.ts` until 2026-12-21). Every new colour must be a slot a theme can set and that is contrast-checked. Build it as one shared stylesheet in `html.ts` (or a `ui.ts`), not more inline blocks.

**Type scale (rem, 16px base):**

| Step | Size | Use |
|---|---|---|
| xs | .75 | fps, credits |
| sm | .875 | hints, bars, chips, table data |
| md | 1 | body, buttons, fields |
| lg | 1.125 | h3, panel titles |
| xl | 1.375 | h2 |
| 2xl | 1.75 | h1 |

Mono for h1-h3 everywhere (set h3!). Map and 3D labels in screen pixels, never under 12px on screen.

**Spacing scale:** 4, 8, 12, 16, 24, 32px (`--s1`…`--s6`). Buttons and fields have no outer margin; containers use `gap`. That retires the `margin-top:1rem` button default.

**Colour roles** (slots; Hub theme values to be contrast-checked):

| Role | Dark | Light | Notes |
|---|---|---|---|
| `--bg` | #0b0f10 | #f6f6f2 | |
| `--surface` (panels, overlay bars) | #141a1c | #ffffff | new; solid, for anything over a view |
| `--fg`, `--dim`, `--line` | as now | as now | |
| `--accent` (hub, primary) | #00ff9f | #00704a-ish | mint is 1.2:1 on a light bg, so light needs a dark mint for text; mint can be a fill with dark text |
| `--on-accent` | #001a10 | #ffffff | text on accent fills |
| `--board` | #00b8ff | #0062a8-ish | boards on map/3D, board links |
| `--board-2`, `--board-3` | #001eff, #bd00ff | same, lighter in dark | board categories, wires |
| `--person` | #d600ff | #9a00b8-ish | people, names, "you" ring |
| `--person-2` | #ff9f00 | #a35f00-ish | speaking, the build mode (replaces the orange) |
| `--ok`, `--caution`, `--danger` | | | from the reds/ambers; `--danger` for destructive buttons and errors |

**Components:**

- **Button**: one height (36px, 44px on touch). Variants: primary (filled accent), secondary (outline), quiet (text), danger (outline or fill in `--danger`), toggle (`aria-pressed`, filled when on), icon (square, with a label). Disabled is 50% opacity with no hover.
- **Field**: label above (or inline in a `.row`), the control at full width, a hint below, an error below in `--danger`. It must cover text, number, select, range (`accent-color: var(--accent)`), checkbox and file. One style for all.
- **Panel**: a `--surface` fill, 1px line, radius 8px, padding s4, optional title row with Close. Variants: inline card, popover (anchored, focus-returning), sheet (bottom on phone), overlay (over a view, solid, never translucent text).
- **List**: plain rows with an optional avatar chip, a trailing action and dividers. People chips reuse the avatar component.
- **Notice**: info, ok, caution, danger. An icon and left rule; `role="status"` (or `alert` for danger). Replaces `.hint` and `.error` used as feedback, the admin `.notice`, and grey live statuses.
- **Bar**: a horizontal row of groups (label plus buttons), wraps by group, sticky or docked. It has an overflow "More" on narrow screens. Used for the place bar, the voice bar, the build bar and the view tools, so 2D and 3D share it.
- **Status chip**: a small dot plus a word (Live, Connecting, Offline, Voice on).
- **Segmented switch**: 2D/3D, places, art form.

**Layout for `/space`**, with the text panel in mind:

- A "stage" grid: the view on top or left, and a text panel (place text, events, chat, input, filter) at the side (wide) or bottom (narrow).
- The voice/people bar and the tools dock to the stage.
- The stage, not the canvas, is what goes full screen, so the text panel and voice come along.

Today's chat pane and the room list already hold the pieces: the description line, "Ways out", who is here and the chat log. They are three separate blocks in two columns; the stage would merge them into one panel.

## 7. Screenshots saved

All are in `C:/Users/charl/AppData/Local/Temp/claude/c8c5de9d0ad49cb3/9c4c24f4-630b-4aa8-a27c-136eae34c86a/scratchpad/ui-audit/` (scratch: copy any worth keeping).

- **Every page** at phone and desktop in dark and light, and tablet in dark: `directory-*`, `space-*`, `space_chat-*`, `me-*`, `listen-*`, `space_places-*`, `space_everyone-*`, `admin-*`, `admin_boards-*`, `admin_people-*`, `admin_log-*`, `admin_places-*`, `admin_versions-*`, `looks_preview-*`, `space_library-*`, `bbs-*`, each as `-{phone,tablet,desktop}-{dark,light}.png`.
- **Signed out**: `signedout-{directory,register,signin,space}-{phone,desktop}-{dark,light}.png`.
- **World views**: `space-desktop-default-cara.png` (3D in pane), `space2d-desktop-dark.png`, `space2d-desktop-light.png`, `space2d-phone-light.png`, `space3d-desktop-dark.png`, `space3d-fullscreen-desktop-dark.png`, `space-me-garden-tablet-light.png`.
- **Build**: `build2d-desktop-dark.png`, `build-floorwalls-desktop-dark.png`, `buildpanel-thing-desktop-dark.png`, `build3d-desktop-dark.png`, `build3d-fullscreen-desktop-dark.png`.
- **Panels**: `personcard-desktop-dark.png`, `personcard-panel-desktop-dark.png`, `voice-desktop-dark.png`, `roomsound-tablet-light.png`.
- **Other pages**: `look-chooser-desktop-dark.png`, `look-chooser-phone-dark.png`, `controls-desktop-dark.png`.
- **Themes**: `space-desktop-bbstheme.png`, `me-desktop-pinktheme.png`.

**Not covered:** the chat never connected on the test hub (its token returned 503), so chat lines, mentions and art in the log were not seen. Voice had no server. The "Typed lines spoken" section of `/me` didn't show (no Kokoro).

## 8. Checked again (2026-12-18)

After steps 1 to 5 (hub_development_plan.md, H44), every page was taken
again on the local test hub: 24 pages (signed in as an admin, as a place's
owner, and signed out; `/space` in 2D and 3D) at phone, tablet and desktop
sizes, in each built-in theme (Hub, Calm, BBS, Pink): 288 screenshots. Each
was checked by script for page errors, sideways scrolling, text under 11.5 px,
the map's words under 10 px on screen, controls without a name, touch
targets under 24 px on a phone, heading order, one h1 and a title.

**Found and fixed:** the map's words about 5 px on a phone (§3 item 5: now
scaled with the map, to about 95% of their size); checkboxes and radios
13 px (now 20 px, inside their labels); the listening page's headings
jumping from h1 to h3 (the person card's name is now a heading); and the
leftovers from steps 2 and 3: the text panel's Events only filter, a
thing's panel brought into sight, the person card's mutes as toggles, one
room-sound control. The 3D backdrop (§3 item 8) already followed the page.

**Left as it is:** the map beside the 3D view is an overview, about a
third of the map's size; its words come out at 9 to 10 px on tablets and
desktops. Labels (L) thins them, and the 2D view shows them full size.

Nothing else was found: no page errors, nothing scrolling sideways, every
control named, headings in order, in every theme and size.

