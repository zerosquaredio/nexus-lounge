//  Forms from one's boards' page (/bbs): registering, asking, entrances, tokens.
import { isBoardAsk, offeredAsks } from './access.ts';
import { HubError } from './errors.ts';
import { Moderation, withActor } from './moderation.ts';
import { MudPort } from './registry.ts';
import type { WebSession } from './signin.ts';
import { type Answered, type FormVisit, NotMine } from './site_visit.ts';
import type { SiteContext } from './site_context.ts';

export function makeBoardForms(site: SiteContext) {
    const {
        config, registry, log, changeLimit, access, world, boardHas, send, redirect, accountTooNew, dashboard,
        registerPage, credentials, port, accountDid,
    } = site;

    //  the boards page's forms, for someone signed in
    async function boardForms({ req, res, url, path, token, who, form }: FormVisit & { who: WebSession }): Promise<Answered> {
        if ('/bbs' === path) {
            const values = {
                name: (form.get('name') ?? '').trim().toLowerCase(),
                webPort: form.get('webPort') ?? '',
                wsPort: form.get('wsPort') ?? '',
                bbsAccount: (form.get('bbsAccount') ?? '').trim(),
                note: form.get('note') ?? '',
                kind: 'mud' === form.get('kind') ? 'mud' : 'bbs',
                mudPort: form.get('mudPort') ?? '',
                portal: (form.get('portal') ?? '').trim().toLowerCase(),
            };
            if (!config.registration.open) {
                return send(res, 403, registerPage(who));
            }
            if ('yes' !== form.get('rating')) {
                return send(
                    res,
                    400,
                    registerPage(who, "Confirm your system's rating to register it.", values)
                );
            }
            if (!changeLimit.allow(who.did)) {
                return send(res, 429, registerPage(who, 'Too many changes. Try again later.', values));
            }
            const tooNew = await accountTooNew(who.did);
            if (tooNew) {
                return send(res, 403, registerPage(who, tooNew, values));
            }
            try {
                const mud = 'mud' === values.kind;
                const ports = mud
                    ? { web: port(values.mudPort, MudPort) }
                    : { web: port(values.webPort, 8080), ws: port(values.wsPort, 8810) };
                const kind = mud ? ('mud' as const) : ('bbs' as const);
                const portal = mud ? values.portal || null : null;
                const bbsDid = await accountDid(values.bbsAccount);
                if (config.registration.approval) {
                    const app = registry.apply(values.name, who.did, bbsDid, ports, form.get('note') ?? '', kind, portal);
                    new Moderation(registry.db).log('apply', app.name, `from ${who.did}${mud ? ', a MUD' : ''}`);
                    log(`site: ${who.did} applied for ${app.name}`);
                    return redirect(res, '/bbs');
                }
                const { bbs, token: bbsToken } = registry.add(values.name, who.did, bbsDid, ports, kind, portal);
                log(`site: ${who.did} registered ${bbs.name}`);
                return send(res, 200, credentials(who, bbs, bbsToken, true));
            } catch (e) {
                if (e instanceof HubError) {
                    return send(res, 400, registerPage(who, e.message, values));
                }
                throw e;
            }
        }

        //  a sysop asks for something for their BBS, or withdraws that
        //  (build_access_requests.md)
        if ('/bbs/ask' === path || '/bbs/ask/withdraw' === path) {
            const fail = (status: number, text: string) =>
                send(res, status, dashboard(who, undefined, {}, { ok: false, text }));
            if (!changeLimit.allow(who.did)) {
                return fail(429, 'Too many changes. Try again later.');
            }
            try {
                if ('/bbs/ask/withdraw' === path) {
                    const n = Number(form.get('id'));
                    if (!Number.isInteger(n) || n < 1) {
                        return fail(400, 'Not a request.');
                    }
                    const r = withActor(`web:${who.did}`, () => access.withdraw(n, who.did));
                    log(`site: ${who.did} withdrew request #${n} for ${r.bbs}`);
                    return redirect(res, '/bbs#access');
                }
                const name = (form.get('name') ?? '').trim().toLowerCase();
                const bbs = registry.get(name);
                //  the same answer for "not yours" and "no such BBS"
                if (!bbs || bbs.sysopDid !== who.did) {
                    return fail(404, `You have no system called "${name}".`);
                }
                const what = form.get('what');
                if (!isBoardAsk(what)) {
                    return fail(400, 'Ask for one of those listed.');
                }
                //  art is shown on the hub's terms (section 5a): its sysop says so
                if ('art' === what && 'yes' !== form.get('rights')) {
                    return fail(400, 'To ask for its art, confirm it has the right to publish what it publishes, and lets the hub show it.');
                }
                const { request, already } = withActor(`web:${who.did}`, () =>
                    access.ask(bbs, who.did, what, form.get('note') ?? '', w => boardHas(bbs.name, w), offeredAsks(config))
                );
                if (!already) {
                    log(`site: ${who.did} asked for ${what} for ${bbs.name} (#${request.id})`);
                }
                return send(
                    res,
                    200,
                    dashboard(who, undefined, {}, {
                        ok: true,
                        text: already
                            ? `You asked for that already, on ${request.askedAt.slice(0, 10)}; it waits for the admins.`
                            : `Asked. ${bbs.name}'s request waits for the hub's admins.`,
                    })
                );
            } catch (e) {
                if (e instanceof HubError) {
                    return fail(400, e.message);
                }
                throw e;
            }
        }

        //  a sysop asks a place to let one of their mobs visit
        //  (build_access_requests.md §3)
        if ('/bbs/ask-mob' === path) {
            const answer = (status: number, ok: boolean, text: string) =>
                send(res, status, dashboard(who, undefined, {}, undefined, { ok, text }));
            if (!changeLimit.allow(who.did)) {
                return answer(429, false, 'Too many changes. Try again later.');
            }
            const bbs = registry.get((form.get('bbs') ?? '').trim().toLowerCase());
            const { mobs } = site;
            const o = bbs && bbs.sysopDid === who.did ? mobs?.mobs().find(m => m.bbs === bbs.name && m.rkey === form.get('mob')) : null;
            const place = world?.place(form.get('place') ?? '');
            //  the same answer for "not yours" and "no such mob"
            if (!bbs || !o || !mobs) {
                return answer(404, false, 'You have no such mob.');
            }
            if (!place) {
                return answer(404, false, 'There is no such place.');
            }
            try {
                const { request, already } = withActor(`web:${who.did}`, () =>
                    access.askMob(bbs, o.rkey, who.did, place, form.get('note') ?? '', mobs.keptOut(place, o))
                );
                if (!already) {
                    log(`site: ${who.did} asked for ${bbs.name}'s mob ${o.rkey} to visit ${place.id} (#${request.id})`);
                }
                const decides = place.owner ? `${place.owner}'s sysop` : "the hub's admins";
                return answer(
                    200,
                    true,
                    already
                        ? `You asked that already, on ${request.askedAt.slice(0, 10)}; it waits for ${decides}.`
                        : `Asked. ${o.title}'s request waits for ${decides}.`
                );
            } catch (e) {
                if (e instanceof HubError) {
                    return answer(400, false, e.message);
                }
                throw e;
            }
        }

        if ('/bbs/withdraw' === path) {
            const name = (form.get('name') ?? '').trim().toLowerCase();
            if (registry.withdraw(name, who.did)) {
                log(`site: ${who.did} withdrew the application for ${name}`);
            }
            return redirect(res, '/bbs');
        }

        if ('/bbs/rotate' === path || '/bbs/remove' === path || '/bbs/account' === path || '/bbs/entrance' === path) {
            const name = (form.get('name') ?? '').trim().toLowerCase();
            const bbs = registry.system(name);
            //  the same answer for "not yours" and "no such BBS"
            if (!bbs || bbs.sysopDid !== who.did) {
                return send(res, 404, dashboard(who, `You have no system called "${name}".`));
            }
            if ('active' !== bbs.state) {
                return send(res, 403, dashboard(who, `${name} is suspended; ask the hub's admin.`));
            }
            if (!changeLimit.allow(who.did)) {
                return send(res, 429, dashboard(who, 'Too many changes. Try again later.'));
            }
            if ('/bbs/account' === path) {
                try {
                    const did = await accountDid((form.get('bbsAccount') ?? '').trim());
                    registry.setBbsDid(name, did);
                    log(`site: ${who.did} set the account of ${name} to ${did ?? '(none)'}`);
                    return redirect(res, '/bbs');
                } catch (e) {
                    if (e instanceof HubError) {
                        return send(res, 400, dashboard(who, e.message));
                    }
                    throw e;
                }
            }
            if ('/bbs/entrance' === path) {
                try {
                    const e = registry.setEntrance(name, form.get('title') ?? '', form.get('description') ?? '');
                    withActor(`web:${who.did}`, () => new Moderation(registry.db).log('mud-entrance', name, e.title));
                    log(`site: ${who.did} set the entrance of ${name}`);
                    site.mudEntrances();
                    return redirect(res, '/bbs');
                } catch (e) {
                    if (e instanceof HubError) {
                        return send(res, 400, dashboard(who, e.message));
                    }
                    throw e;
                }
            }
            if ('/bbs/rotate' === path) {
                const fresh = registry.rotateToken(name);
                log(`site: ${who.did} rotated the token of ${name}`);
                return send(res, 200, credentials(who, bbs, fresh, false));
            }
            registry.remove(name);
            log(`site: ${who.did} removed ${name}`);
            return redirect(res, '/bbs');
        }
        return NotMine;
    }
    return { boardForms };
}
