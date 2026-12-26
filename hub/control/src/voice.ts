//  Voice in places (build_voice.md §2a): the hub's own LiveKit server
//  carries people's voices, one room a place; the hub only says who may be
//  in which room, by a pass (a LiveKit access token, signed here with the
//  key the server and the hub share, so nothing new is needed to make it).
//  A pass is for one person, for the room of the place they stand in, for
//  a few minutes: moving on, their browser asks for the next room's. The
//  hub doesn't leave it to the browser to go: every few seconds it looks in
//  each room (the server's own API, by a token only the hub can sign) and
//  sends out anyone no longer let be there (moved on, out of the world,
//  kept out, blocked or banned). Nothing is recorded, by the server or here.
//
//  Screens (build_hub_areas.md, the arcade): what someone plays at a
//  terminal, cast to a screen on the wall, goes the same way, in a room of
//  its own beside the place's voices (so watching needs no voice, and voice
//  carries no pictures). Those there watch; only who holds a terminal casts.

import { createHmac, randomBytes } from 'node:crypto';
import type { HubConfig } from './config.ts';

//  the key and secret the voice server was given (its keys: setting),
//  from the hub's secrets file, never hub.json
export const VoiceKeyEnv = 'HUB_VOICE_KEY';
export const VoiceSecretEnv = 'HUB_VOICE_SECRET';
//  LiveKit wants a secret of 32 characters or more
export const MinVoiceSecret = 32;
//  how long a pass lets someone join with (once in, they stay till they
//  leave or are sent out)
export const PassSeconds = 10 * 60;
//  how often each room is looked in (ms)
export const SweepMs = 3000;
//  the hub's own tokens for the server's API, short-lived
const AdminSeconds = 60;

//  The name a place's room has on the voice server, and the place a room
//  is for (null: not one of the hub's)
//  the mic, as the server's API names a track's source (its pass says
//  'microphone')
const SourceMicrophone = 'MICROPHONE';
export const voiceRoomOf = (placeId: string): string => `place-${placeId}`;
export const placeOfRoom = (room: string): string | null => (room.startsWith('place-') ? room.slice(6) : null);
//  the room of a place's screens, and back
export const screensRoomOf = (placeId: string): string => `screens-${placeId}`;
export const placeOfScreens = (room: string): string | null => (room.startsWith('screens-') ? room.slice(8) : null);
//  Who's in a room of screens, from their identity there: someone casting
//  (cast:DID, one each), or watching (watch:DID#n, one a page they have open)
export const castIdentity = (did: string): string => `cast:${did}`;
export function screensWho(identity: string): { did: string; casts: boolean } | null {
    const m = /^(cast|watch):(did:[^#]+)(#[0-9a-z]+)?$/.exec(identity);
    return m ? { did: m[2]!, casts: 'cast' === m[1] } : null;
}

//  how the hub asks the server: a method of its RoomService, with a body
export type VoiceApi = (method: string, body: object, token: string) => Promise<unknown>;

//  The voice server's name, from its address (voice.hub.example), where
//  voice is on; Caddy serves it and makes its certificate
export function voiceHost(config: Pick<HubConfig, 'space'>): string | null {
    const v = config.space.voice;
    if (!v.enabled) {
        return null;
    }
    try {
        return new URL(v.url).hostname.toLowerCase();
    } catch {
        return null;
    }
}

const b64url = (b: Buffer | string): string => Buffer.from(b).toString('base64url');

//  A JWT signed with HMAC-SHA256, as LiveKit's tokens are
export function signJwt(payload: object, secret: string): string {
    const head = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const body = b64url(JSON.stringify(payload));
    const sig = createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url');
    return `${head}.${body}.${sig}`;
}

export interface VoicePass {
    //  where the browser reaches the voice server
    url: string;
    room: string;
    token: string;
    //  when the pass stops letting them join (ms since 1970)
    expires: number;
}

export class Voice {
    readonly url: string;
    private readonly key: string;
    private readonly secret: string;
    private readonly now: () => number;
    private readonly api: VoiceApi;
    private sweeping = false;

    //  |api|: how the server is asked (its Twirp API, on 127.0.0.1, by default)
    constructor(config: Pick<HubConfig, 'space'>, key: string, secret: string, now: () => number = Date.now, api?: VoiceApi) {
        this.url = config.space.voice.url.replace(/\/$/, '');
        this.key = key;
        this.secret = secret;
        this.now = now;
        const local = `http://127.0.0.1:${config.space.voice.port}`;
        this.api =
            api ??
            (async (method, body, token) => {
                const res = await fetch(`${local}/twirp/livekit.RoomService/${method}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                    body: JSON.stringify(body),
                    signal: AbortSignal.timeout(5000),
                });
                if (!res.ok) {
                    throw new Error(`the voice server answered ${res.status} to ${method}`);
                }
                return res.json();
            });
    }

    //  The hub's own token for the server's API: to list rooms and, in one
    //  room (or none: listing), to see and send out who's in it
    private adminToken(room?: string): string {
        const now = Math.floor(this.now() / 1000);
        return signJwt({ iss: this.key, sub: 'hub', nbf: now - 10, exp: now + AdminSeconds, video: { roomList: true, roomAdmin: true, ...(room ? { room } : {}) } }, this.secret);
    }

    //  The hub's rooms on the server, and who's in each (their DIDs), and
    //  those of them who may be heard there now (|placeOf|: which rooms,
    //  the voices' or the screens')
    async rooms(placeOf: (room: string) => string | null = placeOfRoom): Promise<{ room: string; place: string; people: string[]; heard: string[] }[]> {
        const listed = (await this.api('ListRooms', {}, this.adminToken())) as { rooms?: { name?: string }[] };
        const out = [];
        for (const r of listed.rooms ?? []) {
            const place = r.name ? placeOf(r.name) : null;
            if (!r.name || !place) {
                continue;
            }
            const who = (await this.api('ListParticipants', { room: r.name }, this.adminToken(r.name))) as {
                participants?: { identity?: string; permission?: { canPublish?: boolean; can_publish?: boolean } }[];
            };
            const all = who.participants ?? [];
            out.push({
                room: r.name,
                place,
                people: all.map(p => p.identity ?? '').filter(Boolean),
                //  (the server names fields as its protocol does, can_publish,
                //  and leaves out what's false: only true counts)
                heard: all.filter(p => p.identity && true === (p.permission?.can_publish ?? p.permission?.canPublish)).map(p => p.identity!),
            });
        }
        return out;
    }

    //  |did| sent out of |room|
    async remove(room: string, did: string): Promise<void> {
        await this.api('RemoveParticipant', { room, identity: did }, this.adminToken(room));
    }

    //  |did| in |room| no longer heard, still hearing (a sound ban,
    //  build_voice.md §2f): what they send stops at once
    //  (|heard|: true, heard again, the ban lifted)
    async silence(room: string, did: string, heard = false): Promise<void> {
        await this.api(
            'UpdateParticipant',
            {
                room,
                identity: did,
                permission: { canSubscribe: true, canPublish: heard, canPublishData: false, ...(heard ? { canPublishSources: [SourceMicrophone] } : {}) },
            },
            this.adminToken(room)
        );
    }

    //  Each room looked in, and anyone |mayStay| says may not be in its
    //  place sent out; anyone |mayTalk| says may not be heard there,
    //  silenced; returns who went (a look still running is let be)
    async sweep(
        mayStay: (did: string, placeId: string) => boolean,
        log: (line: string) => void = () => {},
        mayTalk: (did: string, placeId: string) => boolean = () => true
    ): Promise<{ room: string; did: string }[]> {
        if (this.sweeping) {
            return [];
        }
        this.sweeping = true;
        const out: { room: string; did: string }[] = [];
        try {
            for (const r of await this.rooms()) {
                for (const did of r.people) {
                    if (!mayStay(did, r.place)) {
                        await this.remove(r.room, did);
                        out.push({ room: r.room, did });
                        log(`voice: ${did} sent out of ${r.room}`);
                    } else if (r.heard.includes(did) && !mayTalk(did, r.place)) {
                        await this.silence(r.room, did);
                        log(`voice: ${did} silenced in ${r.room}`);
                    } else if (!r.heard.includes(did) && mayTalk(did, r.place)) {
                        //  the ban lifted while they stayed: heard again
                        await this.silence(r.room, did, true);
                        log(`voice: ${did} heard again in ${r.room}`);
                    }
                }
            }
        } finally {
            this.sweeping = false;
        }
        return out;
    }

    //  The same for the places' screens: anyone |mayStay| says may no longer
    //  watch, or cast, there sent out
    async sweepScreens(mayStay: (did: string, placeId: string, casts: boolean) => boolean, log: (line: string) => void = () => {}): Promise<void> {
        for (const r of await this.rooms(placeOfScreens)) {
            for (const identity of r.people) {
                const who = screensWho(identity);
                if (!who || !mayStay(who.did, r.place, who.casts)) {
                    await this.remove(r.room, identity);
                    log(`screens: ${identity} sent out of ${r.room}`);
                }
            }
        }
    }

    //  A pass to the room of |placeId|'s screens: to watch what's cast there,
    //  or, casting, to send one's own picture and see nobody's
    screensPass(who: { did: string; name: string }, placeId: string, casts: boolean): VoicePass {
        return this.signed(casts ? castIdentity(who.did) : `watch:${who.did}#${randomBytes(6).toString('hex')}`, who.name, screensRoomOf(placeId), {
            canPublish: casts,
            canSubscribe: !casts,
            canPublishData: false,
            ...(casts ? { canPublishSources: ['camera'] } : {}),
        });
    }

    //  A pass for |who| (their DID, and the name shown for them) to the room
    //  of the place |placeId|: to hear and be heard there, nothing more (no
    //  data, no video, no say over the room)
    //  |heard|: false, to hear only (a sound ban there, §2f)
    pass(who: { did: string; name: string }, placeId: string, heard = true): VoicePass {
        return this.signed(who.did, who.name, voiceRoomOf(placeId), {
            canPublish: heard,
            canSubscribe: true,
            canPublishData: false,
            canPublishSources: ['microphone'],
        });
    }

    //  A pass into |room| as |identity|, for what |may| allows there
    private signed(identity: string, name: string, room: string, may: object): VoicePass {
        const now = Math.floor(this.now() / 1000);
        const exp = now + PassSeconds;
        const token = signJwt(
            {
                iss: this.key,
                sub: identity,
                name,
                nbf: now - 10,
                exp,
                video: { room, roomJoin: true, ...may },
            },
            this.secret
        );
        return { url: this.url, room, token, expires: exp * 1000 };
    }
}
