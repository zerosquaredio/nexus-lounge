//  Moderation in Resonite's words (hub plan H48, resonite_review.md §21):
//  kick, ban, unban, silence, unsilence and respawn, typed in the world
//  (the chat page, a board's door) as /kick Ana, /ban Ana 7d spam. Here,
//  reading what was typed; site.ts decides what it may do, by where the one
//  typing has the say.

import { plain } from './input.ts';

export const ModerateVerbs = ['kick', 'ban', 'unban', 'silence', 'unsilence', 'respawn', 'role'] as const;
export type ModerateVerb = (typeof ModerateVerbs)[number];

export function isModerateVerb(value: unknown): value is ModerateVerb {
    return (ModerateVerbs as readonly unknown[]).includes(value);
}

//  What a moderation act came to: what to tell the one who asked
export interface Act {
    status: number;
    body: { said?: string; error?: string; [more: string]: unknown };
}

export function done(said: string, more: Record<string, unknown> = {}): Act {
    return { status: 200, body: { said, ...more } };
}

export function refused(status: number, error: string): Act {
    return { status, body: { error } };
}

//  Someone who may be named: their live model id (person:did:…) and the
//  name they're shown by
export interface Named {
    id: string;
    label: string;
}

//  Whom |text| starts with, among |people|: the longest name that starts
//  it (so "bob via coolbbs" beats "bob"), with or without the @, as a
//  board's door matches names; and what follows
export function findNamed(people: Named[], text: string): { person: Named; rest: string } | null {
    const said = text.trim();
    const lower = said.toLowerCase();
    let best: { person: Named; length: number } | null = null;
    for (const person of people) {
        for (const name of [person.label, person.label.replace(/^@/, '')]) {
            const n = name.toLowerCase();
            if (n && (lower === n || lower.startsWith(`${n} `)) && (!best || n.length > best.length)) {
                best = { person, length: n.length };
            }
        }
    }
    return best ? { person: best.person, rest: said.slice(best.length).trim() } : null;
}

const TimeRe = /^(?:\d{1,4}[mhd]|forever)$/i;
const DidRe = /^did:[a-z]+:[a-zA-Z0-9._:%-]{1,200}$/;
const HandleRe = /^@?([a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*$/i;

//  Resonite's roles, as far as ours go (H48 step 6): a spectator may not
//  build; a guest is as anyone (lifting spectator, and a place's own
//  moderator and builder); builder and moderator, in an owner's place
export const Roles = ['spectator', 'guest', 'builder', 'moderator'] as const;
export type Role = (typeof Roles)[number];

export interface Asked {
    verb: ModerateVerb;
    //  /role's role
    role?: Role;
    //  /silence NAME soft: starts silenced, a place's moderators letting
    //  them be heard there (Resonite's mute ban)
    soft?: boolean;
    //  person:did:…
    person: string;
    //  as it was typed, if it was: 30m, 12h, 7d, forever
    forText: string | null;
    reason: string;
}

//  /VERB NAME [TIME] [REASON]: NAME one of |people| (as shown), or a DID,
//  or an @handle |didOf| knows. TIME is 30m, 12h, 7d or forever. Unless
//  it's a ban or a silence, nothing may follow the name
export function parseModerate(
    verb: ModerateVerb,
    text: string,
    people: Named[],
    didOf: (handle: string) => string | null
): Asked | { error: string } {
    const said = plain(text);
    if (!said) {
        return { error: usage(verb) };
    }
    let person: string | null = null;
    let rest = '';
    const found = findNamed(people, said);
    if (found) {
        person = found.person.id;
        rest = found.rest;
    } else {
        const [first = '', ...more] = said.split(/\s+/);
        if (DidRe.test(first)) {
            person = `person:${first}`;
        } else if (HandleRe.test(first)) {
            const did = didOf(first.replace(/^@/, ''));
            if (!did) {
                return { error: `Nobody here is called ${first}, and the hub doesn't know that handle.` };
            }
            person = `person:${did}`;
        } else {
            return { error: `Nobody here is called ${said.split(/\s+/)[0]}. ${usage(verb)}` };
        }
        rest = more.join(' ');
    }
    const words = rest.split(/\s+/).filter(Boolean);
    let role: Role | undefined;
    if ('role' === verb) {
        role = Roles.find(r => r === words[0]?.toLowerCase());
        if (!role) {
            return { error: usage(verb) };
        }
        words.shift();
    }
    const soft = 'silence' === verb && 'soft' === words[0]?.toLowerCase();
    if (soft) {
        words.shift();
    }
    const timed = 'ban' === verb || 'silence' === verb || 'spectator' === role;
    let forText: string | null = null;
    if (timed && words.length && TimeRe.test(words[0]!)) {
        forText = words.shift()!.toLowerCase();
    }
    if (!timed && words.length) {
        return { error: usage(verb) };
    }
    return { verb, person, forText, reason: words.join(' ').slice(0, 300), ...(role ? { role } : {}), ...(soft ? { soft } : {}) };
}

//  How each is typed
export function usage(verb: ModerateVerb): string {
    return {
        kick: '/kick NAME: send them out of the place (the hub\'s moderators: to the entryway).',
        ban: '/ban NAME [30m|12h|7d|forever] [why]: keep them out (for good unless a time is given).',
        unban: '/unban NAME: let them back in (NAME as shown, a @handle or a DID).',
        silence: '/silence NAME [soft] [1h|1d|7d|forever] [why]: turn their sound off (soft: on the whole hub, where a place\'s moderators may let them be heard).',
        unsilence: '/unsilence NAME: let them be heard again.',
        respawn: '/respawn NAME: put them back where one comes in.',
        role: '/role NAME spectator [1h|1d|7d|forever] [why]: they may look and play, not build; /role NAME guest lifts it. Owners: /role NAME builder or moderator here.',
    }[verb];
}
