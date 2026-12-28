//  The arcade's calls (arcade.ts): a terminal taken, kept and let go, and
//  passes into a place's room of screens (voice.ts), to watch or to cast.
import type { ServerResponse } from 'node:http';
import { MostStory, PlayReach, savesOf, type Terminal, type Turn } from './arcade.ts';
import { Limiter } from './limiter.ts';
import type { WebSession } from './signin.ts';
import type { SiteContext } from './site_context.ts';
import { linesOf, namedLines, signLines, type Line } from './story_lines.ts';

//  what the room's own game has saved, sent as it's played
export const ArcadeStoryPath = '/space/arcade/story';

export function makeArcade(site: SiteContext) {
    const { deps, log, arcade, profiles, world, chat, json, blockedFrom, standsIn, voiceLimit, useLimit, maySetSound } = site;

    //  (each thing typed is a save: more than most calls, and small)
    const storyLimit = new Limiter(120, 60 * 1000, Date.now);
    //  the turns as they were last told
    let told = '';

    const terminalOf = (id: string) => site.building?.entities().find(e => e.id === id && e.arcade) ?? null;
    const nameOf = (who: WebSession) => `@${(profiles?.get(who.did)?.handle ?? who.handle ?? who.did).replace(/^@/, '')}`;

    //  The room's own save for |who|, and its lines with the names of those
    //  who typed them, but for any they muted
    function saveFor(who: WebSession, t: Terminal): { kept: Record<string, string>; text: Line[] } {
        const muted = site.moderation?.muted(who.did);
        const save = arcade.servers.get(t.server!)!.read(t.slot, t.game);
        const text = namedLines(save.lines, did => {
            const handle = muted?.has(`person:${did}`) || muted?.has(did) ? null : profiles?.get(did)?.handle;
            return handle ? `@${handle.replace(/^@/, '')}` : null;
        });
        return { kept: save.kept, text };
    }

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
        const terminal = site.building?.terminalOf(thing);
        const here = world?.where.get(who.did);
        if (!world || !e?.arcade || !terminal || !here || e.zone !== `zone:${here.place}`) {
            return json(res, 404, { error: "There's no such game where you stand." });
        }
        const blocked = blockedFrom(who.did, 'space') ?? blockedFrom(who.did, 'room');
        if (blocked || !standsIn(who.did, here.place)) {
            return json(res, 403, { error: blocked ?? "You can't play here right now." });
        }
        if (!e.arcade.url) {
            return json(res, 409, { error: terminal.server ? "The hub doesn't have its game any more." : "Its server isn't there." });
        }
        const at = world.whereNow(here);
        if (Math.hypot(e.at.x - at.x, e.at.z - at.z) > PlayReach) {
            return json(res, 409, { error: 'Walk up to it first.' });
        }
        if (!useLimit.allow(who.did)) {
            return json(res, 429, { error: 'Too many attempts; try again in a minute.' });
        }
        const again = arcade.of(who.did)?.thing === thing;
        const shared = !!e.arcade.shared;
        if (!arcade.take(who.did, terminal, here.place)) {
            const by = profiles?.get(arcade.holder(who.did, terminal)!.did)?.handle;
            return json(res, 409, { error: `${by ? `@${by}` : 'Someone'} is playing it now.` });
        }
        site.live?.poke();
        const room = world.roomOf(who.did);
        if (room && !again) {
            chat?.act(who.did, room, `${shared ? 'takes a turn at' : 'starts playing'} ${e.arcade.title}`);
        }
        const casts = e.arcade.casts && deps.voice ? deps.voice.screensPass({ did: who.did, name: nameOf(who) }, here.place, true) : null;
        return json(res, 200, { game: e.arcade, ...(casts ? { casts } : {}), ...(shared ? { ...saveFor(who, terminal), you: nameOf(who) } : {}) });
    }

    //  Their page still plays, or they've stepped away from it: false, the
    //  terminal is no longer theirs
    function keep(res: ServerResponse, who: WebSession | null, away: boolean): void {
        const playing = !!who && arcade.keep(who.did, away);
        tellChanged();
        return json(res, 200, { playing });
    }

    //  What the room's own game has saved, from who plays it now, and what
    //  it has said (null: a page from before it was sent apart)
    function story(res: ServerResponse, who: WebSession | null, thing: string, saves: string, text: string | null): void {
        if (!who) {
            return json(res, 401, { error: 'Sign in first.' });
        }
        const turn = arcade.of(who.did);
        if (!turn?.shared || turn.thing !== thing || !mayPlay(turn)) {
            return json(res, 200, { playing: false });
        }
        if (!storyLimit.allow(who.did)) {
            return json(res, 429, { error: 'Too many at once; the next is kept.' });
        }
        const kept = savesOf(saves);
        const said = null === text ? null : linesOf(text);
        if (!kept || (null !== text && (!said || saves.length + text.length > MostStory))) {
            return json(res, 400, { error: "That isn't a game's saves, or is too much." });
        }
        arcade.acted(who.did);
        const { server, slot, game } = turn.terminal;
        const store = arcade.servers.get(server!)!;
        const was = store.lines(slot, game);
        const lines = said ? signLines(was, said, who.did) : was;
        store.write(slot, game, { kept, lines }, Date.now());
        if (JSON.stringify(lines) !== JSON.stringify(was)) {
            site.live?.poke();
        }
        tellChanged();
        return json(res, 200, { playing: true });
    }

    //  The view told where what a turn looks like has changed
    function tellChanged(): void {
        const now = arcade.states();
        if (now !== told) {
            told = now;
            site.live?.poke();
        }
    }

    //  A terminal let go by who plays; or someone's turn at |thing| ended by
    //  those with the say over its place (its owners, moderators, the hub's)
    //  (|mine|: their own at that terminal and no other, as their page says
    //  on leaving it: they may hold another by the time it's heard)
    function stop(res: ServerResponse, who: WebSession | null, thing: string, mine = ''): void {
        if (!who) {
            return json(res, 401, { error: 'Sign in first.' });
        }
        const turn = thing ? arcade.holding(thing) : arcade.of(who.did);
        if (!turn || (mine && turn.thing !== mine)) {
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
        tellChanged();
        await deps.voice?.sweepScreens((did, place, casts) => standsIn(did, place) && (!casts || arcade.of(did)?.place === place), log);
    }

    return { arcadePlay: play, arcadeKeep: keep, arcadeStop: stop, arcadeStory: story, screensPass, sweepArcade };
}
