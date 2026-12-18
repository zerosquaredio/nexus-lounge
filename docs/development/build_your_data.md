# Build: download what this hub holds about you

Status: drafted 2026-12-09 at the owner's request, from the Resonite
review ([resonite_review.md](resonite_review.md) §16). Decisions
accepted by the owner the same day. **Built 2026-12-18** (§3). Hub plan H40.

Resonite gives people a tool to download everything in their account,
because they have a right to a copy of their data. Much of a person's
data here is already theirs by design: their records live in their own
AT account, their files on their board or node. What the **hub itself**
holds about them is small, so a copy of it is cheap to give.

## 1. Decisions for the owner

| # | Question | Recommended |
|---|---|---|
| 1 | **What's in it** (accepted) | Everything the hub keeps about the person, by their DID: their settings and choices on `/me` (look, portrait source, language, units, voice), their memberships of the hub's groups, their node's registration (never its token), access requests they made, reports they made (not reports about them, which protect the reporter), their recent chat and spoken lines while the hub still holds them, the sign-in and connection log lines that name them (kept three months, as the privacy notice says), and a list of what the hub caches from their own AT account and node, with where the originals live |
| 2 | **What's not** (accepted) | Anyone else's data; secrets (tokens, passwords, keys); moderators' notes and reports about them, where giving them out would expose the reporter (the privacy notice says how to ask about those) |
| 3 | **The form** (accepted) | A ZIP of JSON files, one per kind, with a short README saying what each is; readable by people and programs, as Resonite's tool aims |
| 4 | **How** (accepted) | A **"Download what this hub holds about you"** button on `/me`, signed in; made on request, served once, not kept. Rate-limited (once an hour) |
| 5 | **Deleting** (accepted) | Beside it, how to have the hub forget them: what it can delete at once (settings, choices, memberships, their node's registration) and what it keeps for its stated time (logs), as the privacy notice says. The button for deletion is a second step, after the download |

## 2. Steps

1. **The export:** gathering each kind by DID, the ZIP, the README; a test
   that it holds every table naming a person and no secret.
2. **The button** on `/me`, and a line in the privacy notice's sample.
3. **Forgetting:** deleting what can be deleted at once, with the person
   confirming.

## 3. As built (2026-12-18)

- **The download** (`your_data.ts`, `zip.ts`): `GET /me/data`, a button on
  `/me`, once an hour; a ZIP of `README.txt` and eight JSON files
  (profile, sessions, groups, boards, space, building, moderation,
  cached), made on request and not kept. Each table that names someone is
  decided on in `PersonTables` (exported or not, deleted on forgetting or
  kept, and why); a test fails for a new table naming someone that isn't.
- **Bans stay** (the owner's, 2026-12-18): bans, silences, keep-outs and
  spectator holds on someone are in their download, as they were told them
  (the hub's own as "the hub's moderators"), and are never deleted when
  they remove their profile; nor are reports they made, the moderation log,
  or their edits in places' history.
- **Forgetting** (`/me/forget`, as before, its text saying what goes and what
  stays): now also their AT sign-in session, the hub's groups they're in,
  their drafts and kits.
- **Not as decided:** the log lines that name them (decision 1) aren't in
  the ZIP: the hub process can't read the system's logs; the README and the
  privacy notice say to ask the admin for them.
