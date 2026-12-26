//  Each place's own sound, and who is kept out of it or of the place itself, with the
//  lists of who is where (places_page.ts).
import type { ServerResponse } from 'node:http';
import { limitText, within } from './hub_powers.ts';
import { type Act, refused } from './moderate_command.ts';
import { describeSubject, isPersonId, parseDuration, withActor } from './moderation.ts';
import { type Sound, soundSaid } from './place_sound.ts';
import type { WebSession } from './signin.ts';
import { LeftLatelyMs, MaxPlacesShown } from './site_http.ts';
import { buildBanText, type SoundBan, type SoundBanScope } from './sound_bans.ts';
import type { Elsewhere } from './your_data.ts';
import type { SiteContext } from './site_context.ts';

export function makePlaceSound(site: SiteContext) {
    const {
        deps, now, changeLimit, profiles, placeSound, soundBans, entryBans, buildBans, softBans, heardHere,
        houseRules, stoppedAt, chat, world, adminLog, pictureOf, json, boardSysop, boardSay, chatLabel,
    } = site;

    //  Who has the say over a place's sound: its owners (the hub's admins
    //  own every place; a board's sysop its rooms)
    function maySetSound(did: string, placeId: string): boolean {
        return !!site.buildRights?.moderates({ did }, placeId) || !!boardSay(did, placeId) || site.maySilenceHub(did);
    }

    function soundView(s: Sound | null): { volume: number; off: boolean; by: string; until: string | null } | null {
        return s ? { volume: s.volume, off: s.off, by: s.by, until: s.until } : null;
    }

    //  Everyone in |placeId| told of its sound now, by the hub in its chat
    //  room (the chat page and boards' doors show it), and the live model
    //  told, so the map and 3D show it
    function tellSound(placeId: string, s: Sound | null, by: string | null): void {
        const room = world?.place(placeId)?.room;
        if (room) {
            chat?.announce(room, soundSaid(s, by));
        }
        site.live?.poke();
    }

    //  POST /space/place/sound: volume (0 to 100), off (yes or no), for
    //  (1h, 2h, 1d, forever), place (else where they stand)
    function setPlaceSound(res: ServerResponse, who: { did: string } | null, form: URLSearchParams): void {
        if (!placeSound || !world) {
            return json(res, 404, { error: 'This hub has no voice.' });
        }
        if (!who) {
            return json(res, 401, { error: 'Sign in first.' });
        }
        const placeId = form.get('place') || world.where.get(who.did)?.place || '';
        const place = world.place(placeId);
        if (!place) {
            return json(res, 404, { error: "There's no such place." });
        }
        if (!maySetSound(who.did, place.id)) {
            return json(res, 403, { error: `Only those with the say over ${place.title} can change its sound.` });
        }
        if (!changeLimit.allow(who.did)) {
            return json(res, 429, { error: 'Too many changes. Try again later.' });
        }
        const volume = form.has('volume') ? Number(form.get('volume')) : 100;
        const off = 'yes' === form.get('off');
        if (!Number.isFinite(volume) || volume < 0 || volume > 100) {
            return json(res, 400, { error: 'A room volume is from 0 to 100 (%).' });
        }
        let forMs: number | null;
        try {
            forMs = parseDuration(form.get('for') || 'forever');
        } catch {
            return json(res, 400, { error: 'For how long: 1h, 2h, 1d or forever.' });
        }
        const label = profiles?.get(who.did)?.handle ? `@${profiles.get(who.did)!.handle}` : (chatLabel(who.did) ?? who.did);
        const s = placeSound.set(place.id, { volume, off }, { did: who.did, label }, forMs);
        withActor(`web:${who.did}`, () =>
            adminLog().log('place-sound', place.id, s ? `${s.off ? 'voices off' : `voices at ${s.volume}%`}${s.until ? ` until ${s.until}` : ''}` : 'as it is')
        );
        tellSound(place.id, s, label);
        return json(res, 200, { place: place.id, sound: soundView(s), said: soundSaid(s, 'You') });
    }

    //  ── Someone's sound off (build_voice.md §2f part 4, sound_bans.ts) ──

    //  The ban keeping |did| out of |placeId|, if any (H48 step 5): its
    //  own, or one by an owner of it on all their places
    function entryBanOf(did: string, placeId: string): SoundBan | null {
        if (!world || placeId === world.entry.id) {
            return null;
        }
        return entryBans?.of(did, placeId, (owner, place) => !!site.buildRights?.owns({ did: owner }, place)) ?? null;
    }

    //  A place's house rules, before one goes in (H48 step 7): those who
    //  haven't agreed to their wording are stopped at the door and shown
    //  them, once; never its owners (a board's sysops), the hub's admins, or
    //  anyone already inside
    function rulesFirst(did: string, placeId: string): string | null {
        const p = world?.place(placeId);
        //  never the entryway, where everyone arrives: the hub's terms are its rules
        if (!p?.houseRules || !houseRules || placeId === world?.entry.id || world?.where.get(did)?.place === placeId || site.isAdmin(did)) {
            return null;
        }
        if (p.owner ? boardSysop(did, p.owner) : site.buildRights?.owns({ did }, placeId)) {
            return null;
        }
        if (houseRules.agreed(did, placeId, p.houseRules)) {
            return null;
        }
        stoppedAt.set(did, placeId);
        return `${p.title}'s house rules: ${p.houseRules}\nTo agree and go in, type /agree.`;
    }

    //  /agree: to the rules of the place |did| was stopped at; then in, by
    //  the way from where they stand, if there is one
    function agreeToRules(did: string): string {
        const placeId = stoppedAt.get(did);
        const p = placeId ? world?.place(placeId) : null;
        if (!placeId || !p?.houseRules || !houseRules || !world) {
            return 'There are no house rules waiting for you to agree to.';
        }
        houseRules.agree(did, placeId, p.houseRules);
        stoppedAt.delete(did);
        const here = world.where.get(did)?.place;
        const from = here ? world.place(here) : null;
        const way = from?.exits.find(e => e.to === placeId)?.name ?? from?.gates?.find(g => g.to.place === placeId)?.name ?? world.waysBy(here ?? '').find(w => w.to === placeId)?.id;
        const why = way ? world.go(did, way) : null;
        return way && !why ? `You agreed to ${p.title}'s house rules.` : `You agreed to ${p.title}'s house rules: go in again.${why ? ` (${why})` : ''}`;
    }

    //  What the hub holds about |did| outside its database (H40): their
    //  lines of the last few minutes, the places that name them, their
    //  uploads, their picture
    function elsewhereOf(did: string): Elsewhere {
        const places = (site.buildRights?.places() ?? [])
            .map(p => ({
                id: p.id,
                title: p.title,
                as: [p.owners.includes(did) ? 'owner' : '', p.build.includes(did) ? 'builder' : '', p.mods.includes(did) ? 'moderator' : ''].filter(Boolean),
            }))
            .filter(p => p.as.length);
        return {
            chat: (chat?.recent() ?? []).filter(m => m.did === did).map(m => ({ time: m.time, room: m.room ?? null, text: m.text })),
            places,
            uploads: (deps.hubLooks?.uploads({ by: did }) ?? []).map(u => ({ name: u.name.name, n: u.variant.n, sha256: u.variant.sha256, status: u.variant.status, addedAt: u.variant.addedAt })),
            picture: deps.pictures?.held().find(p => p.did === did) ? { sha256: deps.pictures.held().find(p => p.did === did)!.sha256 } : null,
        };
    }

    //  Whether a place's owners may keep |did| out: not the hub's admins
    //  or anyone with powers on the whole hub
    function mayBeKeptOut(did: string): boolean {
        return !site.hubPowers(did);
    }

    //  The ban keeping |did| from being heard in |placeId|, if any
    function soundBanOf(did: string, placeId: string): SoundBan | null {
        return soundBans?.of(did, placeId, (owner, place) => maySetSound(owner, place)) ?? softBanOf(did, placeId);
    }

    //  Starting silenced (H48 step 6): on the whole hub, but where that
    //  place's moderators let them be heard since it began
    function softBanOf(did: string, placeId: string): SoundBan | null {
        const soft = softBans?.active(did)[0];
        if (!soft) {
            return null;
        }
        const heard = heardHere?.active(did).some(h => h.place === placeId && h.createdAt >= soft.createdAt);
        return heard ? null : soft;
    }

    //  Why |did| may not build in |placeId|, as a spectator; null if they may
    function spectatorIn(did: string, placeId: string): string | null {
        if (!buildBans || site.hubPowers(did)) {
            return null;
        }
        const b = buildBans.of(did, placeId, (owner, place) => !!site.buildRights?.owns({ did: owner }, place));
        return b ? buildBanText(b, world?.place(placeId)?.title ?? placeId) : null;
    }

    //  Whether |viewer| may lift |b|: the hub's, its admins and moderators;
    //  an owner's, that owner (or an admin); a place's, those with the say
    //  over it
    function mayLiftBan(viewer: string, b: SoundBan): boolean {
        if (site.isAdmin(viewer)) {
            return true;
        }
        return 'hub' === b.scope
            ? site.maySilenceHub(viewer)
            : 'owner' === b.scope ? b.owner === viewer : 'place' === b.scope ? !!b.place && maySetSound(viewer, b.place) : false;
    }

    function banView(viewer: string, b: SoundBan) {
        const where = 'soft' === b.kind ? 'starting silenced in each place' : 'hub' === b.scope ? 'on the hub' : 'owner' === b.scope ? `in ${b.by}'s places` : `in ${world?.place(b.place ?? '')?.title ?? b.place}`;
        return { id: b.id, scope: b.scope, where, by: b.by, until: b.until, reason: b.reason, mayLift: mayLiftBan(viewer, b) };
    }

    //  GET /space/soundban?person=…: what |who| may do about their sound
    //  where |who| stands, and the bans on them now
    //  The place a sound ban "here" is about: |asked| (from a page about a
    //  place, as Your places) where |did| has the say over it, else where
    //  they stand
    function banPlace(did: string, asked: string | null): string | null {
        if (asked && world?.place(asked) && maySetSound(did, asked)) {
            return asked;
        }
        return world?.where.get(did)?.place ?? null;
    }

    function soundBanState(res: ServerResponse, who: WebSession | null, person: string | null, asked: string | null = null): void {
        if (!soundBans || !world) {
            return json(res, 404, { error: 'This hub has no voice.' });
        }
        if (!who) {
            return json(res, 401, { error: 'Sign in first.' });
        }
        if (!isPersonId(person) || !person.startsWith('person:did:')) {
            return json(res, 400, { error: 'Name someone with an account.' });
        }
        const subject = person.slice(7);
        const here = banPlace(who.did, asked);
        const ownsSomewhere = !!site.buildRights?.ownedBy({ did: who.did }).length;
        const silenced = here ? soundBanOf(subject, here) : null;
        return json(res, 200, {
            person,
            place: here,
            title: here ? (world.place(here)?.title ?? here) : null,
            may: { here: !!here && maySetSound(who.did, here), mine: ownsSomewhere || site.isAdmin(who.did), hub: site.maySilenceHub(who.did) },
            silencedHere: !!silenced,
            bans: [...soundBans.active(subject), ...(softBans?.active(subject) ?? [])].map(b => banView(who.did, b)).filter(b => b.mayLift),
        });
    }

    //  ── Your places and Everyone (build_voice.md §2f part 5, places_page.ts) ──

    //  Someone as the pages list them, for the person card
    function personEntry(did: string, sub: string, viewer: string) {
        return { id: `person:${did}`, label: chatLabel(did) ?? did, picture: pictureOf(did)?.url ?? null, sub, ...(did === viewer ? { you: true } : {}) };
    }

    function namedBan(viewer: string, b: SoundBan) {
        return { ...banView(viewer, b), label: chatLabel(b.subject) ?? b.subject };
    }

    //  GET /space/places.json: the places |who| has the say over (every
    //  place, for the admins and moderators), each with who is there, its
    //  sound, and the bans there they may lift; and their own bans in all
    //  their places
    function placesData(res: ServerResponse, who: WebSession | null): void {
        if (!world || !placeSound) {
            return json(res, 404, { error: 'This hub has no voice.' });
        }
        if (!who) {
            return json(res, 401, { error: 'Sign in first.' });
        }
        const here = new Map<string, string[]>();
        for (const [did, s] of world.where) {
            here.set(s.place, [...(here.get(s.place) ?? []), did]);
        }
        const bans = soundBans?.active() ?? [];
        const places = world.places
            .filter(p => !p.draftOf && maySetSound(who.did, p.id))
            .sort((a, b) => (here.get(b.id)?.length ?? 0) - (here.get(a.id)?.length ?? 0) || a.title.localeCompare(b.title))
            .slice(0, MaxPlacesShown)
            .map(p => ({
                id: p.id,
                title: p.title,
                sound: soundView(placeSound.of(p.id)),
                people: (here.get(p.id) ?? []).map(did => personEntry(did, `in ${p.title}`, who.did)),
                bans: bans.filter(b => 'place' === b.scope && b.place === p.id && mayLiftBan(who.did, b)).map(b => namedBan(who.did, b)),
            }));
        return json(res, 200, {
            all: site.mayModerate(who.did),
            places,
            mine: bans.filter(b => 'owner' === b.scope && b.owner === who.did).map(b => namedBan(who.did, b)),
        });
    }

    //  GET /space/everyone.json: for the admins and moderators, everyone in
    //  the space now and lately, the hub's sound bans, and who is kept out
    function everyoneData(res: ServerResponse, who: WebSession | null): void {
        if (!world || !site.moderation) {
            return json(res, 404, { error: 'There is no common space here.' });
        }
        if (!who) {
            return json(res, 401, { error: 'Sign in first.' });
        }
        if (!site.mayModerate(who.did)) {
            return json(res, 403, { error: "Only this hub's admins and moderators see everyone." });
        }
        const title = (id: string) => world!.place(id)?.title ?? id;
        const nowList = [...world.where].map(([did, s]) => personEntry(did, `in ${title(s.place)}`, who.did)).sort((a, b) => a.label.localeCompare(b.label));
        const lately = [...site.leftLately]
            .filter(([did, l]) => !world!.where.has(did) && now() - l.at < LeftLatelyMs)
            .reverse()
            .map(([did, l]) => personEntry(did, `left ${title(l.place)} ${Math.max(1, Math.round((now() - l.at) / 60_000))} min ago`, who.did));
        return json(res, 200, {
            now: nowList,
            lately,
            bans: [...(soundBans?.active() ?? []), ...(softBans?.active() ?? [])].filter(b => 'hub' === b.scope).map(b => namedBan(who.did, b)),
            blocks: site.moderation
                .blocks()
                .filter(b => 'space' === b.scope)
                .map(b => ({
                    label: b.subject.startsWith('did:') ? (chatLabel(b.subject) ?? b.subject) : describeSubject(b.subject),
                    person: b.subject.startsWith('did:') ? `person:${b.subject}` : null,
                    until: b.until,
                    reason: b.reason,
                })),
        });
    }

    //  POST /space/soundban: person, scope (here, mine, hub), for, reason;
    //  or lift (a ban's id)
    function setSoundBan(who: { did: string } | null, form: URLSearchParams): Act {
        if (!soundBans || !world) {
            return refused(404, 'This hub has no voice.');
        }
        if (!who) {
            return refused(401, 'Sign in first.');
        }
        if (!changeLimit.allow(who.did)) {
            return refused(429, 'Too many changes. Try again later.');
        }
        const by = { did: who.did, label: profiles?.get(who.did)?.handle ? `@${profiles.get(who.did)!.handle}` : (chatLabel(who.did) ?? who.did) };
        const lift = form.get('lift');
        if (lift) {
            //  a sound ban, or starting silenced (H48 step 6)
            const b = soundBans.get(Number(lift)) ?? softBans?.get(Number(lift)) ?? null;
            if (!b || !mayLiftBan(who.did, b)) {
                return refused(404, "There's no such ban you can lift.");
            }
            ('soft' === b.kind ? softBans! : soundBans).lift(b.id);
            withActor(`web:${who.did}`, () => adminLog().log('sound-unban', b.subject, `${b.scope}${b.place ? ` ${b.place}` : ''}`));
            return { status: 200, body: { said: `They can be heard ${banView(who.did, b).where} again.` } };
        }
        const person = form.get('person');
        if (!isPersonId(person) || !person.startsWith('person:did:') || person === `person:${who.did}`) {
            return refused(400, 'Name someone else with an account.');
        }
        const subject = person.slice(7);
        const scopeOf: Record<string, SoundBanScope> = { here: 'place', mine: 'owner', hub: 'hub' };
        const scope = scopeOf[form.get('scope') ?? ''];
        const here = banPlace(who.did, form.get('place'));
        if (!scope) {
            return refused(400, 'Here, in your places, or on the hub.');
        }
        if ('place' === scope && (!here || !maySetSound(who.did, here))) {
            return refused(403, "Only those with the say over a place can turn someone's sound off there.");
        }
        if ('owner' === scope && !(site.buildRights?.ownedBy({ did: who.did }).length || site.isAdmin(who.did))) {
            return refused(403, "You don't own any places.");
        }
        if ('hub' === scope && !site.maySilenceHub(who.did)) {
            return refused(403, "Only this hub's admins and moderators can turn someone's sound off everywhere.");
        }
        if (site.hubPowers(subject) && !site.isAdmin(who.did)) {
            return refused(403, "You can't turn a hub admin's or moderator's sound off.");
        }
        let forMs: number | null;
        try {
            forMs = parseDuration(form.get('for') || 'forever');
        } catch {
            return refused(400, 'For how long: 1h, 1d, 7d or forever.');
        }
        const silences = site.hubPowers(who.did)?.silence;
        if ('hub' === scope && !within(silences, forMs)) {
            return refused(403, `You turn someone's sound off on the hub ${limitText(silences!)} at most: for longer, ask an admin.`);
        }
        const b = soundBans.ban(subject, scope, { place: here, owner: who.did }, by, forMs, form.get('reason') ?? '');
        withActor(`web:${who.did}`, () =>
            adminLog().log('sound-ban', subject, `${scope}${b.place ? ` ${b.place}` : ''}${b.until ? ` until ${b.until}` : ''}${b.reason ? `: ${b.reason}` : ''}`)
        );
        return { status: 200, body: { said: `Their sound is off ${banView(who.did, b).where}${b.until ? ` until ${b.until.slice(0, 16).replace('T', ' ')} UTC` : ''}.`, ban: banView(who.did, b) } };
    }
    return {
        maySetSound, soundView, tellSound, setPlaceSound, entryBanOf, rulesFirst, agreeToRules, elsewhereOf,
        mayBeKeptOut, soundBanOf, softBanOf, spectatorIn, mayLiftBan, soundBanState, placesData, everyoneData,
        setSoundBan,
    };
}
