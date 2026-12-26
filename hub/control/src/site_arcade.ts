//  The arcade's calls (arcade.ts): a terminal taken, kept and let go, and
//  passes into a place's room of screens (voice.ts), to watch or to cast.
import type { ServerResponse } from 'node:http';
import { PlayReach, type Turn } from './arcade.ts';
import type { WebSession } from './signin.ts';
import type { SiteContext } from './site_context.ts';

export function makeArcade(site: SiteContext) {
    const { deps, log, arcade, profiles, world, chat, json, blockedFrom, standsIn, voiceLimit, useLimit, maySetSound } = site;

    const terminalOf = (id: string) => site.building?.entities().find(e => e.id === id && e.arcade) ?? null;
    const nameOf = (who: WebSession) => `@${(profiles?.get(who.did)?.handle ?? who.handle ?? who.did).replace(/^@/, '')}`;

    //  Whether a turn goes on: they still stand in its place, let be there,
    //  and the terminal still has a game
    const mayPlay = (t: Turn): boolean => standsIn(t.did, t.place) && terminalOf(t.thing)?.zone === `zone:${t.place}`;

    //  A terminal taken by someone standing at it: a pass to cast what they
    //  play, where it casts and the hub has a voice server to carry it
    function play(res: ServerResponse, who: WebSession | null, thing: string): void {
        if (!who) {
            return json(res, 401, { error: 'Sign in first.' });
        }
        const e = terminalOf(thing);
        const here = world?.where.get(who.did);
        if (!world || !e?.arcade || !here || e.zone !== `zone:${here.place}`) {
            return json(res, 404, { error: "There's no such game where you stand." });
        }
        const blocked = blockedFrom(who.did, 'space') ?? blockedFrom(who.did, 'room');
        if (blocked || !standsIn(who.did, here.place)) {
            return json(res, 403, { error: blocked ?? "You can't play here right now." });
        }
        if (!e.arcade.url) {
            return json(res, 409, { error: "The hub doesn't have its game any more." });
        }
        const at = world.whereNow(here);
        if (Math.hypot(e.at.x - at.x, e.at.z - at.z) > PlayReach) {
            return json(res, 409, { error: 'Walk up to it first.' });
        }
        if (!useLimit.allow(who.did)) {
            return json(res, 429, { error: 'Too many attempts; try again in a minute.' });
        }
        const again = arcade.of(who.did)?.thing === thing;
        if (!arcade.take(who.did, thing, here.place)) {
            const by = profiles?.get(arcade.holding(thing)!.did)?.handle;
            return json(res, 409, { error: `${by ? `@${by}` : 'Someone'} is playing it now.` });
        }
        site.live?.poke();
        const room = world.roomOf(who.did);
        if (room && !again) {
            chat?.act(who.did, room, `starts playing ${e.arcade.title}`);
        }
        const casts = e.arcade.casts && deps.voice ? deps.voice.screensPass({ did: who.did, name: nameOf(who) }, here.place, true) : null;
        return json(res, 200, { game: e.arcade, ...(casts ? { casts } : {}) });
    }

    //  Their page still plays: false, the terminal is no longer theirs
    function keep(res: ServerResponse, who: WebSession | null): void {
        return json(res, 200, { playing: !!who && arcade.keep(who.did) });
    }

    //  A terminal let go by who plays; or someone's turn at |thing| ended by
    //  those with the say over its place (its owners, moderators, the hub's)
    function stop(res: ServerResponse, who: WebSession | null, thing: string): void {
        if (!who) {
            return json(res, 401, { error: 'Sign in first.' });
        }
        const turn = thing ? arcade.holding(thing) : arcade.of(who.did);
        if (!turn) {
            return json(res, 200, { stopped: false });
        }
        if (turn.did !== who.did) {
            if (!maySetSound(who.did, turn.place)) {
                return json(res, 403, { error: 'Only they, or those with the say over this place, can stop it.' });
            }
            log(`arcade: ${who.did} ended ${turn.did}'s turn at ${turn.thing} in ${turn.place}`);
        }
        ended([turn]);
        return json(res, 200, { stopped: true });
    }

    //  Turns that are over: let go, the view told, and nothing more of theirs
    //  shown (their pass goes on some minutes, so they're sent out)
    function ended(turns: Turn[]): void {
        turns.forEach(t => arcade.leave(t.did));
        if (turns.length) {
            site.live?.poke();
        }
    }

    //  A pass to watch the screens where one stands
    function screensPass(res: ServerResponse, who: WebSession | null): void {
        if (!deps.voice) {
            return json(res, 404, { error: 'This hub casts nothing to its screens.' });
        }
        if (!who) {
            return json(res, 401, { error: 'Sign in first.' });
        }
        const here = world?.where.get(who.did)?.place;
        if (!here || !standsIn(who.did, here)) {
            return json(res, 403, { error: "You can't watch the screens there right now." });
        }
        if (!voiceLimit.allow(who.did)) {
            return json(res, 429, { error: 'Too many attempts; try again in a minute.' });
        }
        return json(res, 200, { ...deps.voice.screensPass({ did: who.did, name: nameOf(who) }, here, false), place: here });
    }

    //  Every few seconds: turns over let go, then each room of screens kept
    //  to those who may watch in it, and to those who hold a terminal there
    async function sweepArcade(): Promise<void> {
        ended(arcade.sweep(mayPlay));
        await deps.voice?.sweepScreens((did, place, casts) => standsIn(did, place) && (!casts || arcade.of(did)?.place === place), log);
    }

    return { arcadePlay: play, arcadeKeep: keep, arcadeStop: stop, screensPass, sweepArcade };
}
