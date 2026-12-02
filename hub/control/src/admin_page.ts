//  The admin page (build_admin_page.md), stage 1: what waits for the hub's
//  admins, each with what they need to decide and its buttons. Only
//  drawing here; site.ts checks who may see it and does what the buttons
//  say, with the same code as hubctl.

import type { AbuseReport } from './abuse.ts';
import { AbuseKinds } from './abuse.ts';
import type { BoardRoom, RoomStatus } from './board_places.ts';
import type { Waiting } from './compute_grants.ts';
import { esc } from './html.ts';
import type { Report } from './moderation.ts';
import type { Application } from './registry.ts';

export const AdminPath = '/admin';
export const AdminActPath = '/admin/act';
export const AdminAgainPath = '/admin/again';

export interface WaitingRoom {
    placeId: string;
    room: BoardRoom;
    status: RoomStatus;
}

export interface AdminItems {
    applications: Application[];
    rooms: WaitingRoom[];
    waiting: Waiting[];
    abuse: AbuseReport[];
    space: Report[];
}

//  What a button asks for: its kind of item, which one, and what to do
export type AdminWhat = 'application' | 'room' | 'program' | 'type' | 'abuse' | 'space';
export type AdminAct = 'approve' | 'reject' | 'refuse' | 'close';

//  Acts that take a second step, saying what will happen
export const Confirmed: Partial<Record<AdminWhat, AdminAct[]>> = {
    application: ['reject'],
    room: ['refuse'],
};

const when = (iso: string) => esc(iso.slice(0, 16).replace('T', ' '));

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
<input type="hidden" name="act" value="${act}">${extra}<button>${esc(label)}</button></form>`;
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
        a => `<div class="item"><p><strong>${esc(a.name)}</strong>, applied ${when(a.createdAt)} UTC</p>
<p>Sysop: ${esc(nameOf(a.sysopDid))}${a.sysopDid.startsWith('did:web:') ? ' <span class="dim">(did:web: its age is unknown)</span>' : ''}<br>
Its account: ${a.bbsDid ? esc(nameOf(a.bbsDid)) : '<span class="dim">(none given)</span>'}</p>
${a.note ? `<blockquote>${esc(a.note)}</blockquote>` : ''}
<p>${button('application', a.name, 'approve', 'Approve')} ${button('application', a.name, 'reject', 'Reject…', {
            name: 'reason',
            label: 'Reason',
            placeholder: 'shown to the sysop',
        })}</p></div>`
    );

    const rooms = items.rooms.map(({ placeId, room }) => {
        const exits = room.exits.map(e => esc(e.name)).join(', ');
        const portals = (room.portals ?? []).map(p => esc(p.title)).join(', ');
        return `<div class="item"><p><strong>${esc(room.title)}</strong> <span class="dim">${esc(placeId)}, ${esc(
            room.bbs
        )}'s room</span></p>
<blockquote>${esc(room.description)}</blockquote>
<p>${room.door ? `Its door: “${esc(room.door)}”. ` : ''}${exits ? `Exits: ${exits}. ` : ''}${
            portals ? `Portals: ${portals}. ` : ''
        }${room.enter?.length ? `Who may go in: ${room.enter.map(esc).join(', ')}.` : ''}</p>
<p class="dim">Admins can go in from <a href="/space">the map</a> to look round while it waits.</p>
<p>${button('room', placeId, 'approve', 'Open it')} ${button('room', placeId, 'refuse', 'Refuse…')}</p></div>`;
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
        items.applications.length + items.rooms.length + items.waiting.length + items.abuse.length + items.space.length;
    return `<style>
.item { border-top: 1px solid var(--line, #8884); padding: 0.5rem 0; }
.item blockquote { margin: 0.5rem 1rem; white-space: pre-wrap; }
.item form.inline { display: inline-block; margin-right: 0.5rem; }
.said { font-size: 0.9em; }
.notice.ok { border-left: 4px solid green; padding-left: 0.5rem; }
.notice.error { border-left: 4px solid red; padding-left: 0.5rem; }
</style>
${notice ? `<p class="notice ${notice.ok ? 'ok' : 'error'}">${esc(notice.text)}</p>` : ''}
<p>${total ? `${total} waiting for an admin.` : 'Nothing waits for an admin.'} Everything here can also be
done with <code>hubctl</code>; the moderation log records changes made here as <code>web:</code> and your DID.
Adding or removing boards, tokens, bans and the hub's settings stay on the command line.</p>
${section('Boards applying', applications, 'No applications are waiting.')}
${section("Boards' rooms waiting", rooms, 'No rooms are waiting.')}
${section('Programs and types waiting', waiting, 'Every program and type boards name is approved.')}
${section('Abuse reports', abuse, 'No open abuse reports.')}
${section('Reports in the common space', space, 'No open reports.')}`;
}

//  The second step, for an act that can't simply be taken back
export function confirmBody(what: AdminWhat, id: string, act: AdminAct, fields: Record<string, string>, says: string): string {
    const hidden = Object.entries({ ...fields, what, id, act, confirm: 'yes' })
        .map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`)
        .join('');
    return `<p>${esc(says)}</p>
<form method="post" action="${AdminActPath}">${hidden}<button>Yes, ${esc(act)} it</button></form>
<p><a href="${AdminPath}">No, back to the admin page</a></p>`;
}

export function staleBody(hours: number): string {
    return `<p>The admin page needs a sign-in from the last ${hours} hours. Sign in again to use it:
signing out here sends you to sign in.</p>
<form method="post" action="${AdminAgainPath}"><button>Sign in again</button></form>`;
}
