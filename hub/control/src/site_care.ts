//  Looking after places: reports, mutes, silences, bans and roles, by admins, owners
//  and sysops, from the pages and from what is typed.
import type { ServerResponse } from 'node:http';
import { roomBoardOf } from './access.ts';
import { chatPageBody, MaxLabelLookups } from './chat_page.ts';
import { HubError } from './errors.ts';
import { esc, page } from './html.ts';
import { limitText, limitWord, within } from './hub_powers.ts';
import { personId } from './live.ts';
import {
    type Act, done, isModerateVerb, usage as moderateUsage, type Named, parseModerate, refused,
} from './moderate_command.ts';
import { isPersonId, MaxNote, parseDuration, withActor } from './moderation.ts';
import { whoPanel } from './moderation_page.ts';
import { EveryonePath, PlacesPath } from './places_page.ts';
import { isDid } from './rules.ts';
import type { WebSession } from './signin.ts';
import { boardActedThrough } from './through_board.ts';
import type { SiteContext } from './site_context.ts';

export function makeCare(site: SiteContext) {
    const {
        deps, config, registry, log, now, profiles, placeSound, soundBans, entryBans, buildBans, softBans,
        heardHere, presence, access, chat, world, adminLog, muteLimit, send, blockedFrom, spacePage, json,
    } = site;

    //  Someone in the space, by the live model's id: how they are shown, and
    //  what the admin would block. Null if the hub can't tell who now
    function personNow(person: string): { label: string; subject: string | null } | null {
        if (!presence || !isPersonId(person)) {
            return null;
        }
        if (person.startsWith('person:did:')) {
            const did = person.slice(7);
            return did === chat?.botDid ? null : { label: chatLabel(did) ?? did, subject: did };
        }
        const shown = presence.around().find(p => personId(p) === person);
        return shown ? { label: shown.label, subject: shown.subject } : null;
    }

    //  The hub's admin or a moderator, from the who panel: sends someone to
    //  the entryway (out), blocks them from the common space for a time
    //  (block), or lifts that (unblock). Not on another admin, and a
    //  moderator not on another moderator, nor for good (a week at most);
    //  logged with who did it, as hubctl's are
    function adminAct(did: string, person: unknown, act: unknown, forText: unknown, reason = ''): Act {
        if (!world || !site.moderation) {
            return refused(404, 'There is no common space here.');
        }
        if (!isPersonId(person) || !person.startsWith('person:did:')) {
            return refused(400, 'Name someone with an AT account.');
        }
        const them = person.slice(7);
        if (them === did) {
            return refused(400, "That's you.");
        }
        if (site.isAdmin(them)) {
            return refused(403, "They're one of this hub's admins.");
        }
        const powers = site.hubPowers(did);
        if (!powers) {
            return refused(403, "Only this hub's admins and moderators can do that.");
        }
        if (!site.isAdmin(did) && site.hubPowers(them)) {
            return refused(403, `They're one of this hub's ${site.hubPowers(them)!.title}s too: ask an admin.`);
        }
        if (('out' === act || 'respawn' === act) && !powers.kick) {
            return refused(403, `As this hub's ${powers.title}, you don't send people out.`);
        }
        if (('block' === act || 'unblock' === act) && undefined === powers.ban) {
            return refused(403, `As this hub's ${powers.title}, you don't ban people from the space.`);
        }
        if (!muteLimit.allow(did)) {
            return refused(429, 'Too many changes; try again later.');
        }
        const by = chatLabel(did) ?? did;
        if ('out' === act) {
            if (!world.where.has(them)) {
                return refused(400, "They aren't in the world.");
            }
            world.move(them, world.entry.id, null, by);
            site.moderation.log('move', them, `to ${world.entry.id}, from the map, by ${by}`);
            return done(`Sent to ${world.entry.title}.`);
        }
        if ('block' === act) {
            let forMs: number | null;
            try {
                forMs = parseDuration(String(forText ?? '1d'));
            } catch {
                return refused(400, 'For how long: 1h, 1d, 7d or forever.');
            }
            if (!within(powers.ban, forMs)) {
                return refused(403, `As this hub's ${powers.title}, you ban someone ${limitText(powers.ban!)} at most: for longer, ask an admin.`);
            }
            if (site.moderation.blockOf([them], 'space')) {
                return refused(400, 'They are blocked already.');
            }
            site.moderation.block(them, 'space', { forMs, reason: `by ${by}${reason ? `: ${reason}` : ''}` });
            chat?.sweep();
            site.live?.tick();
            return done('Blocked from the common space.');
        }
        if ('unblock' === act) {
            const block = site.moderation.blockOf([them], 'space');
            if (!block) {
                return refused(400, "They aren't blocked.");
            }
            site.moderation.unblock(block.id);
            return done('Unblocked.');
        }
        if ('respawn' === act) {
            const why = world.respawn(them, by);
            if (why) {
                return refused(400, why);
            }
            site.moderation.log('respawn', them, `in ${world.where.get(them)?.place}, by ${by}`);
            return done('Put back where one comes in.');
        }
        return refused(400, 'Out, block, unblock or respawn.');
    }

    //  The reports made in |bbs|'s rooms, for its sysop: who was reported,
    //  what for, and what was said in its rooms alone; not who reported
    function roomReportsPage(who: WebSession, bbs: string): string {
        const rooms = new Set(world?.places.filter(p => p.owner === bbs).map(p => p.room.toLowerCase()) ?? []);
        const titleOf = (place: string | null) => (place && world?.place(place)?.title) || 'a room since gone';
        //  never one about the sysop themselves: that stays with the admins
        const list = (site.moderation?.reportsIn(bbs) ?? [])
            .filter(r => r.person !== `person:${who.did}`)
            .map(r => {
                const said = r.messages.filter(m => m.room && rooms.has(m.room.toLowerCase()));
                return `<article><h3>${esc(r.label)} <span class="dim">in ${esc(titleOf(r.place))}, ${esc(r.createdAt.slice(0, 16).replace('T', ' '))} UTC</span></h3>
<p class="pre">${esc(r.note)}</p>
${said.length ? `<p class="dim">What was said there:</p><p class="pre">${said.map(m => esc(`${m.nick}: ${m.text}`)).join('\n')}</p>` : ''}
<p class="dim">${r.closedAt ? `Closed by the hub's admin${r.outcome ? `: ${esc(r.outcome)}` : ''}.` : "Open: the hub's admin has it."}</p></article>`;
            })
            .join('\n');
        return page(
            `Reports in ${bbs}'s rooms`,
            `<p>Reports people made about someone in ${esc(bbs)}'s rooms here, open or closed in the last 30 days.
The hub's admin has each; you may send someone out of your rooms, or keep them out, from the map or chat.
Who reported isn't shown.</p>
${list || '<p class="dim">None.</p>'}
<p><a href="/space">The common space</a> · <a href="/me">Your profile</a></p>`,
            who
        );
    }

    //  The who panel for |who|: with their powers as a board's sysop and as
    //  the hub's admin, and, for a sysop, a link to the reports in its rooms
    function panelFor(who: WebSession | null): string {
        const owned = who ? roomsOwned(who.did) : null;
        //  someone given room rights in a board's rooms: its row, without
        //  keeping out
        const granted = who && !owned ? rightsBoard(who.did) : null;
        const asking = owned
            ? access.open().filter(r => 'mob' === r.kind && roomBoardOf(r) === owned).length
            : 0;
        const link = owned
            ? `<p class="hint"><a href="/space/reports">Reports in ${esc(owned)}'s rooms</a>${
                  asking ? ` · <a href="/space/requests">${asking} mob${1 === asking ? '' : 's'} asking in</a>` : ''
              }</p>
`
            : '';
        return link + careLinks(who) + whoPanel(config.space.chat.reportMinutes, owned ?? granted, who ? site.hubPowers(who.did) : null, !!deps.voice, !granted, who ? placeSayOf(who.did) : null);
    }

    //  Whether |did| owns or moderates one of the hub's places (an admin's
    //  are on the hub's own card), for the card's In your places
    function placeSayOf(did: string): 'owner' | 'mod' | null {
        if (!site.buildRights || site.isAdmin(did)) {
            return null;
        }
        const places = site.buildRights.places();
        return places.some(p => site.buildRights!.owns({ did }, p.id)) ? 'owner' : places.some(p => site.buildRights!.moderates({ did }, p.id)) ? 'mod' : null;
    }

    //  Links to Your places (or All places) and Everyone, for those they're for
    function careLinks(who: WebSession | null): string {
        if (!who || !world || !placeSound) {
            return '';
        }
        const all = site.mayModerate(who.did);
        if (!all && !world.places.some(p => !p.draftOf && site.maySetSound(who.did, p.id))) {
            return '';
        }
        return `<p class="hint"><a href="${PlacesPath}" target="_blank">${all ? 'All places' : 'Your places'}</a>${all ? ` · <a href="${EveryonePath}" target="_blank">Everyone</a>` : ''}</p>
`;
    }

    //  The board whose rooms |did| is a sysop of, if it has any: its owner,
    //  or one of the sysops it reports (build_voice.md §2f part 6)
    function roomsOwned(did: string): string | null {
        return site.boardPlaces?.boards().find(b => boardSysop(did, b)) ?? null;
    }

    function boardSysop(did: string, bbs: string): boolean {
        //  through one board, not another's
        if ((boardActedThrough(did) ?? bbs) !== bbs) {
            return false;
        }
        return registry.get(bbs)?.sysopDid === did || !!presence?.reportedSysop(bbs, did);
    }

    //  |did|'s say over a board's room |placeId|: as one of its sysops, or
    //  as given room rights there by them; null if none (or not a board's)
    function boardSay(did: string, placeId: string): 'sysop' | 'rights' | null {
        const bbs = world?.place(placeId)?.owner;
        if (!bbs || (boardActedThrough(did) ?? bbs) !== bbs) {
            return null;
        }
        if (boardSysop(did, bbs)) {
            return 'sysop';
        }
        const rights = site.boardPlaces?.shown(placeId)?.rights;
        return rights?.length && site.inSetsNamed(did, rights) ? 'rights' : null;
    }

    //  A board in one of whose rooms |did| was given room rights
    function rightsBoard(did: string): string | null {
        return world?.places.find(p => p.owner && 'rights' === boardSay(did, p.id))?.owner ?? null;
    }

    //  A sysop, in their board's rooms (build_board_places.md §1.6): sends
    //  someone out of them (out), keeps them out for a time (block), or lets
    //  them back in (unblock). Never the hub's admins; logged
    function roomOwnerAct(did: string, person: unknown, act: unknown, forText: unknown): Act {
        //  the board of the room they stand in, where they have the say
        //  there; else the board they're a sysop of
        const here = world?.where.get(did)?.place ?? '';
        const say = here ? boardSay(did, here) : null;
        const bbs = say ? world!.place(here)!.owner! : roomsOwned(did);
        if (!bbs || !site.boardPlaces || !world || !site.moderation) {
            return refused(403, "You don't have rooms here.");
        }
        if ('rights' === say && 'out' !== act) {
            return refused(403, `Only ${bbs}'s sysops keep people out of its rooms.`);
        }
        if (!isPersonId(person) || !person.startsWith('person:did:')) {
            return refused(400, 'Name someone with an AT account.');
        }
        const them = person.slice(7);
        if (them === did) {
            return refused(400, "That's you.");
        }
        if (site.isAdmin(them)) {
            return refused(403, "They're one of this hub's admins.");
        }
        if ('rights' === say && boardSysop(them, bbs)) {
            return refused(403, `They're one of ${bbs}'s sysops.`);
        }
        if (!muteLimit.allow(did)) {
            return refused(429, 'Too many changes; try again later.');
        }
        const out = () => {
            for (const p of world.places.filter(x => x.owner === bbs)) {
                world.clear(p.id, d => d !== them, `owner:${bbs}`);
            }
        };
        if ('out' === act) {
            const inside = world.place(world.where.get(them)?.place ?? '')?.owner === bbs;
            if (!inside) {
                return refused(400, "They aren't in your rooms.");
            }
            out();
            site.moderation.log('room-out', them, `${bbs}, by ${did}`);
            return done('Sent out of your rooms.');
        }
        if ('block' === act) {
            let forMs: number | null;
            try {
                forMs = parseDuration(String(forText ?? '1d'));
            } catch {
                return refused(400, 'For how long: 1h, 1d, 7d or forever.');
            }
            site.boardPlaces.block(bbs, them, true, forMs, did);
            out();
            site.moderation.log('room-block', them, `${bbs}, ${null === forMs ? 'for good' : String(forText)}, by ${did}`);
            return done('Kept out of your rooms.');
        }
        if ('unblock' === act) {
            site.boardPlaces.block(bbs, them, false);
            site.moderation.log('room-unblock', them, `${bbs}, by ${did}`);
            return done('Let back into your rooms.');
        }
        return refused(400, 'Out, block or unblock.');
    }

    //  A typed moderation command (H48, moderate_command.ts): /kick, /ban,
    //  /unban, /silence, /unsilence, /respawn NAME [TIME] [WHY], from the
    //  chat page or a board's door. It acts where the one typing has the
    //  say, as the person card does: the hub's admins and moderators on the
    //  whole hub; a board's sysops (and those its rooms give room rights) in
    //  its rooms; a place's owners in that place. The same checks as the
    //  card's buttons, which it calls
    function moderateCommand(did: string, verb: unknown, text: unknown): Act {
        if (!world || !site.moderation) {
            return refused(404, 'There is no common space here.');
        }
        if (!isModerateVerb(verb)) {
            return refused(400, 'kick, ban, unban, silence, unsilence or respawn.');
        }
        const here = world.where.get(did)?.place ?? null;
        //  on the whole hub where they have that power; else where they stand
        const powers = site.hubPowers(did);
        const hubWide =
            !!powers &&
            ('kick' === verb || 'respawn' === verb
                ? powers.kick
                : 'ban' === verb || 'unban' === verb || 'role' === verb
                  ? undefined !== powers.ban
                  : undefined !== powers.silence);
        const board = !hubWide && here ? boardSay(did, here) : null;
        const owner = !hubWide && !board && !!here && !!site.buildRights?.owns({ did }, here);
        //  a place's moderators (H48 step 4): kick, silence, respawn
        const placeMod = !hubWide && !board && !owner && !!here && !!site.buildRights?.moderates({ did }, here);
        if (!hubWide && !board && !owner && !placeMod) {
            const through = boardActedThrough(did);
            if (through) {
                return refused(403, `From ${through}, only its sysops, and those they name, have a say, and only in its own rooms. Anything else you look after, look after on the hub's own pages.`);
            }
            return refused(403, "You don't have the say here: only the hub's moderators, a board's sysops in its rooms, and a place's owners do.");
        }
        //  who may be named: those in one's place (anyone in the world, for
        //  the hub's moderators); to lift a ban or a silence, also those it's on
        const seen = new Set<string>();
        const people: Named[] = [];
        const add = (d: string) => {
            if (!seen.has(d) && d !== chat?.botDid) {
                seen.add(d);
                people.push({ id: `person:${d}`, label: chatLabel(d) ?? d });
            }
        };
        for (const [d, s] of world.where) {
            if (powers || s.place === here) {
                add(d);
            }
        }
        if ('unban' === verb) {
            site.moderation.blocks().forEach(b => b.subject.startsWith('did:') && add(b.subject));
        }
        if ('unsilence' === verb) {
            soundBans?.active().forEach(b => add(b.subject));
        }
        if ('unban' === verb) {
            entryBans?.active().forEach(b => add(b.subject));
        }
        if ('role' === verb) {
            buildBans?.active().forEach(b => add(b.subject));
        }
        if ('unsilence' === verb) {
            softBans?.active().forEach(b => add(b.subject));
        }
        const asked = parseModerate(verb, String(text ?? ''), people, h => profiles?.didOfHandle(h) ?? null);
        if ('error' in asked) {
            return refused(400, asked.error);
        }
        const them = asked.person.slice(7);
        if (them === did) {
            return refused(400, "That's you.");
        }
        //  their sound: off on the hub for the hub's moderators, else here;
        //  back on, lifting those the one typing may lift
        const silence = (scope: 'hub' | 'here'): Act =>
            site.setSoundBan(
                { did },
                new URLSearchParams({
                    person: asked.person,
                    scope,
                    place: here ?? '',
                    for: asked.forText ?? ('hub' === scope ? limitWord(powers!.silence!) : 'forever'),
                    reason: asked.reason,
                })
            );
        const unsilence = (scope: 'hub' | 'place'): Act => {
            const bans = (soundBans?.active(them) ?? []).filter(b => b.scope === scope && ('hub' === scope || b.place === here) && site.mayLiftBan(did, b));
            //  starting silenced: lifted on the hub; let be heard in a place
            const softs = 'hub' === scope ? (softBans?.active(them) ?? []) : [];
            softs.forEach(b => softBans!.lift(b.id));
            if (softs.length) {
                withActor(`web:${did}`, () => adminLog().log('sound-unsoft', them, 'hub'));
            }
            if (!bans.length && 'place' === scope && here && site.softBanOf(them, here) && heardHere) {
                const soft = site.softBanOf(them, here)!;
                const by = chatLabel(did) ?? did;
                heardHere.ban(them, 'place', { place: here }, { did, label: by }, soft.until ? Date.parse(soft.until) - now() : null);
                withActor(`web:${did}`, () => adminLog().log('sound-heard', them, here));
                return done('They can be heard here.');
            }
            if (!bans.length) {
                return softs.length
                    ? done('They no longer start silenced.')
                    : refused(400, 'hub' === scope ? "Their sound isn't off on the hub." : "Their sound isn't off here.");
            }
            let last: Act = done('');
            for (const b of bans) {
                last = site.setSoundBan({ did }, new URLSearchParams({ lift: String(b.id) }));
            }
            return last;
        };
        if (hubWide) {
            switch (asked.verb) {
                case 'kick':
                    return adminAct(did, asked.person, 'out', null);
                case 'ban':
                    //  for good unless a time is given, or as long as they may
                    return adminAct(did, asked.person, 'block', asked.forText ?? limitWord(powers!.ban!), asked.reason);
                case 'unban':
                    return adminAct(did, asked.person, 'unblock', null);
                case 'silence':
                    return asked.soft ? softSilence(did, them, asked.forText, asked.reason) : silence('hub');
                case 'unsilence':
                    return unsilence('hub');
                case 'respawn':
                    return adminAct(did, asked.person, 'respawn', null);
            }
        }
        if (asked.soft) {
            return refused(403, "Starting silenced is on the whole hub: its moderators'.");
        }
        if ('role' === asked.verb) {
            return roleCommand(did, them, asked.role!, asked.forText, asked.reason, hubWide, owner);
        }
        //  a board's or an owner's: on someone in their place, never on the
        //  hub's admins or moderators
        if (site.hubPowers(them)) {
            return refused(403, "They're one of this hub's admins or moderators.");
        }
        if ('silence' === asked.verb) {
            return silence('here');
        }
        if ('unsilence' === asked.verb) {
            return unsilence('place');
        }
        //  a place's moderator never on its owners or other moderators; an
        //  owner never on another owner
        if ((owner || placeMod) && (site.buildRights?.owns({ did: them }, here!) || (placeMod && site.buildRights?.moderates({ did: them }, here!)))) {
            return refused(403, `They're one of this place's ${site.buildRights?.owns({ did: them }, here!) ? 'owners' : 'moderators'} too.`);
        }
        if ('respawn' === asked.verb || ('kick' === asked.verb && (owner || placeMod))) {
            if (world.where.get(them)?.place !== here) {
                return refused(400, "They aren't here.");
            }
            if (!muteLimit.allow(did)) {
                return refused(429, 'Too many changes; try again later.');
            }
            const by = chatLabel(did) ?? did;
            if ('respawn' === asked.verb) {
                world.respawn(them, by);
                site.moderation.log('respawn', them, `in ${here}, by ${by}`);
                return done('Put back where one comes in.');
            }
            world.move(them, world.entry.id, null, by);
            site.moderation.log('place-out', them, `out of ${here}, to ${world.entry.id}, by ${by}`);
            return done(`Sent to ${world.entry.title}.`);
        }
        if (board) {
            const act = { kick: 'out', ban: 'block', unban: 'unblock' }[asked.verb];
            return roomOwnerAct(did, asked.person, act, asked.forText ?? 'forever');
        }
        if (placeMod) {
            return refused(403, `Only this place's owners keep people out. ${moderateUsage('kick')}`);
        }
        return ownerKeepOut(did, them, asked.verb as 'ban' | 'unban', asked.forText, asked.reason);
    }

    //  Someone starts silenced in every place (H48 step 6), for as long as
    //  the one asking may silence on the hub
    function softSilence(did: string, them: string, forText: string | null, reason: string): Act {
        const limit = site.hubPowers(did)?.silence;
        if (!softBans || undefined === limit) {
            return refused(404, 'This hub has no voice.');
        }
        if (site.hubPowers(them) && !site.isAdmin(did)) {
            return refused(403, "You can't turn a hub admin's or moderator's sound off.");
        }
        if (!muteLimit.allow(did)) {
            return refused(429, 'Too many changes; try again later.');
        }
        let forMs: number | null;
        try {
            forMs = parseDuration(forText ?? limitWord(limit));
        } catch {
            return refused(400, 'For how long: 1h, 1d, 7d or forever.');
        }
        if (!within(limit, forMs)) {
            return refused(403, `You turn someone's sound off on the hub ${limitText(limit)} at most: for longer, ask an admin.`);
        }
        const by = chatLabel(did) ?? did;
        const b = softBans.ban(them, 'hub', {}, { did, label: by }, forMs, reason);
        withActor(`web:${did}`, () => adminLog().log('sound-soft', them, `hub${b.until ? ` until ${b.until}` : ''}${b.reason ? `: ${b.reason}` : ''}`));
        return done(`They start silenced in every place${b.until ? ` until ${b.until.slice(0, 16).replace('T', ' ')} UTC` : ''}; a place's moderators may let them be heard there.`);
    }

    //  /role NAME spectator|guest|builder|moderator (H48 step 6, Resonite's
    //  roles): a spectator may look and play, not build (on the hub, for its
    //  moderators; in an owner's places, for an owner); a guest lifts that,
    //  and (for an owner, here) their being a builder or moderator; builder
    //  and moderator add them to this place's, for its owners
    function roleCommand(did: string, them: string, role: string, forText: string | null, reason: string, hubWide: boolean, owner: boolean): Act {
        if (!world || !buildBans || !site.moderation) {
            return refused(404, 'There is no common space here.');
        }
        const here = world.where.get(did)?.place ?? null;
        const place = here ? site.buildRights?.hubPlace(here) : null;
        const owns = !!place && !!site.buildRights?.owns({ did }, place.id);
        const by = chatLabel(did) ?? did;
        if (!muteLimit.allow(did)) {
            return refused(429, 'Too many changes; try again later.');
        }
        if (site.hubPowers(them) && !site.isAdmin(did)) {
            return refused(403, "They're one of this hub's admins or moderators.");
        }
        if ('builder' === role || 'moderator' === role) {
            if (!owns || !place) {
                return refused(403, "Only a place's owners make someone its builder or moderator, standing in it.");
            }
            const field = 'builder' === role ? place.build : place.mods;
            if (field.includes(them)) {
                return refused(400, `They're one of ${place.title}'s ${role}s already.`);
            }
            if ('builder' === role) {
                site.buildRights!.setBuilders(place.id, [...field, them], did);
            } else {
                site.buildRights!.setModerators(place.id, [...field, them], did);
            }
            site.building?.reload();
            site.moderation.log(`place-${role}`, them, `${place.id}, by ${by}`);
            return done(`They're one of ${place.title}'s ${role}s now.`);
        }
        if ('spectator' === role) {
            const powers = site.hubPowers(did);
            if (!hubWide && !owner) {
                return refused(403, "Only the hub's moderators, and a place's owners in their places, make someone a spectator.");
            }
            if (!hubWide && here && site.buildRights?.owns({ did: them }, here)) {
                return refused(403, "They're one of this place's owners too.");
            }
            let forMs: number | null;
            try {
                forMs = parseDuration(forText ?? (hubWide ? limitWord(powers!.ban!) : 'forever'));
            } catch {
                return refused(400, 'For how long: 30m, 12h, 7d or forever.');
            }
            if (hubWide && !within(powers!.ban, forMs)) {
                return refused(403, `As this hub's ${powers!.title}, you hold someone back ${limitText(powers!.ban!)} at most: for longer, ask an admin.`);
            }
            const b = hubWide ? buildBans.ban(them, 'hub', {}, { did, label: by }, forMs, reason) : buildBans.ban(them, 'owner', { owner: did }, { did, label: by }, forMs, reason);
            site.moderation.log('spectator', them, `${hubWide ? 'hub' : `${by}'s places`}${b.until ? ` until ${b.until}` : ''}${b.reason ? `: ${b.reason}` : ''}, by ${by}`);
            return done(`They may look and play${hubWide ? '' : ' in your places'}, not build${b.until ? `, until ${b.until.slice(0, 16).replace('T', ' ')} UTC` : ''}.`);
        }
        //  guest: as anyone
        const lifted: string[] = [];
        const mine = buildBans.active(them).filter(b => (hubWide && 'hub' === b.scope) || ('owner' === b.scope && b.owner === did));
        mine.forEach(b => buildBans.lift(b.id));
        if (mine.length) {
            lifted.push('may build again');
        }
        if (owns && place) {
            if (place.build.includes(them)) {
                site.buildRights!.setBuilders(place.id, place.build.filter(x => x !== them), did);
                lifted.push(`no longer builds in ${place.title}`);
            }
            if (place.mods.includes(them)) {
                site.buildRights!.setModerators(place.id, place.mods.filter(x => x !== them), did);
                lifted.push(`no longer moderates ${place.title}`);
            }
            site.building?.reload();
        }
        if (!lifted.length) {
            return refused(400, "They're a guest already, as far as you can say.");
        }
        site.moderation.log('guest', them, `${lifted.join('; ')}, by ${by}`);
        return done(`They ${lifted.join(', and ')}.`);
    }

    //  An owner keeps someone out of all the places they own (H48 step 5,
    //  Resonite's "ban from my hosted sessions"), or lets them back; those
    //  inside go to the entryway
    function ownerKeepOut(did: string, them: string, verb: 'ban' | 'unban', forText: string | null, reason: string): Act {
        if (!world || !entryBans || !site.moderation) {
            return refused(404, 'There is no common space here.');
        }
        if (!muteLimit.allow(did)) {
            return refused(429, 'Too many changes; try again later.');
        }
        const by = chatLabel(did) ?? did;
        if ('unban' === verb) {
            const mine = entryBans.active(them).filter(b => 'owner' === b.scope && b.owner === did);
            if (!mine.length) {
                return refused(400, "They aren't kept out of your places.");
            }
            mine.forEach(b => entryBans.lift(b.id));
            site.moderation.log('place-unban', them, `${by}'s places, by ${by}`);
            return done('Let back into your places.');
        }
        if (!site.mayBeKeptOut(them)) {
            return refused(403, "They're one of this hub's admins or moderators.");
        }
        let forMs: number | null;
        try {
            forMs = parseDuration(forText ?? 'forever');
        } catch {
            return refused(400, 'For how long: 30m, 12h, 7d or forever.');
        }
        const b = entryBans.ban(them, 'owner', { owner: did }, { did, label: by }, forMs, reason);
        //  those inside one of the places go to the entryway
        const at = world.where.get(them)?.place;
        if (at && site.entryBanOf(them, at)) {
            world.move(them, world.entry.id, null, by);
        }
        site.moderation.log('place-ban', them, `${by}'s places${b.until ? ` until ${b.until}` : ''}${b.reason ? `: ${b.reason}` : ''}, by ${by}`);
        return done(`Kept out of your places${b.until ? ` until ${b.until.slice(0, 16).replace('T', ' ')} UTC` : ''}.`);
    }

    //  How loud someone is for |did| alone (build_voice.md §2f): 0 to 2,
    //  1 as they are
    function volumeFor(res: ServerResponse, did: string, person: unknown, volume: number): void {
        if (!site.moderation || !isPersonId(person) || person === `person:${did}`) {
            return json(res, 400, { error: 'Name someone else.' });
        }
        if (!Number.isFinite(volume) || volume < 0 || volume > 2) {
            return json(res, 400, { error: 'A volume is from 0 to 2.' });
        }
        if (!muteLimit.allow(did)) {
            return json(res, 429, { error: 'Too many changes; try again later.' });
        }
        try {
            site.moderation.setVolume(did, person, volume);
        } catch (e) {
            if (e instanceof HubError) {
                return json(res, 400, { error: e.message });
            }
            throw e;
        }
        return json(res, 200, { ok: true });
    }

    //  |how|: all of them, their sound alone (build_voice.md §2f), or null
    //  to unmute
    function muteFor(res: ServerResponse, did: string, person: unknown, how: 'all' | 'sound' | null): void {
        if (!site.moderation || !isPersonId(person)) {
            return json(res, 400, { error: 'Name someone to mute.' });
        }
        if (person === `person:${did}`) {
            return json(res, 400, { error: "You can't mute yourself." });
        }
        if (!muteLimit.allow(did)) {
            return json(res, 429, { error: 'Too many changes; try again later.' });
        }
        if (how) {
            const found = personNow(person);
            if (!found) {
                return json(res, 404, { error: "That person isn't here now." });
            }
            try {
                site.moderation.mute(did, person, found.label, 'sound' === how);
            } catch (e) {
                if (e instanceof HubError) {
                    return json(res, 400, { error: e.message });
                }
                throw e;
            }
        } else {
            site.moderation.unmute(did, person);
        }
        site.live?.poke();
        return json(res, 200, { ok: true });
    }

    //  A move the admin asked for from the command line: to a place, or
    //  within theirs to stand near something there
    function moveFromLog(did: string, detail: string): void {
        let asked: { place?: unknown; near?: unknown } = {};
        try {
            asked = JSON.parse(detail) as typeof asked;
        } catch {
            return;
        }
        const place = 'string' === typeof asked.place ? asked.place : null;
        let near = 'string' === typeof asked.near ? asked.near : null;
        const at = world?.where.get(did);
        if (near && at && (place === null || place === at.place)) {
            const present = site.live?.presentWith(did, null) ?? new Set<string>();
            const zone = world?.place(at.place);
            if (!present.has(near) && !zone?.exits.some(e => `exit:${e.name}` === near)) {
                log(`world: the admin's move of ${did}: nothing called ${near} where they are`);
                near = null;
            }
        } else {
            near = null;
        }
        const refused = world?.move(did, place, near, 'the admin');
        log(`world: the admin moved ${did}${refused ? `: not done: ${refused}` : ` to ${place ?? at?.place}`}`);
    }

    function reportFrom(res: ServerResponse, reporter: string, person: unknown, note: unknown): void {
        if (!site.moderation || !isPersonId(person)) {
            return json(res, 400, { error: 'Name someone to report.' });
        }
        const text = 'string' === typeof note ? note.trim() : '';
        if (!text || text.length > MaxNote) {
            return json(res, 400, { error: `Say what happened, in up to ${MaxNote} characters.` });
        }
        const found = personNow(person);
        if (!found) {
            return json(res, 404, { error: "That person isn't here now." });
        }
        if (!site.complaintLimit.allow(reporter)) {
            return json(res, 429, { error: 'You have sent several reports lately; try again later.' });
        }
        //  where: the reported person's place, else the reporter's; and whose
        //  room that is, for its board's sysop (build_board_places.md)
        const place =
            (person.startsWith('person:did:') ? world?.where.get(person.slice(7))?.place : undefined) ??
            world?.where.get(reporter)?.place ??
            null;
        const report = site.moderation.report({
            reporter,
            person,
            subject: found.subject,
            label: found.label,
            note: text,
            place,
            board: (place && world?.place(place)?.owner) || null,
            //  what was said where the reporter is
            messages: chat ? (chat.roomsOf(reporter).length ? chat.recent(chat.roomsOf(reporter)) : chat.recent()) : [],
        });
        log(`moderation: report ${report.id} about ${person}`);
        return json(res, 200, { ok: true });
    }

    //  How someone appears in chat: from who they signed in as, never from
    //  anything their client says
    function chatLabel(did: string): string | null {
        if (did === chat?.botDid) {
            return config.domain;
        }
        const handle = profiles?.get(did)?.handle;
        return handle ? `@${handle}` : null;
    }

    function chatPeople(res: ServerResponse, who: WebSession | null, url: URL): void {
        if (!who) {
            return json(res, 401, { error: 'Sign in first.' });
        }
        if (!chat || !presence?.mayJoin(who.did)) {
            return json(res, 403, { error: "You can't join this room." });
        }
        return json(res, 200, peopleInRoom(url.searchParams.getAll('did'), who.did));
    }

    //  Who is in the room, less anyone |muter| muted, whose messages their
    //  chat hides (muted)
    function peopleInRoom(
        dids: string[],
        muter: string | null
    ): { here: { did: string; label: string }[]; labels: Record<string, string>; muted: string[]; hear?: string } {
        const labels: Record<string, string> = {};
        for (const did of dids.slice(0, MaxLabelLookups)) {
            if (isDid(did)) {
                labels[did] = chatLabel(did) ?? did;
            }
        }
        const muted = muter
            ? [...(site.moderation?.muted(muter) ?? [])].filter(p => p.startsWith('person:did:')).map(p => p.slice(7))
            : [];
        const hidden = new Set(muted);
        const here = (chat?.connected() ?? [])
            .filter(did => !hidden.has(did))
            .map(did => ({ did, label: chatLabel(did) ?? did }));
        //  what they get of others' voices, where the hub has voice: their
        //  chat leaves out lines said aloud for those who chose sound alone
        //  and whether typed lines are spoken to them, where the hub speaks them
        return {
            here,
            labels,
            muted,
            ...(deps.voice && muter ? { hear: site.wordsFor(muter).hear } : {}),
            ...(deps.voice && muter && profiles && deps.voiceWords?.speech().ready ? { speak: profiles.voice(muter).speak } : {}),
        };
    }

    function chatPage(res: ServerResponse, who: WebSession): void {
        if (!presence?.mayJoin(who.did)) {
            return send(res, 200, spacePage(who));
        }
        const blocked = blockedFrom(who.did, 'room');
        if (blocked) {
            return send(
                res,
                200,
                page('Chat', `<p class="warn">${esc(blocked)}</p>`, who)
            );
        }
        const socket = config.site.publicUrl.replace(/^http/, 'ws');
        const panel = panelFor(who);
        return send(res, 200, page('Chat', chatPageBody(config.space.chat.room, panel), who), {
            'Content-Security-Policy': `default-src 'none'; script-src 'self'; connect-src 'self' ${socket}; style-src 'unsafe-inline'; img-src 'self'; font-src 'self'; form-action 'self' https:; frame-ancestors 'none'; base-uri 'none'`,
        });
    }

    //  A single-use chat login for the person signed in
    //  Whether |did| may be in the voice room of |placeId|: let into the
    //  space and its rooms, standing in that place, and let be there (the
    //  pass's rule, and the rule each room is kept to)
    //  ── A place's own sound (build_voice.md §2f, place_sound.ts) ──
    return {
        adminAct, roomReportsPage, panelFor, roomsOwned, boardSysop, boardSay, roomOwnerAct, moderateCommand,
        volumeFor, muteFor, moveFromLog, reportFrom, chatLabel, chatPeople, peopleInRoom, chatPage,
    };
}
