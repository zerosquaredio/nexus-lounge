//  Forms sent to the hub that anyone may send, or that say themselves who may:
//  signing in, reports, the admin's, moderation's and the shared world's.
import { askName, roomBoardOf } from './access.ts';
import {
    type AdminAct, AdminActPath, AdminAgainPath, viewOf as adminViewOf, type AdminWhat, CarriedFields,
    confirmBody, needsConfirm, pathOf, staleBody,
} from './admin_page.ts';
import { HubError } from './errors.ts';
import { page } from './html.ts';
import { pageOf as liveObjectPage } from './live_objects.ts';
import { modelPagePolicy } from './model_files.ts';
import { describeSubject, parseSubject, withActor } from './moderation.ts';
import { OldThemeChoicePath, ThemeChoicePath } from './page_themes.ts';
import { isDid, labelForHost } from './rules.ts';
import { SignOnPath } from './signon.ts';
import { ArcadeStoryPath } from './site_arcade.ts';
import { BeganCookie, BeganSeconds, countedAddress, HandleRe, LibraryActPath } from './site_http.ts';
import { type Answered, type FormVisit, NotMine } from './site_visit.ts';
import { newToken } from './tokens.ts';
import type { SiteContext } from './site_context.ts';

export function makeForms(site: SiteContext) {
    const {
        deps, config, registry, signin, liveObjects, log, signinLimit, changeLimit, themes, presence, access,
        chat, world, adminGate, adminPage, adminDo, abuseLimit, abuseDayLimit, useLimit, send, notFound,
        viewCookie, viewBack, objectPageFor, redirect, sessionCookie, keptCookie, agreementText, landing,
        roomRequestsPage, blockedFrom, libraryPage, json, reply, signOnStart, adminAct, roomsOwned,
        roomOwnerAct, moderateCommand, volumeFor, muteFor, reportFrom, setPlaceSound, setSoundBan, voicePass,
        arcadePlay, arcadeKeep, arcadeStop, arcadeStory, screensPass,
        voiceSaid, setVoice, chatToken, reportPage,
    } = site;

    //  forms anyone may send, or that say themselves who may
    async function spaceForms({ req, res, url, path, token, who, form }: FormVisit): Promise<Answered> {
        //  "Continue as", on the hub's own page
        if (path.startsWith(SignOnPath) && /^[a-z0-9-]{1,63}$/i.test(path.slice(SignOnPath.length))) {
            return signOnStart(res, true, who, path.slice(SignOnPath.length), form.get('portal'), token);
        }

        if (AdminActPath === path || AdminAgainPath === path) {
            const gate = adminGate(who);
            const from = req.headers['sec-fetch-site'];
            if ('hidden' === gate || (undefined !== from && 'same-origin' !== from)) {
                return send(res, 404, notFound(req, who ?? undefined));
            }
            if (AdminAgainPath === path) {
                signin.endSession(token);
                return redirect(res, '/signin', { 'Set-Cookie': sessionCookie('', 0) });
            }
            if ('stale' === gate) {
                return send(res, 403, page('Sign in again', staleBody(config.admins.freshHours), who!));
            }
            const what = form.get('what') as AdminWhat;
            const act = form.get('act') as AdminAct;
            const id = (form.get('id') ?? '').trim().slice(0, 200);
            const view = adminViewOf(what);
            if (needsConfirm(what, act, form) && 'yes' !== form.get('confirm')) {
                const reason = (form.get('reason') ?? '').slice(0, 300);
                const fields = Object.fromEntries(CarriedFields.map(f => [f, (form.get(f) ?? '').slice(0, 300)]));
                let says: string;
                if ('application' === what) {
                    says = `Reject the application for ${id}? Its sysop sees it was turned down${
                        reason ? `, with your reason: “${reason}”` : ''
                    }, and may apply again.`;
                } else if ('grant' === what) {
                    const n = Number(id);
                    const g = Number.isInteger(n) ? access.grant(n) : null;
                    says = g
                        ? `Take back ${askName(g)} from ${g.bbs}? It loses it at once, and may ask for it again.`
                        : `Take back grant #${id}?`;
                } else if ('room' === what) {
                    says = `Refuse the room ${id}? Nobody but admins sees it until its system changes it.`;
                } else if ('ban' === what) {
                    const systems = isDid(id) ? registry.leavesOf(id).map(b => b.name) : [];
                    says = `Ban ${id} from the hub for good? ${
                        systems.length
                            ? `It removes ${systems.join(', ')} at once: their tunnels drop within a minute, and they can't be brought back. `
                            : 'It runs no system here now. '
                    }It can't register another${reason ? `. Your reason: “${reason}”` : ''}.`;
                } else if ('board' === what) {
                    says = `Suspend ${id}? Its tunnel is cut within a minute and new ones are refused until you resume it. Its sysop sees that it's suspended${
                        reason ? `, with your reason: “${reason}”` : ''
                    }.`;
                } else {
                    let whom = id;
                    try {
                        whom = describeSubject(parseSubject(id));
                    } catch {
                        //  said as typed; the act itself refuses it
                    }
                    says = `Block ${whom} from ${
                        'room' === form.get('scope') ? 'the chat room' : 'the common space'
                    } for good? They're told the hub's admin blocked them${
                        reason ? `, and why: “${reason}”` : ''
                    }. You can lift it here later.`;
                }
                return send(res, 200, page('Are you sure?', confirmBody(what, id, act, fields, says), who!));
            }
            try {
                const [done, x] = adminDo(who!, what, id, act, form);
                log(`admin page: ${who!.did} ${act} ${what} ${id}`);
                return redirect(res, `${pathOf(view)}?done=${done}&x=${encodeURIComponent(x)}`);
            } catch (e) {
                if (e instanceof HubError) {
                    return adminPage(res, who!, 400, { ok: false, text: e.message }, view);
                }
                throw e;
            }
        }

        if ('/space/chat/token' === path) {
            return chatToken(res, who);
        }

        //  a pass into the voice room of the place they stand in (voice.ts)
        if ('/space/voice/pass' === path) {
            return voicePass(res, who);
        }
        //  a pass into the room of its screens, to watch (arcade.ts); a game
        //  at a terminal there taken, kept and let go
        if ('/space/screens/pass' === path) {
            return screensPass(res, who);
        }
        if ('/space/arcade/play' === path) {
            return arcadePlay(res, who, form.get('thing') ?? '');
        }
        if ('/space/arcade/keep' === path) {
            return arcadeKeep(res, who, 'yes' === form.get('away'));
        }
        if (ArcadeStoryPath === path) {
            return arcadeStory(res, who, form.get('thing') ?? '', form.get('kept') ?? '', form.get('text'));
        }
        if ('/space/arcade/stop' === path) {
            return arcadeStop(res, who, form.get('thing') ?? '', form.get('mine') ?? '');
        }
        //  someone's sound off, or back on (§2f)
        if ('/space/soundban' === path) {
            return reply(res, setSoundBan(who, form));
        }
        //  a place's own sound, by those with the say over it (§2f)
        if ('/space/place/sound' === path) {
            return setPlaceSound(res, who, form);
        }
        //  a line said aloud, written down in the speaker's browser
        if ('/space/voice/said' === path) {
            return voiceSaid(res, who, form);
        }
        //  their choices about voice, from the chat's /voice
        if ('/space/voice/settings' === path) {
            if (!who) {
                return json(res, 401, { error: 'Sign in first.' });
            }
            if (!changeLimit.allow(who.did)) {
                return json(res, 429, { error: 'Too many changes. Try again later.' });
            }
            const set = deps.voice ? setVoice(who.did, form) : null;
            return set ? json(res, 200, set) : json(res, 400, { error: 'That was not understood.' });
        }

        //  a board's sysop decides the mobs asking into its rooms
        //  (build_access_requests.md §3)
        if ('/space/requests' === path) {
            if (!who) {
                return redirect(res, '/signin');
            }
            const bbs = roomsOwned(who.did);
            if (!bbs) {
                return send(res, 404, page('Not found', "<p>You don't have rooms here.</p>", who));
            }
            const done = (status: number, ok: boolean, text: string) => send(res, status, roomRequestsPage(who, bbs, { ok, text }));
            if (!changeLimit.allow(who.did)) {
                return done(429, false, 'Too many changes. Try again later.');
            }
            const n = Number(form.get('id'));
            const act = form.get('act');
            const mine = (r: { area: string } | null) => !!r && roomBoardOf(r) === bbs;
            try {
                return withActor(`web:${who.did}`, () => {
                    if ('revoke' === act) {
                        const g = Number.isInteger(n) ? access.grant(n) : null;
                        if (!g || null === g.subject || !mine(g)) {
                            return done(404, false, 'Not one of your rooms\' grants.');
                        }
                        access.revoke(n);
                        return done(200, true, `Taken back: ${g.subject} may no longer visit.`);
                    }
                    const r = Number.isInteger(n) ? access.request(n) : null;
                    if (!r || 'mob' !== r.kind || !mine(r)) {
                        return done(404, false, 'Not a request into your rooms.');
                    }
                    if ('approve' === act) {
                        access.approve(n);
                        return done(200, true, `Let in: ${r.subject} may visit.`);
                    }
                    if ('decline' === act) {
                        access.decline(n, form.get('reason') ?? '');
                        return done(200, true, `Declined; its keeper sees it.`);
                    }
                    if ('invite' === act) {
                        access.invite(n);
                        return done(200, true, 'Its keeper may ask again now.');
                    }
                    return done(400, false, 'Let it visit, decline, take back or invite.');
                });
            } catch (e) {
                if (e instanceof HubError) {
                    return done(400, false, e.message);
                }
                throw e;
            }
        }

        //  using a live object from its page (build_object_actions.md
        //  §4): the same checks as from any view, then its program
        const objectUse = /^\/objects\/([a-z0-9-]{1,63})\/([A-Za-z0-9._:~%-]{1,600})\/use$/.exec(path);
        if (liveObjects && objectUse) {
            let rkey = '';
            try {
                rkey = decodeURIComponent(objectUse[2]!);
            } catch {
                //  not found, below
            }
            const bbs = objectUse[1]!;
            const object = liveObjects.deps.objects.objects().find(o => o.bbs === bbs && o.rkey === rkey);
            if (!object) {
                return send(res, 404, page('Not found', '<p>No live object here.</p>'));
            }
            const back = liveObjectPage(object);
            if (!who || !site.live) {
                return objectPageFor(res, 401, bbs, rkey, who, { notice: 'Sign in first.' });
            }
            if (!useLimit.allow(who.did)) {
                return objectPageFor(res, 429, bbs, rkey, who, { notice: 'Too many at once. Try again in a minute.' });
            }
            const action = (form.get('action') ?? '').slice(0, 24);
            const args: Record<string, string> = {};
            for (const [k, v] of form) {
                if (k.startsWith('arg.') && k.length <= 28 && '' !== v) {
                    args[k.slice(4)] = v.slice(0, 400);
                }
            }
            const id = `object:${object.did}/${object.rkey}`;
            const declared = liveObjects.entities().find(e => e.id === id)?.actions.find(a => a.name === action);
            if (declared?.confirm && 'yes' !== form.get('confirmed')) {
                return objectPageFor(res, 200, bbs, rkey, who, { confirming: { action, args } });
            }
            const refused = await site.live.use(who.did, site.live.actorOf(who.did), id, action, args);
            if (refused) {
                return objectPageFor(res, 409, bbs, rkey, who, { notice: refused });
            }
            log(`site: ${who.did} used ${object.bbs}'s ${object.title}: ${action}`);
            return redirect(res, back);
        }

        if (ThemeChoicePath === path || OldThemeChoicePath === path) {
            //  back to the page it came from, on this hub only
            const to = viewBack(form.get('back') ?? '/');
            let board: string | null = null;
            try {
                board = labelForHost(new URL(to, config.site.publicUrl).host, config.domain);
            } catch {
                board = null;
            }
            const view = themes.pageThemeFor(form.get('view'), who?.did ?? null, board);
            if (!view) {
                return redirect(res, to);
            }
            //  kept with them too, when signed in, so it follows them
            if (who) {
                themes.choose(who.did, view.id);
            }
            return redirect(res, to, { 'Set-Cookie': viewCookie(view.id) });
        }

        //  a typed moderation command from the chat page (H48)
        if (site.moderation && world && '/space/moderate' === path) {
            if (!who) {
                return json(res, 401, { error: 'Sign in first.' });
            }
            if (!presence?.mayJoin(who.did)) {
                return json(res, 403, { error: "You can't join this hub's common space." });
            }
            const text = form.get('text') ?? '';
            if (text.length > 500) {
                return json(res, 400, { error: 'That is too long.' });
            }
            return reply(res, moderateCommand(who.did, form.get('command'), text));
        }

        if (site.moderation && world && '/space/admin' === path) {
            if (!who) {
                return json(res, 401, { error: 'Sign in first.' });
            }
            if (!site.mayModerate(who.did)) {
                return json(res, 403, { error: "Only this hub's admins and moderators can do that." });
            }
            return reply(res, adminAct(who.did, form.get('person'), form.get('do'), form.get('for')));
        }

        if (site.moderation && site.boardPlaces && world && '/space/room' === path) {
            if (!who) {
                return json(res, 401, { error: 'Sign in first.' });
            }
            if (!presence?.mayJoin(who.did)) {
                return json(res, 403, { error: "You can't join this hub's common space." });
            }
            return reply(res, roomOwnerAct(who.did, form.get('person'), form.get('do'), form.get('for')));
        }

        //  a curator's say on an upload, or its uploader withdrawing it
        if (LibraryActPath === path && deps.hubLooks && site.buildRights) {
            if (!who) {
                return redirect(res, '/signin');
            }
            const name = form.get('name') ?? '';
            const n = Number(form.get('n'));
            const act = form.get('act');
            const found = deps.hubLooks.variant(name, n);
            const curates = site.buildRights.curates({ did: who.did });
            if (!found || !['review', 'withdraw'].includes(act ?? '') || ('review' === act ? !curates : !curates && found.variant.by !== who.did)) {
                return send(res, 403, libraryPage(who, "That isn't yours to do."), { 'Content-Security-Policy': modelPagePolicy(config.site.publicUrl) });
            }
            deps.hubLooks.reviewVariant(name, n, act as 'review' | 'withdraw');
            log(`library: ${who.did} ${'review' === act ? 'reviewed' : 'withdrew'} "${name}" ${n}`);
            site.building?.refreshAll();
            return send(res, 200, libraryPage(who, `"${name}" ${n} ${'review' === act ? 'is in the library for everyone' : 'is withdrawn: kept where it was chosen, offered no more'}.`), { 'Content-Security-Policy': modelPagePolicy(config.site.publicUrl) });
        }

        if (site.moderation && ('/space/mute' === path || '/space/report' === path || '/space/volume' === path)) {
            if (!who) {
                return json(res, 401, { error: 'Sign in first.' });
            }
            if (!presence?.mayJoin(who.did)) {
                return json(res, 403, {
                    error: blockedFrom(who.did, 'space') ?? "You can't join this hub's common space.",
                });
            }
            if ('/space/volume' === path) {
                return volumeFor(res, who.did, form.get('person'), Number(form.get('volume')));
            }
            if ('/space/mute' === path) {
                const how = form.get('mute');
                return muteFor(res, who.did, form.get('person'), 'off' === how ? null : 'sound' === how ? 'sound' : 'all');
            }
            return reportFrom(res, who.did, form.get('person'), form.get('note'));
        }

        if ('/signin' === path) {
            const handle = (form.get('handle') ?? '').trim().replace(/^@/, '');
            //  "Sign in with Bluesky": no handle; they approve at the
            //  sign-in server, as whoever they are signed in to there. A
            //  handle typed wins (Enter in its box presses the first
            //  button, which is this one)
            if ('server' === form.get('via') && !handle && config.site.signInServer && signin.startAt) {
                if (agreementText() && 'yes' !== form.get('agree')) {
                    return send(res, 400, landing('To sign in, tick the box to confirm.'));
                }
                if (!signinLimit.allow(countedAddress(req))) {
                    return send(res, 429, landing('Too many sign-in attempts. Try again in a few minutes.'));
                }
                try {
                    const browser = newToken();
                    return redirect(res, await signin.startAt(config.site.signInServer, browser), { 'Set-Cookie': keptCookie(BeganCookie, browser, BeganSeconds) });
                } catch (e) {
                    log(`signin start failed at ${config.site.signInServer}: ${(e as Error).message}`);
                    return send(res, 400, landing("Couldn't start signing in. Please try again."));
                }
            }
            if (!HandleRe.test(handle) || handle.length > 253) {
                return send(
                    res,
                    400,
                    landing('That doesn\'t look like a handle, such as "you.bsky.social".')
                );
            }
            if (agreementText() && 'yes' !== form.get('agree')) {
                return send(res, 400, landing('To sign in, tick the box to confirm.'));
            }
            if (!signinLimit.allow(countedAddress(req))) {
                return send(res, 429, landing('Too many sign-in attempts. Try again in a few minutes.'));
            }
            try {
                const browser = newToken();
                return redirect(res, await signin.start(handle, browser), { 'Set-Cookie': keptCookie(BeganCookie, browser, BeganSeconds) });
            } catch (e) {
                log(`signin start failed for ${handle}: ${(e as Error).message}`);
                return send(
                    res,
                    400,
                    landing(`Couldn't start signing in as ${handle}. Check the handle and try again.`)
                );
            }
        }

        if ('/report' === path) {
            const values = {
                bbs: (form.get('bbs') ?? '').trim().toLowerCase(),
                kind: form.get('kind') ?? '',
                details: form.get('details') ?? '',
                contact: form.get('contact') ?? '',
                asset: form.get('asset') ?? '',
            };
            const board = values.bbs ? registry.get(values.bbs) : null;
            if (values.bbs && (!board || 'active' !== board.state)) {
                return send(res, 400, reportPage(who, values, 'Choose a system from the list.'));
            }
            //  someone signed in is counted by themselves, so that a flood
            //  of others' reports doesn't shut them out
            if (who ? !abuseLimit.allow(who.did) : !abuseLimit.allow(countedAddress(req)) || !abuseDayLimit.allow('hub')) {
                return send(
                    res,
                    429,
                    reportPage(
                        who,
                        values,
                        'Too many reports have come in; try again later, or write instead.'
                    )
                );
            }
            try {
                const report = site.abuse.file({
                    ...values,
                    bbs: board?.name ?? null,
                    reporter: who?.did ?? null,
                });
                log(`abuse: report ${report.id} about ${report.bbs ?? 'the hub'}`);
                return send(
                    res,
                    200,
                    page(
                        'Report sent',
                        `<p>Thank you. Report ${report.id} has gone to this hub's admin.</p><p><a href="/">Back to the hub</a></p>`,
                        who ?? undefined
                    )
                );
            } catch (e) {
                if (e instanceof HubError) {
                    return send(res, 400, reportPage(who, values, e.message));
                }
                throw e;
            }
        }

        if ('/signout' === path) {
            signin.endSession(token);
            chat?.sweep();
            site.live?.tick();
            return redirect(res, '/', { 'Set-Cookie': sessionCookie('', 0) });
        }
        return NotMine;
    }
    return { spaceForms };
}
