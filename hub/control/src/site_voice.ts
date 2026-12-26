//  Speaking in the shared world (build_voice.md): passes into voice rooms, what was
//  said written down, and one's voice settings.
import type { ServerResponse } from 'node:http';
import { HubError } from './errors.ts';
import { hearsSaid } from './live.ts';
import { soundSaid } from './place_sound.ts';
import { isDid } from './rules.ts';
import type { WebSession } from './signin.ts';
import { MaxNear, MaxSaidSent, MaxSpokenBytes, MaxSpokenLine, SaidFreshMs } from './site_http.ts';
import { soundBanText } from './sound_bans.ts';
import { isFileVoice, shaOfVoice } from './voice_files.ts';
import { HearChoices, speechVoiceOf, type VoiceSettings, voiceSettingsOf, WordModelNames } from './voice_words.ts';
import type { Standing } from './world.ts';
import type { SiteContext } from './site_context.ts';

export function makeVoice(site: SiteContext) {
    const {
        deps, log, now, profiles, voiceFiles, voiceOffers, placeSound, presence, chatLimit, voiceLimit,
        saidLimit, unwrittenLimit, chat, world, blockedFrom, json, chatLabel, soundView, soundBanOf,
    } = site;

    //  Whether |did| stands in the place, and may be there and be with others
    function standsIn(did: string, placeId: string): boolean {
        return (
            !!world &&
            !!presence?.mayJoin(did) &&
            !blockedFrom(did, 'space') &&
            !blockedFrom(did, 'room') &&
            world.where.get(did)?.place === placeId &&
            !world.mayEnter(did, placeId)
        );
    }

    //  (voices off there, §2f: nobody in its voice room)
    function voiceMayStay(did: string, placeId: string): boolean {
        return standsIn(did, placeId) && !placeSound?.of(placeId)?.off;
    }

    //  A pass to hear and be heard in the place someone stands in: signed in,
    //  in the world, not kept out of rooms, and still let be in that place
    function voicePass(res: ServerResponse, who: WebSession | null): void {
        const voice = deps.voice;
        if (!voice || !world || !presence) {
            return json(res, 404, { error: 'This hub has no voice.' });
        }
        if (!who) {
            return json(res, 401, { error: 'Sign in first.' });
        }
        const blocked = blockedFrom(who.did, 'space') ?? blockedFrom(who.did, 'room');
        if (blocked) {
            return json(res, 403, { error: blocked });
        }
        const here = world.where.get(who.did)?.place;
        if (!here) {
            return json(res, 409, { error: 'Step into the world first: voice is heard in the place you stand in.' });
        }
        const kept = world.mayEnter(who.did, here);
        if (kept) {
            return json(res, 403, { error: kept });
        }
        const sound = placeSound?.of(here) ?? null;
        if (sound?.off) {
            return json(res, 403, { error: soundSaid(sound) });
        }
        //  their sound off there (§2f): a pass to listen only, and why
        const ban = soundBanOf(who.did, here);
        if (!voiceMayStay(who.did, here)) {
            return json(res, 403, { error: "You can't join the space's voice right now." });
        }
        if (!voiceLimit.allow(who.did)) {
            return json(res, 429, { error: 'Too many attempts; try again in a minute.' });
        }
        const name = profiles?.get(who.did)?.handle ?? who.handle ?? who.did;
        //  those whose sound alone they muted: not fetched (§2f)
        const hushed = [...(site.moderation?.hushed(who.did) ?? [])].filter(p => p.startsWith('person:did:')).map(p => p.slice(7));
        //  and how loud they set each (by DID)
        const volumes: Record<string, number> = {};
        for (const [p, v] of site.moderation?.volumes(who.did) ?? []) {
            if (p.startsWith('person:did:')) {
                volumes[p.slice(7)] = v;
            }
        }
        //  the place's own volume, 0 to 1 (§2f)
        const placeVolume = (sound?.volume ?? 100) / 100;
        return json(res, 200, {
            ...voice.pass({ did: who.did, name: `@${name.replace(/^@/, '')}` }, here, !ban),
            place: here,
            words: wordsFor(who.did),
            hushed,
            volumes,
            placeVolume,
            ...(ban ? { silenced: soundBanText(ban, world.place(here)?.title ?? here) } : {}),
        });
    }

    //  Where someone stands, and those near them, for the listening page
    //  (listen_page.ts): their place, their spot, and everyone else
    //  standing in it whom they haven't muted, by DID, name and spot. What
    //  they hear of others too, so it can say when that's text alone
    //  |after|: the last typed line the page has (its seq), for the lines
    //  since, to speak (build_voice.md §2e); none on the first ask
    function voiceNear(res: ServerResponse, who: WebSession | null, after: number | null = null): void {
        if (!deps.voice || !world) {
            return json(res, 404, { error: 'This hub has no voice.' });
        }
        if (!who) {
            return json(res, 401, { error: 'Sign in first.' });
        }
        const hear = wordsFor(who.did).hear;
        const mine = world.where.get(who.did);
        const place = mine ? world.place(mine.place) : null;
        if (!mine || !place) {
            return json(res, 200, { did: who.did, place: null, title: null, me: null, people: [], hear });
        }
        const at = (s: Standing) => {
            const p = world!.whereNow(s);
            return { x: p.x, z: p.z };
        };
        const moderation = site.moderation;
        const muted = moderation?.muted(who.did) ?? new Set<string>();
        const hushed = moderation?.hushed(who.did) ?? new Set<string>();
        const people: { did: string; label: string; x: number; z: number; hushed?: true }[] = [];
        for (const [did, s] of world.where) {
            if (did !== who.did && s.place === place.id && isDid(did) && !muted.has(`person:${did}`) && people.length < MaxNear) {
                people.push({ did, label: chatLabel(did) ?? did, ...at(s), ...(hushed.has(`person:${did}`) ? { hushed: true as const } : {}) });
            }
        }
        const lines =
            null === after || !moderation || !profiles
                ? []
                : site.saidLines
                      .filter(l => l.seq > after && l.place === place.id && now() - l.at <= SaidFreshMs && hearsSaid(profiles, moderation, who.did, l.did))
                      .slice(-MaxSaidSent)
                      .map(l => ({ did: l.did, text: l.text, voice: { a: l.voice.a, b: l.voice.b, share: Math.round(l.voice.k * 100) } }));
        return json(res, 200, {
            did: who.did,
            place: place.id,
            title: place.title,
            me: at(mine),
            people,
            hear,
            sound: soundView(placeSound?.of(place.id) ?? null),
            seq: site.saidSeq,
            ...(lines.length ? { lines } : {}),
        });
    }

    //  How someone's browser writes down what they say (build_voice.md
    //  §2b): the model it uses, if they want their words written and the
    //  hub has it, and what they hear of others
    function wordsFor(did: string): { model: string | null; write: boolean; hear: string } {
        const s = profiles?.voice(did) ?? voiceSettingsOf(null);
        const models = deps.voiceWords?.models() ?? [];
        //  the one they chose, else the first the hub has
        const model = models.includes(s.model) ? s.model : (models[0] ?? null);
        return { model: s.write ? model : null, write: s.write, hear: s.hear ?? 'both' };
    }

    //  A line someone said aloud, written down in their browser: said in
    //  their place's chat as theirs, says aloud, "…", as typed chat is,
    //  kept and reported as chat is. Or, where their words aren't written
    //  down, "is speaking (not written down)", so text readers know
    function voiceSaid(res: ServerResponse, who: WebSession | null, form: URLSearchParams): void {
        if (!deps.voice || !world || !chat) {
            return json(res, 404, { error: 'This hub has no voice.' });
        }
        if (!who) {
            return json(res, 401, { error: 'Sign in first.' });
        }
        const here = world.where.get(who.did)?.place;
        const room = world.roomOf(who.did);
        const off = here ? placeSound?.of(here) : null;
        if (off?.off) {
            return json(res, 409, { error: soundSaid(off) });
        }
        const banned = here ? soundBanOf(who.did, here) : null;
        if (banned) {
            return json(res, 409, { error: soundBanText(banned, world.place(here!)?.title ?? here!) });
        }
        if (!here || !room || !voiceMayStay(who.did, here)) {
            return json(res, 403, { error: "You're not heard here." });
        }
        let action: string;
        if ('yes' === form.get('unwritten')) {
            if (!unwrittenLimit.allow(who.did)) {
                return json(res, 200, { said: false });
            }
            action = 'is speaking (not written down)';
        } else {
            const text = (form.get('text') ?? '')
                .replace(/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ')
                .replace(/\s+/g, ' ')
                .trim();
            if (!text || text.length > MaxSpokenLine || Buffer.byteLength(text) > MaxSpokenBytes) {
                return json(res, 400, { error: 'That line was empty or too long.' });
            }
            if (!saidLimit.allow(who.did)) {
                return json(res, 429, { error: 'Too many lines; wait a moment.' });
            }
            action = `says aloud, "${text}"`;
        }
        if (!chat.act(who.did, room, action)) {
            return json(res, 409, { error: 'Your words are written in the chat: open it to have them written down.' });
        }
        return json(res, 200, { said: true });
    }

    //  Someone's choices about voice, set by the chat's /voice or /me
    function setVoice(did: string, form: URLSearchParams): VoiceSettings | null {
        const given: Partial<VoiceSettings> = {};
        const hear = form.get('hear');
        if (null !== hear) {
            if (!(HearChoices as readonly string[]).includes(hear) && 'default' !== hear) {
                return null;
            }
            given.hear = 'default' === hear ? null : (hear as VoiceSettings['hear']);
        }
        const write = form.get('write');
        if (null !== write) {
            if ('on' !== write && 'off' !== write) {
                return null;
            }
            given.write = 'on' === write;
        }
        const model = form.get('model');
        if (null !== model) {
            if (!(WordModelNames as string[]).includes(model)) {
                return null;
            }
            given.model = model as VoiceSettings['model'];
        }
        //  typed lines spoken (§2e): hearing others', and one's own voice
        const speak = form.get('speak');
        if (null !== speak) {
            if ('on' !== speak && 'off' !== speak) {
                return null;
            }
            given.speak = 'on' === speak;
        }
        const as = form.get('as');
        if (null !== as) {
            if ('default' === as) {
                given.as = null;
            } else {
                const share = Number(form.get('share') ?? '50') / 100;
                const v = speechVoiceOf({ a: as, b: form.get('blend') || null, k: share });
                if (!v) {
                    return null;
                }
                //  a voice file: only one offered to them now, kept for
                //  those who hear them
                const offers = voiceOffers(did);
                for (const name of [v.a, v.b]) {
                    if (name && isFileVoice(name)) {
                        const offer = offers.find(o => o.sha256 === shaOfVoice(name));
                        if (!offer) {
                            return null;
                        }
                        voiceFiles.chosen(offer, did);
                    }
                }
                given.as = v;
            }
        }
        if (!Object.keys(given).length || !profiles) {
            return null;
        }
        return profiles.setVoice(did, given);
    }

    async function chatToken(res: ServerResponse, who: WebSession | null): Promise<void> {
        if (!chat) {
            return json(res, 404, { error: 'This hub has no chat.' });
        }
        if (!who) {
            return json(res, 401, { error: 'Sign in first.' });
        }
        const blocked = blockedFrom(who.did, 'room');
        if (blocked) {
            return json(res, 403, { error: blocked });
        }
        if (!chatLimit.allow(who.did)) {
            return json(res, 429, { error: 'Too many attempts; try again in a minute.' });
        }
        try {
            //  with what they hear of others' voices (build_voice.md §2b)
            return json(res, 200, {
                ...(await chat.issue(who)),
                ...(deps.voice ? { hear: profiles?.voice(who.did).hear ?? null } : {}),
                ...(deps.voice && profiles && deps.voiceWords?.speech().ready ? { speak: profiles.voice(who.did).speak } : {}),
            });
        } catch (e) {
            if (e instanceof HubError && 'chat-not-allowed' === e.code) {
                return json(res, 403, { error: e.message });
            }
            log(`chat: no login for ${who.did}: ${(e as Error).message}`);
            return json(res, 503, { error: 'Chat is not available right now.' });
        }
    }
    return { standsIn, voiceMayStay, voicePass, voiceNear, wordsFor, voiceSaid, setVoice, chatToken };
}
