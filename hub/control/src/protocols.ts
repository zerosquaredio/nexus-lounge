//  The protocols boards, nodes, MUDs and programs speak to the hub, and
//  their versions (build_versioned_interfaces.md): what the hub speaks,
//  the header that says it on every call, and the manifest that publishes
//  it. Step 1: the header is read, answered and remembered; nothing is
//  refused for it yet, and a call without one is version 0 (the paths as
//  they were before versions).

import type { HubConfig } from './config.ts';
import { rulesFor, SharedSlots, type HubLevelRules, type LevelBudgets, type LevelRules } from './levels.ts';
import { esc } from './html.ts';
import { recordNames } from './nsids.ts';
import { sizeText } from './board_files.ts';
import { Slots, SlotNames, type HubLooks } from './looks.ts';

export type ProtocolName = 'leaf' | 'board' | 'node' | 'mud' | 'space' | 'tunnel' | 'program';

export interface Protocol {
    //  the version this hub speaks now, major.minor
    version: string;
    //  the base it builds on, and that base's version (decision 1, §1.1)
    includes?: Partial<Record<ProtocolName, string>>;
    //  what it is, in a line
    about: string;
    //  the group of names its calls and messages take (decision 3)
    lexicons?: string;
}

//  Every protocol at 1.0: what the hub does today, as it is (decision 2)
export const Protocols: Readonly<Record<ProtocolName, Protocol>> = {
    leaf: {
        //  1.1: a manifest's files say their level and how they were made
        //  (build_asset_levels.md step 1); 1.2: a gallery, gallery files and
        //  the paths of the models they name (H47); 1.3: voices a board's
        //  members may speak in (kind voice, with a title; build_voice.md §2e)
        version: '1.3',
        about: 'What every connected program has: a file by its hash, its status, the tunnel\'s rules',
        lexicons: 'nexus.cyberspace.leaf',
    },
    board: {
        //  1.1: what a member gets of others' voices (listChatPeople's
        //  hear, setVoice: build_voice.md step 3); 1.2: setRoomSound, a
        //  room's sound from the door, and a member's sysop (build_voice.md
        //  §2f part 6); 1.3: setVoice's and listChatPeople's speak, typed lines
        //  spoken (§2e); 1.4: moderate, typed moderation commands from the
        //  door (/kick, /ban, ...: hub plan H48)
        version: '1.4',
        includes: { leaf: '1.0' },
        about: 'A BBS: members present, sign-on, chat and its moderation, through its door',
        lexicons: 'nexus.cyberspace.board',
    },
    node: {
        //  1.1: stations among its sites (resource_node.md §1.2); 1.2: screens
        //  whose programs run on it (watchScreens); 1.3: a file for others, by
        //  its rules; 1.4: a copy sent to its inbox (receiveFile); 1.5:
        //  watchScreens' watched, only the screens someone is in a room with
        //  running (build_looks_content.md §13); 1.6: watchFiles, a node
        //  saying its list changed (node_file_watch.ts); 1.7: files its owner
        //  puts on it from the hub's page (listFiles' uploads, receiveFile's
        //  into, kept and why); 1.8: what each file is (about);
        //  1.9: what its owner says of a file or a tag (describeFile, hideTag;
        //  listFiles' hidden, about's own); 1.10: its files moved, renamed
        //  and deleted by its owner (arrangeFiles; listFiles' manages, shared,
        //  empty and bin); 1.11: tags for many files at once (tagFiles;
        //  listFiles' tagsMany), and a model's picture going with it
        //  (arrangeFiles' picture); 1.12: descriptions, of files (about,
        //  describeFile) and of folders (listFiles' folders, describes);
        //  1.13: where a file is from, its licence's page and what was changed
        //  (about, describeFile; listFiles' credits); 1.14: each work a
        //  file is made from (about's sources)
        version: '1.14',
        includes: { leaf: '1.0' },
        about: "A resource node: its owner's files, sites and accounts, listed for the hub",
        lexicons: 'nexus.cyberspace.node',
    },
    mud: {
        version: '1.0',
        includes: { leaf: '1.0' },
        about: "A MUD: telnet, through the hub's gate and bridge",
    },
    space: {
        //  1.1: building (build, commands, the built entity, drafts; edit,
        //  edited, editing: build_building.md §8.7); 1.2: a thing's facts and
        //  lean (facts, tilt: §9.3); 1.3: kits and each level's rules (kit,
        //  kits, rules; make's kit and sized: §9.4); 1.4: carrying (take, drop,
        //  home, items; facts' carry; the built entity's carry, away, heldBy
        //  and home: §10); 1.5: throwing and a thing's physics (throw; facts'
        //  weight, bounce and drag; the built entity's flight: §10.9); 1.6:
        //  resets (reset: §10.4); 1.7: tools (use; make's tool; facts' colour
        //  and changes; the built entity's colour, changes, tool, play and
        //  grabbed: §10.9); 1.8: reactions and shaped flights (touch; facts'
        //  reacts, lift and drift: §10.10); 1.9: renaming and taking away
        //  places (undig; exit's rename; set here's title); 1.10: a thing's
        //  own look (facts' look, variant and shape; the built entity's look
        //  and shape; space.building's library: looks step c); 1.11: a
        //  place's floor and walls from the library (surface; library, the
        //  library in words; the zone's floor and walls; a look's metres);
        //  1.12: builders' own looks (space.building's uploads, a library
        //  variant's mine); 1.13: a look's low version (viewers choosing
        //  by Detail: build_asset_levels.md step 5); 1.14: the hub's own
        //  cut-down copy as a low version, marked hub (step 6); 1.15: a
        //  look's icon, its picture for the 2D map (step 5); 1.16: sitting
        //  (sit and stand; a presence's seat: build_avatars.md step c); 1.17:
        //  links filled (node interfaces: resource_node.md §1.2), a built
        //  thing's node and terminal; 1.18: a room's stations and its radio
        //  (resource_node.md §1.2: tune, a player, a link's of and streaming);
        //  1.19: a built thing's screen; 1.20: a node's screen's program's
        //  values, and a link's compute and rate; 1.21: the tracer, a tool, and
        //  interface, the node interface in words; 1.22: files and copy, a
        //  shared file copied to one's own node; 1.23: a place's own sound
        //  (its owners' voices lowered or off, build_voice.md §2f); 1.24: a
        //  person's look's heightCm, how tall its wearer has it drawn; 1.25: a
        //  place's sky, the colour behind it in 3D (surface sky, with colour);
        //  1.26: said, a line typed in one's place, to speak (build_voice.md §2e);
        //  1.27: a mob's or object's look's heightCm (H46); 1.28: a person's
        //  look's options, what its wearer chose of those its file gives (H43);
        //  1.29: express and expressed, a face or emoji shown (build_avatars.md);
        //  1.30: edit's moderators, a place's moderators named (H48 step 4);
        //  1.31: edit's houserules and agree, a place's house rules (step 7);
        //  1.32: a built thing's wakes (facts wakes: near or room), when a
        //  thing whose model wakes wakes (build_looks_content.md §13); 1.33: a
        //  place's shape (layout's size.shape: octagon, round or round8, else
        //  a rectangle; web/room_shape.js), its gates on any of its walls,
        //  northeast and the rest too, and edit's size with shape; 1.34: a
        //  sphere (sphere, sphere8), a weightless one's heights below its
        //  floor's level; 1.35: a built globe's orbits (when the hub
        //  fetched satellites' orbits, and how many: /space/orbits.json
        //  has them), wired to the hub's node (H50 step 2); 1.36: a globe's
        //  heights (raised, as its builders set) and play's heights (true or
        //  raised, as anyone there switched them by using it); 1.37: a
        //  zone's gates' see (the far place drawn in the opening) and pass
        //  (false: a window, seen through, never gone through); 1.38: a
        //  zone's grid (false: none drawn in 3D, surface grid with colour
        //  on or off); 1.39: a zone's tint (false: its walls' panes not
        //  tinted, surface tint with colour on or off); 1.40: a built
        //  thing's kind partition (a wall within a place) and its openings
        //  (doorways and windows: facts' openings), which stop walking but
        //  where one may walk through; 1.41: gates made and dressed (gate,
        //  gates and their asks), a zone's gates' frame, model, inset and
        //  fill (a colour, a picture or an effect in the opening); 1.42: a
        //  zone's start (where people come in who come by no door or gate,
        //  and the way they face: start, with at and facing, or remove), and
        //  its dynamic (boards with no spot of their own stand there:
        //  dynamic, with on; board, with name and at, or remove, fixes one);
        //  1.43: a zone's scene (its own model from the library in place of
        //  its floor and walls: surface scene, with look and variant);
        //  1.44: a look's mid (the hub's copy for Medium) and bytes (what
        //  fetching it, or one of its copies, takes)
        //  1.45: a view's name for a step it sends (head's and stop's step),
        //  given back on the presence that answers it; a place's walkSpeed
        //  and maxSpeed in its physics, so a view can draw its own steps at
        //  once (H53)
        //  1.46: what can't be walked into: a zone's solids (its buildings),
        //  a built thing's solid (its size box, or parts: facts' solid)
        //  1.47: a game played at a thing (facts' arcade), who plays it now,
        //  and the thing whose screen it's cast to (casts; that thing's
        //  screen: cast); a cable to a thing from whoever uses it (facts'
        //  cable, the using message, a person's using and plug)
        //  1.48: a thing that takes people to another place (facts' takes and
        //  taken; a thing's takes), gone by with go, its id as the exit
        //  1.49: a game stepped away from, played by turns, or the room's
        //  own (a thing's arcade: away, open, turns, shared)
        //  1.50: the arcade in parts (build_arcade_parts.md): a thing that is
        //  a game server (serves), a terminal's server, slot and saves, what
        //  was said there (arcade's lines), and a screen's input
        //  1.51: another like a thing (the clone edit); a terminal's slot and
        //  saves as its builder set them; the games and servers there are, in
        //  build mode (space.building's games and servers)
        //  1.52: a thing's own choices, for its wheel (a reaction's choice;
        //  touch's name)
        //  1.53: several things at once (the group edit: things, act, by, turn)
        //  1.54: a change taken back done again (the redo edit), and what either
        //  would do, in words (undoing, on space.building and space.edited)
        //  1.55: a thing's size back to its own (facts' ownSize)
        //  1.56: someone's avatar standing as a thing (the kind figure, a
        //  thing's figure, facts' pose and copies)
        //  1.57: how such an avatar is drawn changed where it stands (facts'
        //  fit, the fitting edit, a figure's colours and deck)
        //  1.58: such an avatar put on by whose it is (the wear edit), what they
        //  wore left in its place (swap); a person's look's parts' colours (a
        //  look's colours)
        //  1.59: a thing's model changed part by part (facts' parts, the parting
        //  edit, a thing's parts)
        //  1.60: a thing's model's materials changed (facts' materials, and those
        //  of its parts; a thing's materials; parting's materials and ready)
        //  1.61: a thrown thing tumbles and rests on what it meets (its flight's
        //  line pieces and their turn, a built thing's turned)
        //  1.62: what one holds put down at a spot, on what's there (drop's at)
        //  1.63: a thing held out by the hand alone, and let go in the air (out)
        //  1.64: where it's carried, as it goes (hold, holding), and thrown by
        //  letting go of it in a swing (drop's swing)
        //  1.65: turned while it's held (hold's, holding's and drop's facing)
        //  1.66: a thing's model taken away as one file (the export edit, and
        //  taking), and a look brought back as its file is (facts' asFile)
        //  1.67: who is in build mode, holding the dev tool (a person's building)
        //  1.68: a thing under another (under: the edit, and a built thing's own),
        //  moved, turned, grown and taken away with it (remove's keep, facts'
        //  scale); and what was taken away lately, brought back (removed, restore)
        //  1.69: several put together under an empty one (group's join, and a
        //  built thing's empty, sent to those in build mode)
        //  1.70: what's under a thing carried off, thrown or lying goes along (a
        //  built thing's rides), and is picked up with it (pickedWith)
        //  1.71: what's drawn as a model painted in play, a material or all of it
        //  (use's material, how and remove; a built thing's play.paint)
        //  1.72: with a finish (use's finish), on a plain shape too
        //  1.73: with a library picture laid on (use's texture; library's
        //  suits paint, answered with the pictures)
        //  1.74: or a model's own texture (of and m, taken by the eyedropper)
        //  1.75: and a patch of one that doesn't repeat (its patch)
        version: '1.75',
        about: 'The live model: who and what is where, and moving in it',
        lexicons: 'nexus.cyberspace.space',
    },
    tunnel: {
        version: '1.0',
        about: "The tunnel agent's config, as the hub writes it, and the paths a board may serve",
    },
    program: {
        version: '1.0',
        about: "A live object's WebAssembly: the hub's imports and the exports it calls",
    },
};

export const ProtocolNames = Object.keys(Protocols) as ProtocolName[];

//  The header on every call, both ways (decision 4)
export const ProtocolHeader = 'Cyberspace-Protocol';

export interface Spoken {
    major: number;
    minor: number;
}

const VersionRe = /^(\d{1,4})\.(\d{1,4})$/;

export function versionOf(text: string): Spoken | null {
    const m = VersionRe.exec(text);
    return m ? { major: Number(m[1]), minor: Number(m[2]) } : null;
}

export const versionText = (v: Spoken): string => `${v.major}.${v.minor}`;

//  The versions of |name| a header offers ("board=1.0, board=2.1"), highest
//  first; others' protocols and anything that isn't a version left out
export function offered(header: string | string[] | undefined, name: ProtocolName): Spoken[] {
    const text = Array.isArray(header) ? header.join(',') : (header ?? '');
    const found: Spoken[] = [];
    for (const part of text.slice(0, 500).split(',')) {
        const [key, value] = part.trim().split('=');
        const v = key?.trim() === name && value ? versionOf(value.trim()) : null;
        if (v) {
            found.push(v);
        }
    }
    return found.sort((a, b) => b.major - a.major || b.minor - a.minor);
}

//  The majors of |name| this hub serves: the current one and the two
//  before it that exist (decision 6). Only 1 for now
export function servedMajors(name: ProtocolName): number[] {
    const current = versionOf(Protocols[name].version)!.major;
    return [current, current - 1, current - 2].filter(m => m >= 1);
}

//  The version used for a call offering |versions|: the highest major both
//  speak, at the hub's minor; null when it names none (version 0, the
//  paths before versions, went in step 5 of build_versioned_interfaces.md)
//  or only majors the hub doesn't speak
export function negotiate(name: ProtocolName, versions: Spoken[]): Spoken | null {
    if (!versions.length) {
        return null;
    }
    const served = servedMajors(name);
    const current = versionOf(Protocols[name].version)!;
    for (const v of versions) {
        if (served.includes(v.major)) {
            return v.major === current.major ? current : { major: v.major, minor: v.minor };
        }
    }
    return null;
}

//  Where XRPC calls are, and the board's calls by their names
//  (decision 3), with the paths they had before
export const XrpcPath = '/xrpc/';
export const BoardCalls: Readonly<Record<string, { method: 'GET' | 'POST'; path: string }>> = {
    'nexus.cyberspace.board.reportPresence': { method: 'POST', path: '/api/bbs/presence' },
    'nexus.cyberspace.board.signOn': { method: 'POST', path: '/api/bbs/signon' },
    'nexus.cyberspace.board.getChatTicket': { method: 'POST', path: '/api/bbs/chat/token' },
    'nexus.cyberspace.board.listChatPeople': { method: 'GET', path: '/api/bbs/chat/people' },
    'nexus.cyberspace.board.listMutes': { method: 'GET', path: '/api/bbs/mutes' },
    'nexus.cyberspace.board.mute': { method: 'POST', path: '/api/bbs/mute' },
    'nexus.cyberspace.board.report': { method: 'POST', path: '/api/bbs/report' },
    'nexus.cyberspace.board.setVoice': { method: 'POST', path: '/api/bbs/voice' },
    'nexus.cyberspace.board.setRoomSound': { method: 'POST', path: '/api/bbs/roomsound' },
    'nexus.cyberspace.board.moderate': { method: 'POST', path: '/api/bbs/moderate' },
};

//  AT's names for an error, by HTTP status, for calls by their XRPC names
export const XrpcErrors: Readonly<Record<number, string>> = {
    400: 'InvalidRequest',
    401: 'AuthenticationRequired',
    403: 'Forbidden',
    404: 'NotFound',
    405: 'InvalidRequest',
    413: 'PayloadTooLarge',
    429: 'RateLimitExceeded',
    500: 'InternalServerError',
    501: 'MethodNotImplemented',
    503: 'NotAvailable',
};

//  Why a call offering |versions| of |name| is refused (decision 7): it
//  offers only majors this hub doesn't speak. Null when it may go on
export function versionRefusal(config: HubConfig, name: ProtocolName, versions: Spoken[]): Record<string, string> | null {
    if (null !== negotiate(name, versions)) {
        return null;
    }
    const served = servedMajors(name).map(m => `${m}.x`).join(', ');
    return {
        error: 'UnsupportedProtocol',
        message: versions.length
            ? `This hub speaks ${name} ${served}; the call offered ${versions.map(versionText).join(', ')}.`
            : `This hub speaks ${name} ${served}; say which in a ${ProtocolHeader} header, such as ${name}=${Protocols[name].version}.`,
        manifest: `${config.site.publicUrl.replace(/\/$/, '')}/.well-known/cyberspace`,
    };
}

//  The header's value answering a call in |name|, at |v|
export const answer = (name: ProtocolName, v: Spoken): string => `${name}=${versionText(v)}`;

//  The manifest (decision 5): public, at /.well-known/cyberspace
export function manifest(config: HubConfig, looks?: HubLooks | null): Record<string, unknown> {
    const records = recordNames(config.directory.nsidPrefix);
    return {
        hub: config.domain,
        page: `${config.site.publicUrl.replace(/\/$/, '')}/protocol`,
        framework: 'https://github.com/zerosquaredio/cyberspace-framework',
        header: ProtocolHeader,
        protocols: Object.fromEntries(
            ProtocolNames.map(name => {
                const p = Protocols[name];
                return [
                    name,
                    {
                        version: p.version,
                        serves: servedMajors(name).map(String),
                        ...(p.includes ? { includes: p.includes } : {}),
                        ...(p.lexicons ? { lexicons: p.lexicons } : {}),
                        about: p.about,
                        retiring: {},
                    },
                ];
            })
        ),
        //  decision 8: unknown fields are ignored, but for two checks made
        //  for safety
        unknownFields: 'ignored',
        exceptions: [
            "tunnel: a proxy setting the hub hasn't reviewed is refused",
            "program: an import the hub doesn't provide is refused",
        ],
        //  decision 9: a hub's own additions, under its admin's names
        extensions: [],
        //  the record types it reads (the live model's messages aren't records)
        records: [...new Set(Object.entries(records).filter(([k]) => 'space' !== k).map(([, v]) => v))].sort(),
        //  what a board is offered here, to see before registering
        //  (build_board_manifest.md decision 8)
        boards: boardTerms(config),
        //  its default looks (build_board_manifest.md decision 12): every
        //  slot, what the hub fills each with, and the looks it offers
        //  people, so a board can see what it would be overriding
        ...(looks ? { looks: looks.manifest() } : {}),
    };
}

//  What this hub keeps for each board, and whether it runs boards' programs
export function boardTerms(config: HubConfig): { files: HubConfig['assets']['boardFiles']; compute: string; levels: { budgets: LevelBudgets; rules: HubLevelRules } } {
    const compute = config.compute;
    return {
        files: config.assets.boardFiles,
        //  each level's budget and this hub's rules for boards' looks
        //  (build_asset_levels.md decisions 7 and 8), seen before joining
        levels: { budgets: config.assets.levels.budgets, rules: config.assets.levels.rules },
        compute: !compute.enabled
            ? 'none'
            : 'registered' === compute.owners
              ? 'approved programs, for every board'
              : 'approved programs, for boards the admin grants it',
    };
}

//  The board terms as a section of /protocol
function termsSection(config: HubConfig): string {
    const t = boardTerms(config);
    const kinds = Object.entries(t.files.maxBytes)
        .map(([kind, max]) => `${esc(kind)} ${esc(sizeText(max))}`)
        .join(', ');
    const runs =
        'none' === t.compute
            ? "This hub doesn't run boards' programs: a board's live objects work here only on its own compute, and are otherwise still."
            : `This hub runs boards' programs it has approved, ${'approved programs, for every board' === t.compute ? 'for every board' : 'for boards its admin grants it'}; a board's live objects can also run on its own compute.`;
    return `<h2>What a board is offered</h2>
<p>A board serves its own files (models, sounds, pictures, programs) and this hub keeps copies: up to ${esc(sizeText(t.files.totalBytes))} and ${t.files.maxFiles} files a board, a file at most ${kinds}; a model made for <code>3d</code> (or saying no level) at most ${esc(sizeText(Math.min(t.files.maxBytes.model, config.assets.levels.budgets['3d'].fileBytes)))}, one for <code>3d-low</code> ${esc(sizeText(Math.min(t.files.maxBytes.model, config.assets.levels.budgets['3d-low'].fileBytes)))}. A board's files are kept while it's registered, and for ${t.files.keepDays} days after it was last seen.</p>
<p>${runs}</p>
${rulesText(config.assets.levels.rules)}`;
}

//  This hub's rules for boards' looks (decision 7), in words
export function rulesText(rules: HubLevelRules): string {
    const one = (r: LevelRules) => {
        const required = r.required.filter(l => 'text' !== l);
        return `${required.length ? `each look must have its ${required.map(l => `<code>${esc(l)}</code>`).join(', ')} version${'refuse' === r.missing ? ', or it is refused' : ', or the hub fills the gap (a lower level of the same family, or its own look)'}` : 'no level is required beyond a description'}; a look over its level's budget is ${'refuse' === r.overBudget ? 'refused' : 'reported to its board, and still drawn'}`;
    };
    const shared = rules.shared ? rulesFor(rules, SharedSlots[0]) : null;
    return `<p>This hub's rules for boards' looks (build_asset_levels.md decision 7): ${one(rules)}.${
        shared ? ` In the hub's own common places (people's looks, a board's door and stand): ${one(shared)}.` : ''
    } A refused look isn't drawn; the hub's own shows instead, and the board's page says why.</p>`;
}

//  The slots and the hub's looks for them, as a section of /protocol
function looksSection(looks?: HubLooks | null): string {
    const set = looks ? looks.slots() : {};
    const rows = SlotNames.map(
        s => `<tr><td><code>${esc(s)}</code></td><td>${esc(Slots[s].kind)}</td><td>${esc(Slots[s].about)}</td><td>${set[s] ? "the hub's own" : 'built in'}</td></tr>`
    ).join('\n');
    const objects = Object.keys(set).filter(s => s.startsWith('object:'));
    const offered = looks ? looks.offered() : [];
    return `<h2>Looks</h2>
<p>Everything in the world is drawn from a slot. This hub fills each with its own look, or else a shape built into its 3D view; a board's manifest fills any it likes for its own rooms, its door and its members (<code>"for": "slot:door"</code>), and a record's own model goes over all of them.</p>
<table>
<tr><th>Slot</th><th>Kind</th><th>What it is</th><th>Here</th></tr>
${rows}
</table>
<p>Objects of one type can have their own slot, <code>object:&lt;type&gt;</code>${objects.length ? `; this hub fills ${objects.map(o => `<code>${esc(o)}</code>`).join(', ')}` : ''}.${offered.length ? ` It offers people ${offered.length} look(s) to choose from.` : ''}</p>`;
}

//  The manifest as a page for people, at /protocol
export function protocolPage(config: HubConfig, looks?: HubLooks | null): string {
    const m = manifest(config) as { protocols: Record<string, { version: string; serves: string[]; includes?: Record<string, string>; lexicons?: string; about: string }>; records: string[] };
    const rows = Object.entries(m.protocols)
        .map(
            ([name, p]) =>
                `<tr><td><code>${esc(name)}</code></td><td>${esc(p.version)}</td><td>${esc(p.serves.join(', '))}</td><td>${
                    p.includes ? esc(Object.entries(p.includes).map(([k, v]) => `${k} ${v}`).join(', ')) : ''
                }</td><td>${esc(p.about)}${p.lexicons ? ` <span class="dim">(${esc(p.lexicons)}.*)</span>` : ''}</td></tr>`
        )
        .join('\n');
    return `<h1>Protocols</h1>
<p>What this hub expects of the programs that connect to it: boards, resource nodes, MUDs and live objects' programs. Each says the version it speaks in a <code>${ProtocolHeader}</code> header on every call, such as <code>${ProtocolHeader}: board=1.0</code>. A version's second number only adds; a new first number is a change an older program would get wrong.</p>
<table>
<tr><th>Protocol</th><th>Version</th><th>Majors served</th><th>Builds on</th><th>What it is</th></tr>
${rows}
</table>
<p>Fields a program doesn't know are ignored, never an error, but for two checks made for safety: a tunnel setting the hub hasn't reviewed, and a program's import the hub doesn't provide, are refused.</p>
${termsSection(config)}
${looksSection(looks)}
<p>Records this hub reads: ${m.records.map(r => `<code>${esc(r)}</code>`).join(', ')}.</p>
<p>The same, for programs: <a href="/.well-known/cyberspace"><code>/.well-known/cyberspace</code></a>.</p>`;
}
