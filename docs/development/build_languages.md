# Build: the hub's words in other languages

Status: drafted 2026-12-09 at the owner's request, from the Resonite
review ([resonite_review.md](resonite_review.md) §14). Decisions 1 to 6
accepted by the owner the same day, 7 the owner's. **Step 1 built** the same day (§3). Hub plan H39.

The hub's own words (its pages, the chat page, the map and 3D views'
buttons and messages, the text views' replies) are written into the code,
in English. Moving them out costs more with every page added, so this
does it now, in the way Resonite's Locale repository does it, and
answers settings_ui.md §11's open question about word order.

This is the hub's interface only. What people write and say is
translated on request ([build_voice.md](build_voice.md) decision 9).

## 1. Decisions for the owner

| # | Question | Recommended |
|---|---|---|
| 1 | **The format** (accepted) | **ICU MessageFormat** (Unicode's standard), one JSON file per language: its code, its translators by name, and each string by key. English is the source. Plurals from the runtime's own rules (`Intl.PluralRules`); a small maintained library (MIT) for the rest, vendored, never from a CDN |
| 2 | **What's covered first** (accepted) | The web pages and the chat page, the map and 3D views, and the hub's replies to commands in the text views. Later: the node's own messages, `hubctl` (admins' tool; English may do), and the fork's door, which has its own theme files |
| 3 | **Falling back** (accepted) | A missing string falls back to English, so a half-done language still works; a test checks every file is valid and every placeholder matches English's |
| 4 | **Choosing** (accepted) | From the browser's language by default; changeable on `/me` (kept with the person's settings); `?lang=` for one page, which is also how a translator tests a file in context |
| 5 | **Translators** (accepted) | Through pull requests, credited in their file; a generated completeness figure and missing-key list per language; Resonite's rules as a start: no purely machine-made translations (machine drafts corrected by a person are fine), no strings for unfinished features, keys reported not changed |
| 6 | **The text levels** (accepted) | The door and MUD view draw in a terminal, and ANSI art is CP437, which has no letters for most languages. Translated text there goes only to UTF-8 terminals; CP437 terminals stay in English, and the hub says so on `/me` |
| 7 | **Units** (the owner's, 2026-12-09, from [resonite_review.md](resonite_review.md) §15) | Quantities are stored in one unit (metres, degrees, seconds, °C) and **shown in the person's**: metric or imperial, from their language and region by default, changeable on `/me`. One formatting helper (`Intl.NumberFormat`'s units) used wherever a quantity is shown, as a MessageFormat placeholder; a test fails on bare numbers in the interface's strings. Value types keep their fixed units and views convert them for each reader |

## 2. Steps

1. **The machinery:** the string files, the loader, the fallback, the
   test, choosing a language; English moved out of one page as the
   pattern.
2. **Every page and view moved,** a few at a time, nothing changing for
   English readers.
3. **The text views' replies,** with the UTF-8 rule (decision 6).
4. **The first other language,** from a volunteer, as the walk-through
   of the process.
5. Later: the node, the door's theme, `hubctl` if wanted.

## 3. As built

**Step 1** (2026-12-09): `hub/control/src/strings.ts` and
`hub/control/locales/en.json`.

- **The formatter is our own small subset of ICU MessageFormat**, not a
  library (a change from decision 1, for the owner's note): plain
  arguments, `number`, `plural` (with `=N` and `#`), `select`, ICU's
  quoting, and a `quantity` type of ours for units (decision 7). It's
  about 150 lines with no dependency, so the same code can later run in
  the pages' scripts; the files stay standard ICU, so translators' tools
  read them, and a library can replace it if we ever need more of ICU.
  Plural rules and number formats are the runtime's (`Intl`).
- **Files:** `locales/<code>.json` with `localeCode`, `authors` and
  `messages`, as Resonite's are. English is required and must be valid,
  or the hub won't start; in another language, a string that doesn't
  parse, isn't English's, or takes arguments English's doesn't is left
  out (English shown instead) and logged at start (`languages: ...`).
- **Choosing:** `?lang=` for one page, else the browser's
  `Accept-Language` (by quality, whole code then base: `pt` finds
  `pt-br`), else English. **Units** follow the browser's own first
  language with its region, not the file chosen, so someone in Britain
  reading the hub's English sees metres. Saving a choice on `/me` waits
  for a second language to choose.
- **Converted as the pattern:** every page's header (the hub's pages,
  its label), the shared frame's Sign out button (marked
  `<!--hub:t:key-->English<!--/hub:t-->` in `html.ts`, filled in per
  reader), `<html lang>`, and the generic "Not found / Nothing here."
  pages.
- **Tests:** `strings.test.ts` (8: the formatter, plurals in English and
  Polish, choices, word order, units, broken messages, falling back,
  choosing, and that the hub's files are valid and every key the code
  uses is English's); a site test with a French file showing the header,
  the frame and a page not found in French, and English where French has
  nothing yet. 1080 tests pass.
