//  The admin page (build_admin_page.md): what waits for the hub's admins,
//  each with what they need to decide and its buttons (stage 1); the
//  boards, and blocks on people and art (stage 2); the moderation log and
//  the usage totals (stage 3); boards' requests and their grants
//  (build_access_requests.md). Only drawing here;
//  site.ts checks who may see it and does what the buttons say, with the
//  same code as hubctl.

import type { Ban } from './registry.ts';
import { CeilingLimits, DefaultLimits, sizeName, type NodeLimitForm, type NodeLimits } from './node_limits.ts';
import type { AbuseReport } from './abuse.ts';
import { AbuseKinds } from './abuse.ts';
import type { AssetBlock, RefusedPublisher } from './asset_blocks.ts';
import type { NodeHold } from './node_holds.ts';
import type { BoardRoom, RoomStatus } from './board_places.ts';
import type { Waiting } from './compute_grants.ts';
import { esc } from './html.ts';
import { describeSubject, type Block, type LogEntry, type Report } from './moderation.ts';
import { sizeText, type UsageBbsDay, type UsageDay } from './usage.ts';
import type { Application, Bbs } from './registry.ts';
import { askName, type AccessGrant, type AccessRequest } from './access.ts';

export const AdminPath = '/admin';
export const AdminActPath = '/admin/act';
export const AdminAgainPath = '/admin/again';
export const AdminBoardsPath = '/admin/boards';
export const AdminPeoplePath = '/admin/people';
export const AdminLogPath = '/admin/log';
export const AdminVersionsPath = '/admin/versions';
export const AdminPlacesPath = '/admin/places';
export const AdminThemesPath = '/admin/themes';
//  the log's entries a page at a time
export const AdminLogPage = 50;

//  The admin pages, by path
export const AdminViews: Record<string, AdminView> = {
    [AdminPath]: 'waiting',
    [AdminBoardsPath]: 'boards',
    [AdminPeoplePath]: 'people',
    [AdminLogPath]: 'log',
    [AdminVersionsPath]: 'versions',
    [AdminPlacesPath]: 'places',
    [AdminThemesPath]: 'themes',
};
export type AdminView = 'waiting' | 'boards' | 'people' | 'log' | 'versions' | 'places' | 'themes';

export interface WaitingRoom {
    placeId: string;
    room: BoardRoom;
    status: RoomStatus;
    //  for a change to a room let open before: what changed (its fields),
    //  while everyone sees its last version let open
    changes?: string[] | null;
}

//  A board's request, with what the admins need to decide it
export interface AdminRequest {
    request: AccessRequest;
    bbs: Bbs | null;
    //  its listing in the directory, if linked
    listing: { name: string; rating: string } | null;
    //  a mob asking into one of the hub's places (stage 2): its title, and
    //  the place's
    mob?: { title: string; place: string } | null;
}

export interface AdminItems {
    applications: Application[];
    requests: AdminRequest[];
    rooms: WaitingRoom[];
    waiting: Waiting[];
    abuse: AbuseReport[];
    //  files reports are about that nodes share, and from where
    onNodes?: Record<string, string[]>;
    space: Report[];
    //  builders' uploads waiting for a curator (looks, decision 5)
    looks?: number;
}

//  A board as the boards page shows it: its state, and what this hub lets
//  it do (read-only: hub.json and hubctl set these)
export interface AdminBoard {
    bbs: Bbs;
    //  its rooms in the common space: added freely, each approved, or none
    rooms: 'free' | 'approve' | null;
    objects: boolean;
    types: string;
    signOn: 'off' | 'not allowed' | 'allowed' | 'on';
    //  its account's art refused, and its listing hidden
    artRefused: boolean;
    hidden: boolean;
    //  its art taken (assets.boardArt, or granted)
    art: boolean;
    //  what it was granted on request, and its requests declined lately
    //  (which an admin may invite it to ask again)
    grants: AccessGrant[];
    declined: AccessRequest[];
}

export interface AdminPeople {
    blocks: Block[];
    hidden: { did: string; reason: string; hiddenAt: string }[];
    art: AssetBlock[];
    refused: RefusedPublisher[];
    //  DIDs banned from the hub, each with the systems it still has (none,
    //  unless one was added after)
    bans: Ban[];
    //  the hub's moderators (build_voice.md §2f part 5), and whether the
    //  viewer names them (the root admin alone)
    moderators: { did: string; handle: string | null; addedAt: string }[];
    mayName: boolean;
}

//  What a button asks for: its kind of item, which one, and what to do
export type AdminWhat =
    | 'application'
    | 'room'
    | 'program'
    | 'type'
    | 'abuse'
    | 'space'
    | 'board'
    | 'block'
    | 'listing'
    | 'art'
    | 'publisher'
    | 'request'
    | 'grant'
    | 'declined'
    | 'nodes'
    | 'node'
    | 'place'
    | 'ban'
    | 'moderator'
    | 'theme';
export type AdminAct =
    | 'approve'
    | 'reject'
    | 'refuse'
    | 'close'
    | 'suspend'
    | 'resume'
    | 'block'
    | 'lift'
    | 'hold'
    | 'release'
    | 'hide'
    | 'unhide'
    | 'unblock'
    | 'accept'
    | 'decline'
    | 'invite'
    | 'revoke'
    | 'set'
    | 'ban'
    | 'unban'
    | 'reset'
    | 'add'
    | 'remove';

//  Which page an act is on, to go back to
export function viewOf(what: AdminWhat): AdminView {
    return 'theme' === what
        ? 'themes'
        : 'place' === what
        ? 'places'
        : ['board', 'grant', 'declined', 'nodes', 'node'].includes(what)
        ? 'boards'
        : ['block', 'listing', 'art', 'publisher', 'ban', 'moderator'].includes(what) ? 'people' : 'waiting';
}
export function pathOf(view: AdminView): string {
    return 'boards' === view
        ? AdminBoardsPath
        : 'people' === view
          ? AdminPeoplePath
          : 'log' === view
            ? AdminLogPath
            : 'versions' === view
              ? AdminVersionsPath
              : 'places' === view
                ? AdminPlacesPath
                : 'themes' === view
                  ? AdminThemesPath
                  : AdminPath;
}

//  Acts that take a second step, saying what will happen: those that
//  can't simply be taken back, and a block for good
export function needsConfirm(what: AdminWhat, act: AdminAct, form: URLSearchParams): boolean {
    return (
        ('application' === what && 'reject' === act) ||
        ('room' === what && 'refuse' === act) ||
        ('board' === what && 'suspend' === act) ||
        ('grant' === what && 'revoke' === act) ||
        ('ban' === what && 'ban' === act) ||
        ('block' === what && 'block' === act && 'forever' === form.get('for'))
    );
}

//  The fields a confirmed act carries through its second step
export const CarriedFields = ['reason', 'for', 'scope'] as const;

//  How long a block from the page lasts
export const BlockLengths = ['1h', '1d', '7d', '30d', 'forever'] as const;

const when = (iso: string) => esc(iso.slice(0, 16).replace('T', ' '));

//  Acts that take something away from someone, shown as such (H44)
const DangerActs: readonly AdminAct[] = ['reject', 'refuse', 'suspend', 'block', 'hold', 'ban', 'hide', 'revoke', 'remove'];

//  A form with one button, posting to the admin page
function button(
    what: AdminWhat,
    id: string,
    act: AdminAct,
    label: string,
    field?: { name: string; label: string; placeholder?: string }
): string {
    const extra = field
        ? `<label>${esc(field.label)} <input type="text" name="${field.name}" maxlength="300"${
              field.placeholder ? ` placeholder="${esc(field.placeholder)}"` : ''
          }></label> `
        : '';
    return `<form class="inline" method="post" action="${AdminActPath}">
<input type="hidden" name="what" value="${what}"><input type="hidden" name="id" value="${esc(id)}">
<input type="hidden" name="act" value="${act}">${extra}<button${DangerActs.includes(act) ? ' class="danger"' : ''}>${esc(label)}</button></form>`;
}

//  A form whose item is typed in: what to add, with its reason
function addForm(what: AdminWhat, act: AdminAct, label: string, idLabel: string, placeholder: string, more = ''): string {
    return `<form method="post" action="${AdminActPath}" class="add">
<input type="hidden" name="what" value="${what}"><input type="hidden" name="act" value="${act}">
<label>${esc(idLabel)} <input type="text" name="id" maxlength="200" required placeholder="${esc(placeholder)}"></label>
${more}<label>Reason <input type="text" name="reason" maxlength="300"></label>
<button${DangerActs.includes(act) ? ' class="danger"' : ''}>${esc(label)}</button></form>`;
}

function section(title: string, items: string[], none: string): string {
    return `<h2>${esc(title)} (${items.length})</h2>
${items.length ? items.join('\n') : `<p class="dim">${esc(none)}</p>`}`;
}

export function adminBody(
    items: AdminItems,
    nameOf: (did: string) => string,
    notice?: { ok: boolean; text: string }
): string {
    const applications = items.applications.map(
        a => `<div class="item"><p><strong>${esc(a.name)}</strong>${'node' === a.kind ? ', a resource node' : 'mud' === a.kind ? `, a MUD (its portal: ${esc(a.portal ?? '')})` : ''}, applied ${when(a.createdAt)} UTC</p>
<p>${'node' === a.kind ? 'Owner' : 'Sysop'}: ${esc(nameOf(a.sysopDid))}${a.sysopDid.startsWith('did:web:') ? ' <span class="dim">(did:web: its age is unknown)</span>' : ''}${
            'node' === a.kind ? '' : `<br>
Its account: ${a.bbsDid ? esc(nameOf(a.bbsDid)) : '<span class="dim">(none given)</span>'}`
        }</p>
${a.note ? `<blockquote>${esc(a.note)}</blockquote>` : ''}
<p>${button('application', a.name, 'approve', 'Approve')} ${button('application', a.name, 'reject', 'Reject…', {
            name: 'reason',
            label: 'Reason',
            placeholder: 'shown to the sysop',
        })}</p></div>`
    );

    const requests = items.requests.map(({ request: r, bbs, listing, mob }) => {
        const age = bbs ? Math.floor((Date.parse(r.askedAt) - Date.parse(bbs.createdAt)) / 86_400_000) : null;
        const asks = mob
            ? `<strong>${esc(mob.title)}</strong>, ${esc(r.bbs)}'s mob, asks to visit <strong>${esc(mob.place)}</strong>`
            : `<strong>${esc(r.bbs)}</strong> asks for <strong>${esc(askName(r))}</strong>`;
        return `<div class="item"><p>${asks}
<span class="dim">#${r.id}, ${when(r.askedAt)} UTC</span></p>
<p>Sysop: ${esc(nameOf(r.owner))}<br>
${
    listing
        ? `Its listing: “${esc(listing.name)}”, rated ${esc(listing.rating)}`
        : '<span class="dim">No listing linked to it here.</span>'
}${null !== age ? `<br>On this hub ${age} day${1 === age ? '' : 's'}${bbs && 'active' !== bbs.state ? `, ${esc(bbs.state)}` : ''}` : ''}</p>
${r.note ? `<blockquote>${esc(r.note)}</blockquote>` : ''}
<p>${button('request', String(r.id), 'approve', 'Approve')} ${button('request', String(r.id), 'decline', 'Decline…', {
            name: 'reason',
            label: 'Reason',
            placeholder: 'shown to the sysop',
        })}</p></div>`;
    });

    const rooms = items.rooms.map(({ placeId, room, changes }) => {
        const exits = room.exits.map(e => esc(e.name)).join(', ');
        const portals = (room.portals ?? []).map(p => esc(p.title)).join(', ');
        return `<div class="item"><p><strong>${esc(room.title)}</strong> <span class="dim">${esc(placeId)}, ${esc(
            room.bbs
        )}'s room</span></p>
<blockquote>${esc(room.description)}</blockquote>
<p>${room.door ? `Its door: “${esc(room.door)}”. ` : ''}${exits ? `Exits: ${exits}. ` : ''}${
            portals ? `Portals: ${portals}. ` : ''
        }${room.enter?.length ? `Who may go in: ${room.enter.map(esc).join(', ')}.` : ''}</p>
${
            changes
                ? `<p class="dim">A change to a room already open (${changes.length ? `its ${changes.map(esc).join(', ')}` : 'nothing people see'}): everyone, admins too, sees its last version let open until this is.</p>`
                : `<p class="dim">Admins can go in from <a href="/space">the map</a> to look round while it waits.</p>`
        }
<p>${button('room', placeId, 'approve', changes ? 'Open the change' : 'Open it')} ${button('room', placeId, 'refuse', 'Refuse…')}</p></div>`;
    });

    const waiting = items.waiting.map(
        w => `<div class="item"><p><strong>${esc(w.kind)}</strong> <code>${esc(w.sha256)}</code>${
            w.name ? ` “${esc(w.name)}”` : ''
        }</p>
<p>Named by ${esc(w.bbs)}'s objects; published by ${esc(nameOf(w.did))}. Waiting since ${when(w.firstSeen)} UTC.</p>
${
    'program' === w.kind
        ? `<p class="dim">Check that its source builds it first: <code>hubctl program check ${esc(w.sha256)}</code></p>`
        : ''
}
<p>${button(w.kind, w.sha256, 'approve', `Approve the ${w.kind}`, { name: 'note', label: 'Note' })}</p></div>`
    );

    const abuse = items.abuse.map(
        r => `<div class="item"><p><strong>Abuse report ${r.id}</strong>, ${when(r.createdAt)} UTC: ${esc(
            AbuseKinds[r.kind]
        )}, about ${r.bbs ? esc(r.bbs) : 'the hub'}${r.asset ? `, art <code>${esc(r.asset.slice(0, 12))}</code>` : ''}</p>
<p>From ${r.reporter ? esc(nameOf(r.reporter)) : '<span class="dim">(not signed in)</span>'}${
            r.contact ? `; reply to ${esc(r.contact)}` : ''
        }</p>
<blockquote>${esc(r.details ?? '')}</blockquote>
${(r.asset && items.onNodes?.[r.asset]) ? `<p>Shared from ${items.onNodes[r.asset]!.map(esc).join('; ')}. To hold back its folder, or put the node on probation: <a href="${AdminBoardsPath}">Systems</a>.</p>` : ''}
${r.asset ? `<p>${button('art', r.asset, 'block', 'Block this file', { name: 'reason', label: 'Reason', placeholder: 'shown to its owner' })}</p>` : ''}
<p>${button('abuse', String(r.id), 'close', 'Close', { name: 'outcome', label: 'Outcome' })}</p></div>`
    );

    const space = items.space.map(r => {
        const said = r.messages.length
            ? `<ul class="said">${r.messages
                  .map(m => `<li><span class="dim">${esc(m.time.slice(11, 19))}</span> ${esc(m.did ? nameOf(m.did) : `${m.nick} (unverified)`)}: ${esc(m.text)}</li>`)
                  .join('')}</ul>`
            : '<p class="dim">Nothing was said in the room before it.</p>';
        return `<div class="item"><p><strong>Report #${r.id}</strong>, ${when(r.createdAt)} UTC, about ${esc(r.label)}${
            r.place ? ` in ${esc(r.place)}${r.board ? ` (${esc(r.board)}'s room)` : ''}` : ''
        }</p>
<p>From ${esc(r.reporter.startsWith('did:') ? nameOf(r.reporter) : r.reporter)}.
${r.subject ? '' : '<span class="dim">The hub couldn\'t tell whom to block.</span>'}</p>
<blockquote>${esc(r.note)}</blockquote>
${said}
<p class="dim">To block them: <code>hubctl space block ${esc(r.subject ?? '…')}</code></p>
<p>${button('space', String(r.id), 'close', 'Close', { name: 'outcome', label: 'Outcome' })}</p></div>`;
    });

    const total =
        items.applications.length +
        items.requests.length +
        items.rooms.length +
        items.waiting.length +
        items.abuse.length +
        items.space.length +
        (items.looks ?? 0);
    return frame(
        'waiting',
        notice,
        `<p>${total ? `${total} waiting for an admin.` : 'Nothing waits for an admin.'}</p>
${section('Systems applying', applications, 'No applications are waiting.')}
${section('Systems and their mobs asking', requests, 'No system or mob is asking for anything.')}
${section("Systems' rooms waiting", rooms, 'No rooms are waiting.')}
${section('Programs and types waiting', waiting, 'Every program and type systems name is approved.')}
${section(
    "Builders' looks waiting",
    items.looks ? [`<div class="item"><p>${items.looks} ${1 === items.looks ? 'upload waits' : 'uploads wait'} for review: <a href="/space/library">the library page</a>.</p></div>`] : [],
    "No builders' uploads are waiting."
)}
${section('Abuse reports', abuse, 'No open abuse reports.')}
${section('Reports in the common space', space, 'No open reports.')}`
    );
}

//  Every admin page: the links between them, what was just done, and
//  what stays on the command line
function frame(view: AdminView, notice: { ok: boolean; text: string } | undefined, body: string): string {
    const link = (v: AdminView, label: string) =>
        v === view ? `<strong>${label}</strong>` : `<a href="${pathOf(v)}">${label}</a>`;
    return `<style>
.item { border-top: 1px solid var(--line); padding: var(--s2) 0; }
.item blockquote { margin: 0.5rem 1rem; white-space: pre-wrap; }
form.inline { display: inline-block; margin-right: 0.5rem; }
form.add { margin: 0.5rem 0; }
form.add label { margin-right: 0.5rem; }
.said { font-size: var(--t-sm); }
.item code { word-break: break-all; }
.item p { overflow-wrap: anywhere; }
.wide { overflow-x: auto; }
.wide table { border-collapse: collapse; font-size: var(--t-sm); }
.wide th, .wide td { padding: 0.2rem 0.5rem; text-align: right; white-space: nowrap; }
.wide th:first-child, .wide td:first-child { text-align: left; }
</style>
<nav class="admin-nav" aria-label="The admin pages">${link('waiting', 'What waits')} · ${link('boards', 'Systems')} · ${link('people', 'People')} · ${link('places', 'Places')} · ${link('themes', 'Themes')} · ${link('log', 'Log')} · ${link('versions', 'Versions')}</nav>
${notice ? `<p class="notice ${notice.ok ? 'ok' : 'bad'}" role="${notice.ok ? 'status' : 'alert'}">${esc(notice.text)}</p>` : ''}
${body}
<p class="dim">Everything here can also be done with <code>hubctl</code>; the moderation log records changes made
here as <code>web:</code> and your DID. Adding or removing systems, tokens, bans and the hub's settings stay on the
command line.</p>`;
}

//  Shared themes (design pass step 5): each with who made it, stopped (its
//  name, say) or let be shared again. Stopping one leaves it its maker's
export interface AdminTheme {
    id: number;
    name: string;
    by: string;
    colours: string[];
    stopped: boolean;
}

export function themesBody(list: AdminTheme[], notice?: { ok: boolean; text: string }): string {
    const rows = list.map(
        t => `<div class="item"><p><span class="swatches" aria-hidden="true">${t.colours
            .map(c => `<span style="display:inline-block;width:1rem;height:1rem;background:${esc(c)}"></span>`)
            .join('')}</span> <strong>${esc(t.name)}</strong> by ${esc(t.by)}${t.stopped ? ' <span class="dim">(stopped)</span>' : ''}</p>
${t.stopped ? button('theme', String(t.id), 'unhide', 'Let it be shared again') : button('theme', String(t.id), 'hide', 'Stop sharing it')}</div>`
    );
    return frame(
        'themes',
        notice,
        `<h2>Shared themes</h2>
<p>Themes people made and shared for others here to use. Stopping one takes it off the list and away from those
using it (they go back to the hub’s); its maker keeps it.</p>
${rows.length ? rows.join('\n') : '<p class="dim">Nobody has shared one yet.</p>'}`
    );
}

//  Stage 2: the boards, each with its state and what it may do
//  The form for what the hub opens from nodes: each limit in KB
function limitsForm(limits: NodeLimits): string {
    const field = (form: NodeLimitForm, label: string) =>
        `<label>${esc(label)} <input type="number" name="${form}" min="1" max="${CeilingLimits[form] / 1024}" step="1" value="${Math.floor(
            limits[form] / 1024
        )}" required> KB <span class="dim">(default ${esc(sizeName(DefaultLimits[form]))}, at most ${esc(sizeName(CeilingLimits[form]))})</span></label>`;
    return `<form method="post" action="${AdminActPath}" class="add">
<input type="hidden" name="what" value="nodes"><input type="hidden" name="id" value="limits"><input type="hidden" name="act" value="set">
${field('image', 'Pictures (PNG, JPEG, WebP)')}
${field('text', 'Text')}
${field('ansi', 'ANSI art')}
${field('model', 'Models (GLB)')}
${field('audio', 'Audio (Ogg), a station’s own tracks')}
<button>Save limits</button></form>`;
}

export function boardsBody(
    boards: AdminBoard[],
    nameOf: (did: string) => string,
    notice?: { ok: boolean; text: string },
    nodes: Bbs[] = [],
    limits: NodeLimits = DefaultLimits,
    holds: NodeHold[] = []
): string {
    //  resource nodes (build_resource_nodes.md): suspended and resumed as
    //  a board is
    const nodeRows = nodes.map(n => {
        const link = n.connected
            ? 'connected'
            : n.lastDisconnectedAt
              ? `disconnected since ${when(n.lastDisconnectedAt)} UTC`
              : 'never connected';
        const act =
            'suspended' === n.state
                ? button('board', n.name, 'resume', 'Resume')
                : button('board', n.name, 'suspend', 'Suspend…', {
                      name: 'reason',
                      label: 'Reason',
                      placeholder: 'shown to its owner',
                  });
        //  its files held back from others (node_holds.ts), and a form to
        //  hold back more: a folder, a file, or, with none named, all of it
        const held = holds
            .filter(h => h.node === n.name)
            .map(
                h => `<li>${h.path ? `Held back: <code>${esc(h.path)}</code>` : '<strong>On probation:</strong> nothing on it reaches anyone but its owner'}, since ${when(h.heldAt)} UTC${h.reason ? ` (${esc(h.reason)})` : ''}
<form class="inline" method="post" action="${AdminActPath}"><input type="hidden" name="what" value="node"><input type="hidden" name="id" value="${esc(n.name)}"><input type="hidden" name="act" value="release"><input type="hidden" name="path" value="${esc(h.path)}"><button>${h.path ? 'Let others see it' : 'End its probation'}</button></form></li>`
            )
            .join('');
        const hold = `<form method="post" action="${AdminActPath}" class="add"><input type="hidden" name="what" value="node"><input type="hidden" name="id" value="${esc(n.name)}"><input type="hidden" name="act" value="hold">
<label>Folder or file <input type="text" name="path" maxlength="512" placeholder="objects/lamps; empty for all of it (probation)"></label>
<label>Reason <input type="text" name="reason" maxlength="300" placeholder="shown to its owner"></label>
<button class="danger">Hold back</button></form>`;
        return `<div class="item"><p><strong>${esc(n.name)}</strong> <span class="dim">${esc(n.state)}${
            n.stateReason ? ` (${esc(n.stateReason)})` : ''
        }, ${link}</span></p>
<p>Owner ${esc(nameOf(n.sysopDid))}</p>
${held ? `<ul>${held}</ul>` : ''}
${hold}
<p>${act}</p></div>`;
    });
    const rows = boards.map(b => {
        const { bbs } = b;
        const link = bbs.connected
            ? 'connected'
            : bbs.lastDisconnectedAt
              ? `disconnected since ${when(bbs.lastDisconnectedAt)} UTC`
              : 'never connected';
        const may = [
            `Rooms: ${b.rooms ? ('free' === b.rooms ? 'added freely' : 'each approved') : 'no'}`,
            `live objects: ${b.objects ? `yes, types ${esc(b.types)}` : 'no'}`,
            `sign-on: ${b.signOn}`,
            `art: ${b.art ? 'yes' : 'no'}`,
        ].join(' · ');
        const granted = b.grants.map(
            g => `<li>${esc(askName(g))} <span class="dim">(approved ${when(g.grantedAt)} UTC)</span> ${button(
                'grant',
                String(g.id),
                'revoke',
                'Take back…'
            )}</li>`
        );
        const declined = b.declined.map(
            r => `<li>Declined: ${esc(askName(r))} <span class="dim">(${when(r.decidedAt ?? r.askedAt)} UTC${
                r.reason ? `: ${esc(r.reason)}` : ''
            })</span> ${button('declined', String(r.id), 'invite', 'Let it ask again')}</li>`
        );
        const flags = [
            ...(b.artRefused ? ["Its account's art is refused."] : []),
            ...(b.hidden ? ['Its listing is hidden.'] : []),
        ];
        const act =
            'suspended' === bbs.state
                ? button('board', bbs.name, 'resume', 'Resume')
                : button('board', bbs.name, 'suspend', 'Suspend…', {
                      name: 'reason',
                      label: 'Reason',
                      placeholder: 'shown to the sysop',
                  });
        return `<div class="item"><p><strong>${esc(bbs.name)}</strong> <span class="dim">${esc(bbs.state)}${
            bbs.stateReason ? ` (${esc(bbs.stateReason)})` : ''
        }, ${link}</span></p>
<p>Sysop ${esc(nameOf(bbs.sysopDid))}${bbs.bbsDid ? `<br>Its account ${esc(nameOf(bbs.bbsDid))}` : ''}</p>
<p class="dim">${may}</p>
${granted.length ? `<p>Granted on request:</p><ul>${granted.join('')}</ul>` : ''}
${declined.length ? `<ul>${declined.join('')}</ul>` : ''}
${flags.length ? `<p><strong>${flags.join(' ')}</strong></p>` : ''}
<p>${act}</p></div>`;
    });
    return frame(
        'boards',
        notice,
        `${section('Systems', rows, 'No systems are registered.')}
<p class="dim">Suspending cuts a system's tunnel within a minute and refuses new ones until it's resumed; its sysop
sees the reason. What a system may do is set in hub.json and with <code>hubctl compute</code>, or granted on
its request; only a grant can be taken back here, and the system loses it at once. On the
command line only: <code>hubctl rotate-token NAME</code>, <code>hubctl remove NAME</code> and
<code>hubctl ban DID</code>.</p>
${nodes.length ? section('Resource nodes', nodeRows, '') : ''}
<h2>What the hub opens from nodes</h2>
<p class="dim">The most of each kind of file the hub opens from a resource node, its owner's accounts (such as
Dropbox) included. Nodes are told at their next reading, within a few minutes, and fetch nothing larger from those
accounts; a file over its limit stays listed but doesn't open. Larger limits use more of the hub's cache and memory. The same as <code>hubctl node limits</code>.</p>
${limitsForm(limits)}`
    );
}

//  Stage 2: blocks in force on people, listings and art, each to lift,
//  and adding one
export function peopleBody(
    people: AdminPeople,
    nameOf: (did: string) => string,
    notice?: { ok: boolean; text: string }
): string {
    const who = (subject: string) => esc(subject.startsWith('did:') ? nameOf(subject) : describeSubject(subject));
    const blocks = people.blocks.map(
        b => `<div class="item"><p><strong>${who(b.subject)}</strong>, from ${
            'room' === b.scope ? 'the chat room' : 'the common space'
        } ${b.until ? `until ${when(b.until)} UTC` : '<strong>for good</strong>'}; since ${when(b.createdAt)} UTC</p>
${b.reason ? `<blockquote>${esc(b.reason)}</blockquote>` : ''}
<p>${button('block', String(b.id), 'lift', 'Lift it')}</p></div>`
    );
    const lengths = BlockLengths.map(
        l => `<option value="${l}"${'1d' === l ? ' selected' : ''}>${'forever' === l ? 'for good' : l}</option>`
    ).join('');
    const addBlock = addForm(
        'block',
        'block',
        'Block',
        'Who',
        'a DID, user@bbs or *@bbs',
        `<label>From <select name="scope"><option value="space">the common space</option><option value="room">its chat room</option></select></label>
<label>For <select name="for">${lengths}</select></label>`
    );
    const hidden = people.hidden.map(
        h => `<div class="item"><p><strong>${esc(nameOf(h.did))}</strong>, hidden since ${when(h.hiddenAt)} UTC</p>
${h.reason ? `<blockquote>${esc(h.reason)}</blockquote>` : ''}
<p>${button('listing', h.did, 'unhide', 'Show it again')}</p></div>`
    );
    const art = people.art.map(
        a => `<div class="item"><p><code>${esc(a.sha256)}</code>, blocked ${when(a.blockedAt)} UTC</p>
${a.reason ? `<blockquote>${esc(a.reason)}</blockquote>` : ''}
<p>${button('art', a.sha256, 'unblock', 'Unblock')}</p></div>`
    );
    const refused = people.refused.map(
        r => `<div class="item"><p><strong>${esc(nameOf(r.did))}</strong>, refused since ${when(r.refusedAt)} UTC</p>
${r.reason ? `<blockquote>${esc(r.reason)}</blockquote>` : ''}
<p>${button('publisher', r.did, 'accept', 'Take its art again')}</p></div>`
    );
    const bans = people.bans.map(
        b => `<div class="item"><p><strong>${esc(nameOf(b.did))}</strong>, banned since ${when(b.bannedAt)} UTC</p>
${b.reason ? `<blockquote>${esc(b.reason)}</blockquote>` : ''}
<p>${button('ban', b.did, 'unban', 'Lift the ban')}</p></div>`
    );
    const mods = people.moderators.map(
        m => `<div class="item"><p><strong>${esc(m.handle ? `@${m.handle}` : nameOf(m.did))}</strong>, a moderator since ${when(m.addedAt)} UTC</p>
${people.mayName ? `<p>${button('moderator', m.did, 'remove', 'No longer a moderator')}</p>` : ''}</div>`
    );
    return frame(
        'people',
        notice,
        `${section('Moderators', mods, 'No moderators yet.')}
<p class="dim">Below the admins: they may turn someone's sound off across the hub, send them to the entryway, and keep
them out of the common space for up to a week, from a person's card and the All places and Everyone pages; not the
rest of an admin's powers. Each act is in the log with who did it. ${
            people.mayName ? 'You name them, as the root admin.' : 'The root admin names them.'
        }</p>
${people.mayName ? addForm('moderator', 'add', 'Make them a moderator', 'Who', 'a DID, or the @handle of someone who has signed in here') : ''}
${section('People blocked', blocks, 'Nobody is blocked.')}
<p class="dim">A blocked person is told it was the hub's admin, and why if you say. Someone in the space now is
quicker to block from the map's who panel. A block for good asks you first.</p>
${addBlock}
${section('Listings hidden from the directory', hidden, 'No listings are hidden.')}
${addForm('listing', 'hide', 'Hide it', 'Account', 'a DID')}
${section('Art blocked', art, 'No art is blocked.')}
<p class="dim">A blocked file, and the piece it belongs to, stops being shown and served within half a minute.</p>
${addForm('art', 'block', 'Block it', 'File', 'its SHA-256, or the first 12 or more digits')}
${section('Accounts whose art is refused', refused, "No account's art is refused.")}
${addForm('publisher', 'refuse', 'Refuse its art', 'Account', 'a DID')}
${section('Banned from the hub', bans, 'Nobody is banned.')}
<p class="dim">A ban is for good: every system the account runs, or is, is removed (their tunnels drop within a
minute, and their names are held), and it can't register another, as sysop or as a system's account. Lifting
it lets it register again; what was removed stays removed. It asks you first, naming what it removes. The same as
<code>hubctl ban</code>.</p>
${addForm('ban', 'ban', 'Ban…', 'Account', 'a DID')}`
    );
}

//  The second step, for an act that can't simply be taken back
export function confirmBody(what: AdminWhat, id: string, act: AdminAct, fields: Record<string, string>, says: string): string {
    const hidden = Object.entries({ ...fields, what, id, act, confirm: 'yes' })
        .map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`)
        .join('');
    return `<p>${esc(says)}</p>
<form method="post" action="${AdminActPath}">${hidden}<button>Yes, ${esc(act)}</button></form>
<p><a href="${pathOf(viewOf(what))}">No, back to the admin page</a></p>`;
}

export function staleBody(hours: number): string {
    return `<p>The admin page needs a sign-in from the last ${hours} hours. Sign in again to use it:
signing out here sends you to sign in.</p>
<form method="post" action="${AdminAgainPath}"><button class="primary">Sign in again</button></form>`;
}

//  Stage 3: the moderation log, newest first, a page at a time (as hubctl
//  space log), and the usage totals of the last two weeks (as hubctl
//  usage): counts only, no one named
export function logBody(
    entries: LogEntry[],
    older: number | null,
    usage: { hub: UsageDay[]; bbses: UsageBbsDay[] },
    nameOf: (did: string) => string,
    notice?: { ok: boolean; text: string }
): string {
    const subject = (s: string) => esc(s.startsWith('did:') ? nameOf(s) : describeSubject(s));
    const by = (actor: string) =>
        !actor
            ? 'the hub'
            : actor.startsWith('web:did:')
              ? `${esc(nameOf(actor.slice(4)))}, on this page`
              : actor.startsWith('hubctl:')
                ? `${esc(actor.slice(7))}, with hubctl`
                : esc(actor);
    const log = entries.length
        ? entries
              .map(
                  e => `<div class="item"><p>${when(e.at)} UTC · <strong>${esc(e.action)}</strong> ${subject(e.subject)}${
                      e.detail ? ` · ${esc(e.detail)}` : ''
                  } <span class="dim">(by ${by(e.actor)})</span></p></div>`
              )
              .join('')
        : '<p>Nothing logged.</p>';
    const more = null === older ? '' : `<p><a href="${AdminLogPath}?before=${older}">Older</a></p>`;
    const days = [...usage.hub].reverse();
    const hub = days.length
        ? `<div class="wide"><table><tr><th>Day</th><th>Systems</th><th>active</th><th>most connected</th><th>people</th>
<th>shown</th><th>signed in</th><th>map</th><th>chat</th><th>reports</th><th>blocks</th></tr>${days
              .map(
                  d => `<tr><td>${esc(d.day)}</td><td>${d.bbsRegistered}</td><td>${d.bbsActive}</td><td>${d.bbsConnectedPeak}</td>
<td>${d.people}</td><td>${d.presenceOn}</td><td>${d.signedIn}</td><td>${d.livePeak}</td><td>${d.chatPeak}</td>
<td>${d.reports}</td><td>${d.blocks}</td></tr>`
              )
              .join('')}</table></div>`
        : '<p>Nothing counted yet: usage is counted while the hub runs.</p>';
    const rows = [...usage.bbses].reverse();
    const bbses = rows.length
        ? `<div class="wide"><table><tr><th>Day</th><th>System</th><th>connected</th><th>in</th><th>out</th>
<th>most connections</th></tr>${rows
              .map(
                  b => `<tr><td>${esc(b.day)}</td><td>${esc(b.bbs)}</td><td>${(b.connectedSeconds / 3600).toFixed(1)} h</td>
<td>${esc(sizeText(b.bytesIn))}</td><td>${esc(sizeText(b.bytesOut))}</td><td>${b.connsPeak}</td></tr>`
              )
              .join('')}</table></div>`
        : '';
    return frame(
        'log',
        notice,
        `<h2>The moderation log</h2>
<p class="dim">What was done, newest first: by the hub's admins on this page or with hubctl, and by the hub
itself.</p>
${log}${more}
<h2>Usage, the last two weeks</h2>
<p class="dim">Counted while the hub runs: totals only, with no one named. The map and chat columns are the most
at once.</p>
${hub}${bbses ? `<h3>Each system</h3>${bbses}` : ''}`
    );
}

//  The Versions page (build_versioned_interfaces.md decision 6): what each
//  system last spoke of each protocol, the counts per version, and those
//  far enough behind to warn of. Retiring a version comes with the first
//  protocol that has an older major to retire
export interface SpokenRow {
    name: string;
    kind: string;
    protocol: string;
    version: string;
    seenAt: string;
}

export function versionsBody(
    rows: SpokenRow[],
    current: Record<string, string>,
    behindMajors: number,
    notice?: { ok: boolean; text: string }
): string {
    const major = (v: string) => Number(v.split('.')[0]);
    const behind = (r: SpokenRow) => {
        const now = current[r.protocol];
        return undefined !== now && major(now) - major(r.version) >= behindMajors;
    };
    const counts = Object.keys(current)
        .map(p => {
            const of = rows.filter(r => r.protocol === p);
            if (!of.length) {
                return '';
            }
            const by = new Map<string, number>();
            for (const r of of) {
                by.set(r.version, (by.get(r.version) ?? 0) + 1);
            }
            const list = [...by.entries()]
                .sort((a, b) => b[0].localeCompare(a[0], 'en', { numeric: true }))
                .map(([v, n]) => `${esc(v)}: ${n}`)
                .join(', ');
            return `<tr><td><code>${esc(p)}</code></td><td>${esc(current[p])}</td><td>${list}</td></tr>`;
        })
        .join('');
    const table = rows.length
        ? `<div class="wide"><table><tr><th>System</th><th>kind</th><th>protocol</th><th>version</th><th>last spoken</th><th></th></tr>${rows
              .map(
                  r => `<tr><td>${esc(r.name)}</td><td>${esc(r.kind)}</td><td><code>${esc(r.protocol)}</code></td><td>${esc(r.version)}</td><td>${when(
                      r.seenAt
                  )} UTC</td><td>${
                      '0.0' === r.version
                          ? 'no version yet (the paths from before versions)'
                          : behind(r)
                            ? `<strong>${behindMajors} or more majors behind</strong>`
                            : ''
                  }</td></tr>`
              )
              .join('')}</table></div>`
        : '<p>No system has called since versions were kept.</p>';
    return frame(
        'versions',
        notice,
        `<h2>Versions</h2>
<p>The protocols this hub speaks (<a href="/protocol">its manifest</a>), and the version each board, node and MUD last spoke.
An old version works until you retire it; the hub warns of systems ${behindMajors} or more majors behind.</p>
${counts ? `<div class="wide"><table><tr><th>Protocol</th><th>this hub</th><th>systems, by version</th></tr>${counts}</table></div>` : ''}
${table}`
    );
}

//  The hub's places, each with its owners and builders, and forms to set
//  them (build_building.md step 2; the same as hubctl world owners and
//  builders). Sets as DIDs, group:NAME, board:NAME or board:NAME/sysop;
//  hubctl also takes @handles
export function placesBody(
    places: { id: string; title: string; owners: string[]; build: string[]; mods?: string[]; rules?: string; reset?: { every?: number; empty?: number } }[],
    hubBuilders: string[],
    notice?: { ok: boolean; text: string }
): string {
    const field = (id: string, name: 'owners' | 'build' | 'mods', sets: string[], label: string) =>
        `<form method="post" action="${AdminActPath}" class="add">
<input type="hidden" name="what" value="place"><input type="hidden" name="id" value="${esc(id)}"><input type="hidden" name="act" value="set">
<label>${esc(label)} <input name="${name}" size="48" value="${esc(sets.join(', '))}" placeholder="none"></label>
<button>Save</button></form>`;
    //  what typing may do there (build_building.md step 5c; /build rules)
    const typing = (id: string, now: string) =>
        `<form method="post" action="${AdminActPath}" class="add">
<input type="hidden" name="what" value="place"><input type="hidden" name="id" value="${esc(id)}"><input type="hidden" name="act" value="set">
<label>Typing may <select name="rules">${[
            ['all', 'do all it can'],
            ['kits', 'make only kits, not size or lean things'],
            ['exact', 'not place, move or shape things'],
        ]
            .map(([v, l]) => `<option value="${v}"${v === now ? ' selected' : ''}>${esc(l!)}</option>`)
            .join('')}</select></label>
<button>Save</button></form>`;
    //  when it's put back as built (step 10c; /build reset), and now
    const resets = (id: string, r: { every?: number; empty?: number }) =>
        `<form method="post" action="${AdminActPath}" class="add">
<input type="hidden" name="what" value="place"><input type="hidden" name="id" value="${esc(id)}"><input type="hidden" name="act" value="set">
<label>Reset every <input name="reset-every" type="number" min="0" max="720" size="4" value="${r.every ?? ''}" placeholder="never"> hours</label>
<label>and when empty for <input name="reset-empty" type="number" min="0" max="1440" size="4" value="${r.empty ?? ''}" placeholder="never"> minutes</label>
<button>Save</button></form>
<form method="post" action="${AdminActPath}" class="add">
<input type="hidden" name="what" value="place"><input type="hidden" name="id" value="${esc(id)}"><input type="hidden" name="act" value="reset">
<button>Reset now</button> <span class="dim">things go back where they belong; what anyone holds stays in their hands</span></form>`;
    const rows = places.map(
        (p, i) => `<div class="item"><h3>${esc(p.title)} <span class="dim">${esc(p.id)}${0 === i ? ', the entryway' : ''}</span></h3>
${field(p.id, 'owners', p.owners, 'Owners')}
${field(p.id, 'build', p.build, 'Builders')}
${field(p.id, 'mods', p.mods ?? [], 'Moderators (kick, silence, respawn)')}
${typing(p.id, p.rules ?? 'all')}
${resets(p.id, p.reset ?? {})}</div>`
    );
    return frame(
        'places',
        notice,
        `<h2>Places (${places.length})</h2>
<p class="dim">Each place's owners say who builds there; the hub's admins own every place. Builders are
only ever those the hub lets build (<code>space.building.builders</code>: ${esc(hubBuilders.join(', ') || 'no one')}).
Name people by DID, or <code>group:NAME</code>, <code>board:NAME</code> or <code>board:NAME/sysop</code>,
separated by commas; leave empty for none. Not Bluesky lists: a list never gives power over the hub's places.
<code>hubctl world owners</code> and <code>builders</code> also take @handles. Each change is kept as a version
(<code>hubctl world history</code>). What typing may do there is each place's too (an owner's <code>/build rules</code>):
the map and 3D always place, move and shape things exactly.</p>
${rows.join('\n') || '<p>The hub has one place, the lounge, until its places are set.</p>'}`
    );
}
