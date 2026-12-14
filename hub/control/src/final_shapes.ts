//  Records under the final names (record_names.md §7) differ in shape from
//  the drafts where a Lexicon can't describe the draft: no decimals, so
//  distances and speeds are whole centimetres; no free keys, so maps are
//  lists of entries; and a type's `source` is `basedOn`. Each function
//  takes a record in its final shape and gives it in the draft shape the
//  hub's readers check, or null if it isn't the final shape. The fork's
//  core/atproto/shapes.js makes the final shapes.

import { obj } from './input.ts';

//  Whole centimetres, as metres; null if they aren't whole
function metres(v: unknown): number | null {
    return Number.isSafeInteger(v) ? (v as number) / 100 : null;
}

function pairInMetres(v: unknown): [number, number] | null {
    if (!Array.isArray(v) || 2 !== v.length) {
        return null;
    }
    const x = metres(v[0]);
    const z = metres(v[1]);
    return null === x || null === z ? null : [x, z];
}

//  A list of { [key]: K, [value]: V } as a map; null if it isn't one, is
//  longer than |max|, or names a key twice
function entries(v: unknown, key: string, value: string, max: number): Record<string, unknown> | null {
    if (!Array.isArray(v) || v.length > max) {
        return null;
    }
    const out: Record<string, unknown> = {};
    for (const raw of v) {
        const e = obj(raw);
        const k = e[key];
        if ('string' !== typeof k || Object.hasOwn(out, k) || !(value in e)) {
            return null;
        }
        out[k] = e[value];
    }
    return out;
}

//  A room (world.place): size and spots in centimetres, spots a list
export function placeFromFinal(value: unknown): Record<string, unknown> | null {
    const v = { ...obj(value) };
    if (undefined !== v.size) {
        const size = pairInMetres(v.size);
        if (!size) {
            return null;
        }
        v.size = size;
    }
    if (undefined !== v.spots) {
        const spots = entries(v.spots, 'spot', 'at', 16);
        if (!spots) {
            return null;
        }
        for (const [k, at] of Object.entries(spots)) {
            const xz = pairInMetres(at);
            if (!xz) {
                return null;
            }
            spots[k] = xz;
        }
        v.spots = spots;
    }
    //  its furniture: where each stands, and how high, in metres (a piece
    //  that doesn't say so plainly is left for the room's reading to drop)
    if (Array.isArray(v.furniture)) {
        v.furniture = v.furniture.map(f => {
            const e = { ...obj(f) };
            const at = pairInMetres(e.at);
            const up = undefined === e.up ? undefined : metres(e.up);
            //  its seats' places, centimetres to metres (one not three
            //  whole numbers left for the reading to refuse)
            const seats = Array.isArray(e.seats)
                ? e.seats.map(raw => {
                      const s = { ...obj(raw) };
                      const xyz = Array.isArray(s.at) && 3 === s.at.length ? s.at.map(metres) : null;
                      return { ...s, at: xyz && xyz.every(n => null !== n) ? xyz : null };
                  })
                : e.seats;
            return { ...e, at: at ?? null, ...(undefined === e.up ? {} : { up }), ...(undefined === e.seats ? {} : { seats }) };
        });
    }
    return v;
}

//  A live object (world.object): who a list, a mob's speed in cm/s, and
//  a mob that roams anywhere roaming ["*"]
export function objectFromFinal(value: unknown): Record<string, unknown> | null {
    const v = { ...obj(value) };
    if (undefined !== v.who) {
        const who = entries(v.who, 'action', 'sets', 20);
        if (!who) {
            return null;
        }
        v.who = who;
    }
    if (undefined !== v.mob) {
        const mob = { ...obj(v.mob) };
        //  anywhere is ["*"], so roams is always a list
        if (undefined !== mob.roams) {
            if (!Array.isArray(mob.roams)) {
                return null;
            }
            if (1 === mob.roams.length && '*' === mob.roams[0]) {
                mob.roams = 'any';
            }
        }
        if (undefined !== mob.speed) {
            const s = obj(mob.speed);
            const speed: Record<string, number> = {};
            for (const pace of ['walk', 'run']) {
                if (undefined === s[pace]) {
                    continue;
                }
                const m = metres(s[pace]);
                if (null === m) {
                    return null;
                }
                speed[pace] = m;
            }
            mob.speed = speed;
        }
        v.mob = mob;
    }
    return v;
}

//  A board's value type (asset.item, kind type): what it follows is basedOn
export function typeFromFinal(value: unknown): Record<string, unknown> {
    const { basedOn, source: _, ...rest } = obj(value);
    return undefined === basedOn ? rest : { ...rest, source: basedOn };
}
