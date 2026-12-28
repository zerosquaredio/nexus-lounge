//  Forms from one's own page (/me): MUD keys, themes, look, deck, voice, nodes.
import { controlsBody, ControlsPath } from './controls_page.ts';
import { DeckPath, PlugPath } from './deck_page.ts';
import { Plugs } from './profiles.ts';
import { HubError } from './errors.ts';
import { esc, page } from './html.ts';
import { LookPath } from './look_page.ts';
import { isPersonId, Moderation } from './moderation.ts';
import { MudPagePath } from './mud_keys.ts';
import { lookColoursOf, lookOptionsOf, MaxLookHeight, MinLookHeight } from './profiles.ts';
import type { WebSession } from './signin.ts';
import { NodeArranges } from './node_arrange.ts';
import { NodeDescribes } from './node_describe.ts';
import { modelPagePolicy } from './model_files.ts';
import { ArrangePath, DescribePath, HideTagPath, NodePageStyle } from './node_page.ts';
import { PortalRe } from './signon.ts';
import { type Answered, type FormVisit, NotMine } from './site_visit.ts';
import { BoardThemePath, ThemeDeletePath, themeEditor, ThemePath } from './theme_page.ts';
import { themeFromForm } from './themes.ts';
import type { SiteContext } from './site_context.ts';

export function makeMyForms(site: SiteContext) {
    const {
        deps, config, registry, log, changeLimit, themeLimit, profiles, themes, houseRules, yourData, presence,
        mudKeys, chat, world, send, themesListFor, redirect, sessionCookie, accountTooNew, dashboard,
        registerPage, controlsHeaders, mudShut, mudUrl, mudPage, nodeSection, nodeCredentials, setVoice,
    } = site;

    const describes = deps.nodeFiles ? new NodeDescribes({ config, registry, files: deps.nodeFiles }) : null;

    const arranges = deps.nodeFiles ? new NodeArranges({ config, registry, files: deps.nodeFiles }) : null;

    //  one's own page's forms, for someone signed in
    async function myForms({ req, res, url, path, token, who, form }: FormVisit & { who: WebSession }): Promise<Answered> {
        if (presence && '/me/bbs' === path) {
            const name = (form.get('bbs') ?? '').trim().toLowerCase();
            const answer = form.get('answer');
            if (
                ('confirmed' !== answer && 'denied' !== answer) ||
                !presence.memberships(who.did).some(m => m.bbs === name)
            ) {
                return send(
                    res,
                    400,
                    page('Not understood', '<p>That form was not understood.</p>', who)
                );
            }
            if (!changeLimit.allow(who.did)) {
                return send(res, 429, page('Too many changes', '<p>Try again later.</p>', who));
            }
            profiles?.get(who.did) ?? profiles?.signedIn(who);
            presence.answer(who.did, name, answer);
            site.live?.poke();
            log(`site: ${who.did} ${answer} ${name}`);
            return redirect(res, '/me');
        }

        //  someone's key to a board's MUD (build_mud_clients.md)
        if (MudPagePath === path) {
            const name = (form.get('bbs') ?? '').trim().toLowerCase();
            const portal = form.get('portal') ?? '';
            const act = form.get('act');
            if (!/^[a-z0-9-]{1,63}$/.test(name) || !PortalRe.test(portal) || ('make' !== act && 'remove' !== act)) {
                return send(res, 400, page('Not understood', '<p>That form was not understood.</p>', who));
            }
            if (!changeLimit.allow(who.did)) {
                return send(res, 429, page('Too many changes', '<p>Try again later.</p>', who));
            }
            if ('remove' === act) {
                const mine = mudKeys.mine(who.did, name, portal);
                if (mine) {
                    mudKeys.remove(mine.id);
                    log(`site: ${who.did} removed their MUD key for ${name}/${portal}`);
                }
                return redirect(res, 'me' === form.get('back') ? '/me' : mudUrl(name, portal));
            }
            if (mudShut(who.did, name, portal)) {
                return send(res, 403, mudPage(who, name, portal));
            }
            const { key } = mudKeys.make(who.did, name, portal);
            log(`site: ${who.did} made a MUD key for ${name}/${portal}`);
            return send(res, 200, mudPage(who, name, portal, key), { 'Cache-Control': 'no-store' });
        }

        if (site.moderation && '/me/unmute' === path) {
            const person = form.get('person');
            if (isPersonId(person)) {
                site.moderation.unmute(who.did, person);
                site.live?.poke();
            }
            return redirect(res, '/me');
        }

        //  a theme of their own, saved or deleted (design pass step 5)
        if (ThemePath === path || ThemeDeletePath === path) {
            if (!themeLimit.allow(who.did)) {
                return send(res, 429, page('Too many changes', '<p>Try again later.</p>', who));
            }
            if (ThemeDeletePath === path) {
                const gone = themes.remove(who.did, Number(form.get('id')));
                return send(res, gone ? 200 : 404, page('Themes', themesListFor(req, who, gone ? { ok: true, text: 'Deleted. Anyone who used it is back to the hub’s.' } : { ok: false, text: 'That isn’t one of your themes.' }), who));
            }
            const id = form.get('id') ? Number(form.get('id')) : null;
            const got = themeFromForm(form, who.handle ? `@${who.handle}` : who.did);
            const shared = '1' === form.get('shared');
            const again = (problems: string[]) =>
                send(res, 400, page('Theme', themeEditor({ id, name: got.name, values: got.values, shared, problems }), who), controlsHeaders());
            if (got.problems.length) {
                return again(got.problems);
            }
            const saved = themes.save(who.did, id, got.name, got.values, shared);
            if ('string' === typeof saved) {
                return again([saved]);
            }
            return send(res, 200, page('Themes', themesListFor(req, who, { ok: true, text: `Saved “${got.name}”. Press Use to see the hub in it.` }), who));
        }

        //  the theme a board offers on its own pages, its owner's choice
        if (BoardThemePath === path) {
            const name = (form.get('name') ?? '').trim().toLowerCase();
            const bbs = registry.system(name);
            if (!bbs || bbs.sysopDid !== who.did) {
                return send(res, 404, dashboard(who, `You have no system called "${name}".`));
            }
            const raw = form.get('theme') ?? '';
            const t = raw ? themes.get(Number(raw)) : null;
            if (raw && (!t || !themes.mayUse(t, who.did, null))) {
                return send(res, 400, dashboard(who, 'That theme isn’t yours or shared.'));
            }
            themes.setBoardTheme(bbs.name, t ? t.id : null);
            return redirect(res, '/bbs');
        }

        //  their controls (controls.ts), checked whole, or the defaults again
        if (profiles && ControlsPath === path) {
            if (!changeLimit.allow(who.did)) {
                return send(res, 429, page('Too many changes', '<p>Try again later.</p>', who));
            }
            profiles.get(who.did) ?? profiles.signedIn(who);
            try {
                profiles.setControls(who.did, 'yes' === form.get('reset') ? null : (form.get('controls') ?? ''));
            } catch (e) {
                if (e instanceof HubError) {
                    return send(res, 400, page('Controls', controlsBody(`<p class="error">${esc(e.message)}</p>`), who), controlsHeaders());
                }
                throw e;
            }
            return send(res, 200, page('Controls', controlsBody('<p class="ok">Saved. The map takes them when it next loads.</p>'), who), controlsHeaders());
        }

        if (profiles && deps.voice && '/me/voice' === path) {
            if (!changeLimit.allow(who.did)) {
                return send(res, 429, page('Too many changes', '<p>Try again later.</p>', who));
            }
            profiles.get(who.did) ?? profiles.signedIn(who);
            if (!setVoice(who.did, form)) {
                return send(res, 400, page('Not understood', '<p>That form was not understood.</p>', who));
            }
            return redirect(res, '/me#voice');
        }

        if (profiles && '/me/signon' === path) {
            const value = form.get('signon');
            if ('on' !== value && 'off' !== value) {
                return send(res, 400, page('Not understood', '<p>That form was not understood.</p>', who));
            }
            if (!changeLimit.allow(who.did)) {
                return send(res, 429, page('Too many changes', '<p>Try again later.</p>', who));
            }
            profiles.get(who.did) ?? profiles.signedIn(who);
            profiles.setSignOn(who.did, 'on' === value);
            return redirect(res, '/me');
        }

        if (profiles && '/me/picture' === path) {
            const value = form.get('picture') ?? '';
            const board = value.startsWith('board:') ? value.slice(6) : null;
            if ('on' !== value && 'off' !== value && !board) {
                return send(res, 400, page('Not understood', '<p>That form was not understood.</p>', who));
            }
            if (!changeLimit.allow(who.did)) {
                return send(res, 429, page('Too many changes', '<p>Try again later.</p>', who));
            }
            profiles.get(who.did) ?? profiles.signedIn(who);
            if (board) {
                //  a portrait a board they confirmed offers for them
                const offered = deps.memberAssets?.forDid(who.did).some(c => c.bbs === board);
                if (!offered || 'confirmed' !== presence?.answerOf(who.did, board)) {
                    return send(
                        res,
                        400,
                        page('Not offered', `<p>${esc(board)} doesn't offer you a portrait you can use here.</p>`, who)
                    );
                }
                profiles.setPortraitFrom(who.did, board);
                deps.pictures?.forget(who.did);
                site.live?.tick();
                return redirect(res, '/me');
            }
            profiles.setPicture(who.did, 'on' === value);
            if ('off' === value) {
                deps.pictures?.forget(who.did);
            }
            site.live?.tick();
            return redirect(res, '/me');
        }

        //  the deck they carry (resource_node.md §1.2)
        if (profiles && DeckPath === path) {
            const value = form.get('deck') ?? '';
            const ok = 'auto' === value || 'none' === value || !!deps.worldLooks?.decks().some(d => d.name === value);
            if (!ok) {
                return send(res, 400, page('Not offered', "<p>That deck isn't offered here.</p>", who));
            }
            if (!changeLimit.allow(who.did)) {
                return send(res, 429, page('Too many changes', '<p>Try again later.</p>', who));
            }
            profiles.get(who.did) ?? profiles.signedIn(who);
            profiles.setDeckFrom(who.did, 'auto' === value ? null : value);
            site.live?.tick();
            return redirect(res, DeckPath);
        }

        //  where on them a cable goes in (profiles.ts Plugs)
        if (profiles && PlugPath === path) {
            const value = form.get('plug') ?? '';
            const plug = Plugs.find(p => p === value) ?? null;
            if (!plug && 'auto' !== value) {
                return send(res, 400, page('Not offered', '<p>There is no such place to plug in.</p>', who));
            }
            if (!changeLimit.allow(who.did)) {
                return send(res, 429, page('Too many changes', '<p>Try again later.</p>', who));
            }
            profiles.get(who.did) ?? profiles.signedIn(who);
            profiles.setPlug(who.did, plug);
            site.live?.tick();
            return redirect(res, '/me#plug');
        }

        //  how tall their look is drawn (null: as made)
        if (profiles && '/me/height' === path) {
            const given = (form.get('metres') ?? '').trim();
            const metres = Number(given);
            if ('as-made' !== given && !(Number.isFinite(metres) && metres * 100 >= MinLookHeight && metres * 100 <= MaxLookHeight)) {
                return send(res, 400, page('Not a height', `<p>A height here is from ${MinLookHeight / 100} to ${MaxLookHeight / 100} metres.</p><p><a href="/me">Back</a></p>`, who));
            }
            if (!changeLimit.allow(who.did)) {
                return send(res, 429, page('Too many changes', '<p>Try again later.</p>', who));
            }
            profiles.setLookHeight(who.did, 'as-made' === given ? null : metres * 100);
            site.live?.poke();
            return redirect(res, '/me');
        }
        if (profiles && '/me/look' === path) {
            const value = form.get('look') ?? '';
            const ok =
                'auto' === value ||
                'hub' === value ||
                (value.startsWith('board:') && !!deps.worldLooks?.boardLook(value.slice(6), 'person') &&
                    'confirmed' === presence?.answerOf(who.did, value.slice(6))) ||
                (value.startsWith('offer:') && !!deps.worldLooks?.offeredLook(value.slice(6)));
            if (!ok) {
                return send(res, 400, page('Not offered', "<p>That look isn't offered to you here.</p>", who));
            }
            if (!changeLimit.allow(who.did)) {
                return send(res, 429, page('Too many changes', '<p>Try again later.</p>', who));
            }
            //  what they chose of its options, where its page sent any:
            //  "0,2,1", a choice for each option in order
            const given = form.get('options');
            const options = null === given || '' === given.trim() ? undefined : lookOptionsOf(given.split(',').map(n => Number(n.trim())));
            if (null === options) {
                return send(res, 400, page('Not choices', "<p>Those aren't choices of a look's options.</p>", who));
            }
            profiles.get(who.did) ?? profiles.signedIn(who);
            //  and its parts' colours, likewise: {part: #rrggbb}, each one of
            //  the look's own
            const from = 'auto' === value ? null : value;
            const dyed = form.get('colours');
            const colours = null === dyed || '' === dyed.trim() ? undefined : lookColoursOf(dyed);
            const parts = colours && Object.keys(colours).length ? site.lookParts(who.did, from) : [];
            if (null === colours || Object.keys(colours ?? {}).some(p => !parts.includes(p))) {
                return send(res, 400, page('Not its parts', "<p>Those aren't colours of that look's parts.</p>", who));
            }
            profiles.setLookFrom(who.did, from, options, colours);
            site.live?.tick();
            return redirect(res, LookPath);
        }

        //  one's own node's files moved, renamed, deleted
        if (arranges && ArrangePath === path) {
            return redirect(res, await arranges.take(who.did, form));
        }
        //  what one says of a file on one's own node, or of a tag
        if (describes && (DescribePath === path || HideTagPath === path)) {
            const done = await describes.take(path, who.did, form);
            return 'to' in done
                ? redirect(res, done.to)
                : send(res, done.status, page('Your node', `<style>${NodePageStyle}</style>${nodeSection(who, done.why, done.query)}`, who), { 'Content-Security-Policy': modelPagePolicy(config.site.publicUrl) });
        }

        //  a resource node of one's own (build_resource_nodes.md)
        if (path.startsWith('/me/node')) {
            const own = registry.leavesOf(who.did).find(l => 'node' === l.kind && l.sysopDid === who.did) ?? null;
            const fail = (status: number, text: string) =>
                send(
                    res,
                    status,
                    '/me/node' === path ? registerPage(who, undefined, {}, text) : page('Your node', nodeSection(who, text), who)
                );
            if (!config.nodes.enabled) {
                return fail(404, "This hub doesn't take resource nodes.");
            }
            if (!changeLimit.allow(who.did)) {
                return fail(429, 'Too many changes. Try again later.');
            }
            const name = (form.get('name') ?? '').trim().toLowerCase();
            if ('/me/node' === path) {
                const young = await accountTooNew(who.did, 'resource nodes');
                if (young) {
                    return fail(403, young);
                }
                try {
                    if (config.nodes.approval) {
                        const app = registry.apply(name, who.did, null, {}, form.get('note') ?? '', 'node');
                        new Moderation(registry.db).log('apply', app.name, `node, from ${who.did}`);
                        log(`site: ${who.did} asked for the node ${app.name}`);
                        return redirect(res, '/node');
                    }
                    const { bbs: node, token } = registry.add(name, who.did, null, {}, 'node');
                    log(`site: ${who.did} registered the node ${node.name}`);
                    return send(res, 200, nodeCredentials(who, node.name, token, true));
                } catch (e) {
                    if (e instanceof HubError) {
                        return fail(400, e.message);
                    }
                    throw e;
                }
            }
            if ('/me/node/withdraw' === path) {
                registry.withdraw(name, who.did);
                return redirect(res, '/node');
            }
            //  the same answer for "not yours" and "no such node"
            if (!own || own.name !== name) {
                return fail(404, `You have no node called "${name}".`);
            }
            if ('/me/node/token' === path) {
                if ('active' !== own.state) {
                    return fail(403, `${name} is suspended; ask the hub's admin.`);
                }
                const token = registry.rotateToken(name);
                log(`site: ${who.did} made a new token for the node ${name}`);
                return send(res, 200, nodeCredentials(who, name, token, false));
            }
            if ('/me/node/remove' === path) {
                registry.remove(name);
                log(`site: ${who.did} removed the node ${name}`);
                return redirect(res, '/node');
            }
            return fail(404, 'Nothing here.');
        }

        if (profiles && ('/me/presence' === path || '/me/forget' === path)) {
            if ('/me/forget' === path) {
                profiles.remove(who.did);
                //  and where they stood in the world
                site.standings?.forget(who.did);
                world?.left.delete(who.did);
                //  their avatars standing in places
                site.building?.figures.forget(who.did, 'hub');
                //  their node goes with them (build_resource_nodes.md)
                for (const l of registry.leavesOf(who.did)) {
                    if ('node' === l.kind && l.sysopDid === who.did) {
                        registry.remove(l.name);
                    }
                }
                for (const a of registry.applicationsFor(who.did, 'node')) {
                    registry.withdraw(a.name, who.did);
                }
                deps.pictures?.forget(who.did);
                site.moderation?.forget(who.did);
                houseRules?.forget(who.did);
                //  the rest that is theirs to delete (H40); never bans,
                //  silences, keep-outs or reports
                yourData.forget(who.did);
                themes.forget(who.did);
                for (const k of mudKeys.list({ did: who.did })) {
                    mudKeys.remove(k.id);
                }
                chat?.sweep();
                site.live?.tick();
                log(`site: ${who.did} removed their profile`);
                return redirect(res, '/', { 'Set-Cookie': sessionCookie('', 0) });
            }
            const value = form.get('presence');
            if ('on' !== value && 'off' !== value) {
                return send(
                    res,
                    400,
                    page('Not understood', '<p>That form was not understood.</p>', who)
                );
            }
            if (!changeLimit.allow(who.did)) {
                return send(res, 429, page('Too many changes', '<p>Try again later.</p>', who));
            }
            profiles.get(who.did) ?? profiles.signedIn(who);
            profiles.setPresence(who.did, 'on' === value);
            site.live?.poke();
            return redirect(res, '/me');
        }
        return NotMine;
    }
    return { myForms };
}
