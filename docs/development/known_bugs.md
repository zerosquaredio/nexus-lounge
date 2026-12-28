# Known Bugs

Bugs we know about and haven't fixed, with what is known, how to work
around them, and where the fix belongs. When one is fixed, move it to
**Fixed** at the bottom with the commit, and drop it a release later.

## Open

### A hub test file fails now and then with nothing said

*Seen 2026-12-28, cause not known.* In two of five full runs one test file
(`node_files`, then `admin_page`) failed as a whole after about half a second,
with no test named and no error. Each passes on its own, and 36 runs of the two
under load all passed. If it comes back: run the suite with
`--test-reporter=tap`, which gives the file's exit code.

### In Chrome, typing stops working after using enig-term's "Open this link?" dialog

*Found 2026-11-25 (first as "the main menu is slow", then as "no keys after
signing in through another tab"); cause found 2026-11-26.* Where the fix
belongs: **enig-term**, ENiGMA½'s web terminal (by Bryan Ashby, BSD
2-Clause), which the hub serves as a pinned release (hub plan H5). Seen in
release 0.3.x as the hub serves it.

**What happens.** Signing in to a board with Bluesky in the web terminal and
clicking the approval link: enig-term asks "Open this link?", and you click
**Open link**. Back in the terminal, ENTER, arrows and the like still work,
so the screens after login go by, but **letters typed do nothing**, which
shows at the main menu.

**Cause.** enig-term reads typing through a hidden text box. Its link
dialog takes the keyboard focus while it is open; clicking either of its
buttons (Open link or Cancel) closes it and gives the focus back to the text
box. In Chrome the box then has the focus but no working caret: the browser
delivers key presses to it (so ENTER and arrows, which enig-term handles on
key-down, still go through), but inserts no text, so no `input` event comes
and letters are never sent. Closing the same dialog with ESC doesn't do it,
nor does Firefox. enig-term's own `focus()` can't repair it, because the box
already has the focus, so the call changes nothing; that is why clicking the
terminal doesn't help. **Live** and **Full screen** are buttons: clicking one
really moves the focus, and enig-term then gives it back to the box, which
repairs it.

**Reproduced** (2026-11-26) in Chromium (Playwright) with the hub's release,
on a scratch board on the dev VM: a link written to the screen, clicked,
then either dialog button: typing dead, the box's caret at 0, no `input`
events. ESC: typing fine. Background tabs, page freezing and the new tab
turned out to play no part.

**Fix** (verified in the same setup by patching the page): when enig-term
focuses its input, also put the caret back, with its own `resetCaret()`:

```js
focus() {
    this.textarea.focus({ preventScroll: true });
    this.resetCaret();   //  a box focused after a dialog can have a dead caret (Chrome)
}
```

With that, typing works after either dialog button. (Moving the focus away
and back, `blur()` then `focus()`, works too.)

**Workarounds:** sign in with the QR code (no dialog), close the dialog with
ESC after copying the link, or press **Live** or **Full screen** once
afterwards.

**Offered upstream** (2026-11-26):
[NuSkooler/enig-term#6](https://github.com/NuSkooler/enig-term/pull/6),
from `zerosquaredio/enig-term`'s `fix/caret-after-dialog`: the fix, a test
that fails in Chromium without it, and a CHANGELOG entry. Built with the
pinned engine (Rust on the dev VM), and the browser suite passes on
chromium, firefox and chromium-pixel7. When a release has it, the hub pins
that release and this moves to **Fixed**. The issue text as first drafted:

> **Typing stops working in Chrome after clicking a button in the "Open this
> link?" dialog**
>
> In Chrome, after clicking **Open link** or **Cancel** in the link dialog,
> the terminal's hidden textarea keeps the focus but its caret is dead:
> keydown events arrive (so Enter and arrows still work), but no text is
> inserted and no `input` event fires, so typed letters are never sent.
> Closing the dialog with ESC doesn't trigger it; Firefox isn't affected.
> `input.focus()` can't repair it because the textarea is already focused;
> clicking a toolbar button (Live, Full screen) does, since the focus really
> moves and comes back.
>
> Steps: in Chrome, show an OSC 8 link, click it, click Open link (or
> Cancel), type letters: nothing is sent. `textarea.selectionStart` is 0.
>
> Fix that works for us: call `resetCaret()` in the input's `focus()`, after
> `textarea.focus()`.

### A hub test file now and then fails as a whole in the full suite

*Found 2026-12-03; seen three times by 2026-12-04, and twice more on
2026-12-06 (`leaf_kinds.test.ts` once, the other unrecorded), on Windows.* Where the
fix belongs: **the hub's tests** (`hub/control/test/`).

**What happens.** `npm test` reports one file failed as a whole (its tests
not counted), not a test inside it: `signon.test.ts`, `site.test.ts` and
`board_models.test.ts` and `leaf_kinds.test.ts` so far. On 2026-12-06 the
output showed only `✖ test\leaf_kinds.test.ts`, with nothing about why,
between two files' passing tests; three full runs after it passed,
969 of 969. The same file passes run alone, and the
next full run passes, 892 of 892.

**Cause unknown.** The suite runs one file at a time
(`--test-concurrency=1`), so it isn't files clashing with each other. No
error was captured yet: the next time, run
`npm test 2>&1 | grep -B5 -A30 "^✖ test"` to keep it.

**Workaround.** Run the failed file alone, then the suite again.

### Some of the fork's prompt tests fail at random

Found 2026-11-28, in the fork's suite on the VM.
`test/pause_prompt_input_focus.test.js` passes on some runs and fails one to
three of its 13 tests on others (and `test/prompt_placement.test.js` one of
its 2, and `test/ftn_tic_forward.test.js` one, now and then, in the full
suite only), with or without the change being tested
(four runs at `a73acd0c`: 13, 10, 12 and 13 passing). It looks like a timing
dependence in the tests, not the prompts. Until it's fixed, a failure there
isn't a sign a change broke something; run it again on its own.

### A fork test of fetching from the board's own IPv6 address fails

Found 2026-11-29, in the fork's suite on the VM (Node 24.19.0).
`test/http_util_ssrf.test.js`, "the board's own origin (#966) › an
IPv6-literal own origin › fetches it", fails every run, with or without
the change being tested (checked at `6f128b46` and `36eb4a83`): "Host:
::1. is not in the cert's altnames", although the test certificate names
`0:0:0:0:0:0:0:1`. The fetch seems to give the address with a trailing dot,
as for a name, so Node checks it as a name rather than an IP. Upstream's
ActivityPub code, not the AT work; not looked into further. The other 55
tests in the file pass.

## Fixed

### The hub's reading of boards' art pieces lagged the other kinds' checks

*Found and fixed 2026-12-07* (hub `d18a0ff`, `db36cb3` and the follower
commit after them). Art, the first of the readers of boards' records, never
got checks the later three had: a licence's address taken if it only began
with `https://`, names and credits not cleaned of control and direction
characters, no minute's gap between readings and no hourly allowance of
bytes, and a change to any of a board's records (a room, say) read its art,
models and objects again too. The readers now share one copy of each:
`input.ts` (cleaning outside text), `asset_record.ts` (what asset records
share) and `follower.ts` (pacing, failures, the allowance), and a change
goes only to the readers of its kind of record. Left as it was: art and
models each list the board's asset records.

### Suspending a board forgot its rooms' approvals

Found 2026-12-03, in the MUD trial: after test2 was suspended and resumed
in the admin page's walk-through, its rooms all waited for approval again.
While a board isn't allowed rooms, the hub drops them, and it dropped the
admin's approval of each along with them. Now a suspended board's
approvals are kept for when it's resumed (`board_places.ts`, with a test).
Rooms dropped for any other reason (the board removed, or no longer allowed
rooms) still lose theirs. Fixed in `8e43cf5`, deployed 2026-12-03 (hub
`6331709`).

### A program's source is published incomplete when it is more than one file

Found 2026-11-28. A program's asset record carries one source file, but the
weather program is two (`weather.ts` and `json.ts`). test2 publishes
`weather.ts` alone, so its object's page shows only part of the source, and
nobody could rebuild the module from it. The program itself runs as it
should: the module is complete. Fixed by stage 1 of
[build_source_check.md](build_source_check.md) (several source files).

Fixed 2026-11-29: test2, on the image `301330df`, lists both files for
the weather and status programs (and for the counter and the chessboard).
That showed a second fault: the hub took a program's record once and never
read it again, so a program republished with more files (or a new action)
stayed as first taken. The hub now reads a kept program's record again at
its hourly read, and soon after its publisher's records change, and takes
it again when it changed.

### The hub keeps showing what deactivated or deleted accounts published

Found 2026-11-28, in the AT Protocol review
([at_protocol_review.md](at_protocol_review.md) §3.1). AT asks a service
not to show anything of an account that is deactivated, taken down or
deleted, and to remove it when deleted. The hub ignores Jetstream's account
events and never asks an account's status, so a board whose account is
deleted keeps its listing, art and live objects on the hub, from the hub's
own copies, until its registration is removed. Fix: follow account events,
check status in the hourly sweep, hide while inactive, delete on deleted.

Fixed 2026-11-28 in the hub (`account_status.ts`, schema 16), not yet
deployed: account events from the stream and an hourly question to each
account's host; an inactive account counts as refused wherever art,
models, objects and pictures are taken, and its listing leaves the
directory (deleted when the account is).

### Connecting a board account again didn't publish its live objects

*Found and fixed 2026-11-27*, fork `a73acd0c`: connecting the board account
now publishes the board's art and then its live objects, after its listing,
as the startup refresh does. On test2 since 2026-11-29 (image `301330df`).

### The hub's cleaned ANSI doubled full-width rows in a BBS terminal

*Found and fixed 2026-11-27.* The hub wrote a line break after every row of
the ANSI it cleans, so a full 80-column row moved down twice in a BBS
terminal. It now leaves the break out after a row as wide as the art (80
columns or more), as ANSI art does; the clean check counts a wrapped line
as the rows it wraps to; and the chat's drawing wraps at the art's width
(from its SAUCE), so files written either way draw the same. Three tests.

*(none yet)*
