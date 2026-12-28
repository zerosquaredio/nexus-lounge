//  The text view's Debug and Wires (the owner's, 2026-12-21): what the map
//  and the 3D view show at Debug, as lines for the chat page, the BBS door
//  and anything else reading the live stream. Read from the asker's own
//  view of the world, so it says only what they may already see; shown to
//  everyone (the owner's: ids and nodes too).
//
//    /debug          the place one stands in: its things, objects, people
//                    and wires, with ids, where each stands and faces, and
//                    who made its model
//    /debug NAME     one of them, with its own wires
//    /wires [NAME]   the wires alone: the place's, or one thing's

import type { Link, LiveState, PresenceItem } from './live.ts';

export const DebugCommands = [
    { name: 'debug', usage: '/debug [name]', about: "the place's Debug view: its things, people and wires, with ids, where each stands, and who made its model; or one of them" },
    { name: 'wires', usage: '/wires [name]', about: "the place's connections: each thing a node drives to the room's node interface, players' chairs to their game; or one thing's" },
];

//  how busy a wire has been lately (live.ts busyOf): none to a stream
const BusyWords = ['idle', 'a little busy', 'busy', 'very busy', 'streaming'];

type Any = Record<string, unknown> & { id: string; type: string };

const round = (n: unknown) => (Math.round(Number(n) * 10) / 10).toString();
const where = (at: unknown, facing: unknown) => {
    const p = at as { x?: number; y?: number; z?: number } | undefined;
    if (!p || 'number' !== typeof p.x || 'number' !== typeof p.z) {
        return '';
    }
    const up = p.y && p.y > 0.05 ? `, ${round(p.y)} m up` : '';
    return ` at ${round(p.x)}, ${round(p.z)}${up}` + ('number' === typeof facing ? ` facing ${Math.round(facing)}°` : '');
};
const credit = (model: unknown) => {
    const c = (model as { credit?: { text?: unknown; licence?: unknown } } | undefined)?.credit;
    return c && 'string' === typeof c.text ? `; model: ${c.text}${'string' === typeof c.licence ? ` (${c.licence})` : ''}` : '';
};

//  A line typed (|text|, its slash or not) by the person |you|: the lines
//  answering it, or null when it's neither command
export function debugReply(view: LiveState, you: string, text: string): string[] | null {
    const line = text.trim().replace(/^\//, '');
    const space = line.search(/\s/);
    const name = (space < 0 ? line : line.slice(0, space)).toLowerCase();
    const rest = space < 0 ? '' : line.slice(space + 1).trim();
    if ('debug' !== name && 'wires' !== name) {
        return null;
    }
    const mine = view.presence.find(p => p.person === you && 'world' === p.source);
    const zone = mine && (view.entities.find(e => e.id === mine.place && 'zone' === e.type) as Any | undefined);
    if (!mine || !zone) {
        return ["You aren't standing anywhere in the world."];
    }
    const room = new Room(view, zone, mine);
    if (rest) {
        const found = room.find(rest);
        if (!found) {
            return [`Nothing here called ${rest}.`];
        }
        return 'wires' === name ? room.wiresOf(found.id, true) : [room.describe(found), ...room.wiresOf(found.id, false)];
    }
    return 'wires' === name ? room.wiresOf(null, true) : room.all();
}

class Room {
    private readonly byId = new Map<string, Any>();
    private readonly here: Any[];
    private readonly people: { item: PresenceItem; person: Any | undefined }[];
    private readonly links: Link[];
    private readonly zone: Any;
    private readonly mine: PresenceItem;

    constructor(view: LiveState, zone: Any, mine: PresenceItem) {
        this.zone = zone;
        this.mine = mine;
        for (const e of view.entities as unknown as Any[]) {
            this.byId.set(e.id, e);
        }
        this.here = (view.entities as unknown as Any[]).filter(e => e.zone === zone.id && 'zone' !== e.type && 'person' !== e.type);
        this.people = view.presence.filter(p => 'world' === p.source && p.place === zone.id).map(item => ({ item, person: this.byId.get(item.person) }));
        this.links = view.links.filter(l => l.zone === zone.id);
    }

    all(): string[] {
        const size = (this.zone.layout as { size?: { x: number; z: number; shape?: string } } | undefined)?.size;
        const shape = size?.shape && 'rectangle' !== size.shape ? ` ${size.shape}` : '';
        const lines = [`Debug: ${String(this.zone.title)} (${this.zone.id})${size ? `, ${round(size.x)} × ${round(size.z)} m${shape}` : ''}; you${where(this.mine.at, this.mine.facing)}.`];
        const built = this.here.filter(e => 'built' === e.type);
        const others = this.here.filter(e => 'built' !== e.type);
        if (built.length) {
            lines.push(`Things (${built.length}):`, ...built.map(e => '  ' + this.describe(e)));
        }
        if (others.length) {
            lines.push(`Objects and creatures (${others.length}):`, ...others.map(e => '  ' + this.describe(e)));
        }
        if (this.people.length) {
            lines.push(`People (${this.people.length}):`, ...this.people.map(p => '  ' + this.describePerson(p.item, p.person)));
        }
        lines.push(...this.wiresOf(null, true));
        return lines;
    }

    //  by the start of its name or label (an @ or not), or its id
    find(name: string): Any | null {
        const want = name.toLowerCase().replace(/^@/, '');
        const named = (e: Any | undefined) => String(e?.title ?? e?.label ?? '').toLowerCase().replace(/^@/, '');
        const people = this.people.map(p => p.person).filter((p): p is Any => !!p);
        const all = [...this.here, ...people];
        return all.find(e => e.id === name || e.id === `built:${name}`) ?? all.find(e => named(e) === want) ?? all.find(e => named(e).startsWith(want)) ?? null;
    }

    describe(e: Any): string {
        if ('person' === e.type) {
            const p = this.people.find(x => x.item.person === e.id);
            return p ? this.describePerson(p.item, e) : `${String(e.label)} (${e.id}), not here.`;
        }
        const parts = [`${this.nameOf(e.id)} (${e.id})${where(e.at, e.facing)}`];
        if (e.heldBy) {
            parts.push(`held by ${this.nameOf(String(e.heldBy))}`);
        }
        const nodes = [...new Set(this.links.filter(l => l.from === e.id).flatMap(l => l.nodes ?? (l.node ? [l.node] : [])))];
        if (nodes.length) {
            parts.push(`node${1 === nodes.length ? '' : 's'} ${nodes.join(', ')}`);
        }
        if ('string' === typeof e.game) {
            parts.push(`holds ${this.nameOf(e.game)}`);
        }
        const seats = Array.isArray(e.seats) ? e.seats.length : 0;
        if (seats) {
            const sitting = this.sittingOn(e.id);
            parts.push(`${seats} seat${1 === seats ? '' : 's'}, ${sitting.length ? 'sitting: ' + sitting.join(', ') : 'nobody sitting'}`);
        }
        const plays = e.plays as { game?: string; side?: string } | undefined;
        if (plays?.game) {
            parts.push(`a player's seat (${String(plays.side)}) at ${this.nameOf(plays.game)}`);
        }
        return parts.join('; ') + credit(e.model) + '.';
    }

    private describePerson(item: PresenceItem, person: Any | undefined): string {
        const name = String(person?.label ?? item.person);
        const seat = item.seat ? `, sitting on ${this.nameOf(`built:${item.seat.thing}`)}` : item.near ? `, by ${this.nameOf(item.near)}` : '';
        return `${name} (${item.person})${where(item.at, item.facing)}${seat}${credit(person?.model)}.`;
    }

    private sittingOn(id: string): string[] {
        return this.people.filter(p => p.item.seat && `built:${p.item.seat.thing}` === id).map(p => String(p.person?.label ?? p.item.person));
    }

    private nameOf(id: string): string {
        if (id.startsWith('iface:')) {
            return "the room's node interface";
        }
        if (id.startsWith('exit:')) {
            return `the way ${id.slice(5)}`;
        }
        const e = this.byId.get(id);
        return String(e?.title ?? e?.label ?? id);
    }

    //  |id|'s wires (all the place's when null), headed when |head|
    wiresOf(id: string | null, head: boolean): string[] {
        const list = this.links.filter(l => null === id || l.from === id || l.to === id);
        const lines = list.map(l => `  ${this.nameOf(l.from)} → ${this.nameOf(l.to)}: ${wireWords(l)}.`);
        if (!head) {
            return lines.length ? ['Wires:', ...lines] : [];
        }
        return lines.length ? [`Wires (${lines.length}):`, ...lines] : [null === id ? 'No wires here.' : `No wires to ${this.nameOf(id)}.`];
    }
}

//  What a wire is and how busy it has been, in words
export function wireWords(l: Link): string {
    if ('seat' === l.kind) {
        return `a player's seat${l.side ? ', ' + l.side : ''}`;
    }
    if ('cast' === l.kind) {
        return `what's played, cast to it, ${l.streaming ? 'streaming' : 'nobody playing'}`;
    }
    if ('serve' === l.kind) {
        return `its games and saves, from a game server, ${l.streaming ? 'in use' : 'nobody playing'}`;
    }
    if ('terminal' === l.kind) {
        return `a node terminal opening ${(l.nodes ?? []).join(', ') || 'no node'}`;
    }
    const busy = l.streaming ? 'streaming' : BusyWords[Math.max(0, Math.min(4, l.busy ?? 0))];
    const program = 'number' === typeof l.compute ? `; a program working ${l.compute} of 4${'number' === typeof l.rate ? `, ${l.rate} steps a minute` : ''}` : '';
    return `data from ${l.node ?? 'a node'}, ${busy}${program}`;
}

