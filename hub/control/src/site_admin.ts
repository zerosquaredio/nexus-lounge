//  The admin's pages and what their buttons do (admin_page.ts draws them): who may
//  open them, the lists they show, and each act with its line in the log.
import type { ServerResponse } from 'node:http';
import {
    askName, type BoardAsk, fileHas, forAdmins, inBoardRoom, roomSettingOf, takesMudClients,
} from './access.ts';
import {
    type AdminAct, type AdminBoard, adminBody, type AdminItems, AdminLogPage, type AdminPeople, type AdminView,
    type AdminWhat, boardsBody, logBody, peopleBody, placesBody, themesBody, versionsBody,
} from './admin_page.ts';
import { artDirs, artOnHub, AssetBlocks, resolveHash } from './asset_blocks.ts';
import { NodeHolds, sharedOnNodes } from './node_holds.ts';
import { banLogged, unbanLogged } from './bans.ts';
import { placeIdOf } from './board_places.ts';
import { setsFromText } from './build_rights.ts';
import { LooseThings, resetIn, ResetTimes } from './carrying.ts';
import { ComputeGrants } from './compute_grants.ts';
import { Directory } from './directory.ts';
import { HubError } from './errors.ts';
import { page } from './html.ts';
import { describeSubject, Moderation, parseDuration, parseSubject, withActor } from './moderation.ts';
import { limitsQuery, nodeLimits, setNodeLimits } from './node_limits.ts';
import { Profiles } from './profiles.ts';
import { Protocols } from './protocols.ts';
import { isDid } from './rules.ts';
import type { WebSession } from './signin.ts';
import { Usage as UsageTrends } from './usage.ts';
import type { SiteContext } from './site_context.ts';

export function makeAdmin(site: SiteContext) {
    const {
        deps, config, registry, log, now, profiles, themes, access, signOn, chat, worldStore, world, send,
    } = site;

    //  ── The admin page (build_admin_page.md) ──────────────────────────
    //  For the hub's admins, with admins.page on; anyone else is told
    //  there's nothing here. Looking and acting both want a sign-in from
    //  the last admins.freshHours
    function adminGate(who: WebSession | null): 'hidden' | 'stale' | 'ok' {
        if (!config.admins.page || !who || !site.isAdmin(who.did)) {
            return 'hidden';
        }
        const at = who.createdAt ? Date.parse(who.createdAt) : NaN;
        return Number.isFinite(at) && now() - at <= config.admins.freshHours * 60 * 60 * 1000 ? 'ok' : 'stale';
    }
    const adminLog = () => site.moderation ?? new Moderation(registry.db, now);
    const adminGrants = () => new ComputeGrants(registry.db, config.compute, now, access);
    //  What |bbs| has now, from hub.json, hubctl or a grant
    function boardHas(bbs: string, what: BoardAsk): boolean {
        const rooms = () => roomSettingOf(config, bbs, w => access.has(bbs, w));
        switch (what) {
            case 'rooms':
                return !!rooms();
            case 'rooms-free':
                return 'free' === rooms()?.rooms;
            case 'rooms-offline':
                return !!rooms()?.whileOffline;
            case 'objects':
                return adminGrants().objectsFor(bbs);
            case 'types':
                return 'none' !== adminGrants().typesFor(bbs);
            case 'sign-on':
                return signOn.allows(bbs);
            case 'art':
                return fileHas(config, bbs, 'art') || access.has(bbs, 'art');
            case 'mud-clients':
                return takesMudClients(config, bbs, w => access.has(bbs, w));
        }
    }
    const adminProfiles = () => profiles ?? new Profiles(registry.db);
    function adminNameOf(did: string): string {
        const handle = adminProfiles().get(did)?.handle;
        return handle ? `@${handle} (${did})` : did;
    }
    function adminItems(): AdminItems {
        const places = site.boardPlaces;
        const directory = deps.directory ?? null;
        return {
            applications: [
                ...registry.applications(false),
                ...registry.applications(false, 'mud'),
                ...registry.applications(false, 'node'),
            ].filter(
                a => 'pending' === a.status
            ),
            requests: access
                .open()
                .filter(forAdmins)
                .map(request => {
                    const bbs = registry.get(request.bbs);
                    const listing = bbs ? (directory?.forBbs(bbs)?.listing ?? null) : null;
                    return {
                        request,
                        bbs,
                        listing: listing ? { name: listing.name, rating: listing.rating } : null,
                        mob:
                            'mob' === request.kind
                                ? {
                                      title:
                                          site.mobs?.mobs().find(o => o.bbs === request.bbs && o.rkey === request.subject)?.title ??
                                          request.subject ??
                                          '',
                                      place: world?.place(request.area)?.title ?? request.area,
                                  }
                                : null,
                    };
                }),
            rooms: places
                ? places
                      .boards()
                      .flatMap(b =>
                          places.roomsOf(b).map(room => {
                              const placeId = placeIdOf(b, room.id);
                              return { placeId, room, status: places.statusOf(placeId), changes: places.changesOf(placeId) };
                          })
                      )
                      .filter(r => 'waiting' === r.status)
                : [],
            waiting: adminGrants().waiting(),
            abuse: site.abuse.list(false),
            onNodes: Object.fromEntries(
                site.abuse
                    .list(false)
                    .flatMap(r => (r.asset ? [[r.asset, sharedOnNodes(registry.db, { sha256: r.asset }).map(f => `${f.node}: ${f.path}`)] as const] : []))
                    .filter(([, places]) => places.length)
            ),
            space: site.moderation?.reports(false) ?? [],
            looks: deps.hubLooks?.uploads({ status: 'proposed' }).length ?? 0,
        };
    }
    const adminDirectory = () => deps.directory ?? new Directory(registry, config, () => new Date(now()));
    const adminArt = () => new AssetBlocks(registry.db, now);
    //  Stage 2: each board, and what this hub lets it do
    function adminBoards(): AdminBoard[] {
        const grants = adminGrants();
        const art = adminArt();
        const directory = adminDirectory();
        return registry.list().map(bbs => ({
            bbs,
            rooms: roomSettingOf(config, bbs.name, w => access.has(bbs.name, w))?.rooms ?? null,
            objects: grants.objectsFor(bbs.name),
            types: grants.typesFor(bbs.name),
            signOn: !config.signOn.enabled
                ? 'off'
                : !signOn.allows(bbs.name)
                  ? 'not allowed'
                  : signOn.offers(bbs.name)
                    ? 'on'
                    : 'allowed',
            artRefused: !!bbs.bbsDid && art.refuses(bbs.bbsDid),
            hidden: !!bbs.bbsDid && directory.isHidden(bbs.bbsDid),
            art: boardHas(bbs.name, 'art'),
            grants: [...access.grants(bbs.name), ...access.mobGrants().filter(g => g.bbs === bbs.name && !inBoardRoom(g))],
            declined: access
                .requests({ bbs: bbs.name, status: 'declined' })
                .filter(r => !r.invitedAt && null !== access.askAgainAt(r)),
        }));
    }
    //  ...and the blocks in force
    function adminPeople(who: WebSession): AdminPeople {
        const art = adminArt();
        return {
            moderators: site.groups.list().some(g => g.name === config.admins.moderators) ? site.groups.members(config.admins.moderators) : [],
            mayName: site.groups.isRoot(who.did),
            blocks: adminLog().blocks(false),
            hidden: adminDirectory().hidden(),
            art: art.list(),
            refused: art.refusedPublishers(),
            bans: registry.bans(),
        };
    }
    //  What a done act says, by a fixed key, so a link can't put words on
    //  the admin page
    const AdminDone: Record<string, string> = {
        approved: 'Approved',
        rejected: 'Rejected',
        opened: 'Opened',
        refused: 'Refused',
        closed: 'Closed',
        suspended: 'Suspended',
        resumed: 'Resumed',
        blocked: 'Blocked',
        lifted: 'Lifted',
        held: 'Held back',
        released: 'No longer held back',
        hidden: 'Hidden',
        unhidden: 'Shown again',
        unblocked: 'Unblocked',
        accepted: 'Taking its art again',
        declined: 'Declined',
        invited: 'It may ask again',
        revoked: 'Taken back',
        set: 'Saved',
        banned: 'Banned',
        unbanned: 'Ban lifted',
        added: 'Made a moderator',
        removed: 'No longer a moderator',
    };
    function adminPage(
        res: ServerResponse,
        who: WebSession,
        status: number,
        notice?: { ok: boolean; text: string },
        view: AdminView = 'waiting',
        before: number | null = null
    ): void {
        const body =
            'boards' === view
                ? boardsBody(adminBoards(), adminNameOf, notice, registry.leaves('node'), nodeLimits(registry), new NodeHolds(registry.db, now).list())
                : 'people' === view
                  ? peopleBody(adminPeople(who), adminNameOf, notice)
                  : 'log' === view
                    ? adminLogBody(before, notice)
                    : 'versions' === view
                      ? adminVersionsBody(notice)
                      : 'places' === view
                        ? placesBody(site.buildRights?.places() ?? [], config.space.building.builders, notice)
                        : 'themes' === view
                          ? themesBody(
                                themes.shared(true).map(t => ({
                                    id: t.id,
                                    name: t.name,
                                    by: t.values.by,
                                    colours: [t.values.colours.bg, t.values.colours.fg, t.values.colours.accent],
                                    stopped: t.stopped,
                                })),
                                notice
                            )
                          : adminBody(adminItems(), adminNameOf, notice);
        const Titles: Record<AdminView, string> = { waiting: 'What waits', boards: 'Systems', people: 'People', places: 'Places', themes: 'Themes', log: 'The log', versions: 'Versions' };
        send(res, status, page(`Admin: ${Titles[view] ?? view}`, body, who));
    }
    //  What each system last spoke (protocols.ts), for the Versions page
    function adminVersionsBody(notice?: { ok: boolean; text: string }): string {
        const kinds = new Map(registry.leaves().map(b => [b.name, b.kind as string]));
        const rows = registry.protocolsSpoken().map(r => ({ ...r, kind: kinds.get(r.name) ?? '' }));
        const current = Object.fromEntries(Object.entries(Protocols).map(([name, p]) => [name, p.version]));
        return versionsBody(rows, current, config.protocols.behindMajors, notice);
    }
    //  Stage 3: the log a page at a time, from |before| back, and the usage
    //  totals of the last two weeks, as hubctl space log and usage read them
    function adminLogBody(before: number | null, notice?: { ok: boolean; text: string }): string {
        const entries = adminLog().latest(AdminLogPage + 1, before);
        const older = entries.length > AdminLogPage ? entries[AdminLogPage - 1]!.id : null;
        return logBody(entries.slice(0, AdminLogPage), older, new UsageTrends(registry).days(14), adminNameOf, notice);
    }
    //  Does what an admin's button says, as its hubctl command does, logged
    //  as theirs. Returns the done key and what it was done to
    function adminDo(who: WebSession, what: AdminWhat, id: string, act: AdminAct, form: URLSearchParams): [string, string] {
        return withActor(`web:${who.did}`, (): [string, string] => {
            const text = (name: string) => (form.get(name) ?? '').slice(0, 300);
            //  the hub's moderators, named by its root admin alone
            if ('moderator' === what && ('add' === act || 'remove' === act)) {
                if (!site.groups.isRoot(who.did)) {
                    throw new HubError('usage', "Only the hub's root admin names its moderators.");
                }
                const handle = id.replace(/^@/, '').toLowerCase();
                const did = isDid(id)
                    ? id
                    : ((registry.db.prepare('SELECT did FROM profile WHERE lower(handle) = ?').get(handle) as { did: string } | undefined)?.did ?? null);
                if (!did) {
                    throw new HubError('usage', `Nobody has signed in here as @${handle}: give their DID, or ask them to sign in first.`);
                }
                if ('add' === act) {
                    if (site.isAdmin(did)) {
                        throw new HubError('usage', "They're one of this hub's admins already.");
                    }
                    site.groups.add(config.admins.moderators, [did], "The hub's moderators (admins.moderators)");
                    adminLog().log('moderator-add', did, text('reason'));
                    return ['added', did];
                }
                site.groups.remove(config.admins.moderators, [did]);
                adminLog().log('moderator-remove', did);
                return ['removed', did];
            }
            if ('application' === what && 'approve' === act) {
                const bbs = registry.approve(id);
                adminLog().log('approve', bbs.name, `for ${bbs.sysopDid}`);
                return ['approved', bbs.name];
            }
            if ('request' === what || 'grant' === what || 'declined' === what) {
                const n = Number(id);
                if (!Number.isInteger(n) || n < 1) {
                    throw new HubError('usage', 'Not a request or grant number.');
                }
                if ('request' === what && 'approve' === act) {
                    const { request } = access.approve(n);
                    return ['approved', `${request.bbs}: ${askName(request)}`];
                }
                if ('request' === what && 'decline' === act) {
                    const request = access.decline(n, text('reason'));
                    return ['declined', `${request.bbs}: ${askName(request)}`];
                }
                if ('declined' === what && 'invite' === act) {
                    const request = access.invite(n);
                    return ['invited', `${request.bbs}: ${askName(request)}`];
                }
                if ('grant' === what && 'revoke' === act) {
                    const grant = access.revoke(n);
                    return ['revoked', `${grant.bbs}: ${askName(grant)}`];
                }
            }
            if ('ban' === what && 'ban' === act) {
                const { removed } = banLogged(registry, id, text('reason'));
                log(`admin page: banned ${id}${removed.length ? `, removing ${removed.join(', ')}` : ''}`);
                return ['banned', id];
            }
            if ('ban' === what && 'unban' === act) {
                unbanLogged(registry, id);
                return ['unbanned', id];
            }
            //  a place's owners or builders (build_building.md step 2), as
            //  hubctl world owners and builders do (handles there only)
            if ('place' === what && 'set' === act) {
                if (!site.buildRights) {
                    throw new HubError('not-found', "This hub's common space is off.");
                }
                //  when it's reset (build_building.md step 10c)
                if (form.has('reset-every') || form.has('reset-empty')) {
                    const every = Number(text('reset-every') || 0);
                    const empty = Number(text('reset-empty') || 0);
                    site.buildRights.setReset(id, every, empty, `web:${who.did}`);
                    site.building?.reload();
                    adminLog().log('place-reset', id, `every ${every || 'never'} hours, empty ${empty || 'never'} minutes`);
                    return ['set', id];
                }
                //  what typing may do there (build_building.md step 5c)
                if (form.has('rules')) {
                    const rule = text('rules');
                    const changed = site.buildRights.setRules(id, rule, `web:${who.did}`);
                    adminLog().log('place-rules', id, rule);
                    log(`admin page: ${id}'s typing ${changed ? 'now' : 'already'} ${rule}`);
                    return ['set', id];
                }
                const field = form.has('owners') ? 'owners' : form.has('mods') ? 'mods' : 'build';
                const sets = setsFromText(text(field));
                const by = `web:${who.did}`;
                const changed =
                    'owners' === field
                        ? site.buildRights.setOwners(id, sets, by)
                        : 'mods' === field
                          ? site.buildRights.setModerators(id, sets, by)
                          : site.buildRights.setBuilders(id, sets, by);
                const named = { owners: 'owners', mods: 'moderators', build: 'builders' }[field];
                adminLog().log(`place-${named}`, id, sets.join(', ') || 'none');
                log(`admin page: ${id}'s ${named} ${changed ? 'now' : 'already'} ${sets.join(', ') || 'none'}`);
                return ['set', id];
            }
            //  a place put back as built now (build_building.md step 10c)
            if ('place' === what && 'reset' === act) {
                if (!worldStore) {
                    throw new HubError('not-found', "This hub's common space is off.");
                }
                //  (no one walking the world here: straight in the store)
                const n = site.building
                    ? site.building.resetPlace(id, `web:${who.did}`)
                    : resetIn(new LooseThings(worldStore.db), new ResetTimes(worldStore.db), new Map(worldStore.instances().map(i => [i.id, i.place])), id, now()).length;
                adminLog().log('place-reset-now', id, `${n} home`);
                log(`admin page: ${id} reset: ${n} things home`);
                return ['reset', id];
            }
            //  a shared theme stopped, or let be shared again (step 5)
            if ('theme' === what && ('hide' === act || 'unhide' === act)) {
                const t = themes.get(Number(id));
                if (!t || !themes.stop(t.id, 'hide' === act)) {
                    throw new HubError('usage', 'There is no such theme.');
                }
                adminLog().log('hide' === act ? 'theme-stop' : 'theme-allow', `theme:${t.id}`, `${t.name} by ${t.values.by}`);
                log(`admin page: theme ${t.id} ${'hide' === act ? 'stopped' : 'shared again'}`);
                return ['hide' === act ? 'stopped' : 'allowed', t.name];
            }
            if ('nodes' === what && 'set' === act && 'limits' === id) {
                const set = setNodeLimits(
                    registry,
                    { image: form.get('image'), text: form.get('text'), ansi: form.get('ansi'), model: form.get('model'), audio: form.get('audio') },
                    `web:${who.did}`
                );
                log(`admin page: node file limits now ${limitsQuery(set)}`);
                return ['set', 'node file limits'];
            }
            if ('application' === what && 'reject' === act) {
                const app = registry.reject(id, text('reason'));
                adminLog().log('reject', app.name, app.reason ?? '');
                return ['rejected', app.name];
            }
            if ('room' === what && ('approve' === act || 'refuse' === act)) {
                if (!site.boardPlaces) {
                    throw new HubError('not-found', "This hub doesn't take boards' rooms.");
                }
                const why = site.boardPlaces.setStatus(id, 'approve' === act ? 'open' : 'refused');
                if (why) {
                    throw new HubError('not-found', why);
                }
                adminLog().log('room', id, act);
                return ['approve' === act ? 'opened' : 'refused', id];
            }
            if (('program' === what || 'type' === what) && 'approve' === act) {
                adminGrants().approve(what, id, text('note'));
                return ['approved', `${what} ${id.slice(0, 12)}`];
            }
            if (('abuse' === what || 'space' === what) && 'close' === act) {
                const n = Number(id);
                if (!Number.isInteger(n) || n < 1) {
                    throw new HubError('usage', 'Not a report number.');
                }
                if ('abuse' === what) {
                    site.abuse.close(n, text('outcome'));
                } else if (site.moderation) {
                    site.moderation.closeReport(n, text('outcome'));
                } else {
                    throw new HubError('not-found', 'This hub has no common space.');
                }
                return ['closed', `report ${n}`];
            }
            if ('board' === what && ('suspend' === act || 'resume' === act)) {
                const bbs = registry.setState(id, 'suspend' === act ? 'suspended' : 'active', text('reason'));
                if ('suspend' === act) {
                    adminLog().log('suspend', bbs.name, bbs.stateReason ?? '');
                } else {
                    adminLog().log('resume', bbs.name);
                }
                return ['suspend' === act ? 'suspended' : 'resumed', bbs.name];
            }
            if ('block' === what && 'block' === act) {
                const subject = parseSubject(id);
                if (subject.startsWith('did:') && site.isAdmin(subject)) {
                    throw new HubError('usage', "They're one of this hub's admins.");
                }
                const scope = 'room' === form.get('scope') ? 'room' : 'space';
                if (adminLog().blockOf([subject], scope)) {
                    throw new HubError('usage', `${describeSubject(subject)} is blocked there already.`);
                }
                adminLog().block(subject, scope, {
                    forMs: parseDuration(form.get('for') ?? '1d'),
                    reason: text('reason'),
                });
                chat?.sweep();
                site.live?.tick();
                return ['blocked', subject];
            }
            if ('block' === what && 'lift' === act) {
                const n = Number(id);
                if (!Number.isInteger(n) || n < 1) {
                    throw new HubError('usage', 'Not a block number.');
                }
                const block = adminLog().unblock(n);
                return ['lifted', block.subject];
            }
            if ('listing' === what && ('hide' === act || 'unhide' === act)) {
                if (!isDid(id)) {
                    throw new HubError('usage', `"${id}" is not a did:plc or did:web.`);
                }
                if ('hide' === act) {
                    adminDirectory().hide(id, text('reason'));
                } else {
                    adminDirectory().unhide(id);
                }
                return ['hide' === act ? 'hidden' : 'unhidden', id];
            }
            if ('node' === what && ('hold' === act || 'release' === act)) {
                const holds = new NodeHolds(registry.db, now);
                const path = (form.get('path') ?? '').slice(0, 512);
                if ('hold' === act) {
                    const h = holds.hold(id, path, text('reason'));
                    return ['held', h.path ? `${id}: ${h.path}` : `${id}, all of it`];
                }
                if (!holds.release(id, path)) {
                    throw new HubError('not-found', `That wasn't held back on ${id}.`);
                }
                return ['released', path ? `${id}: ${path}` : id];
            }
            if ('art' === what && ('block' === act || 'unblock' === act)) {
                const hash = resolveHash(id, [...artOnHub(artDirs(config)), ...sharedOnNodes(registry.db)]);
                if ('block' === act) {
                    adminArt().block(hash, text('reason'));
                    return ['blocked', hash.slice(0, 12)];
                }
                if (!adminArt().unblock(hash)) {
                    throw new HubError('not-found', `${hash.slice(0, 12)} wasn't blocked.`);
                }
                return ['unblocked', hash.slice(0, 12)];
            }
            if ('publisher' === what && ('refuse' === act || 'accept' === act)) {
                if ('refuse' === act) {
                    if (site.isAdmin(id)) {
                        throw new HubError('usage', "That's one of this hub's admins.");
                    }
                    adminArt().refuse(id, text('reason'));
                    return ['refused', id];
                }
                if (!adminArt().accept(id)) {
                    throw new HubError('not-found', `${id}'s art wasn't refused.`);
                }
                return ['accepted', id];
            }
            throw new HubError('usage', 'That button was not understood.');
        });
    }
    return { adminGate, adminLog, boardHas, adminNameOf, AdminDone, adminPage, adminDo };
}
