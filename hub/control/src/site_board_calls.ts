//  What boards' own programs ask of the hub (build_access_requests.md): presence
//  reports, chat, mutes, voice, sound and moderation for someone at their door.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { BbsChatPath } from './chat.ts';
import { HubError } from './errors.ts';
import { personId } from './live.ts';
import { claimsOf } from './member_assets.ts';
import { blockText } from './moderation.ts';
import { parseReport, type ReportedMember } from './presence.ts';
import { isDid } from './rules.ts';
import type { DoorFound } from './site.ts';
import { MaxForm, MaxReport, readBody } from './site_http.ts';
import { throughBoard } from './through_board.ts';
import { HearChoices } from './voice_words.ts';
import type { SiteContext } from './site_context.ts';

export function makeBoardCalls(site: SiteContext) {
    const {
        deps, config, registry, log, changeLimit, profiles, presence, signOn, reportLimit, chatLimit, chat,
        redeemLimit, blockedFrom, spoke, json, reply,
    } = site;

    //  Which of a BBS's reported members are in the common space now, and
    //  when they last did something there (H19): so the BBS doesn't log them
    //  off while they are busy here. Only people allowed in, with their
    //  presence on, and only by the DID the BBS itself reported
    function activeMembers(members: ReportedMember[]): { did: string; activeAt: string }[] {
        const out: { did: string; activeAt: string }[] = [];
        for (const m of members) {
            if (!m.did || !presence?.mayJoin(m.did) || false === profiles?.get(m.did)?.presence) {
                continue;
            }
            const times = [site.live?.activeAt(m.did) ?? null, chat?.activeAt?.(m.did) ?? null].filter(
                (t): t is number => null !== t
            );
            if (times.length) {
                out.push({ did: m.did, activeAt: new Date(Math.max(...times)).toISOString() });
            }
        }
        return out;
    }

    //  A BBS reports its members (F18): authenticated by its tunnel token,
    //  and speaking only for itself
    async function presenceReport(req: IncomingMessage, res: ServerResponse): Promise<void> {
        if (!presence) {
            return json(res, 404, { error: 'This hub has no common space.' });
        }
        const auth = String(req.headers.authorization ?? '');
        const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
        let body: unknown;
        try {
            body = JSON.parse(await readBody(req, MaxReport));
        } catch (e) {
            return json(res, e instanceof HubError ? 413 : 400, { error: 'A report is a JSON object.' });
        }
        const name = (body as { bbs?: unknown } | null)?.bbs;
        const bbs = registry.authenticateBoard(name, token);
        if (!bbs) {
            //  the same answer for no such BBS, a wrong token and a suspended one
            return json(res, 401, { error: 'Not a BBS on this hub, or the wrong token.' });
        }
        spoke(req, bbs, 'board');
        if (!reportLimit.allow(bbs.name)) {
            return json(res, 429, { error: 'Too many reports; one a minute is plenty.' });
        }
        const takes = true === (body as { signOn?: unknown }).signOn;
        if (takes !== signOn.takes.has(bbs.name)) {
            log(
                `sign-on: ${bbs.name} ${takes ? 'takes' : 'no longer takes'} it${
                    takes && !signOn.allows(bbs.name) ? ', but this hub doesn\'t allow it (signOn)' : ''
                }`
            );
        }
        signOn.reported(bbs.name, takes);
        try {
            //  a member that's wrong is refused alone, and said so
            const { members, refused: notTaken } = parseReport(body);
            presence.report(bbs, members, takes);
            //  what it offers for its members (member_assets.ts): a claim
            //  that's wrong is refused alone too
            let refused: { member: string; why: string }[] = [...notTaken];
            if (deps.memberAssets) {
                const claimed = claimsOf(body);
                refused = [...refused, ...deps.memberAssets.record(bbs, claimed.claims, claimed.refused)];
                void deps.memberAssets.refresh().catch(e => log(`member assets: ${(e as Error).message}`));
            }
            site.live?.poke();
            return json(res, 200, {
                ok: true,
                members: members.length,
                active: activeMembers(members),
                ...(refused.length ? { refused } : {}),
            });
        } catch (e) {
            if (e instanceof HubError) {
                return json(res, 400, { error: e.message });
            }
            throw e;
        }
    }

    //  A BBS learns whom a sign-on ticket is for (signon.ts): authenticated
    //  by its tunnel token, for tickets made for it alone. Or whom a sign-on
    //  session is for, when its terminal reconnects: { "bbs", "session" },
    //  while the person still lets the hub sign them in. Anything wrong is
    //  the same "no", so it learns nothing more
    async function signOnRedeem(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const auth = String(req.headers.authorization ?? '');
        const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
        let body: { bbs?: unknown; ticket?: unknown; session?: unknown } | null;
        try {
            body = JSON.parse(await readBody(req, 1024)) as typeof body;
        } catch {
            return json(res, 400, { error: 'A JSON object: {"bbs", "ticket"}.' });
        }
        const bbs = registry.authenticateBoard(body?.bbs, token);
        if (!bbs) {
            return json(res, 401, { error: 'Not a BBS on this hub, or the wrong token.' });
        }
        spoke(req, bbs, 'board');
        if (!redeemLimit.allow(bbs.name)) {
            return json(res, 429, { error: 'Too many at once.' });
        }
        if (undefined !== body?.session) {
            const back = signOn.resume(body.session, bbs.name);
            if (!back || false === profiles?.get(back.did)?.signOn) {
                log(`sign-on: ${bbs.name} gave a session that isn't good`);
                return json(res, 404, { error: 'No such ticket.' });
            }
            log(`sign-on: ${back.did} signed in again at ${bbs.name}`);
            return json(res, 200, { did: back.did, handle: back.handle });
        }
        const who = signOn.redeem(body?.ticket, bbs.name);
        if (!who) {
            log(`sign-on: ${bbs.name} gave a ticket that isn't good`);
            return json(res, 404, { error: 'No such ticket.' });
        }
        log(`sign-on: ${who.did} signed in at ${bbs.name}${who.portal ? ` through ${who.portal}` : ''}`);
        return json(res, 200, { did: who.did, handle: who.handle, ...(who.portal ? { portal: who.portal } : {}) });
    }

    //  A BBS asking for one of its members, inside the BBS (F19): the BBS by
    //  its tunnel token, the member by what it reported. Never from a web
    //  page. A status if not; `allowed` checks again later
    function doorFor(req: IncomingMessage, url: URL): DoorFound | { status: number; error: string } {
        const refused = (status: number) => ({ status, error: doorError(status) });
        if (!presence) {
            return refused(404);
        }
        if (req.headers.origin) {
            return refused(403);
        }
        const auth = String(req.headers.authorization ?? '');
        const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
        const name = url.searchParams.get('bbs');
        const bbs = registry.authenticateBoard(name, token);
        if (!bbs) {
            return refused(401);
        }
        spoke(req, bbs, 'board');
        const did = url.searchParams.get('did');
        const user = url.searchParams.get('user');
        if (!!did === !!user || (did && !isDid(did)) || (user && user.length > 64)) {
            return refused(400);
        }
        const door = presence.doorAccess(bbs, did, user);
        if (!door) {
            //  told who, if it was the hub's admin
            const blocked = presence.memberBlock(bbs.name, did, user);
            return blocked ? { status: 403, error: blockText(blocked, config.domain) } : refused(403);
        }
        const allowed = () => {
            const now = registry.authenticateBoard(name, token);
            const still = now ? presence.doorAccess(now, did, user) : null;
            return !!still && still.kind === door.kind && still.did === door.did;
        };
        return { bbs, door, allowed, member: { did, user } };
    }

    //  Why a door was refused, for the BBS to show its member
    function doorError(status: number): string {
        return (
            {
                400: 'Name the BBS, and its member by did or user.',
                401: 'Not a BBS on this hub, or the wrong token.',
                403: "This member can't join the hub's space from this BBS right now.",
                404: 'This hub has no common space.',
                429: 'Too many connections for this member.',
                503: 'Chat is not available right now.',
            }[status] ?? 'Refused.'
        );
    }

    const NotThemselves = 'Only members who confirmed this BBS at the hub can chat from it.';

    async function doorChatToken(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
        const found = doorFor(req, url);
        if ('status' in found) {
            return json(res, found.status, { error: found.error });
        }
        if (!chat) {
            return json(res, 404, { error: 'This hub has no chat.' });
        }
        const { door } = found;
        if (!door.chat || !door.did) {
            return json(res, 403, { error: NotThemselves });
        }
        const blocked = blockedFrom(door.did, 'room');
        if (blocked) {
            return json(res, 403, { error: blocked });
        }
        if (!chatLimit.allow(door.did)) {
            return json(res, 429, { error: 'Too many attempts; try again in a minute.' });
        }
        try {
            return json(res, 200, await chat.issue({ did: door.did, handle: profiles?.get(door.did)?.handle ?? null }, BbsChatPath));
        } catch (e) {
            if (e instanceof HubError && 'chat-not-allowed' === e.code) {
                return json(res, 403, { error: e.message });
            }
            log(`chat: no login for ${door.did} from ${door.bbs}: ${(e as Error).message}`);
            return json(res, 503, { error: 'Chat is not available right now.' });
        }
    }

    function doorChatPeople(req: IncomingMessage, res: ServerResponse, url: URL): void {
        const found = doorFor(req, url);
        if ('status' in found) {
            return json(res, found.status, { error: found.error });
        }
        if (!chat) {
            return json(res, 404, { error: 'This hub has no chat.' });
        }
        const { door } = found;
        return json(res, 200, site.peopleInRoom(url.searchParams.getAll('label'), 'account' === door.kind ? door.did : null));
    }

    //  Who a member muted, to unmute them from inside their BBS
    function doorMutes(req: IncomingMessage, res: ServerResponse, url: URL): void {
        const found = doorFor(req, url);
        if ('status' in found) {
            return json(res, found.status, { error: found.error });
        }
        const { door } = found;
        if ('account' !== door.kind || !door.did || !site.moderation) {
            return json(res, 403, { error: 'Only members who confirmed this BBS at the hub can mute people from it.' });
        }
        //  (those whose sound alone they muted still read in the door)
        return json(res, 200, { mutes: site.moderation.mutes(door.did).filter(m => !m.sound).map(m => ({ person: m.person, label: m.label })) });
    }

    //  A member muting or reporting someone from inside their BBS
    async function doorAct(req: IncomingMessage, res: ServerResponse, url: URL, what: 'mute' | 'report'): Promise<void> {
        const found = doorFor(req, url);
        if ('status' in found) {
            return json(res, found.status, { error: found.error });
        }
        let body: { person?: unknown; mute?: unknown; note?: unknown } | null;
        try {
            body = JSON.parse(await readBody(req, MaxForm)) as typeof body;
        } catch {
            body = null;
        }
        if (!body || 'object' !== typeof body) {
            return json(res, 400, { error: 'Send a JSON object.' });
        }
        const { door } = found;
        if ('mute' === what) {
            //  mutes belong to an account: someone the hub knows as themselves
            if ('account' !== door.kind || !door.did) {
                return json(res, 403, { error: 'Only members who confirmed this BBS at the hub can mute people from it.' });
            }
            //  (a door mutes all of someone: it plays no sound to mute alone)
            return site.muteFor(res, door.did, body.person, false !== body.mute ? 'all' : null);
        }
        return site.reportFrom(res, door.did ?? personId(door), body.person, body.note);
    }

    //  A member choosing, from inside their BBS, what they get of others'
    //  voices: text, audio or both (build_voice.md decision 3; /voice in
    //  the door). As /voice in the chat, for those the hub knows as themselves
    async function doorVoice(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
        const found = doorFor(req, url);
        if ('status' in found) {
            return json(res, found.status, { error: found.error });
        }
        const { door } = found;
        if (!deps.voice) {
            return json(res, 404, { error: 'This hub has no voice.' });
        }
        if ('account' !== door.kind || !door.did) {
            return json(res, 403, { error: 'Only members who confirmed this BBS at the hub can choose this from it.' });
        }
        let body: { hear?: unknown; speak?: unknown } | null;
        try {
            body = JSON.parse(await readBody(req, MaxForm)) as typeof body;
        } catch {
            body = null;
        }
        //  what they hear of voices, and (board 1.3) whether typed lines are
        //  spoken to them: either or both
        const hear = body && 'object' === typeof body ? body.hear : undefined;
        const speak = body && 'object' === typeof body ? body.speak : undefined;
        if (
            (undefined === hear && undefined === speak) ||
            (undefined !== hear && ('string' !== typeof hear || !(HearChoices as readonly string[]).includes(hear))) ||
            (undefined !== speak && 'boolean' !== typeof speak)
        ) {
            return json(res, 400, { error: 'Say text, audio or both, or spoken on or off.' });
        }
        if (!changeLimit.allow(door.did)) {
            return json(res, 429, { error: 'Too many changes. Try again later.' });
        }
        const set = site.setVoice(
            door.did,
            new URLSearchParams({ ...(undefined !== hear ? { hear: hear as string } : {}), ...(undefined !== speak ? { speak: speak ? 'on' : 'off' } : {}) })
        );
        return set ? json(res, 200, { hear: set.hear ?? 'both', speak: set.speak }) : json(res, 400, { error: 'That was not understood.' });
    }

    //  A room's sound from a board's door (board.setRoomSound, build_voice.md
    //  §2f part 6): the place the member stands in, as the map sets it
    async function doorRoomSound(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
        const found = doorFor(req, url);
        if ('status' in found) {
            return json(res, found.status, { error: found.error });
        }
        const { door } = found;
        if ('account' !== door.kind || !door.did) {
            return json(res, 403, { error: 'Only members who confirmed this BBS at the hub can change a room’s sound from it.' });
        }
        let body: { volume?: unknown; off?: unknown; for?: unknown } | null;
        try {
            body = JSON.parse(await readBody(req, MaxForm)) as typeof body;
        } catch {
            body = null;
        }
        if (
            !body ||
            'object' !== typeof body ||
            (undefined !== body.volume && !Number.isInteger(body.volume)) ||
            (undefined !== body.off && 'boolean' !== typeof body.off) ||
            (undefined !== body.for && 'string' !== typeof body.for)
        ) {
            return json(res, 400, { error: 'A volume (0 to 100), off (true or false), and for how long (1h, 2h, 1d or forever).' });
        }
        const form = new URLSearchParams({
            ...(undefined !== body.volume ? { volume: String(body.volume) } : {}),
            off: true === body.off ? 'yes' : 'no',
            ...(undefined !== body.for ? { for: body.for as string } : {}),
        });
        const did = door.did;
        return throughBoard(did, door.bbs, () => site.setPlaceSound(res, { did }, form));
    }

    //  A typed moderation command from a board's door (board.moderate, H48):
    //  /kick, /ban, /unban, /silence, /unsilence, /respawn, as on the chat
    //  page, for a member who confirmed the board at the hub, acting where
    //  they have the say in that board's own rooms (through_board.ts)
    async function doorModerate(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
        const found = doorFor(req, url);
        if ('status' in found) {
            return json(res, found.status, { error: found.error });
        }
        const { door } = found;
        if ('account' !== door.kind || !door.did) {
            return json(res, 403, { error: 'Only members who confirmed this BBS at the hub can moderate from it.' });
        }
        let body: { command?: unknown; text?: unknown } | null;
        try {
            body = JSON.parse(await readBody(req, MaxForm)) as typeof body;
        } catch {
            body = null;
        }
        if (!body || 'object' !== typeof body || 'string' !== typeof body.command || 'string' !== typeof body.text || body.text.length > 500) {
            return json(res, 400, { error: 'A command (kick, ban, unban, silence, unsilence or respawn) and what follows it.' });
        }
        const { did } = door;
        const { command, text } = body;
        return reply(res, throughBoard(did, door.bbs, () => site.moderateCommand(did, command, text)));
    }
    return {
        presenceReport, signOnRedeem, doorFor, doorError, NotThemselves, doorChatToken, doorChatPeople,
        doorMutes, doorAct, doorVoice, doorRoomSound, doorModerate,
    };
}
