//  The BBS registry (hub plan H3, the admin CLI part): who may run a tunnel
//  for which name. SQLite, shared by the server and the admin CLI, so
//  changes take effect at once without a restart.

import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { KeptStatements } from './kept_statements.ts';
import { HubError } from './errors.ts';
import { savesFromStories } from './game_server.ts';
import { hashToken, newToken, tokenMatches } from './tokens.ts';
import { HubNames, isDid, nameProblem } from './rules.ts';
import { plain } from './input.ts';

export type BbsState = 'active' | 'suspended';

//  What a leaf is (resource_node.md §1.1): a BBS, or a resource node.
//  Headed leaves ("systems") have their own interface and are listed,
//  registered and moderated as boards are; a node is headless, and shown
//  to no one but its owner, in the hub's own views. A BBS is the one
//  headed kind with ENiGMA's parts (its web pages, terminal, sign-on, art,
//  presence and doors); a MUD (build_headed_leaves.md) has none of them,
//  only its MUD route. Worlds come later (headed_leaves.md).
export type LeafKind = 'bbs' | 'node' | 'mud';
export const LeafKinds: readonly LeafKind[] = ['bbs', 'node', 'mud'];
export const HeadedKinds: readonly LeafKind[] = ['bbs', 'mud'];
export const isHeaded = (kind: LeafKind): boolean => HeadedKinds.includes(kind);
export const isBoard = (kind: LeafKind): boolean => 'bbs' === kind;
//  What people read a kind as, where it helps: "test2 (BBS)"
export const KindLabels: Readonly<Record<LeafKind, string>> = { bbs: 'BBS', node: 'node', mud: 'MUD' };
//  SQL for "headed", and for "a board", over the bbs table as |b|
const HeadedSql = `b.kind IN (${HeadedKinds.map(k => `'${k}'`).join(', ')})`;
const BoardSql = "b.kind = 'bbs'";

//  A MUD's entrance: the one place the hub makes for it, with its one
//  portal, the route its tunnel opens (build_headed_leaves.md, decision 3)
export interface MudEntrance {
    name: string;
    portal: string;
    title: string;
    description: string;
}
export const MaxEntranceTitle = 60;
//  a portal's name, as boards' portals are named (signon.ts's PortalRe)
export const PortalNameRe = /^[a-z0-9][a-z0-9 -]{0,23}$/;
export const DefaultMudPortal = 'main';
//  where a MUD listens for players, unless its sysop says otherwise
//  (telnet's usual), kept as its web port
export const MudPort = 4000;
export const MaxEntranceDescription = 300;

export interface Bbs {
    name: string;
    //  a BBS, or a node (schema 24)
    kind: LeafKind;
    sysopDid: string;
    bbsDid: string | null;
    state: BbsState;
    //  why the hub suspended it, for its sysop (schema 11)
    stateReason: string | null;
    createdAt: string;
    webPort: number;
    wsPort: number;
    //  observed through the tunnel's hooks (H6 refines this)
    connected: boolean;
    lastConnectedAt: string | null;
    lastDisconnectedAt: string | null;
}

interface BbsRow {
    name: string;
    kind: LeafKind;
    sysop_did: string;
    bbs_did: string | null;
    state: BbsState;
    state_reason: string | null;
    token_hash: string;
    created_at: string;
    web_port: number;
    ws_port: number;
    last_connected_at: string | null;
    last_disconnected_at: string | null;
    open_proxies: number;
}

const SchemaVersion = 58;

const Schema = `
CREATE TABLE IF NOT EXISTS bbs (
    name                 TEXT PRIMARY KEY,
    sysop_did            TEXT NOT NULL,
    bbs_did              TEXT,
    state                TEXT NOT NULL DEFAULT 'active'
                              CHECK (state IN ('active', 'suspended')),
    state_reason         TEXT,
    token_hash           TEXT NOT NULL,
    created_at           TEXT NOT NULL,
    --  where the BBS's web and WebSocket servers listen on its own machine,
    --  for its agent config (schema 2)
    web_port             INTEGER NOT NULL DEFAULT 8080,
    ws_port              INTEGER NOT NULL DEFAULT 8810,
    last_connected_at    TEXT,
    last_disconnected_at TEXT,
    --  a BBS, a resource node (schema 24; resource_node.md §1.1) or a MUD
    --  (schema 29): checked by the code, so a new kind needs no rebuild
    kind                 TEXT NOT NULL DEFAULT 'bbs'
);
CREATE INDEX IF NOT EXISTS bbs_by_sysop ON bbs (sysop_did);
CREATE UNIQUE INDEX IF NOT EXISTS bbs_by_did ON bbs (bbs_did) WHERE bbs_did IS NOT NULL;

--  proxies the tunnel server has opened for a BBS, from its hooks
CREATE TABLE IF NOT EXISTS tunnel_proxy (
    name       TEXT NOT NULL REFERENCES bbs (name) ON DELETE CASCADE,
    proxy      TEXT NOT NULL,
    run_id     TEXT,
    opened_at  TEXT NOT NULL,
    --  a MUD proxy's portal, which the hub's MUD gate routes by (schema 23)
    route      TEXT,
    PRIMARY KEY (name, proxy)
);

--  resource nodes' files (schema 24; node_files.ts): what each node lists,
--  whom each file is for (DIDs, JSON), and when the list was last read
CREATE TABLE IF NOT EXISTS node_file (
    node       TEXT NOT NULL REFERENCES bbs (name) ON DELETE CASCADE,
    path       TEXT NOT NULL,
    sha256     TEXT NOT NULL,
    size       INTEGER NOT NULL,
    type       TEXT NOT NULL,
    for_dids   TEXT NOT NULL,
    --  what the node says it is (node_about.ts), JSON; a hub from before it
    --  leaves it be, so the schema's number stays
    about      TEXT,
    PRIMARY KEY (node, path)
);
CREATE INDEX IF NOT EXISTS node_file_by_hash ON node_file (sha256);
CREATE TABLE IF NOT EXISTS node_list (
    node       TEXT PRIMARY KEY REFERENCES bbs (name) ON DELETE CASCADE,
    listed_at  TEXT,
    problem    TEXT,
    --  its sites as last read, checked (node_sites.ts; schema 27)
    sites      TEXT,
    --  its owner's accounts as last read, checked (node_accounts.ts;
    --  schema 28)
    accounts   TEXT
);
--  settings the admin changes on the admin page, over hub.json's (schema
--  28): each a key and its value as JSON
CREATE TABLE IF NOT EXISTS hub_setting (
    key        TEXT PRIMARY KEY,
    value      TEXT NOT NULL,
    set_by     TEXT,
    set_at     TEXT NOT NULL
);
--  the hub's copies of nodes' files, by hash (one file on disk for any
--  number of nodes), and those that failed a check
CREATE TABLE IF NOT EXISTS node_cache (
    node       TEXT NOT NULL REFERENCES bbs (name) ON DELETE CASCADE,
    sha256     TEXT NOT NULL,
    size       INTEGER NOT NULL,
    used_at    TEXT NOT NULL,
    PRIMARY KEY (node, sha256)
);
CREATE TABLE IF NOT EXISTS node_refused (
    node       TEXT NOT NULL REFERENCES bbs (name) ON DELETE CASCADE,
    sha256     TEXT NOT NULL,
    problem    TEXT NOT NULL,
    PRIMARY KEY (node, sha256)
);

--  the world store (schema 35; world_store.ts, build_building.md step 1):
--  the hub's own places in order (data as space.places had them), the
--  things placed in the world (instances: key, for those the hub makes
--  itself; created, the version when made), and a snapshot of a place and
--  its instances at each change
CREATE TABLE IF NOT EXISTS world_place (
    id         TEXT PRIMARY KEY,
    position   INTEGER NOT NULL,
    data       TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS world_instance (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    key        TEXT UNIQUE,
    type       TEXT NOT NULL,
    place      TEXT NOT NULL,
    data       TEXT NOT NULL,
    created    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS world_instance_place ON world_instance (place);
CREATE TABLE IF NOT EXISTS world_version (
    seq        INTEGER PRIMARY KEY AUTOINCREMENT,
    place      TEXT NOT NULL,
    version    INTEGER NOT NULL,
    data       TEXT,
    instances  TEXT NOT NULL,
    at         TEXT NOT NULL,
    by         TEXT NOT NULL,
    note       TEXT NOT NULL DEFAULT '',
    UNIQUE (place, version)
);

--  kits (schema 37; building.ts, build_building.md step 5c): types the
--  places' owner offers (the hub's, for its places), each a thing's kind,
--  look and facts saved under a name; draft, a draft's "owner place" while
--  it exists only there. Ids are never reused
CREATE TABLE IF NOT EXISTS world_kit (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    owner      TEXT NOT NULL,
    name       TEXT NOT NULL,
    draft      TEXT,
    data       TEXT NOT NULL,
    made_at    TEXT NOT NULL,
    changed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS world_kit_name ON world_kit (owner, name);

--  built things away from home (schema 38; carrying.ts, build_building.md
--  §10): where one lies now or who holds it, kept across a restart; at
--  and facing as it lies, since when (ms), held by a DID
CREATE TABLE IF NOT EXISTS world_loose (
    id         TEXT PRIMARY KEY,
    place      TEXT NOT NULL,
    at         TEXT NOT NULL,
    facing     REAL NOT NULL DEFAULT 0,
    held       TEXT,
    since      INTEGER NOT NULL,
    play       TEXT
);

--  what builders took away lately (building_removed.ts), to bring back: when
--  (ms), by whom, what the first of them was called, and each as it was
--  kept. An older hub doesn't know it and leaves it be, so the schema's
--  number is the same with it
CREATE TABLE IF NOT EXISTS world_removed (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    place      TEXT NOT NULL,
    at         INTEGER NOT NULL,
    by         TEXT NOT NULL,
    title      TEXT NOT NULL,
    things     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS world_removed_place ON world_removed (place, id);

--  when each place was last reset (schema 40; build_building.md §10.4):
--  ms, so a schedule of hours survives a restart
CREATE TABLE IF NOT EXISTS world_reset (
    place      TEXT PRIMARY KEY,
    at         INTEGER NOT NULL
);

--  builders' drafts (schema 36; building.ts, build_building.md step 3b):
--  one a person and place, its draft of the place and of what stands in
--  it, as JSON, kept across a restart
CREATE TABLE IF NOT EXISTS world_draft (
    owner      TEXT NOT NULL,
    place      TEXT NOT NULL,
    data       TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (owner, place)
);

--  where people stood in the world (schema 25; site.ts): kept at every
--  move, so a restart puts them back; left_at, once they left
CREATE TABLE IF NOT EXISTS world_standing (
    did        TEXT PRIMARY KEY,
    standing   TEXT NOT NULL,
    left_at    INTEGER
);

--  the hub's own web sign-in (schema 2): AT OAuth flows in progress, AT
--  sessions (kept only while signing in), and browser sessions
CREATE TABLE IF NOT EXISTS oauth_state (
    key        TEXT PRIMARY KEY,
    value      TEXT NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS oauth_session (
    did        TEXT PRIMARY KEY,
    value      TEXT NOT NULL
);
--  the directory (schema 3): listings and status from the AT network,
--  sanitized; accounts the hub admin hid; the stream's place
CREATE TABLE IF NOT EXISTS directory_entry (
    did         TEXT PRIMARY KEY,
    listing     TEXT NOT NULL,
    listing_cid TEXT NOT NULL,
    status      TEXT,
    status_cid  TEXT,
    updated_at  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS directory_hidden (
    did       TEXT PRIMARY KEY,
    reason    TEXT NOT NULL DEFAULT '',
    hidden_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS directory_state (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
--  the hub's own AT account (schema 4): which account it is, and its AT
--  session, kept apart from the sessions of people signing in
CREATE TABLE IF NOT EXISTS hub_account (
    id           INTEGER PRIMARY KEY CHECK (id = 1),
    did          TEXT NOT NULL,
    handle       TEXT,
    connected_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS hub_oauth_session (
    did        TEXT PRIMARY KEY,
    value      TEXT NOT NULL
);
--  observed status records the hub has published, one per BBS DID, from
--  the account named (schema 4)
CREATE TABLE IF NOT EXISTS observed_published (
    subject      TEXT PRIMARY KEY,
    account      TEXT NOT NULL,
    connected    INTEGER NOT NULL,
    since        TEXT NOT NULL,
    published_at TEXT NOT NULL
);
--  people signed in to the hub (schema 5): a small profile, created at
--  sign-in while the common space is on (profiles.ts)
CREATE TABLE IF NOT EXISTS profile (
    did          TEXT PRIMARY KEY,
    handle       TEXT,
    created_at   TEXT NOT NULL,
    signed_in_at TEXT NOT NULL,
    presence     INTEGER NOT NULL DEFAULT 0
);
--  what BBSes report about their members (schema 5, presence.ts): each
--  BBS's latest report replaces its rows. member is "did:<did>" or
--  "user:<local name, lower-case>"
CREATE TABLE IF NOT EXISTS bbs_member (
    bbs          TEXT NOT NULL REFERENCES bbs (name) ON DELETE CASCADE,
    member       TEXT NOT NULL,
    did          TEXT,
    name         TEXT NOT NULL,
    member_since TEXT NOT NULL,
    online       INTEGER NOT NULL,
    online_since TEXT,
    sysop        INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (bbs, member)
);
CREATE INDEX IF NOT EXISTS bbs_member_did ON bbs_member (did);
--  what a BBS offers for its members to be drawn with (schema 31,
--  member_assets.ts): a file, while the claim holds. Each report replaces
--  the BBS's claims, as it does its members. member as in bbs_member
CREATE TABLE IF NOT EXISTS member_claim (
    bbs         TEXT NOT NULL REFERENCES bbs (name) ON DELETE CASCADE,
    member      TEXT NOT NULL,
    did         TEXT,
    slot        TEXT NOT NULL,
    available   TEXT NOT NULL,
    sha256      TEXT NOT NULL,
    form        TEXT NOT NULL,
    size        INTEGER NOT NULL,
    media_type  TEXT NOT NULL,
    description TEXT NOT NULL,
    author      TEXT,
    grp         TEXT,
    claimed_at  TEXT NOT NULL,
    PRIMARY KEY (bbs, member, slot)
);
CREATE INDEX IF NOT EXISTS member_claim_did ON member_claim (did);
CREATE TABLE IF NOT EXISTS bbs_report (
    bbs         TEXT PRIMARY KEY REFERENCES bbs (name) ON DELETE CASCADE,
    reported_at INTEGER NOT NULL,
    --  whether it said it takes sign-on from the hub (schema 21, signon.ts)
    sign_on     INTEGER NOT NULL DEFAULT 0
);
--  a person's answer, signed in at the hub, to a BBS saying they are a
--  member there: "confirmed" or "denied"
CREATE TABLE IF NOT EXISTS profile_bbs (
    did        TEXT NOT NULL,
    bbs        TEXT NOT NULL REFERENCES bbs (name) ON DELETE CASCADE,
    answer     TEXT NOT NULL,
    answered_at TEXT NOT NULL,
    PRIMARY KEY (did, bbs)
);
--  moderation of the common space (schema 6, moderation.ts): the hub
--  admin's blocks, each person's own mutes, reports with what was just said
--  in the room, and a record of what was done
CREATE TABLE IF NOT EXISTS space_block (
    id         INTEGER PRIMARY KEY,
    subject    TEXT NOT NULL,
    scope      TEXT NOT NULL CHECK (scope IN ('space', 'room')),
    reason     TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    until      INTEGER,
    lifted_at  TEXT
);
CREATE INDEX IF NOT EXISTS space_block_subject ON space_block (subject);
CREATE TABLE IF NOT EXISTS space_mute (
    did        TEXT NOT NULL,
    person     TEXT NOT NULL,
    label      TEXT NOT NULL,
    created_at TEXT NOT NULL,
    sound      INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (did, person)
);
CREATE TABLE IF NOT EXISTS sound_ban (
    id         INTEGER PRIMARY KEY,
    kind       TEXT NOT NULL DEFAULT 'sound',
    subject    TEXT NOT NULL,
    scope      TEXT NOT NULL CHECK (scope IN ('place', 'owner', 'hub')),
    place      TEXT,
    owner      TEXT,
    by_did     TEXT NOT NULL,
    by_label   TEXT NOT NULL,
    reason     TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    until      TEXT,
    lifted_at  TEXT
);
CREATE INDEX IF NOT EXISTS sound_ban_subject ON sound_ban (subject);
--  gates asked for (schema 54; gates.ts): one side as it will be made,
--  waiting for the far place's owners to say yes
CREATE TABLE IF NOT EXISTS gate_ask (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    by_did     TEXT NOT NULL,
    from_place TEXT NOT NULL,
    to_place   TEXT NOT NULL,
    gate       TEXT NOT NULL,
    asked_at   TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS house_rules_agreed (
    did        TEXT NOT NULL,
    place      TEXT NOT NULL,
    sha256     TEXT NOT NULL,
    agreed_at  TEXT NOT NULL,
    PRIMARY KEY (did, place)
);
CREATE TABLE IF NOT EXISTS place_sound (
    place      TEXT PRIMARY KEY,
    volume     INTEGER NOT NULL,
    off        INTEGER NOT NULL,
    by_did     TEXT NOT NULL,
    by_label   TEXT NOT NULL,
    set_at     TEXT NOT NULL,
    until      TEXT
);
CREATE TABLE IF NOT EXISTS space_volume (
    did        TEXT NOT NULL,
    person     TEXT NOT NULL,
    volume     REAL NOT NULL,
    PRIMARY KEY (did, person)
);
CREATE TABLE IF NOT EXISTS space_report (
    id         INTEGER PRIMARY KEY,
    reporter   TEXT NOT NULL,
    person     TEXT NOT NULL,
    subject    TEXT,
    label      TEXT NOT NULL,
    note       TEXT NOT NULL,
    messages   TEXT NOT NULL,
    created_at TEXT NOT NULL,
    closed_at  TEXT,
    outcome    TEXT,
    place      TEXT,
    board      TEXT
);
CREATE TABLE IF NOT EXISTS moderation_log (
    id      INTEGER PRIMARY KEY,
    at      TEXT NOT NULL,
    action  TEXT NOT NULL,
    subject TEXT NOT NULL,
    detail  TEXT NOT NULL DEFAULT '',
    actor   TEXT NOT NULL DEFAULT ''
);
--  DIDs banned from the hub (schema 7, hub plan H8): their BBSes are
--  suspended, and they can't register one, as sysop or as its own account
CREATE TABLE IF NOT EXISTS hub_ban (
    did       TEXT PRIMARY KEY,
    reason    TEXT NOT NULL DEFAULT '',
    banned_at TEXT NOT NULL
);
--  usage trends (schema 8, usage.ts): one row a day for the hub, and one a
--  day for each BBS by name; counts and totals only, kept for the long view
CREATE TABLE IF NOT EXISTS usage_day (
    day                TEXT PRIMARY KEY,
    bbs_registered     INTEGER NOT NULL DEFAULT 0,
    bbs_active         INTEGER NOT NULL DEFAULT 0,
    bbs_connected_peak INTEGER NOT NULL DEFAULT 0,
    people             INTEGER NOT NULL DEFAULT 0,
    presence_on        INTEGER NOT NULL DEFAULT 0,
    signed_in          INTEGER NOT NULL DEFAULT 0,
    live_peak          INTEGER NOT NULL DEFAULT 0,
    chat_peak          INTEGER NOT NULL DEFAULT 0,
    reports            INTEGER NOT NULL DEFAULT 0,
    blocks             INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS usage_bbs_day (
    day               TEXT NOT NULL,
    bbs               TEXT NOT NULL,
    connected_seconds REAL NOT NULL DEFAULT 0,
    bytes_in          INTEGER NOT NULL DEFAULT 0,
    bytes_out         INTEGER NOT NULL DEFAULT 0,
    conns_peak        INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (day, bbs)
);
--  abuse reports about BBSes or the hub (schema 9, abuse.ts); closing one
--  clears what it said, how to reply and who sent it
CREATE TABLE IF NOT EXISTS abuse_report (
    id         INTEGER PRIMARY KEY,
    bbs        TEXT,
    kind       TEXT NOT NULL,
    details    TEXT,
    contact    TEXT,
    reporter   TEXT,
    created_at TEXT NOT NULL,
    closed_at  TEXT,
    outcome    TEXT
);
--  names of BBSes removed, held for a while so nobody else takes one at
--  once (schema 10)
CREATE TABLE IF NOT EXISTS released_name (
    name       TEXT PRIMARY KEY,
    removed_at TEXT NOT NULL
);
--  applications to register a BBS, while the hub's admin approves them
--  (schema 12, hub plan H9); a rejected one is kept a while, so its sysop
--  can see why
CREATE TABLE IF NOT EXISTS bbs_application (
    name       TEXT PRIMARY KEY,
    sysop_did  TEXT NOT NULL,
    bbs_did    TEXT,
    web_port   INTEGER NOT NULL,
    ws_port    INTEGER NOT NULL,
    note       TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    status     TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'rejected')),
    reason     TEXT,
    decided_at TEXT,
    --  a BBS, a resource node (schema 24) or a MUD (schema 29)
    kind       TEXT NOT NULL DEFAULT 'bbs',
    --  a MUD's portal (schema 29)
    portal     TEXT
);
--  a MUD's entrance (schema 29, build_headed_leaves.md)
CREATE TABLE IF NOT EXISTS mud_entrance (
    name        TEXT PRIMARY KEY REFERENCES bbs (name) ON DELETE CASCADE,
    portal      TEXT NOT NULL,
    title       TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT ''
);
--  files blocked on the hub (schema 13, asset_blocks.ts; assets spec §9):
--  by hash, so a copy with the same bytes is blocked too
CREATE TABLE IF NOT EXISTS asset_block (
    sha256     TEXT PRIMARY KEY,
    reason     TEXT NOT NULL DEFAULT '',
    blocked_at TEXT NOT NULL
);
--  what the hub keeps back from others of a node's files (node_holds.ts): a
--  folder or a file, or all of it (path ''); a hub from before it leaves it
--  be, so the schema's number stays
CREATE TABLE IF NOT EXISTS node_hold (
    node       TEXT NOT NULL REFERENCES bbs (name) ON DELETE CASCADE,
    path       TEXT NOT NULL,
    reason     TEXT NOT NULL DEFAULT '',
    held_at    TEXT NOT NULL,
    PRIMARY KEY (node, path)
);
--  accounts whose art the hub refuses, all of it (schema 14)
CREATE TABLE IF NOT EXISTS asset_publisher_block (
    did        TEXT PRIMARY KEY,
    reason     TEXT NOT NULL DEFAULT '',
    refused_at TEXT NOT NULL
);
--  accounts not active (deactivated, taken down, deleted...): nothing of
--  theirs is shown (account_status.ts; schema 16)
CREATE TABLE IF NOT EXISTS account_status (
    did        TEXT PRIMARY KEY,
    active     INTEGER NOT NULL,
    status     TEXT,
    updated_at TEXT NOT NULL
);
--  what boards may run, set by the admin (compute_grants.ts; schema 17):
--  a board's settings over hub.json's, programs and types approved, and
--  what boards' objects name that waits
CREATE TABLE IF NOT EXISTS compute_board (
    bbs        TEXT PRIMARY KEY,
    objects    INTEGER,
    types      TEXT CHECK (types IN ('none', 'approve', 'free')),
    note       TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS compute_vetted (
    kind      TEXT NOT NULL CHECK (kind IN ('program', 'type')),
    sha256    TEXT NOT NULL,
    note      TEXT NOT NULL DEFAULT '',
    vetted_at TEXT NOT NULL,
    PRIMARY KEY (kind, sha256)
);
CREATE TABLE IF NOT EXISTS compute_waiting (
    kind       TEXT NOT NULL CHECK (kind IN ('program', 'type')),
    sha256     TEXT NOT NULL,
    bbs        TEXT NOT NULL,
    did        TEXT NOT NULL,
    name       TEXT NOT NULL DEFAULT '',
    first_seen TEXT NOT NULL,
    last_seen  TEXT NOT NULL,
    noticed_at TEXT,
    PRIMARY KEY (kind, sha256, bbs)
);
--  groups (schema 19, groups.ts): the admin's own groups of people, and
--  when AT accounts were made, as learnt for accountDays (null: unknown)
CREATE TABLE IF NOT EXISTS hub_group (
    name       TEXT PRIMARY KEY,
    note       TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS hub_group_member (
    name     TEXT NOT NULL REFERENCES hub_group (name) ON DELETE CASCADE,
    did      TEXT NOT NULL,
    added_at TEXT NOT NULL,
    PRIMARY KEY (name, did)
);
CREATE INDEX IF NOT EXISTS hub_group_member_did ON hub_group_member (did);
CREATE TABLE IF NOT EXISTS account_age (
    did        TEXT PRIMARY KEY,
    created_at TEXT,
    checked_at TEXT NOT NULL
);
--  access requests (schema 22, access.ts): a board asks the hub for
--  something hub.json grants boards; an approval is kept as a grant. A
--  board's go with it when it's removed
CREATE TABLE IF NOT EXISTS access_request (
    id         INTEGER PRIMARY KEY,
    kind       TEXT NOT NULL,
    area       TEXT NOT NULL,
    bbs        TEXT NOT NULL REFERENCES bbs (name) ON DELETE CASCADE,
    owner      TEXT NOT NULL,
    what       TEXT NOT NULL,
    note       TEXT NOT NULL DEFAULT '',
    asked_at   TEXT NOT NULL,
    status     TEXT NOT NULL CHECK (status IN ('open', 'approved', 'declined', 'lapsed', 'withdrawn')),
    decided_by TEXT,
    decided_at TEXT,
    reason     TEXT,
    invited_at TEXT,
    noticed_at TEXT,
    --  stage 2 (schema 26): the mob asking, by its record key; area is then
    --  the place it asks into, and bbs the mob's board
    subject    TEXT
);
CREATE INDEX IF NOT EXISTS access_request_bbs ON access_request (bbs);
CREATE INDEX IF NOT EXISTS access_request_owner ON access_request (owner, status);
CREATE TABLE IF NOT EXISTS access_grant (
    id         INTEGER PRIMARY KEY,
    area       TEXT NOT NULL,
    bbs        TEXT NOT NULL REFERENCES bbs (name) ON DELETE CASCADE,
    what       TEXT NOT NULL,
    request_id INTEGER,
    granted_by TEXT NOT NULL,
    granted_at TEXT NOT NULL,
    revoked_by TEXT,
    revoked_at TEXT,
    --  stage 2 (schema 26): the mob let in, by its record key
    subject    TEXT
);
CREATE INDEX IF NOT EXISTS access_grant_bbs ON access_grant (bbs);
--  MUD clients' keys (schema 23, mud_keys.ts): one per person per board's
--  MUD (named by its portal), kept as a hash. A board's go with it
CREATE TABLE IF NOT EXISTS mud_key (
    id         INTEGER PRIMARY KEY,
    hash       TEXT NOT NULL UNIQUE,
    did        TEXT NOT NULL,
    bbs        TEXT NOT NULL REFERENCES bbs (name) ON DELETE CASCADE,
    portal     TEXT NOT NULL,
    made_at    TEXT NOT NULL,
    used_at    TEXT,
    UNIQUE (did, bbs, portal)
);
CREATE TABLE IF NOT EXISTS web_session (
    token_hash TEXT PRIMARY KEY,
    did        TEXT NOT NULL,
    handle     TEXT,
    created_at TEXT NOT NULL,
    expires_at INTEGER NOT NULL
);
--  a board's sign-on session (schema 32, signon.ts): made with a sign-on
--  ticket, it signs that browser in again at the board, until it or the
--  hub session it came from ends
CREATE TABLE IF NOT EXISTS signon_session (
    token_hash  TEXT PRIMARY KEY,
    web_session TEXT NOT NULL REFERENCES web_session (token_hash) ON DELETE CASCADE,
    bbs         TEXT NOT NULL REFERENCES bbs (name) ON DELETE CASCADE,
    expires_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS signon_session_web ON signon_session (web_session);
--  the version of each protocol a system last spoke (schema 33,
--  protocols.ts): "0.0" for a call that named none
CREATE TABLE IF NOT EXISTS protocol_seen (
    name     TEXT NOT NULL REFERENCES bbs (name) ON DELETE CASCADE,
    protocol TEXT NOT NULL,
    version  TEXT NOT NULL,
    seen_at  TEXT NOT NULL,
    PRIMARY KEY (name, protocol)
);
--  themes people made (schema 50, themes.ts, design pass step 5): only
--  values (colours, fonts, how art is drawn) as JSON, never CSS; shared
--  ones others may use, unless the hub's admins have stopped them
CREATE TABLE IF NOT EXISTS theme (
    id         INTEGER PRIMARY KEY,
    owner      TEXT NOT NULL,
    name       TEXT NOT NULL,
    body       TEXT NOT NULL,
    shared     INTEGER NOT NULL DEFAULT 0,
    stopped    INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS theme_owner ON theme (owner);
--  the theme each person chose, kept so it follows them (schema 50): a
--  view's id, the hub's own or "theme:<id>"
CREATE TABLE IF NOT EXISTS theme_choice (
    did  TEXT PRIMARY KEY,
    view TEXT NOT NULL
);
--  the theme a board offers on its pages (schema 50), its owner's choice
CREATE TABLE IF NOT EXISTS theme_board (
    bbs   TEXT PRIMARY KEY REFERENCES bbs (name) ON DELETE CASCADE,
    theme INTEGER NOT NULL
);
--  voice files someone chose to speak in (schema 51, build_voice.md §2e
--  decision 4.4): a Kokoro voice from their node or a board's, served to
--  those who hear them; where it came from, its name, and whether this
--  hub's admin stopped it
-- what games have saved on their server (game_server.ts): under the slot a
-- terminal gave, with what they said as lines of text beside it
CREATE TABLE IF NOT EXISTS game_save (
    server TEXT NOT NULL,
    slot TEXT NOT NULL,
    game TEXT NOT NULL,
    kept TEXT NOT NULL,
    lines TEXT NOT NULL,
    at TEXT NOT NULL,
    PRIMARY KEY (server, slot, game)
);
CREATE TABLE IF NOT EXISTS voice_file (
    sha256     TEXT PRIMARY KEY,
    source     TEXT NOT NULL,
    origin     TEXT NOT NULL,
    title      TEXT NOT NULL,
    credit     TEXT,
    first_did  TEXT NOT NULL,
    created_at TEXT NOT NULL,
    stopped    INTEGER NOT NULL DEFAULT 0
);
`;

const SelectBbs = `
SELECT b.*, (SELECT COUNT(*) FROM tunnel_proxy p WHERE p.name = b.name) AS open_proxies
FROM bbs b`;

function toBbs(row: BbsRow): Bbs {
    return {
        name: row.name,
        kind: row.kind ?? 'bbs',
        sysopDid: row.sysop_did,
        bbsDid: row.bbs_did,
        state: row.state,
        stateReason: row.state_reason ?? null,
        createdAt: row.created_at,
        webPort: row.web_port,
        wsPort: row.ws_port,
        connected: row.open_proxies > 0,
        lastConnectedAt: row.last_connected_at,
        lastDisconnectedAt: row.last_disconnected_at,
    };
}

export interface Ban {
    did: string;
    reason: string;
    bannedAt: string;
}

//  How long a removed BBS's name is held
export const NameHoldDays = 90;
//  How long a rejected application is kept, for its sysop to see why
export const RejectedKeepDays = 30;
export const MaxApplicationNote = 1000;

export interface Application {
    name: string;
    kind: LeafKind;
    sysopDid: string;
    bbsDid: string | null;
    webPort: number;
    wsPort: number;
    note: string;
    createdAt: string;
    status: 'pending' | 'rejected';
    reason: string | null;
    decidedAt: string | null;
    //  a MUD's portal (schema 29)
    portal: string | null;
}

interface ApplicationRow {
    name: string;
    kind: LeafKind;
    sysop_did: string;
    bbs_did: string | null;
    web_port: number;
    ws_port: number;
    note: string;
    created_at: string;
    status: 'pending' | 'rejected';
    reason: string | null;
    decided_at: string | null;
    portal: string | null;
}

const toApplication = (r: ApplicationRow): Application => ({
    name: r.name,
    kind: r.kind ?? 'bbs',
    sysopDid: r.sysop_did,
    bbsDid: r.bbs_did,
    webPort: r.web_port,
    wsPort: r.ws_port,
    note: r.note,
    createdAt: r.created_at,
    status: r.status,
    reason: r.reason,
    decidedAt: r.decided_at,
    portal: r.portal ?? null,
});

export interface RegistryOptions {
    reservedNames: readonly string[];
    maxBbsPerSysop: number;
    //  nodes one person may have (config nodes.maxPerPerson); 1 if unsaid
    maxNodesPerPerson?: number;
    now?: () => Date;
}

//  How a node connected by itself (node_lines.ts) is kept among the tunnel
//  server's proxies, which it knows nothing of. Theirs start with a
//  system's name and a dot, so none is taken for one
export const DirectPrefix = 'direct:';

export class Registry {
    db: KeptStatements;
    options: RegistryOptions;
    now: () => Date;
    //  by "name protocol": the version last written, and when
    private lastSpoken = new Map<string, { version: string; at: number }>();

    constructor(path: string, options: RegistryOptions) {
        if (':memory:' !== path) {
            mkdirSync(dirname(path), { recursive: true });
        }
        this.db = new KeptStatements(path);
        this.options = options;
        this.now = options.now ?? (() => new Date());
        this.db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
        this.migrate();
        //  asked of the tables as they were
        this.db.forgetStatements();
    }

    migrate(): void {
        const row = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
        if (row.user_version > SchemaVersion) {
            throw new HubError(
                'schema',
                `The registry is from a newer hub (schema ${row.user_version}); this one knows ${SchemaVersion}`
            );
        }
        if (1 === row.user_version) {
            this.db.exec(
                'ALTER TABLE bbs ADD COLUMN web_port INTEGER NOT NULL DEFAULT 8080; ' +
                    'ALTER TABLE bbs ADD COLUMN ws_port INTEGER NOT NULL DEFAULT 8810;'
            );
        }
        //  a MUD proxy's portal (schema 23), on a table made before it
        const proxyTable = this.db.prepare('PRAGMA table_info(tunnel_proxy)').all() as { name: string }[];
        if (proxyTable.length && !proxyTable.some(c => 'route' === c.name)) {
            this.db.exec('ALTER TABLE tunnel_proxy ADD COLUMN route TEXT');
        }
        this.db.exec(Schema);
        const listed = this.db.prepare('PRAGMA table_info(node_file)').all() as { name: string }[];
        if (!listed.some(c => 'about' === c.name)) {
            this.db.exec('ALTER TABLE node_file ADD COLUMN about TEXT');
        }
        //  columns added to an existing table (schema 11)
        const columns = this.db.prepare('PRAGMA table_info(bbs)').all() as { name: string }[];
        if (!columns.some(c => 'state_reason' === c.name)) {
            this.db.exec('ALTER TABLE bbs ADD COLUMN state_reason TEXT');
        }
        //  a BBS or a resource node (schema 24)
        if (!columns.some(c => 'kind' === c.name)) {
            this.db.exec("ALTER TABLE bbs ADD COLUMN kind TEXT NOT NULL DEFAULT 'bbs'");
        }
        const applicationColumns = this.db.prepare('PRAGMA table_info(bbs_application)').all() as { name: string }[];
        if (!applicationColumns.some(c => 'kind' === c.name)) {
            this.db.exec("ALTER TABLE bbs_application ADD COLUMN kind TEXT NOT NULL DEFAULT 'bbs'");
        }
        if (!applicationColumns.some(c => 'portal' === c.name)) {
            this.db.exec('ALTER TABLE bbs_application ADD COLUMN portal TEXT');
        }
        //  whether the map shows a person's Bluesky picture (schema 15)
        const profileColumns = this.db.prepare('PRAGMA table_info(profile)').all() as { name: string }[];
        if (!profileColumns.some(c => 'picture' === c.name)) {
            this.db.exec('ALTER TABLE profile ADD COLUMN picture INTEGER NOT NULL DEFAULT 1');
        }
        const reportedColumns = this.db.prepare('PRAGMA table_info(bbs_report)').all() as { name: string }[];
        if (!reportedColumns.some(c => 'sign_on' === c.name)) {
            this.db.exec('ALTER TABLE bbs_report ADD COLUMN sign_on INTEGER NOT NULL DEFAULT 0');
        }
        //  whether opening a board from the hub signs them in (schema 21)
        if (!profileColumns.some(c => 'sign_on' === c.name)) {
            this.db.exec('ALTER TABLE profile ADD COLUMN sign_on INTEGER NOT NULL DEFAULT 1');
        }
        //  their controls, as JSON (schema 30, controls.ts)
        if (!profileColumns.some(c => 'controls' === c.name)) {
            this.db.exec('ALTER TABLE profile ADD COLUMN controls TEXT');
        }
        //  the board whose portrait they chose for the map (schema 31)
        if (!profileColumns.some(c => 'portrait_from' === c.name)) {
            this.db.exec('ALTER TABLE profile ADD COLUMN portrait_from TEXT');
        }
        //  the look they chose to wear in 3D (schema 34, looks.ts)
        if (!profileColumns.some(c => 'look_from' === c.name)) {
            this.db.exec('ALTER TABLE profile ADD COLUMN look_from TEXT');
        }
        //  the deck they chose to carry (schema 41, looks.ts personDeck)
        if (!profileColumns.some(c => 'deck_from' === c.name)) {
            this.db.exec('ALTER TABLE profile ADD COLUMN deck_from TEXT');
        }
        //  where on them a cable goes in (schema 55, profiles.ts Plugs)
        if (!profileColumns.some(c => 'plug' === c.name)) {
            this.db.exec('ALTER TABLE profile ADD COLUMN plug TEXT');
        }
        //  one of a board's sysops, as it reports them (schema 48,
        //  build_voice.md §2f part 6): the say over its rooms
        const memberColumns = this.db.prepare('PRAGMA table_info(bbs_member)').all() as unknown as { name: string }[];
        if (!memberColumns.some(c => 'sysop' === c.name)) {
            this.db.exec('ALTER TABLE bbs_member ADD COLUMN sysop INTEGER NOT NULL DEFAULT 0');
        }
        //  what they chose of their look's options (schema 49, H43 look
        //  options): a JSON list of choices, one for each option
        if (!profileColumns.some(c => 'look_options' === c.name)) {
            this.db.exec('ALTER TABLE profile ADD COLUMN look_options TEXT');
        }
        //  and the colours of its parts (schema 58, build_inspect.md §4):
        //  JSON, {part: #rrggbb}
        if (!profileColumns.some(c => 'look_colours' === c.name)) {
            this.db.exec('ALTER TABLE profile ADD COLUMN look_colours TEXT');
        }
        //  how tall their look is drawn (schema 47, build_looks_content.md)
        if (!profileColumns.some(c => 'look_height' === c.name)) {
            this.db.exec('ALTER TABLE profile ADD COLUMN look_height INTEGER');
        }
        //  their choices about voice, as JSON (schema 42, voice_words.ts)
        if (!profileColumns.some(c => 'voice' === c.name)) {
            this.db.exec('ALTER TABLE profile ADD COLUMN voice TEXT');
        }
        //  a mute of someone's sound alone (schema 43, build_voice.md §2f)
        const muteColumns = this.db.prepare('PRAGMA table_info(space_mute)').all() as { name: string }[];
        if (!muteColumns.some(c => 'sound' === c.name)) {
            this.db.exec('ALTER TABLE space_mute ADD COLUMN sound INTEGER NOT NULL DEFAULT 0');
        }
        //  the art a report is about, by hash (schema 13)
        const reportColumns = this.db.prepare('PRAGMA table_info(abuse_report)').all() as { name: string }[];
        if (!reportColumns.some(c => 'asset' === c.name)) {
            this.db.exec('ALTER TABLE abuse_report ADD COLUMN asset TEXT');
        }
        //  which admin did it (schema 18)
        const logColumns = this.db.prepare('PRAGMA table_info(moderation_log)').all() as { name: string }[];
        if (!logColumns.some(c => 'actor' === c.name)) {
            this.db.exec("ALTER TABLE moderation_log ADD COLUMN actor TEXT NOT NULL DEFAULT ''");
        }
        //  when the admin was told of a waiting item (schema 18)
        const waitingColumns = this.db.prepare('PRAGMA table_info(compute_waiting)').all() as { name: string }[];
        if (!waitingColumns.some(c => 'noticed_at' === c.name)) {
            this.db.exec('ALTER TABLE compute_waiting ADD COLUMN noticed_at TEXT');
        }
        //  where a report was made, and whose room that was (schema 20)
        const reportPlace = this.db.prepare('PRAGMA table_info(space_report)').all() as { name: string }[];
        if (!reportPlace.some(c => 'place' === c.name)) {
            this.db.exec('ALTER TABLE space_report ADD COLUMN place TEXT; ALTER TABLE space_report ADD COLUMN board TEXT;');
        }
        //  a node's sites as last read (schema 27)
        const nodeListCols = this.db.prepare('PRAGMA table_info(node_list)').all() as { name: string }[];
        if (!nodeListCols.some(c => 'sites' === c.name)) {
            this.db.exec('ALTER TABLE node_list ADD COLUMN sites TEXT');
        }
        //  and its owner's accounts (schema 28)
        if (!nodeListCols.some(c => 'accounts' === c.name)) {
            this.db.exec('ALTER TABLE node_list ADD COLUMN accounts TEXT');
        }
        //  a mob's requests and grants, by its record key (schema 26)
        for (const table of ['access_request', 'access_grant']) {
            const cols = this.db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
            if (!cols.some(c => 'subject' === c.name)) {
                this.db.exec(`ALTER TABLE ${table} ADD COLUMN subject TEXT`);
            }
        }
        //  a built thing's play layer (schema 39, build_building.md §10.9):
        //  its flight, and what play imposed on it
        const looseCols = this.db.prepare('PRAGMA table_info(world_loose)').all() as { name: string }[];
        if (!looseCols.some(c => 'play' === c.name)) {
            this.db.exec('ALTER TABLE world_loose ADD COLUMN play TEXT');
        }
        //  keeping people out of places, beside sound bans (schema 52, H48
        //  step 5)
        const banCols = this.db.prepare('PRAGMA table_info(sound_ban)').all() as { name: string }[];
        if (!banCols.some(c => 'kind' === c.name)) {
            this.db.exec("ALTER TABLE sound_ban ADD COLUMN kind TEXT NOT NULL DEFAULT 'sound'");
        }
        //  games' saves, by server and slot (schema 57)
        if (this.db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'arcade_story'").get()) {
            savesFromStories(this.db);
            this.db.exec('DROP TABLE arcade_story');
        }
        this.dropKindChecks();
        this.db.exec(`PRAGMA user_version = ${SchemaVersion}`);
    }

    //  Schema 29: the kind's CHECK (schema 24) left bbs and bbs_application
    //  taking 'bbs' and 'node' alone, and SQLite can't change a CHECK in
    //  place. Each table is made again without it, the way SQLite's docs
    //  describe: foreign keys off for the swap (tunnel_proxy, node_file,
    //  node_list and mud_entrance cascade from bbs, and a plain DROP would
    //  empty them), the rows copied, then the keys checked before commit.
    private dropKindChecks(): void {
        const sqlOf = (table: string) =>
            (this.db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) as
                { sql: string } | undefined)?.sql ?? '';
        const stale = ['bbs', 'bbs_application'].filter(t => /CHECK \(kind IN/.test(sqlOf(t)));
        if (!stale.length) {
            return;
        }
        this.db.exec('PRAGMA foreign_keys = OFF');
        try {
            this.db.exec('BEGIN');
            try {
                for (const table of stale) {
                    const fresh = sqlOf(table)
                        .replace(/\s*CHECK \(kind IN \([^)]*\)\)/, '')
                        .replace(/^CREATE TABLE "?\w+"?/, `CREATE TABLE ${table}_new`);
                    if (/CHECK \(kind IN/.test(fresh) || !fresh.startsWith(`CREATE TABLE ${table}_new`)) {
                        throw new HubError('schema', `Couldn't remake ${table} without its kind check`);
                    }
                    const columns = (this.db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[])
                        .map(c => c.name)
                        .join(', ');
                    this.db.exec(fresh);
                    this.db.exec(`INSERT INTO ${table}_new (${columns}) SELECT ${columns} FROM ${table}`);
                    this.db.exec(`DROP TABLE ${table}`);
                    this.db.exec(`ALTER TABLE ${table}_new RENAME TO ${table}`);
                }
                //  the indexes went with the old table
                this.db.exec(
                    'CREATE INDEX IF NOT EXISTS bbs_by_sysop ON bbs (sysop_did); ' +
                        'CREATE UNIQUE INDEX IF NOT EXISTS bbs_by_did ON bbs (bbs_did) WHERE bbs_did IS NOT NULL;'
                );
                const broken = this.db.prepare('PRAGMA foreign_key_check').all();
                if (broken.length) {
                    throw new HubError('schema', `Remaking the leaf tables broke ${broken.length} reference(s)`);
                }
                this.db.exec('COMMIT');
            } catch (e) {
                this.db.exec('ROLLBACK');
                throw e;
            }
        } finally {
            this.db.exec('PRAGMA foreign_keys = ON');
        }
    }

    //  A setting the admin changed, as JSON, or null for hub.json's
    setting(key: string): string | null {
        const row = this.db.prepare('SELECT value FROM hub_setting WHERE key = ?').get(key) as { value: string } | undefined;
        return row?.value ?? null;
    }

    setSetting(key: string, value: string, by: string): void {
        this.db
            .prepare(
                'INSERT INTO hub_setting (key, value, set_by, set_at) VALUES (?, ?, ?, ?) ' +
                    'ON CONFLICT (key) DO UPDATE SET value = excluded.value, set_by = excluded.set_by, set_at = excluded.set_at'
            )
            .run(key, value, by, new Date().toISOString());
    }

    //  what's to be written before the database closes
    closing: (() => void)[] = [];

    close(): void {
        this.closing.forEach(fn => fn());
        this.db.close();
    }

    stamp(): string {
        return this.now().toISOString();
    }

    //  get, getByDid, listForSysop, list and mustGet know BBSes only, as
    //  everything made for boards wants (their pages, terminal, sign-on,
    //  art, presence): a node or a MUD is nowhere a board is unless asked
    //  for (system, systems, getLeaf, leaves). So a place that forgets the
    //  other kinds keeps them out, rather than showing one as a board.
    get(name: string): Bbs | null {
        const row = this.db.prepare(`${SelectBbs} WHERE b.name = ? AND ${BoardSql}`).get(name) as BbsRow | undefined;
        return row ? toBbs(row) : null;
    }

    //  A system: a headed leaf of any kind, a BBS or a MUD
    system(name: string): Bbs | null {
        const row = this.db.prepare(`${SelectBbs} WHERE b.name = ? AND ${HeadedSql}`).get(name) as BbsRow | undefined;
        return row ? toBbs(row) : null;
    }

    //  Every system, or |did|'s, where systems are listed: the directory,
    //  the map, the admin's pages, usage
    systems(did?: string): Bbs[] {
        return (
            this.db
                .prepare(`${SelectBbs} WHERE ${HeadedSql} AND (? IS NULL OR b.sysop_did = ?) ORDER BY b.name`)
                .all(did ?? null, did ?? null) as unknown as BbsRow[]
        ).map(toBbs);
    }

    //  A leaf of any kind
    getLeaf(name: string): Bbs | null {
        const row = this.db.prepare(`${SelectBbs} WHERE b.name = ?`).get(name) as BbsRow | undefined;
        return row ? toBbs(row) : null;
    }

    getByDid(did: string): Bbs | null {
        const row = this.db.prepare(`${SelectBbs} WHERE b.bbs_did = ? AND ${BoardSql}`).get(did) as BbsRow | undefined;
        return row ? toBbs(row) : null;
    }

    listForSysop(did: string): Bbs[] {
        return (
            this.db
                .prepare(`${SelectBbs} WHERE b.sysop_did = ? AND ${BoardSql} ORDER BY b.name`)
                .all(did) as unknown as BbsRow[]
        ).map(toBbs);
    }

    list(): Bbs[] {
        return (this.db.prepare(`${SelectBbs} WHERE ${BoardSql} ORDER BY b.name`).all() as unknown as BbsRow[]).map(toBbs);
    }

    //  Leaves of every kind, or of |kind|
    leaves(kind?: LeafKind): Bbs[] {
        return (
            this.db
                .prepare(`${SelectBbs} WHERE ? IS NULL OR b.kind = ? ORDER BY b.name`)
                .all(kind ?? null, kind ?? null) as unknown as BbsRow[]
        ).map(toBbs);
    }

    mustGet(name: string): Bbs {
        const bbs = this.get(name);
        if (!bbs) {
            throw new HubError('not-found', `No BBS is registered as "${name}"`);
        }
        return bbs;
    }

    mustGetLeaf(name: string): Bbs {
        const leaf = this.getLeaf(name);
        if (!leaf) {
            throw new HubError('not-found', `Nothing is registered as "${name}"`);
        }
        return leaf;
    }

    //  Register a BBS. Returns its token, which is not stored and can't be
    //  shown again (rotate it to get a new one).
    add(
        name: string,
        sysopDid: string,
        bbsDid: string | null = null,
        ports: { web?: number; ws?: number } = {},
        kind: LeafKind = 'bbs',
        portal: string | null = null
    ): { bbs: Bbs; token: string } {
        this.checkNew(name, sysopDid, bbsDid, ports, null, kind, portal);
        const token = newToken();
        //  a MUD keeps the port its MUD listens on, for its agent config, as
        //  its web port: it has no web server of its own
        const web = ports.web ?? ('mud' === kind ? MudPort : 8080);
        this.db.exec('BEGIN');
        try {
            this.db
                .prepare(
                    'INSERT INTO bbs (name, sysop_did, bbs_did, token_hash, created_at, web_port, ws_port, kind) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
                )
                .run(name, sysopDid, bbsDid, hashToken(token), this.stamp(), web, ports.ws ?? 8810, kind);
            if ('mud' === kind) {
                this.db
                    .prepare('INSERT INTO mud_entrance (name, portal, title) VALUES (?, ?, ?)')
                    .run(name, portal ?? DefaultMudPortal, name);
            }
            this.db.exec('COMMIT');
        } catch (e) {
            this.db.exec('ROLLBACK');
            throw e;
        }
        return { bbs: this.mustGetLeaf(name), token };
    }

    //  A MUD's entrance, or null for any other leaf
    entrance(name: string): MudEntrance | null {
        const row = this.db
            .prepare("SELECT e.name, e.portal, e.title, e.description FROM mud_entrance e JOIN bbs b ON b.name = e.name WHERE e.name = ? AND b.kind = 'mud'")
            .get(name) as MudEntrance | undefined;
        return row ? { ...row } : null;
    }

    //  Its sysop sets the entrance's title and description; the portal is
    //  fixed, being the route its agent opens
    setEntrance(name: string, title: string, description: string): MudEntrance {
        if (!this.entrance(name)) {
            throw new HubError('not-found', `No MUD is registered as "${name}"`);
        }
        const clean = (v: string, most: number, what: string) => {
            const t = plain(v, { spaces: true });
            if (t.length > most) {
                throw new HubError('bad-entrance', `${what} can be up to ${most} characters`);
            }
            return t;
        };
        const t = clean(title, MaxEntranceTitle, 'A title');
        if (!t) {
            throw new HubError('bad-entrance', 'The entrance needs a title');
        }
        this.db
            .prepare('UPDATE mud_entrance SET title = ?, description = ? WHERE name = ?')
            .run(t, clean(description, MaxEntranceDescription, 'A description'), name);
        return this.entrance(name) as MudEntrance;
    }

    //  Everything a new BBS (or an application for one) must pass. `approving`
    //  names the application being approved, which doesn't count against
    //  itself.
    checkNew(
        name: string,
        sysopDid: string,
        bbsDid: string | null,
        ports: { web?: number; ws?: number },
        approving: string | null = null,
        kind: LeafKind = 'bbs',
        portal: string | null = null
    ): void {
        if (!LeafKinds.includes(kind)) {
            throw new HubError('bad-kind', `"${String(kind)}" isn't a kind of leaf this hub knows`);
        }
        if ('mud' === kind) {
            if (null !== portal && !PortalNameRe.test(portal)) {
                throw new HubError('bad-portal', 'A portal is 1 to 24 lowercase letters, digits, spaces or dashes');
            }
        } else if (null !== portal) {
            throw new HubError('bad-portal', 'Only a MUD names its portal when it registers');
        }
        for (const p of [ports.web, ports.ws]) {
            if (undefined !== p && (!Number.isInteger(p) || p < 1 || p > 65535)) {
                throw new HubError('bad-port', 'Ports are whole numbers from 1 to 65535');
            }
        }
        const problem = nameProblem(name, [...this.options.reservedNames, ...HubNames]);
        if (problem) {
            throw new HubError('bad-name', problem);
        }
        if (!isDid(sysopDid)) {
            throw new HubError('bad-did', `"${sysopDid}" is not a did:plc or did:web`);
        }
        if (null !== bbsDid && !isDid(bbsDid)) {
            throw new HubError('bad-did', `"${bbsDid}" is not a did:plc or did:web`);
        }
        for (const did of [sysopDid, bbsDid]) {
            if (did && this.ban(did)) {
                throw new HubError('banned', `${did} is banned from this hub`);
            }
        }
        if (this.getLeaf(name)) {
            throw new HubError('taken', `"${name}" is already registered`);
        }
        const held = this.heldUntil(name);
        if (held) {
            throw new HubError(
                'taken',
                `"${name}" belonged to a BBS removed lately; it's free again on ${held.slice(0, 10)}`
            );
        }
        const pending = this.application(name);
        if (pending && 'pending' === pending.status && name !== approving) {
            throw new HubError('taken', `Someone has already applied for "${name}"`);
        }
        if (bbsDid && this.db.prepare('SELECT 1 FROM bbs WHERE bbs_did = ?').get(bbsDid)) {
            throw new HubError('taken', `${bbsDid} is already registered for another system`);
        }
        //  boards and nodes are counted apart (build_resource_nodes.md)
        if (!isHeaded(kind)) {
            const most = this.options.maxNodesPerPerson ?? 1;
            const { count: nodes } = this.db
                .prepare(
                    `SELECT (SELECT COUNT(*) FROM bbs WHERE sysop_did = ? AND kind = ?) +
                            (SELECT COUNT(*) FROM bbs_application WHERE sysop_did = ? AND kind = ? AND status = 'pending' AND name <> ?)
                     AS count`
                )
                .get(sysopDid, kind, sysopDid, kind, approving ?? '') as { count: number };
            if (nodes >= most) {
                throw new HubError(
                    'limit',
                    most ? `${sysopDid} already has a node, or has asked for one; this hub allows ${most}` : 'This hub takes no nodes'
                );
            }
            return;
        }
        const { count } = this.db
            .prepare(
                `SELECT (SELECT COUNT(*) FROM bbs b WHERE sysop_did = ? AND ${HeadedSql}) +
                        (SELECT COUNT(*) FROM bbs_application b WHERE sysop_did = ? AND ${HeadedSql} AND status = 'pending' AND name <> ?)
                 AS count`
            )
            .get(sysopDid, sysopDid, approving ?? '') as { count: number };
        if (count >= this.options.maxBbsPerSysop) {
            throw new HubError(
                'limit',
                `${sysopDid} already has ${count} system(s) or applications; this hub allows ${this.options.maxBbsPerSysop}`
            );
        }
    }

    // ── Applications (H9): when the hub's admin approves new BBSes ──

    //  Apply to register a BBS; the admin approves or rejects it
    apply(
        name: string,
        sysopDid: string,
        bbsDid: string | null = null,
        ports: { web?: number; ws?: number } = {},
        note = '',
        kind: LeafKind = 'bbs',
        portal: string | null = null
    ): Application {
        const earlier = this.application(name);
        //  a sysop may apply again after a rejection
        if (earlier && 'rejected' === earlier.status && earlier.sysopDid === sysopDid) {
            this.db.prepare('DELETE FROM bbs_application WHERE name = ?').run(name);
        }
        this.checkNew(name, sysopDid, bbsDid, ports, null, kind, portal);
        if (this.application(name)) {
            throw new HubError('taken', `Someone has already applied for "${name}"`);
        }
        const text = note.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim();
        if (text.length > MaxApplicationNote) {
            throw new HubError('bad-note', `A note can be up to ${MaxApplicationNote} characters`);
        }
        this.db
            .prepare(
                'INSERT INTO bbs_application (name, sysop_did, bbs_did, web_port, ws_port, note, created_at, kind, portal) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
            )
            .run(
                name,
                sysopDid,
                bbsDid,
                ports.web ?? ('mud' === kind ? MudPort : 8080),
                ports.ws ?? 8810,
                text,
                this.stamp(),
                kind,
                'mud' === kind ? portal ?? DefaultMudPortal : null
            );
        return this.application(name) as Application;
    }

    application(name: string): Application | null {
        this.forgetOldRejections();
        const row = this.db.prepare('SELECT * FROM bbs_application WHERE name = ?').get(name) as
            ApplicationRow | undefined;
        return row ? toApplication(row) : null;
    }

    //  The pending ones, oldest first, or all of them: for boards, or of
    //  |kind|
    applications(all = false, kind: LeafKind = 'bbs'): Application[] {
        this.forgetOldRejections();
        return (
            this.db
                .prepare(
                    `SELECT * FROM bbs_application WHERE kind = ?${all ? '' : " AND status = 'pending'"} ORDER BY created_at, name`
                )
                .all(kind) as unknown as ApplicationRow[]
        ).map(toApplication);
    }

    applicationsFor(sysopDid: string, kind: LeafKind = 'bbs'): Application[] {
        this.forgetOldRejections();
        return (
            this.db
                .prepare('SELECT * FROM bbs_application WHERE sysop_did = ? AND kind = ? ORDER BY created_at, name')
                .all(sysopDid, kind) as unknown as ApplicationRow[]
        ).map(toApplication);
    }

    //  Approve: the BBS is registered, with a token nobody has yet; its sysop
    //  makes one on the hub's site
    approve(name: string): Bbs {
        const app = this.application(name);
        if (!app || 'pending' !== app.status) {
            throw new HubError('not-found', `No application is waiting for "${name}"`);
        }
        this.checkNew(name, app.sysopDid, app.bbsDid, { web: app.webPort, ws: app.wsPort }, name, app.kind, app.portal);
        this.db.prepare('DELETE FROM bbs_application WHERE name = ?').run(name);
        return this.add(name, app.sysopDid, app.bbsDid, { web: app.webPort, ws: app.wsPort }, app.kind, app.portal).bbs;
    }

    reject(name: string, reason = ''): Application {
        const app = this.application(name);
        if (!app || 'pending' !== app.status) {
            throw new HubError('not-found', `No application is waiting for "${name}"`);
        }
        const why = plain(reason).slice(0, 300);
        this.db
            .prepare(
                "UPDATE bbs_application SET status = 'rejected', reason = ?, decided_at = ? WHERE name = ?"
            )
            .run(why || null, this.stamp(), name);
        return this.application(name) as Application;
    }

    //  A sysop takes back their own application
    withdraw(name: string, sysopDid: string): boolean {
        return (
            this.db
                .prepare('DELETE FROM bbs_application WHERE name = ? AND sysop_did = ?')
                .run(name, sysopDid).changes > 0
        );
    }

    forgetOldRejections(): void {
        const before = new Date(this.now().getTime() - RejectedKeepDays * 24 * 60 * 60 * 1000).toISOString();
        this.db
            .prepare("DELETE FROM bbs_application WHERE status = 'rejected' AND decided_at < ?")
            .run(before);
    }

    //  The leaf a token belongs to, of any kind, if it is registered and
    //  active: for its tunnel. What only a board may do asks
    //  authenticateBoard.
    authenticate(name: unknown, token: unknown): Bbs | null {
        if ('string' !== typeof name) {
            return null;
        }
        const row = this.db.prepare('SELECT token_hash, state FROM bbs WHERE name = ?').get(name) as
            { token_hash: string; state: BbsState } | undefined;
        if (!row || 'active' !== row.state || !tokenMatches(token, row.token_hash)) {
            return null;
        }
        return this.getLeaf(name);
    }

    //  The BBS a token belongs to, if it is registered and active; never a
    //  node or a MUD, which have no board's APIs
    authenticateBoard(name: unknown, token: unknown): Bbs | null {
        const leaf = this.authenticate(name, token);
        return leaf && isBoard(leaf.kind) ? leaf : null;
    }

    //  A system spoke |protocol| at |version| (protocols.ts): kept, written
    //  when the version changes or ten minutes after the last writing, so
    //  a board's report each minute doesn't write each minute
    spoke(name: string, protocol: string, version: string): void {
        const key = `${name} ${protocol}`;
        const now = this.now();
        const last = this.lastSpoken.get(key);
        if (last && last.version === version && now.getTime() - last.at < 10 * 60 * 1000) {
            return;
        }
        this.lastSpoken.set(key, { version, at: now.getTime() });
        try {
            this.db
                .prepare(
                    'INSERT INTO protocol_seen (name, protocol, version, seen_at) VALUES (?, ?, ?, ?) ' +
                        'ON CONFLICT (name, protocol) DO UPDATE SET version = excluded.version, seen_at = excluded.seen_at'
                )
                .run(name, protocol, version, now.toISOString());
        } catch {
            //  a system removed meanwhile: nothing to keep
        }
    }

    //  What each system last spoke, by name and protocol
    protocolsSpoken(): { name: string; protocol: string; version: string; seenAt: string }[] {
        return (
            this.db.prepare('SELECT name, protocol, version, seen_at FROM protocol_seen ORDER BY name, protocol').all() as {
                name: string;
                protocol: string;
                version: string;
                seen_at: string;
            }[]
        ).map(r => ({ name: r.name, protocol: r.protocol, version: r.version, seenAt: r.seen_at }));
    }

    rotateToken(name: string): string {
        this.mustGetLeaf(name);
        const token = newToken();
        this.db.prepare('UPDATE bbs SET token_hash = ? WHERE name = ?').run(hashToken(token), name);
        return token;
    }

    //  Suspend a BBS (with why, for its sysop) or make it active again
    setState(name: string, state: BbsState, reason = ''): Bbs {
        const bbs = this.mustGetLeaf(name);
        const banned = 'active' === state ? this.banOf(bbs) : null;
        if (banned) {
            throw new HubError('banned', `${banned.did} is banned from this hub; unban it first`);
        }
        const why =
            'suspended' === state
                ? plain(reason).slice(0, 300)
                : '';
        this.db
            .prepare('UPDATE bbs SET state = ?, state_reason = ? WHERE name = ?')
            .run(state, why || null, name);
        return this.mustGetLeaf(name);
    }

    setBbsDid(name: string, did: string | null): Bbs {
        this.mustGet(name);
        if (null !== did) {
            if (!isDid(did)) {
                throw new HubError('bad-did', `"${did}" is not a did:plc or did:web`);
            }
            if (this.ban(did)) {
                throw new HubError('banned', `${did} is banned from this hub`);
            }
            const other = this.getByDid(did);
            if (other && other.name !== name) {
                throw new HubError('taken', `${did} is already registered for "${other.name}"`);
            }
        }
        this.db.prepare('UPDATE bbs SET bbs_did = ? WHERE name = ?').run(did, name);
        return this.mustGet(name);
    }

    //  Ban a DID from the hub for good: every BBS it runs, or that is its own
    //  account, is removed (their tunnels drop, and their names are held as
    //  for any removed BBS), and it can't register another. Returns the
    //  BBSes removed now.
    banDid(did: string, reason = ''): { ban: Ban; removed: string[] } {
        if (!isDid(did)) {
            throw new HubError('bad-did', `"${did}" is not a did:plc or did:web`);
        }
        this.db
            .prepare(
                'INSERT INTO hub_ban (did, reason, banned_at) VALUES (?, ?, ?) ' +
                    'ON CONFLICT (did) DO UPDATE SET reason = excluded.reason'
            )
            .run(did, reason.slice(0, 300), this.stamp());
        const removed = this.leavesOf(did).map(b => b.name);
        for (const name of removed) {
            this.remove(name);
        }
        return { ban: this.ban(did) as Ban, removed };
    }

    //  Lift a ban: the DID may register BBSes again (its old ones are gone)
    unbanDid(did: string): Ban {
        const ban = this.ban(did);
        if (!ban) {
            throw new HubError('not-found', `${did} is not banned`);
        }
        this.db.prepare('DELETE FROM hub_ban WHERE did = ?').run(did);
        return ban;
    }

    ban(did: string): Ban | null {
        const row = this.db.prepare('SELECT * FROM hub_ban WHERE did = ?').get(did) as
            { did: string; reason: string; banned_at: string } | undefined;
        return row ? { did: row.did, reason: row.reason, bannedAt: row.banned_at } : null;
    }

    bans(): Ban[] {
        return (
            this.db.prepare('SELECT * FROM hub_ban ORDER BY banned_at, rowid').all() as unknown as {
                did: string;
                reason: string;
                banned_at: string;
            }[]
        ).map(r => ({ did: r.did, reason: r.reason, bannedAt: r.banned_at }));
    }

    //  The ban, if any, on a BBS's sysop or its own account
    banOf(bbs: Bbs): Ban | null {
        return this.ban(bbs.sysopDid) ?? (bbs.bbsDid ? this.ban(bbs.bbsDid) : null);
    }

    //  BBSes a DID runs, or that are its own account
    bbsesOf(did: string): Bbs[] {
        return this.leavesOf(did).filter(b => isBoard(b.kind));
    }

    //  Leaves of every kind a DID runs, or that are its own account
    leavesOf(did: string): Bbs[] {
        return (
            this.db
                .prepare(`${SelectBbs} WHERE b.sysop_did = ? OR b.bbs_did = ? ORDER BY b.name`)
                .all(did, did) as unknown as BbsRow[]
        ).map(toBbs);
    }

    //  Remove a BBS: everything of it goes at once, and its name is held
    //  for NameHoldDays so nobody else takes it straight away
    remove(name: string): void {
        this.mustGetLeaf(name);
        this.db.prepare('DELETE FROM bbs WHERE name = ?').run(name);
        this.db
            .prepare('INSERT OR REPLACE INTO released_name (name, removed_at) VALUES (?, ?)')
            .run(name, this.stamp());
    }

    //  When a removed BBS's name is free again, if it's still held
    heldUntil(name: string): string | null {
        const row = this.db.prepare('SELECT removed_at FROM released_name WHERE name = ?').get(name) as
            { removed_at: string } | undefined;
        if (!row) {
            return null;
        }
        const until = new Date(Date.parse(row.removed_at) + NameHoldDays * 24 * 60 * 60 * 1000);
        if (until <= this.now()) {
            this.db.prepare('DELETE FROM released_name WHERE name = ?').run(name);
            return null;
        }
        return until.toISOString();
    }

    //  Free a held name early (the admin's choice)
    release(name: string): boolean {
        return this.db.prepare('DELETE FROM released_name WHERE name = ?').run(name).changes > 0;
    }

    //  Tunnel bookkeeping, from the tunnel server's hooks. A BBS is
    //  connected while it has any proxy open.
    proxyOpened(name: string, proxy: string, runId: string | null, route: string | null = null): void {
        const before = this.openProxies(name);
        this.db
            .prepare(
                'INSERT OR REPLACE INTO tunnel_proxy (name, proxy, run_id, opened_at, route) VALUES (?, ?, ?, ?, ?)'
            )
            .run(name, proxy, runId, this.stamp(), route);
        if (0 === before) {
            this.db.prepare('UPDATE bbs SET last_connected_at = ? WHERE name = ?').run(this.stamp(), name);
        }
    }

    proxyClosed(name: string, proxy: string): void {
        const { changes } = this.db
            .prepare('DELETE FROM tunnel_proxy WHERE name = ? AND proxy = ?')
            .run(name, proxy);
        if (changes > 0 && 0 === this.openProxies(name)) {
            this.db.prepare('UPDATE bbs SET last_disconnected_at = ? WHERE name = ?').run(this.stamp(), name);
        }
    }

    //  The tunnel server's own view, from its admin API: forget proxies it
    //  no longer has (its hooks can't report a close when it restarts or
    //  crashes). Only proxies opened before |openedBefore| are forgotten:
    //  a proxy is approved before the tunnel server lists it, so one opened
    //  as the list was being read may not be in it yet.
    reconcileProxies(online: ReadonlySet<string>, openedBefore: string): string[] {
        const rows = this.db
            .prepare(`SELECT name, proxy FROM tunnel_proxy WHERE opened_at < ? AND proxy NOT LIKE '${DirectPrefix}%'`)
            .all(openedBefore) as { name: string; proxy: string }[];
        const closed: string[] = [];
        for (const row of rows) {
            if (!online.has(row.proxy)) {
                this.proxyClosed(row.name, row.proxy);
                closed.push(`${row.name}/${row.proxy}`);
            }
        }
        return closed;
    }

    //  The tunnel server isn't running: no BBS is connected through it
    closeAllProxies(): string[] {
        return this.closeProxiesLike('NOT LIKE');
    }

    //  The hub's program started: no node is connected by itself yet
    closeDirectProxies(): string[] {
        return this.closeProxiesLike('LIKE');
    }

    private closeProxiesLike(like: 'LIKE' | 'NOT LIKE'): string[] {
        const rows = this.db.prepare(`SELECT name, proxy FROM tunnel_proxy WHERE proxy ${like} '${DirectPrefix}%'`).all() as {
            name: string;
            proxy: string;
        }[];
        for (const row of rows) {
            this.proxyClosed(row.name, row.proxy);
        }
        return rows.map(row => `${row.name}/${row.proxy}`);
    }

    //  The portals whose MUD |name|'s tunnel serves now (its MUD proxies)
    mudRoutes(name: string): string[] {
        const rows = this.db
            .prepare('SELECT route FROM tunnel_proxy WHERE name = ? AND route IS NOT NULL ORDER BY route')
            .all(name) as { route: string }[];
        return rows.map(r => r.route);
    }

    openProxies(name: string): number {
        const { count } = this.db
            .prepare('SELECT COUNT(*) AS count FROM tunnel_proxy WHERE name = ?')
            .get(name) as { count: number };
        return count;
    }
}
