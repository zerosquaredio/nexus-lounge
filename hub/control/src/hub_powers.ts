//  Who may act on the whole hub, and how far (hub plan H48 step 3, the
//  owner's 2026-12-18): the hub's admin chooses, in hub.json's
//  space.moderation.hubWide, which sets of people may kick (and respawn),
//  ban from the whole common space and turn someone's sound off on the
//  hub, each for how long at most. The admins may do all of it, for good.
//  By default, as before: the moderators' group (admins.moderators), with
//  bans of a week at most.
//
//      "space": { "moderation": { "hubWide": [
//          { "title": "moderator", "who": ["group:mods"], "kick": true, "ban": "7d", "silence": "forever" },
//          { "title": "sysop", "who": ["board:coolbbs/sysop"], "kick": true, "ban": "1d" }
//      ] } }

import { HubError } from './errors.ts';
import { parseDuration } from './moderation.ts';
import { buildSets } from './world.ts';

//  As hub.json gives it: a time ("30m", "12h", "7d" or "forever"), or
//  false (or left out) for none
export interface HubWideEntry {
    title: string;
    who: string[];
    kick: boolean;
    ban: string | false;
    silence: string | false;
}

//  What someone may do on the whole hub: a time limit for ban and silence
//  (null: for good; undefined: may not)
export interface HubPowers {
    title: string;
    kick: boolean;
    ban?: number | null;
    silence?: number | null;
}

export const AdminPowers: HubPowers = { title: 'admin', kick: true, ban: null, silence: null };

//  As before step 3: the moderators' group, kicking, banning for a week at
//  most and turning sound off for good
export function defaultHubWide(moderators: string): HubWideEntry[] {
    return [{ title: 'moderator', who: [`group:${moderators}`], kick: true, ban: '7d', silence: 'forever' }];
}

//  hub.json's space.moderation.hubWide, checked; null or left out: the default
export function checkHubWide(value: unknown, moderators: string): HubWideEntry[] {
    if (undefined === value || null === value) {
        return defaultHubWide(moderators);
    }
    const what = 'space.moderation.hubWide';
    if (!Array.isArray(value) || value.length > 20) {
        throw new HubError('config', `${what} is a list (at most 20) of { "title", "who": [ sets of people ], "kick", "ban", "silence" }`);
    }
    return value.map((raw, i) => {
        const at = `${what}[${i}]`;
        if (!raw || 'object' !== typeof raw || Array.isArray(raw)) {
            throw new HubError('config', `${at} is { "title", "who": [ sets of people ], "kick": true, "ban": "7d", "silence": "1d" }`);
        }
        const e = raw as Record<string, unknown>;
        const known = new Set(['title', 'who', 'kick', 'ban', 'silence']);
        const odd = Object.keys(e).find(k => !known.has(k));
        if (odd) {
            throw new HubError('config', `${at}: "${odd}" isn't a setting here (title, who, kick, ban, silence)`);
        }
        const title = undefined === e.title ? 'moderator' : e.title;
        if ('string' !== typeof title || !/^[\p{L}\p{N} '-]{1,40}$/u.test(title)) {
            throw new HubError('config', `${at}.title is a word or two, such as "moderator" (at most 40 letters)`);
        }
        const who = buildSets(e.who, `${at}.who`);
        if (!who.length) {
            throw new HubError('config', `${at}.who names at least one set of people`);
        }
        if (undefined !== e.kick && 'boolean' !== typeof e.kick) {
            throw new HubError('config', `${at}.kick is true or false`);
        }
        const lasting = (name: 'ban' | 'silence'): string | false => {
            const v = e[name];
            if (undefined === v || false === v) {
                return false;
            }
            if ('string' === typeof v) {
                try {
                    parseDuration(v);
                    return v;
                } catch {
                    // said below
                }
            }
            throw new HubError('config', `${at}.${name} is the longest it may last ("30m", "12h", "7d" or "forever"), or false`);
        };
        return { title, who, kick: true === e.kick, ban: lasting('ban'), silence: lasting('silence') };
    });
}

//  The longer of two limits (null: for good; undefined: none)
function longer(a: number | null | undefined, b: number | null | undefined): number | null | undefined {
    if (null === a || null === b) {
        return null;
    }
    if (undefined === a) {
        return b;
    }
    return undefined === b ? a : Math.max(a, b);
}

//  What someone in the sets |isIn| says they're in may do: every entry
//  they're in together, the longest of each limit; null if none
export function powersOf(entries: readonly HubWideEntry[], isIn: (sets: readonly string[]) => boolean): HubPowers | null {
    let p: HubPowers | null = null;
    for (const e of entries) {
        if (!isIn(e.who)) {
            continue;
        }
        const ban = false === e.ban ? undefined : parseDuration(e.ban);
        const silence = false === e.silence ? undefined : parseDuration(e.silence);
        p = p
            ? { title: p.title, kick: p.kick || e.kick, ban: longer(p.ban, ban), silence: longer(p.silence, silence) }
            : { title: e.title, kick: e.kick, ban, silence };
    }
    return p && (p.kick || undefined !== p.ban || undefined !== p.silence) ? p : null;
}

//  Whether |forMs| (null: for good) is within |limit|
export function within(limit: number | null | undefined, forMs: number | null): boolean {
    if (undefined === limit) {
        return false;
    }
    return null === limit || (null !== forMs && forMs <= limit);
}

//  A limit as said to people: "a week", "for good"
export function limitText(limit: number | null): string {
    if (null === limit) {
        return 'for good';
    }
    const units: [number, string][] = [[86_400_000, 'day'], [3_600_000, 'hour'], [60_000, 'minute']];
    for (const [ms, name] of units) {
        if (0 === limit % ms) {
            const n = limit / ms;
            return 7 === n && 'day' === name ? 'a week' : 1 === n ? `a${'hour' === name ? 'n' : ''} ${name}` : `${n} ${name}s`;
        }
    }
    return `${Math.round(limit / 60_000)} minutes`;
}

//  A limit as typed: "7d", "12h", "forever"
export function limitWord(limit: number | null): string {
    if (null === limit) {
        return 'forever';
    }
    return 0 === limit % 86_400_000 ? `${limit / 86_400_000}d` : 0 === limit % 3_600_000 ? `${limit / 3_600_000}h` : `${Math.ceil(limit / 60_000)}m`;
}
