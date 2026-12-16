//  People signed in to the hub (hub plan H13): a small profile per DID,
//  in the registry's database. Made at sign-in while the common space is
//  on; nothing else about the person is kept. Presence (whether they are
//  shown in the common space, H14) is off until they turn it on.

import { controlsOf, DefaultControls, type Controls } from './controls.ts';
import type { DatabaseSync } from 'node:sqlite';
import { voiceSettingsOf, type VoiceSettings } from './voice_words.ts';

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
    //  the deck they carry (looks.ts personDeck): a deck's name in the
    //  hub's library, "none", or null: the one carried by default
    deckFrom: string | null;
    //  whether opening a board from the hub signs them in there (signon.ts)
    signOn: boolean;
}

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
    deck_from?: string | null;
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
        deckFrom: row.deck_from ?? null,
        signOn: 0 !== row.sign_on,
    };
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

    //  The look they wear in 3D (null: chosen for them)
    setLookFrom(did: string, from: string | null): Profile | null {
        this.db.prepare('UPDATE profile SET look_from = ? WHERE did = ?').run(from, did);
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

    //  Forget them: the profile, their answers about BBSes, and every browser
    //  session they have
    remove(did: string): void {
        this.db.prepare('DELETE FROM profile WHERE did = ?').run(did);
        this.db.prepare('DELETE FROM profile_bbs WHERE did = ?').run(did);
        this.db.prepare('DELETE FROM web_session WHERE did = ?').run(did);
    }
}
