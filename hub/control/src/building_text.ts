//  Reading what builders type and wording what they are told: names and sizes out of
//  a line, places on walls, and small sums building's parts share.

import { outlineOf } from '../web/room_shape.js';
import { type EditOp, type EditReply, MaxTitle } from './building_ops.ts';
import type { DraftData } from './drafts.ts';
import { inside, type Point, point, type Size } from './space.ts';
import type { UnitSystem } from './strings.ts';
import type { Place } from './world.ts';
import type { Instance } from './world_store.ts';

//  the codes that mean done (or answered); every other one refuses
//  The satellite groups by the words builders use (/satellites), to
//  CelesTrak's names (orbits.ts OrbitGroups)
export const SatelliteWords: Record<string, string> = { stations: 'stations', gps: 'gps-ops', weather: 'weather', geo: 'geo', starlink: 'starlink' };

const Done = new Set([
    'build.gate.made',
    'build.gate.made.small',
    'build.gate.asked',
    'build.gate.moved',
    'build.gate.changed',
    'build.gate.removed',
    'build.gates',
    'build.gates.none',
    'build.gates.accepted',
    'build.gates.accepted.small',
    'build.gates.refused',
    'build.gates.withdrawn',
    'build.facts.openings',
    'build.facts.openings.none',
    'build.status.owner',
    'build.status.builder',
    'build.status.not',
    'build.features',
    'build.history',
    'build.history.none',
    'build.made',
    'build.moved',
    'build.turned',
    'build.described',
    'build.renamed',
    'build.written',
    'build.removed',
    'build.removed.whole',
    'build.removed.kept',
    'build.removed.list',
    'build.removed.none',
    'build.restored',
    'build.under.put',
    'build.under.put.many',
    'build.under.out',
    'build.under.out.many',
    'build.under.already',
    'build.cloned',
    'build.figure.posed',
    'build.figure.floppy',
    'build.figure.copies.any',
    'build.figure.copies.own',
    'build.figure.fitted',
    'build.figure.fitting',
    'build.part.changed',
    'build.part.parting',
    'build.export',
    'build.material.list',
    'build.figure.worn',
    'build.figure.swapped',
    'build.group.moved',
    'build.group.turned',
    'build.group.copied',
    'build.group.joined',
    'build.group.removed',
    'build.feature.gone',
    'build.start.set',
    'build.start.none',
    'build.dynamic.on',
    'build.dynamic.off',
    'build.board.fixed',
    'build.board.loose',
    'build.feature.named',
    'build.door.moved',
    'build.sized',
    'build.shaped.rectangle',
    'build.shaped.octagon',
    'build.shaped.round',
    'build.shaped.round8',
    'build.shaped.sphere',
    'build.shaped.sphere8',
    'build.tilted',
    'build.level',
    'build.facts',
    'build.facts.size',
    'build.facts.front',
    'build.facts.seats',
    'build.facts.holds',
    'build.kit.made',
    'build.kit.updated',
    'build.kit.sized',
    'build.kit.unsized',
    'build.kit.removed',
    'build.kit.about',
    'build.kits',
    'build.kits.none',
    'build.rules',
    'build.rules.set',
    'build.items',
    'build.items.set',
    'build.facts.carry',
    'carry.taken',
    'carry.going',
    'carry.dropping',
    'carry.out',
    'carry.let',
    'sit.sat',
    'sit.going',
    'sit.stood',
    'tune.on',
    'tune.off',
    'interface.shown',
    'files.shown',
    'terminal.shown',
    'copy.sent',
    'carry.dropped',
    'carry.home',
    'carry.thrown',
    'build.facts.physics',
    'build.renamed.place',
    'build.facts.look',
    'build.floor.set',
    'build.walls.set',
    'build.scene.set',
    'build.floor.none',
    'build.walls.none',
    'build.scene.none',
    'build.sky.set',
    'build.sky.none',
    'build.grid.on',
    'build.grid.off',
    'build.tint.on',
    'build.tint.off',
    'build.library.names',
    'build.library.variants',
    'build.facts.shape',
    'build.facts.solid.on',
    'build.facts.solid.off',
    'build.facts.cable.on',
    'build.facts.cable.off',
    'build.facts.takes',
    'build.facts.takes.none',
    'build.facts.wakes.near',
    'build.facts.wakes.room',
    'build.exit.renamed',
    'build.undug',
    'build.reset',
    'build.reset.done',
    'build.reset.set',
    'build.facts.colour',
    'build.facts.changes',
    'tool.loaded',
    'tool.painted',
    'tool.painted.part',
    'tool.covered',
    'tool.covered.part',
    'tool.cleaned',
    'tool.grown',
    'tool.shrunk',
    'tool.grabbed',
    'build.facts.reacts',
    'build.facts.flight',
    'react.used',
    'react.chosen',
    'react.heights.raised',
    'react.heights.true',
    'build.dug',
    'build.exit.added',
    'build.exit.removed',
    'build.builders',
    'build.moderators',
    'build.undone',
    'build.redone',
    'build.mode',
    'build.mode.off',
    'draft.list',
    'draft.list.none',
    'draft.status',
    'draft.status.team',
    'draft.started',
    'draft.discarded',
    'draft.team',
    'draft.shared',
    'draft.conflicts',
    'draft.conflicts.none',
    'draft.keep.mine',
    'draft.keep.theirs',
    'draft.keep.both',
    'draft.publish.same',
    'draft.published',
    'draft.published.some',
]);

export type T = (key: string, args?: Record<string, string | number>) => string;
export type Input = { line: string } | { op: EditOp };

export const said = (code: string, text: string, ids?: string[]): EditReply => ({ ok: Done.has(code), code, said: text, ...(ids?.length ? { ids } : {}) });
export const replier =
    (t: T) =>
    (key: string, args?: Record<string, string | number>, ids?: string[]): EditReply =>
        said(key, t(key, args), ids);
export const isReply = (x: unknown): x is EditReply => !!x && 'object' === typeof x && 'code' in x;
export const norm = (deg: number) => ((Math.round(deg) % 360) + 360) % 360;
//  a lean, whole degrees between -180 and 180
export const lean = (deg: number) => {
    const d = norm(deg);
    return d > 180 ? d - 360 : d;
};
export const cm = (n: number) => Math.round(n * 100) / 100;

//  |at| on the nearest wall of a place |size| across, inside it; |along|:
//  on the wall |now| is on, only sliding along it
export function onWall(size: Size, now: Point | { x: number; z: number }, at: { x: number; z: number }, along: boolean): Point {
    const o = outlineOf(size);
    const wall = o.nearest(along ? now : at).wall;
    const s = o.spot(wall, o.nearest(at, wall).at);
    return inside(size, point(s.x, s.z));
}

const Prepositions = ['by', 'near', 'beside', 'against', 'in', 'on', 'at', 'to', 'under', 'next to'];
export const Opposite: Record<string, string> = {
    north: 'south',
    south: 'north',
    east: 'west',
    west: 'east',
    northeast: 'southwest',
    southwest: 'northeast',
    northwest: 'southeast',
    southeast: 'northwest',
    up: 'down',
    down: 'up',
    in: 'out',
    out: 'in',
};

//  How many things a draft changed, its settings counting as one
//  the same places, whatever order their keys came in
export const stableKey = (v: unknown) => JSON.stringify(v ?? {}, (_k, x) => (x && 'object' === typeof x && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x));

export const short = (s: string, max = 80) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

export function changes(d: DraftData): number {
    return Object.keys(d.things).length + (d.raw ? 1 : 0);
}

//  "the armchair by the fireplace": what comes before the first
//  preposition, and after it; a trailing "up" (a light put up high)
export function splitAt(text: string): { head: string; tail: string; up: boolean } {
    let s = text.trim();
    let up = false;
    if (/\s+up$/i.test(s) || /^up$/i.test(s)) {
        up = true;
        s = s.replace(/\s*up$/i, '').trim();
    }
    const quoted = /^"([^"]*)"\s*(.*)$/.exec(s);
    const after = (rest: string) => rest.replace(new RegExp(`^(?:${Prepositions.join('|')})\\s+`, 'i'), '').trim();
    if (quoted) {
        return { head: quoted[1]!, tail: after(quoted[2] ?? ''), up };
    }
    const words = s.split(/\s+/).filter(Boolean);
    for (let i = 1; i < words.length; i++) {
        const two = `${words[i]} ${words[i + 1] ?? ''}`.toLowerCase();
        if ('next to' === two) {
            return { head: words.slice(0, i).join(' '), tail: words.slice(i + 2).join(' '), up };
        }
        if (Prepositions.includes(words[i]!.toLowerCase())) {
            return { head: words.slice(0, i).join(' '), tail: words.slice(i + 1).join(' '), up };
        }
    }
    return { head: s, tail: '', up };
}

//  As splitAt, but no name at all when it begins with where it goes
//  ("by the door")
export function splitNamed(text: string): { head: string; tail: string; up: boolean } {
    const bare = new RegExp(`^(?:${Prepositions.join('|')}) |^up$`, 'i').test(text.trim().replace(/\s+/g, ' '));
    return bare ? { ...splitAt(`- ${text.trim()}`), head: '' } : splitAt(text);
}

export const unquote = (s: string) => s.trim().replace(/^["“”']+|["“”']+$/g, '').trim();
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const round = (n: number) => Math.round(n * 100) / 100;
export const snap15 = (deg: number) => (((Math.round(deg / 15) * 15) % 360) + 360) % 360;
export const title = (i: Instance) => String(i.data.title ?? i.data.kind);

//  What a copy of |name| is called where |taken| are the names there: the next
//  number free, so each can be typed ("lamp", then "lamp 2")
export function nextTitle(name: string, taken: string[]): string {
    const had = new Set(taken.map(x => x.toLowerCase()));
    const stem = name.replace(/ \d{1,4}$/, '');
    for (let n = 2; ; n++) {
        const next = `${stem.slice(0, MaxTitle - 1 - String(n).length).trimEnd()} ${n}`;
        if (!had.has(next.toLowerCase())) {
            return next;
        }
    }
}

//  A length as typed, in metres: "12 m", "30 ft", "30 feet", "4.5"; a bare
//  number in the person's own units (decision 12f). null if not one
export function lengthOf(text: string, system: UnitSystem = 'metric'): number | null {
    const m = /^(\d+(?:\.\d+)?)\s*(m|metres?|meters?|cm|centimetres?|centimeters?|ft|feet|foot|'|in|inch|inches|")?$/i.exec(text.trim());
    if (!m) {
        return null;
    }
    const n = Number(m[1]);
    const unit = (m[2] ?? '').toLowerCase();
    const feet = unit ? /^(ft|feet|foot|')$/.test(unit) : 'imperial' === system;
    const metres = /^(cm|centi)/.test(unit) ? n / 100 : /^(in|inch|inches|")$/.test(unit) ? n * 0.0254 : feet ? n * 0.3048 : n;
    return metres > 0 && metres <= 500 ? metres : null;
}

//  Whether |place| has no gate nor way out called |name|
export const nameFree = (place: Pick<Place, 'gates' | 'exits'>, name: string) => !(place.gates ?? []).some(g => g.name === name) && !place.exits.some(e => e.name.toLowerCase() === name);

//  A name for a gate in |place| leading to |to|: that place's id, or with a
//  number after it
export function gateName(place: Pick<Place, 'gates' | 'exits'>, to: string): string {
    const base = to.toLowerCase().replace(/[^a-z0-9 -]/g, '').slice(0, 20).replace(/^[^a-z0-9]+/, '') || 'gate';
    for (let n = 1; ; n++) {
        const name = 1 === n ? base : `${base} ${n}`;
        if (nameFree(place, name)) {
            return name;
        }
    }
}

//  A place id from a title, not one of |taken|
export function freshId(title: string, taken: Set<string>): string {
    const base =
        title
            .toLowerCase()
            .replace(/^(the|a|an)\s+/, '')
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 20)
            .replace(/-+$/, '') || 'place';
    let id = base;
    for (let n = 2; taken.has(id); n++) {
        id = `${base.slice(0, 20)}-${n}`;
    }
    return id;
}
