//  People signed in to the hub (hub plan H13): a small profile per DID,
//  in the registry's database. Made at sign-in while the common space is
//  on; nothing else about the person is kept. Presence (whether they are
//  shown in the common space, H14) is off until they turn it on.

import { controlsOf, DefaultControls, type Controls } from './controls.ts';
import type { DatabaseSync } from 'node:sqlite';
import { voiceSettingsOf, type VoiceSettings } from './voice_words.ts';
import { isPart, MaxParts } from '../web/look_options.js';

export interface Profile {
    did: string;
    handle: string | null;
    createdAt: string;
    signedInAt: string;
    presence: boolean;
    //  whether the map shows their Bluesky picture (pictures.ts)
    picture: boolean;
    //  the board whose portrait they chose for the map instead
    //  (member_assets.ts), or null
    portraitFrom: string | null;
    //  the look they wear in 3D (looks.ts personLook): "hub" (the hub's
    //  default), "board:<name>", "offer:<sha256>" (one the hub offers), or
    //  null: their first confirmed board's, else the hub's
    lookFrom: string | null;
    //  how tall their look is drawn, in centimetres, whatever its file
    //  says (null: as made; a plain figure, fitted to the person's box)
    lookHeight: number | null;
    //  what they chose of their look's options (web/look_options.js): a
    //  choice for each option in the order its file gives them, 0 its
    //  default; null: all as made. Cleared when they wear another look
    lookOptions: number[] | null;
    //  its parts' colours (web/look_colours.js): its file's materials, by
    //  name, each #rrggbb; null: all as made. Cleared as its options are
    lookColours: Record<string, string> | null;
    //  the deck they carry (looks.ts personDeck): a deck's name in the
    //  hub's library, "none", or null: the one carried by default
    deckFrom: string | null;
    //  where on them a cable goes in as they use something (null: their
    //  deck, or their hand where they carry none)
    plug: Plug | null;
    //  whether opening a board from the hub signs them in there (signon.ts)
    signOn: boolean;
}

//  Where on someone a cable may go in: their deck, their hand, a port
//  behind the ear or at the back of the neck; or no cable
export const Plugs = ['deck', 'hand', 'ear', 'neck', 'none'] as const;
export type Plug = (typeof Plugs)[number];

//  What someone wears, as their profile keeps it: put on whole, and back
//  (building_figures.ts wear)
export type Wearing = Pick<Profile, 'lookFrom' | 'lookHeight' | 'lookOptions' | 'lookColours' | 'deckFrom'>;

interface ProfileRow {
    did: string;
    handle: string | null;
    created_at: string;
    signed_in_at: string;
    presence: number;
    picture: number;
    portrait_from: string | null;
    look_from?: string | null;
    look_height?: number | null;
    look_options?: string | null;
    look_colours?: string | null;
    deck_from?: string | null;
    plug?: string | null;
    sign_on: number;
}

function toProfile(row: ProfileRow): Profile {
    return {
        did: row.did,
        handle: row.handle,
        createdAt: row.created_at,
        signedInAt: row.signed_in_at,
        presence: 1 === row.presence,
        picture: 0 !== row.picture,
        portraitFrom: row.portrait_from ?? null,
        lookFrom: row.look_from ?? null,
        lookHeight: row.look_height ?? null,
        lookOptions: lookOptionsOf(row.look_options),
        lookColours: lookColoursOf(row.look_colours),
        deckFrom: row.deck_from ?? null,
        plug: Plugs.find(p => p === row.plug) ?? null,
        signOn: 0 !== row.sign_on,
    };
}

//  How many options a look may give its wearer, and choices each
export const MaxLookOptions = 16;
export const MaxLookChoices = 8;

//  |given|, read where it's a JSON text; undefined where it can't be
function readJson(given: unknown): unknown {
    if ('string' !== typeof given) {
        return given;
    }
    try {
        return JSON.parse(given);
    } catch {
        return undefined;
    }
}

//  Parts' colours as kept or sent: {part: #rrggbb}; null where it isn't
export function lookColoursOf(given: unknown): Record<string, string> | null {
    const list = readJson(given);
    if (!list || 'object' !== typeof list || Array.isArray(list)) {
        return null;
    }
    const parts = Object.entries(list);
    return parts.length <= MaxParts && parts.every(([p, c]) => isPart(p) && 'string' === typeof c && /^#[0-9a-f]{6}$/.test(c)) ? (Object.fromEntries(parts) as Record<string, string>) : null;
}

//  A list of choices as kept or sent: whole numbers, each a choice of its
//  option; null where it isn't one
export function lookOptionsOf(given: unknown): number[] | null {
    const list = readJson(given);
    if (!Array.isArray(list) || list.length > MaxLookOptions || !list.every(n => Number.isInteger(n) && n >= 0 && n < MaxLookChoices)) {
        return null;
    }
    return list as number[];
}

//  the heights a look may be drawn at, in centimetres
export const MinLookHeight = 30;
export const MaxLookHeight = 250;

export class Profiles {
    db: DatabaseSync;
    now: () => Date;

    constructor(db: DatabaseSync, now: () => Date = () => new Date()) {
        this.db = db;
        this.now = now;
    }

    //  Someone signed in: their profile, made the first time. The handle
    //  is the one they signed in with, kept only to show it
    signedIn(identity: { did: string; handle: string | null }): Profile {
        const at = this.now().toISOString();
        //  a handle is one account's: whoever had it before gave it up
        if (identity.handle) {
            this.db.prepare('UPDATE profile SET handle = NULL WHERE handle = ? COLLATE NOCASE AND did <> ?').run(identity.handle, identity.did);
        }
        this.db
            .prepare(
                `INSERT INTO profile (did, handle, created_at, signed_in_at) VALUES (?, ?, ?, ?)
                 ON CONFLICT (did) DO UPDATE SET handle = excluded.handle, signed_in_at = excluded.signed_in_at`
            )
            .run(identity.did, identity.handle, at, at);
        return this.get(identity.did) as Profile;
    }

    get(did: string): Profile | null {
        const row = this.db.prepare('SELECT * FROM profile WHERE did = ?').get(did) as ProfileRow | undefined;
        return row ? toProfile(row) : null;
    }

    //  Whoever last signed in here with |handle| (no @), if anyone: for
    //  naming someone not present (H48's /unban @ana.bsky.social). The
    //  handle as they last signed in with it, so not proof it's still theirs
    didOfHandle(handle: string): string | null {
        const row = this.db
            .prepare('SELECT did FROM profile WHERE handle = ? COLLATE NOCASE ORDER BY signed_in_at DESC LIMIT 1')
            .get(handle.replace(/^@/, '')) as { did: string } | undefined;
        return row?.did ?? null;
    }

    setPresence(did: string, on: boolean): Profile | null {
        this.db.prepare('UPDATE profile SET presence = ? WHERE did = ?').run(on ? 1 : 0, did);
        return this.get(did);
    }

    setSignOn(did: string, on: boolean): Profile | null {
        this.db.prepare('UPDATE profile SET sign_on = ? WHERE did = ?').run(on ? 1 : 0, did);
        return this.get(did);
    }

    //  Their controls (controls.ts), or the defaults; saved checked, null
    //  to go back to the defaults
    controls(did: string): Controls {
        const row = this.db.prepare('SELECT controls FROM profile WHERE did = ?').get(did) as { controls: string | null } | undefined;
        if (row?.controls) {
            try {
                return controlsOf(row.controls);
            } catch {
                //  kept by an older hub: the defaults
            }
        }
        return structuredClone(DefaultControls) as Controls;
    }

    setControls(did: string, raw: string | null): Controls {
        const checked = null === raw ? null : controlsOf(raw);
        this.db.prepare('UPDATE profile SET controls = ? WHERE did = ?').run(checked ? JSON.stringify(checked) : null, did);
        return checked ?? (structuredClone(DefaultControls) as Controls);
    }

    //  Their choices about voice (voice_words.ts), or the defaults
    voice(did: string): VoiceSettings {
        const row = this.db.prepare('SELECT voice FROM profile WHERE did = ?').get(did) as { voice: string | null } | undefined;
        try {
            return voiceSettingsOf(row?.voice ? JSON.parse(row.voice) : null);
        } catch {
            return voiceSettingsOf(null);
        }
    }

    setVoice(did: string, given: Partial<VoiceSettings>): VoiceSettings {
        const next = voiceSettingsOf({ ...this.voice(did), ...given });
        this.db.prepare('UPDATE profile SET voice = ? WHERE did = ?').run(JSON.stringify(next), did);
        return next;
    }

    //  Their Bluesky picture on the map, or a dot; either way, no board's
    //  portrait
    setPicture(did: string, on: boolean): Profile | null {
        this.db.prepare('UPDATE profile SET picture = ?, portrait_from = NULL WHERE did = ?').run(on ? 1 : 0, did);
        return this.get(did);
    }

    //  A board's portrait on the map instead. Their Bluesky picture is
    //  turned off with it, so if the board's claim ends they are a dot,
    //  not drawn with the picture they chose against
    setPortraitFrom(did: string, bbs: string): Profile | null {
        this.db.prepare('UPDATE profile SET picture = 0, portrait_from = ? WHERE did = ?').run(bbs, did);
        return this.get(did);
    }

    //  The look they wear in 3D (null: chosen for them), and what they chose
    //  of its options and its parts' colours (null: as made); either left
    //  out, what they had of the look they wore if it's the same one, else
    //  cleared
    setLookFrom(did: string, from: string | null, options?: number[] | null, colours?: Record<string, string> | null): Profile | null {
        const now = this.get(did);
        const had = now?.lookFrom === from ? now : null;
        return now && this.wear(did, {
            ...now,
            lookFrom: from,
            lookOptions: undefined === options ? (had?.lookOptions ?? null) : options,
            lookColours: undefined === colours ? (had?.lookColours ?? null) : colours,
        });
    }

    //  All of what they wear, at once
    wear(did: string, w: Wearing): Profile | null {
        const options = lookOptionsOf(w.lookOptions);
        const colours = lookColoursOf(w.lookColours);
        this.db
            .prepare('UPDATE profile SET look_from = ?, look_height = ?, look_options = ?, look_colours = ?, deck_from = ? WHERE did = ?')
            .run(w.lookFrom, w.lookHeight, options?.some(Boolean) ? JSON.stringify(options) : null, colours && Object.keys(colours).length ? JSON.stringify(colours) : null, w.deckFrom, did);
        return this.get(did);
    }

    //  How tall their look is drawn, in centimetres (null: as made)
    setLookHeight(did: string, cm: number | null): Profile | null {
        const height = null === cm ? null : Math.round(Math.max(MinLookHeight, Math.min(MaxLookHeight, cm)));
        this.db.prepare('UPDATE profile SET look_height = ? WHERE did = ?').run(height, did);
        return this.get(did);
    }

    //  The deck they carry (null: the default)
    setDeckFrom(did: string, from: string | null): Profile | null {
        this.db.prepare('UPDATE profile SET deck_from = ? WHERE did = ?').run(from, did);
        return this.get(did);
    }

    //  Where a cable goes in on them (null: the default)
    setPlug(did: string, plug: Plug | null): Profile | null {
        this.db.prepare('UPDATE profile SET plug = ? WHERE did = ?').run(plug, did);
        return this.get(did);
    }

    //  Forget them: the profile, their answers about BBSes, and every browser
    //  session they have
    remove(did: string): void {
        this.db.prepare('DELETE FROM profile WHERE did = ?').run(did);
        this.db.prepare('DELETE FROM profile_bbs WHERE did = ?').run(did);
        this.db.prepare('DELETE FROM web_session WHERE did = ?').run(did);
    }
}
