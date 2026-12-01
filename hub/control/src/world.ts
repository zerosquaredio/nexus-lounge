//  Places in the common space, and who stands where (hub plan H23; see
//  docs/development/build_places.md). Stage 1: the places are the hub
//  admin's, in the settings (space.places); the first is the entryway,
//  where everyone first arrives and where the boards are. Each place has
//  its own chat room, so talk is heard only there; global channels
//  (space.channels) are heard from anywhere.
//
//  Someone is in the world while they have the hub's chat open (chat.ts):
//  they arrive in the entryway, at its entrance, or where they were if they
//  left less than ten minutes ago. They move by an exit (go), or within a
//  place by naming what to stand near (approach), from any view: the map,
//  the chat page, a BBS's door. Only the hub's moderators move other people,
//  and the person moved is told.
//
//  Kept in memory only: where people stand is never written anywhere.

import type { HubConfig } from './config.ts';
import { HubError } from './errors.ts';

export interface Exit {
    name: string;
    //  the place it leads to
    to: string;
}

export interface Place {
    id: string;
    title: string;
    description: string;
    room: string;
    exits: Exit[];
    entry: boolean;
    //  the mobs it takes (build_mobs.md §5): visiting mobs from none, its
    //  owner's own, or any; and how many visiting at once
    mobs: { visitors: MobVisitors; max: number };
}

export type MobVisitors = 'none' | 'own' | 'any';
export const DefaultPlaceMobs = { visitors: 'own' as MobVisitors, max: 5 };

export interface Channel {
    room: string;
    title: string;
}

//  Where someone stands
export interface Standing {
    place: string;
    //  what they stand near: "exit:<name>", an entity id, or null (the
    //  place's entrance)
    near: string | null;
    since: string;
}

//  Someone moved: arrived (from null), left (to null), went by an exit, or
//  stepped up to something within a place
export interface Move {
    did: string;
    from: Standing | null;
    to: Standing | null;
    //  the exit they left by, if they went by one
    exit: string | null;
    //  a moderator's DID or name, if one moved them
    by: string | null;
}

export const PlaceIdRe = /^[a-z0-9](?:[a-z0-9-]{0,22}[a-z0-9])?$/;
const RoomRe = /^#[a-z0-9_-]{1,32}$/;
const MaxPlaces = 50;
const MaxExits = 12;
const MaxChannels = 10;
const RememberMs = 10 * 60 * 1000;

const bad = (why: string) => new HubError('config', `space.places: ${why}`);
const word = (v: unknown, max: number): string | null =>
    'string' === typeof v && v.trim() && Array.from(v.trim()).length <= max ? v.trim() : null;

//  The places, as the settings give them: checked, with their rooms, and
//  each exit's way back added. Without any, one: the lounge, today's room
export function placesOf(config: HubConfig): Place[] {
    const given = (config.space as { places?: unknown }).places;
    if (undefined === given || (Array.isArray(given) && !given.length)) {
        return [
            {
                id: 'lounge',
                title: 'The Lounge',
                description: "The hub's common room. Doors to the boards line the walls.",
                room: config.space.chat.room,
                exits: [],
                entry: true,
                mobs: { ...DefaultPlaceMobs },
            },
        ];
    }
    if (!Array.isArray(given) || given.length > MaxPlaces) {
        throw bad(`a list of up to ${MaxPlaces} places`);
    }
    const places: Place[] = [];
    const backs: { from: string; to: string; name: string }[] = [];
    for (const [i, raw] of given.entries()) {
        const p = (raw && 'object' === typeof raw ? raw : {}) as Record<string, unknown>;
        const id = 'string' === typeof p.id ? p.id : '';
        if (!PlaceIdRe.test(id)) {
            throw bad(`place ${i + 1}'s id is up to 24 lower-case letters, digits and -`);
        }
        const title = word(p.title, 60);
        if (!title) {
            throw bad(`${id} needs a title of up to 60 characters`);
        }
        const description = undefined === p.description ? '' : word(p.description, 1000);
        if (null === description) {
            throw bad(`${id}'s description is up to 1000 characters`);
        }
        const room =
            undefined !== p.room ? String(p.room).toLowerCase() : 0 === i ? config.space.chat.room : `#p-${id}`;
        if (!RoomRe.test(room)) {
            throw bad(`${id}'s room is # and up to 32 lower-case letters, digits, - or _`);
        }
        const exits: Exit[] = [];
        for (const e of Array.isArray(p.exits) ? p.exits : undefined === p.exits ? [] : [null]) {
            const x = (e && 'object' === typeof e ? e : {}) as Record<string, unknown>;
            const name = word(x.name, 24)?.toLowerCase();
            const to = 'string' === typeof x.to ? x.to : '';
            if (!name || !PlaceIdRe.test(to)) {
                throw bad(`${id}'s exits each have a name (up to 24 characters) and the place they lead to`);
            }
            exits.push({ name, to });
            if (undefined !== x.back) {
                const back = word(x.back, 24)?.toLowerCase();
                if (!back) {
                    throw bad(`${id}'s exit ${name}: back is the name of the way back`);
                }
                backs.push({ from: to, to: id, name: back });
            }
        }
        const mobs = { ...DefaultPlaceMobs };
        if (undefined !== p.mobs) {
            const m = (p.mobs && 'object' === typeof p.mobs ? p.mobs : null) as Record<string, unknown> | null;
            const visitors = m?.visitors ?? mobs.visitors;
            const max = m?.max ?? mobs.max;
            if (
                !m ||
                !['none', 'own', 'any'].includes(visitors as string) ||
                !Number.isInteger(max) ||
                (max as number) < 0 ||
                (max as number) > 50
            ) {
                throw bad(`${id}'s mobs: { "visitors": "none" | "own" | "any", "max": 0 to 50 }`);
            }
            mobs.visitors = visitors as MobVisitors;
            mobs.max = max as number;
        }
        places.push({ id, title, description, room, exits, entry: 0 === i, mobs });
    }
    const byId = new Map(places.map(p => [p.id, p]));
    if (byId.size !== places.length) {
        throw bad('each place has an id of its own');
    }
    for (const b of backs) {
        byId.get(b.from)?.exits.push({ name: b.name, to: b.to });
    }
    for (const p of places) {
        for (const e of p.exits) {
            if (!byId.has(e.to)) {
                throw bad(`${p.id}'s exit ${e.name} leads to ${e.to}, which isn't a place`);
            }
        }
        if (new Set(p.exits.map(e => e.name)).size !== p.exits.length) {
            throw bad(`${p.id} has two exits called the same`);
        }
        if (p.exits.length > MaxExits) {
            throw bad(`${p.id} has more than ${MaxExits} exits`);
        }
    }
    //  every place can be reached from the entryway
    const reached = new Set([places[0]!.id]);
    for (let grew = true; grew; ) {
        grew = false;
        for (const p of places) {
            if (reached.has(p.id)) {
                for (const e of p.exits) {
                    if (!reached.has(e.to)) {
                        reached.add(e.to);
                        grew = true;
                    }
                }
            }
        }
    }
    const away = places.find(p => !reached.has(p.id));
    if (away) {
        throw bad(`${away.id} can't be reached from ${places[0]!.id}`);
    }
    return places;
}

export function channelsOf(config: HubConfig): Channel[] {
    const given = (config.space as { channels?: unknown }).channels;
    if (undefined === given) {
        return [];
    }
    if (!Array.isArray(given) || given.length > MaxChannels) {
        throw new HubError('config', `space.channels: a list of up to ${MaxChannels} channels`);
    }
    return given.map(raw => {
        const c = (raw && 'object' === typeof raw ? raw : {}) as Record<string, unknown>;
        const room = 'string' === typeof c.room ? c.room.toLowerCase() : '';
        const title = word(c.title, 60);
        if (!RoomRe.test(room) || !title) {
            throw new HubError('config', 'space.channels: each has a room (# and up to 32 letters) and a title');
        }
        return { room, title };
    });
}

//  Check the places and channels together: each room is used once
export function checkWorld(config: HubConfig): void {
    const rooms = [...placesOf(config).map(p => p.room), ...channelsOf(config).map(c => c.room)];
    if (new Set(rooms).size !== rooms.length) {
        throw new HubError('config', 'space.places and space.channels: each chat room is used once');
    }
}

//  Find an exit by its name, or by the start of one name only ("n")
export function findExit(place: Place, said: string): Exit | null {
    const want = said.trim().toLowerCase();
    if (!want) {
        return null;
    }
    const exact = place.exits.find(e => e.name === want);
    if (exact) {
        return exact;
    }
    const starts = place.exits.filter(e => e.name.startsWith(want));
    return 1 === starts.length ? starts[0]! : null;
}

export class World {
    places: Place[];
    channels: Channel[];
    byId: Map<string, Place>;
    entry: Place;
    where = new Map<string, Standing>();
    //  where people who left were, for a while
    left = new Map<string, { standing: Standing; at: number }>();
    listeners: ((m: Move) => void)[] = [];
    now: () => number;

    constructor(config: HubConfig, now: () => number = Date.now) {
        this.places = placesOf(config);
        this.channels = channelsOf(config);
        this.byId = new Map(this.places.map(p => [p.id, p]));
        this.entry = this.places[0]!;
        this.now = now;
    }

    onMove(listener: (m: Move) => void): void {
        this.listeners.push(listener);
    }

    private stamp(): string {
        return new Date(this.now()).toISOString();
    }

    private tell(m: Move): void {
        for (const l of this.listeners) {
            l(m);
        }
    }

    place(id: string): Place | null {
        return this.byId.get(id) ?? null;
    }

    //  Where someone would arrive now
    arrival(did: string): Standing {
        const was = this.left.get(did);
        if (was && this.now() - was.at < RememberMs && this.byId.has(was.standing.place)) {
            //  what they stood near may have gone: then the entrance
            return { place: was.standing.place, near: was.standing.near?.startsWith('exit:') ? was.standing.near : null, since: this.stamp() };
        }
        return { place: this.entry.id, near: null, since: this.stamp() };
    }

    //  Someone stepped into the world (their first chat connection opened)
    enter(did: string): Standing {
        const already = this.where.get(did);
        if (already) {
            return already;
        }
        const standing = this.arrival(did);
        this.left.delete(did);
        this.where.set(did, standing);
        this.tell({ did, from: null, to: standing, exit: null, by: null });
        return standing;
    }

    //  Someone left the world (their last chat connection closed)
    leave(did: string): void {
        const standing = this.where.get(did);
        if (!standing) {
            return;
        }
        this.where.delete(did);
        this.left.set(did, { standing, at: this.now() });
        for (const [k, at] of this.left) {
            if (this.now() - at.at >= RememberMs) {
                this.left.delete(k);
            }
        }
        this.tell({ did, from: standing, to: null, exit: null, by: null });
        this.forget(`person:${did}`, standing.place);
    }

    //  Nobody stands near something (a mob) that has gone from |place|
    forgetThing(id: string, place: string): void {
        this.forget(id, place);
    }

    //  Something (a mob) moved off within |place|: those standing by it
    //  stay where it was, by what it was by (|was|), or at the entrance
    //  if that was them
    leftBehind(id: string, place: string, was: string | null): void {
        this.forget(id, place, was);
    }

    //  Nobody stands near someone who has gone from |place|: they are left
    //  by |instead|, or at the entrance
    private forget(id: string, place: string, instead: string | null = null): void {
        for (const [other, s] of this.where) {
            if (s.place === place && s.near === id) {
                const near = instead === `person:${other}` ? null : instead;
                const to = { ...s, near, since: this.stamp() };
                this.where.set(other, to);
                this.tell({ did: other, from: s, to, exit: null, by: null });
            }
        }
    }

    roomOf(did: string): string | null {
        const s = this.where.get(did);
        return s ? (this.byId.get(s.place)?.room ?? null) : null;
    }

    //  Every room someone in the world may talk in: their place's, and the
    //  channels
    roomsFor(did: string): string[] {
        const room = this.roomOf(did);
        return [...(room ? [room] : []), ...this.channels.map(c => c.room)];
    }

    //  Go by an exit of the place they're in. Returns what to tell them if
    //  they can't
    go(did: string, exitName: string): string | null {
        const s = this.where.get(did);
        if (!s) {
            return "You're not in the world: open the chat to step in.";
        }
        const here = this.byId.get(s.place)!;
        const exit = findExit(here, exitName);
        if (!exit) {
            const names = here.exits.map(e => e.name);
            return names.length
                ? `There's no exit called ${exitName.trim().slice(0, 24)}. The ways out: ${names.join(', ')}.`
                : 'There is no way out of here but leaving.';
        }
        this.moveTo(did, exit.to, null, exit.name, null);
        return null;
    }

    //  Step up to something in the place they're in: |near| an id that
    //  |present| (the place's shown people, leaves, objects) holds, an exit
    //  ("exit:<name>"), or null for the entrance
    approach(did: string, near: string | null, present: ReadonlySet<string>): string | null {
        const s = this.where.get(did);
        if (!s) {
            return "You're not in the world: open the chat to step in.";
        }
        const here = this.byId.get(s.place)!;
        if (near === `person:${did}`) {
            return "You're already there.";
        }
        if (null !== near && !(near.startsWith('exit:') ? here.exits.some(e => `exit:${e.name}` === near) : present.has(near))) {
            return "That isn't here.";
        }
        if (s.near === near) {
            return null;
        }
        const to = { ...s, near, since: this.stamp() };
        this.where.set(did, to);
        this.tell({ did, from: s, to, exit: null, by: null });
        return null;
    }

    //  A moderator moves someone: to |placeId| (or where they are), near
    //  |near|. Returns why not, if not
    move(did: string, placeId: string | null, near: string | null, by: string): string | null {
        const s = this.where.get(did);
        if (!s) {
            return "They aren't in the world.";
        }
        const to = placeId ?? s.place;
        if (!this.byId.has(to)) {
            return `There's no place called ${to}.`;
        }
        this.moveTo(did, to, near, null, by);
        return null;
    }

    private moveTo(did: string, placeId: string, near: string | null, exit: string | null, by: string | null): void {
        const s = this.where.get(did)!;
        const there = this.byId.get(placeId)!;
        //  by an exit: they stand by the way back, if there is one
        let arriving = near;
        if (exit && placeId !== s.place) {
            const back = there.exits.find(e => e.to === s.place);
            arriving = back ? `exit:${back.name}` : null;
        }
        const to: Standing = { place: placeId, near: arriving, since: this.stamp() };
        this.where.set(did, to);
        this.tell({ did, from: s, to, exit, by });
        if (placeId !== s.place) {
            this.forget(`person:${did}`, s.place);
        }
    }
}
