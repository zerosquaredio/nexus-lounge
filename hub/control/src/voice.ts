//  Voice in places (build_voice.md §2a): the hub's own LiveKit server
//  carries people's voices, one room a place; the hub only says who may be
//  in which room, by a pass (a LiveKit access token, signed here with the
//  key the server and the hub share, so nothing new is needed to make it).
//  A pass is for one person, for the room of the place they stand in, for
//  a few minutes: moving on, their browser asks for the next room's.
//  Nothing is recorded, by the server or here.

import { createHmac } from 'node:crypto';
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

//  The name a place's room has on the voice server
export const voiceRoomOf = (placeId: string): string => `place-${placeId}`;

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

    constructor(config: Pick<HubConfig, 'space'>, key: string, secret: string, now: () => number = Date.now) {
        this.url = config.space.voice.url.replace(/\/$/, '');
        this.key = key;
        this.secret = secret;
        this.now = now;
    }

    //  A pass for |who| (their DID, and the name shown for them) to the room
    //  of the place |placeId|: to hear and be heard there, nothing more (no
    //  data, no video, no say over the room)
    pass(who: { did: string; name: string }, placeId: string): VoicePass {
        const now = Math.floor(this.now() / 1000);
        const room = voiceRoomOf(placeId);
        const exp = now + PassSeconds;
        const token = signJwt(
            {
                iss: this.key,
                sub: who.did,
                name: who.name,
                nbf: now - 10,
                exp,
                video: {
                    room,
                    roomJoin: true,
                    canPublish: true,
                    canSubscribe: true,
                    canPublishData: false,
                    canPublishSources: ['microphone'],
                },
            },
            this.secret
        );
        return { url: this.url, room, token, expires: exp * 1000 };
    }
}
