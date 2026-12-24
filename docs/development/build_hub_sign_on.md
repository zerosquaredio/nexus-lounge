# Build: signed in at the hub, signed in at its boards

Status: planned 2026-12-02. Hub plan H26. **The hub's part built** the
same day (steps 1 to 3, 5's hub half and 6): tickets (`signon.ts`), its
routes, links, the `/me` setting (schema 21, which also keeps whether a
board takes it with its last report, for `hubctl show`), the edge
routing `/_hub/signon` to the hub, the privacy notice, and the "Sign in
with Bluesky" button. 11 new tests. **The fork's part built** the same
day (steps 4 and 5's fork half, fork `91a859b5`): `hub_sign_on.js`, the
WebSocket login trying a ticket first, `atProto.hub.signOn` in presence
reports, the handle-less button on `/_enig/signin`, docs. **Deployed and walked through on test2** the same day: signed in at
the hub as test2's sysop, the Reading Room's Old Terminal opened test2
straight into its logged-in menus; with "Sign me in to boards" off, it
asked for a login as usual. The handle-less button works, but the first
time in a browser Bluesky's sign-in page still asks for the password:
being signed in to the Bluesky app doesn't count, as the app keeps its
own sign-in. The page's hint says so now.

Someone signed in at the hub opens a board's terminal (from the map, a
portal, the chat page or the board's page) and is logged in to the board
straight away: no handle to type, no approval page, not even the first
time. The hub vouches for who they are with a short-lived, single-use
ticket, and the board, if its sysop chose to trust its hub, logs them
in as the user linked to that account.

Alongside it, a smaller change: a **"Sign in with Bluesky" button** that
needs no handle, on the hub's sign-in page and on a board's own web
sign-in page.

## 1. What can't be done, and why this instead

No site can tell that a browser is signed in to Bluesky. There's no
shared cookie, and AT OAuth is built so a site learns who you are only
after you approve it once. So the first sign-in anywhere always needs one
approval. This plan makes that one approval at the hub cover every board
on it.

The hub is the right one to vouch: boards already trust it (they're
registered with it and hold a tunnel token), and the terminal pages at
`<board>.<domain>` are the hub's own. Members only ever give a board the
bare `atproto` scope (identity, nothing else), so a board that takes the
hub's word misses nothing it would have had from its own sign-in.

## 2. Decisions

1. **A ticket, redeemed by the board.** The hub makes a random ticket
   that names one person (DID and handle) and one board, lasting 60
   seconds and usable once. The board sends it back to the hub with its
   tunnel token and gets the identity. A ticket for test2 is no use to
   any other board, and a ticket seen a second time gets nothing. No
   signatures or keys to manage, and no schema change: tickets live in
   the hub's memory, and a restart drops them, which only means a normal
   login.
2. **How the ticket reaches the board: a cookie on the board's address,
   which the hub serves.** The flow:
   1. A link to `https://<domain>/signon/<board>` on the hub's own host,
      where the hub's session cookie is. Signed in: the hub makes a
      ticket. Not signed in, or the board doesn't take sign-on: no
      ticket.
   2. A redirect to `https://<board>.<domain>/_hub/signon?t=<ticket>`,
      which the hub serves (boards can't put pages there). It sets the
      cookie `hub_signon=<ticket>` for that host alone, with `Path=/ws`,
      `Max-Age=60`, `HttpOnly`, `Secure` and `SameSite=Strict`, then
      redirects to the terminal. Since 2026-12-24 it also sets it as
      `__Host-hub_signon` (`Path=/`), which boards now read; the plain
      name goes once every board is updated.
   3. enig-term connects to `wss://<board>.<domain>/ws` as now. The
      cookie goes with it, down the tunnel, to the board.

   The edge sends `/_hub/signon` at a board's address to the hub, as it
   does the board's page and the terminal, so the Caddyfile must be made
   again when this is deployed.

   This needs **no change to enig-term**. The hub's session cookie stays
   on the hub's own host, so boards never see it.
3. **Login forgery is refused.** Someone could make a ticket for their
   own account and send a victim a link that plants it, so the victim's
   terminal logs in as them. To stop that, `/_hub/signon` takes a ticket
   only as posted from the hub's own page (`Origin`, the hub's); brought
   by a link, it shows a "Continue as @handle" button instead, so the
   person sees whose sign-in it is before going on. (Until 2026-12-24 a
   request from the same site was enough, but other boards' pages are of
   the same site.) Likewise `/signon/<board>` goes straight on only from
   the hub's own pages. From anywhere else, a board's front page
   included, it asks first, as the board then learns who they are.
4. **The hub allows it, then the sysop chooses.** Three switches, and
   all three must be on:
   - **`signOn.enabled`** in hub.json (off by default). This is the
     hub's own switch for ticket sign-on. Off, the hub makes no tickets,
     its sign-on routes answer 404, and its links stay as they are now.
   - **`signOn.boards`** in hub.json: the boards whose sysops may use
     it, either `"all"` or a list of board names (`[]` by default, so
     the hub's admin allows boards on purpose).
   - **`atProto.hub.signOn`** on the board (off by default). Turned on,
     the board trusts its hub's word for who someone is.

   The board says it takes sign-on in its presence reports. The hub
   sends people the sign-on way only to boards with all three on, and
   refuses to redeem a ticket for a board it doesn't allow, whatever
   that board says. For other boards the links stay as they are now.
   `hubctl` shows each board's state: allowed or not, and taken or
   not.
5. **The board's rules still apply.** The board logs in whoever is
   linked to that DID. If no user is linked, it's the same as AT login:
   link an account or apply, where the board allows them. Banned,
   locked and pending accounts go where they always go. The board
   checks the connection's Origin (its hub address) as web sign-in
   does, and that it's secure (the edge forwards `https`).
6. **The hub's limits.** It makes tickets only for someone signed in
   and not suspended at the hub, for a board that is registered, online
   and not suspended. Each person can have at most 10 tickets a minute,
   and at most 1,000 can wait at once. Every ticket made and redeemed is
   logged with DID and board, under the hub's 3-month log rule.
7. **People can opt out.** A setting on the hub's `/space` page, "Sign
   me in to boards", is on by default. Turned off, the hub makes no
   tickets for them. The privacy page says that opening a board from
   the hub tells that board who you are, if it takes sign-on.
8. **Handle-less sign-in.** The hub's sign-in page gains a "Sign in
   with Bluesky" button that starts at `https://bsky.social` (the
   setting `site.signInServer`), with the handle field kept for
   anyone on another host. The fork's `/_enig/signin` does the same for
   boards with web addresses of their own. That flow isn't tied to a
   DID in advance, so it takes the DID approved and looks up its
   handle.

## 3. Steps

1. **The hub's tickets** (`signon.ts`): make, redeem and expire them,
   with the limits; the settings `signOn.enabled` and `signOn.boards`
   in `config.ts`; tests.
2. **The hub's routes:**
   - `GET /signon/<board>` on the hub's host, whose page posts the
     ticket on; `POST` from its own "Continue as";
   - `POST /_hub/signon` on a board's address, from the hub's page;
     `GET` shows "Continue as";
   - `POST /api/bbs/signon` for the board, with its tunnel token
     (body `{ticket}`, answering `{did, handle}`, or 404 whatever went
     wrong, so the board learns nothing more).
3. **The hub's links:** the live model's `terminal` for a board that
   takes sign-on, and its portals, become `/signon/<board>`. So does the
   board page's "Connect in your browser", so someone not signed in
   simply goes to the terminal as now. Also the `/space` setting, and
   the privacy page text.
4. **The fork:**
   - `core/atproto/hub_sign_on.js` redeems a ticket;
   - the WebSocket login server tries `hub_signon` before the web
     sign-in cookie, and on success hands the identity to the existing
     web sign-in menu (`firstMenuSignedIn`). Anything that fails falls
     back to the normal login;
   - `atProto.hub.signOn`, and the board's hub address added to the
     allowed origins;
   - presence reports say whether the board takes sign-on;
   - config schema, docs and tests.
5. **Handle-less sign-in:** the hub's button and `site.signInServer`,
   and the fork's button.
6. **Docs:** both settings in `running_a_hub.md`, and the board state
   in `hubctl.md`.
7. **Walked through** on test2, which the hub allows and which takes
   sign-on, and test, which doesn't. Check each of these:
   - test2 with `signOn.enabled` off, and with test2 not in
     `signOn.boards`;
   - a first visit straight from the map;
   - a portal;
   - not signed in at the hub;
   - opted out;
   - a ticket replayed;
   - a planted link refused;
   - a DID with no linked user going to apply.

## Sign-on sessions (2026-12-07)

Found in the members' portraits walkthrough: opened from the hub, a
board's terminal signed the owner in, but its reconnect (and a reload)
asked them to log in again, since the ticket had been used. At the
owner's direction (of three ways: the board's own browser session, the
terminal's reconnect going back through the hub, or a reusable ticket),
the board keeps the browser signed in; built as a session the hub holds,
which keeps the hub the authority:

- **The hand-off sets a second cookie,** `hub_signon_session`, beside
  the ticket, on the board's address alone, on `/ws`, HttpOnly,
  SameSite=Strict (and as `__Host-hub_signon_session`, as the ticket): a
  random token whose hash the hub keeps (schema 32,
  `signon_session`) with the board and the **hub session** it was made
  from. One per hub session and board; a new hand-off replaces it.
- **A connection with no ticket, or one the hub refuses,** sends the
  session instead (`{ bbs, session }` to the same `/api/bbs/signon`), and
  the hub answers whom it is for, as often as asked, while: it is under
  **12 hours** old; its hub session hasn't ended (signing out of the hub,
  or its running out, deletes it, by a foreign key); the hub still lets
  the board take sign-on; and the person still has "sign me in to
  boards" on. A resumed sign-in starts at the usual first menu, never a
  portal's.
- Rejected: the board making its own session from the hub's word (signing
  out of the hub wouldn't end it, and its web sign-in renews the
  member's AT OAuth session, which a hub sign-on never made); a ticket
  good more than once (against decision 1's single use); changing
  enig-term.
- The privacy notice names the cookie (§1).
- **Deployed and walked through** 2026-12-07 (hub `0f984ca`, schema 32;
  test2 on fork `06f61295`): opened from the directory, then a
  reconnect and a reload signed the owner straight in; after signing out
  of the hub, a reconnect got the usual login screen.

## 4. Later

- Going straight into a portal's world (a door or a MUD) with the same
  identity, not just the board's front: the ticket could name where to
  go.
- Taking sign-on as part of the registration handshake, with the
  board's other permissions.
- Hubs vouching for each other's members, if there are ever several.
