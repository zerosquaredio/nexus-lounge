//  The front page and one's boards (/bbs): registering a board, the token it is
//  given, its sections, and what its sysop has asked for and allowed.
import {
    AskNames, type BoardAsk, DeclineWaitDays, fileHas, LapseDays, MaxAskNote, offeredAsks, roomBoardOf,
} from './access.ts';
import { sizeText } from './board_files.ts';
import { HubError } from './errors.ts';
import { agentConfig, mudAgentConfig } from './generate.ts';
import { esc, page } from './html.ts';
import { LevelNames } from './levels.ts';
import { PreviewPath } from './look_preview.ts';
import { rulesText } from './protocols.ts';
import {
    type Application, type Bbs, MaxApplicationNote, MaxEntranceDescription, MaxEntranceTitle,
} from './registry.ts';
import { isDid } from './rules.ts';
import type { WebSession } from './signin.ts';
import { HandleRe } from './site_http.ts';
import { boardThemeSection } from './theme_page.ts';
import type { SiteContext } from './site_context.ts';

export function makeAccountPages(site: SiteContext) {
    const {
        deps, config, registry, signin, log, now, profiles, themes, access, world, boardHas, adminNameOf,
    } = site;

    //  What someone agrees to by signing in: the hub's age, and its terms
    function agreementText(): string {
        const age = config.policy.minimumAge;
        const docs = [
            config.policy.termsFile ? '<a href="/terms">terms of service</a>' : '',
            config.policy.privacyFile ? '<a href="/privacy">privacy notice</a>' : '',
        ].filter(Boolean);
        const parts = [
            age ? `I'm ${age} or older` : '',
            docs.length ? `I agree to this hub's ${docs.join(' and ')}` : '',
        ].filter(Boolean);
        return parts.join(', and ');
    }

    function agreement(): string {
        const text = agreementText();
        return text
            ? `<p><label><input type="checkbox" name="agree" value="yes" required> ${text}.</label></p>`
            : '';
    }

    function landing(error?: string): string {
        const intro = profiles
            ? `<p>Sign in to take part in this hub's common space, or to register your system: a registered system
gets an address under <code>${esc(config.domain)}</code>, reachable from anywhere without opening any ports.</p>`
            : `<p>Run a system of your own? Register it here, and it gets an address under
<code>${esc(config.domain)}</code>, reachable from anywhere without opening any ports.</p>`;
        return page(
            profiles ? 'Sign in' : 'Register your system',
            `${intro}
${error ? `<p class="error">${esc(error)}</p>` : ''}
<form method="post" action="/signin">
${agreement()}
${
    config.site.signInServer && signin.startAt
        ? `<p><button name="via" value="server">Sign in with Bluesky</button></p>
<p class="hint">Bluesky's own sign-in page asks for your password the first time; after that it remembers
you in this browser, and you only approve. On another AT server? Give your handle instead:</p>`
        : ''
}
<label for="handle">Sign in with your Bluesky (AT Protocol) handle</label>
<input type="text" id="handle" name="handle" placeholder="you.bsky.social" autocomplete="username">
<button name="via" value="handle" class="primary">Sign in</button>
</form>
<p class="hint">Signing in only tells the hub who you are. It can't post or read anything in your account,
and it keeps no access to it afterwards.</p>
<p><a href="/">Back to the directory</a></p>`
        );
    }

    function bbsRow(bbs: Bbs): string {
        const status =
            'suspended' === bbs.state
                ? `suspended by the hub${bbs.stateReason ? `: ${esc(bbs.stateReason)}` : ''}${
                      config.contact.abuse
                          ? ` (write to <a href="mailto:${esc(config.contact.abuse)}">${esc(config.contact.abuse)}</a>)`
                          : ''
                  }`
                : bbs.connected
                  ? 'connected'
                  : 'not connected';
        const actions =
            'active' === bbs.state
                ? `<form class="inline" method="post" action="/bbs/rotate"><input type="hidden" name="name" value="${esc(
                      bbs.name
                  )}"><button>New token</button></form>`
                : '';
        const directory = deps.directory;
        const listed = !directory
            ? ''
            : directory.forBbs(bbs)
              ? '<br><span class="dim">listed in the directory</span>'
              : bbs.bbsDid
                ? `<br><span class="dim">not listed yet: its listing must name https://${esc(bbs.name)}.${esc(
                      config.domain
                  )}</span>`
                : '<br><span class="dim">not listed: no Bluesky account given for it</span>';
        const kind = 'mud' === bbs.kind ? ' <span class="dim">(MUD)</span>' : '';
        return `<tr><td><strong>${esc(bbs.name)}</strong>.${esc(config.domain)}${kind}${listed}</td><td>${status}</td><td>${actions}</td></tr>`;
    }

    //  Why a sysop's account is too new to register here, if it is (H9)
    async function accountTooNew(did: string, what = 'systems'): Promise<string | null> {
        const days = config.registration.minAccountAgeDays;
        if (!days) {
            return null;
        }
        let made: string | null;
        try {
            if (!deps.at) {
                throw new Error('no AT client');
            }
            made = await deps.at.accountCreated(did);
        } catch (e) {
            log(`site: couldn't check how old ${did} is: ${(e as Error).message}`);
            return "This hub couldn't check how old your account is just now. Try again in a while.";
        }
        if (null === made) {
            //  a did:web says nothing of its age: the admin judges, if there is one
            return config.registration.approval
                ? null
                : `This hub can't tell how old a did:web account is, so it can't register ${what} for it.`;
        }
        const ready = Date.parse(made) + days * 24 * 60 * 60 * 1000;
        if (ready > now()) {
            return `This hub registers ${what} for accounts at least ${days} days old. Yours will be on ${new Date(
                ready
            )
                .toISOString()
                .slice(0, 10)}.`;
        }
        return null;
    }

    //  A sysop's applications, waiting or turned down (H9)
    function applicationList(who: WebSession): string {
        const apps = [...registry.applicationsFor(who.did), ...registry.applicationsFor(who.did, 'mud')];
        if (!apps.length) {
            return '';
        }
        const row = (a: Application) =>
            'pending' === a.status
                ? `<tr><td><strong>${esc(a.name)}</strong>.${esc(config.domain)}</td><td>waiting for the hub's admin, since ${esc(
                      a.createdAt.slice(0, 10)
                  )}</td><td><form class="inline" method="post" action="/bbs/withdraw"><input type="hidden" name="name" value="${esc(
                      a.name
                  )}"><button class="danger">Withdraw</button></form></td></tr>`
                : `<tr><td><strong>${esc(a.name)}</strong>.${esc(config.domain)}</td><td>not approved${
                      a.reason ? `: ${esc(a.reason)}` : ''
                  }</td><td></td></tr>`;
        const waiting = apps.some(a => 'pending' === a.status)
            ? `<p class="hint">The answer appears here: the hub sends no email. Once a system is approved it moves to the
list above, with a <strong>New token</strong> button for its agent config.</p>`
            : '';
        return `<h2>Your applications</h2>
<table><tr><th>System</th><th>Status</th><th></th></tr>${apps.map(row).join('')}</table>${waiting}`;
    }

    //  What each of a sysop's active BBSes may do on this hub, where that
    //  comes from, its requests, and asking for more
    //  (build_access_requests.md)
    function accessSection(who: WebSession, notice?: { ok: boolean; text: string }): string {
        const mine = registry.listForSysop(who.did).filter(b => 'active' === b.state);
        const offered = offeredAsks(config);
        if (!mine.length || !offered.length) {
            return '';
        }
        const day = (iso: string) => esc(iso.slice(0, 10));
        const boards = mine.map(bbs => {
            const latest = access.latestFor(bbs.name);
            const granted = new Map(access.grants(bbs.name).map(g => [g.what, g]));
            const askable: BoardAsk[] = [];
            const items = offered.map(what => {
                const name = esc(AskNames[what]);
                if (boardHas(bbs.name, what)) {
                    const g = granted.get(what);
                    const from = fileHas(config, bbs.name, what)
                        ? "set by the hub's admin"
                        : g
                          ? `approved ${day(g.grantedAt)}`
                          : "set by the hub's admin";
                    return `<li><strong>Yes:</strong> ${name} <span class="dim">(${from})</span></li>`;
                }
                const r = latest.get(what);
                if (r && 'open' === r.status) {
                    return `<li><strong>Asked:</strong> ${name} <span class="dim">(${day(r.askedAt)}, waiting for the hub's admins)</span>
<form class="inline" method="post" action="/bbs/ask/withdraw"><input type="hidden" name="id" value="${r.id}"><button class="danger">Withdraw</button></form></li>`;
                }
                const wait = r ? access.askAgainAt(r) : null;
                if (r && 'declined' === r.status) {
                    if (!wait) askable.push(what);
                    return `<li><strong>Declined:</strong> ${name} <span class="dim">(${day(r.decidedAt ?? r.askedAt)}${
                        r.reason ? `: ${esc(r.reason)}` : ''
                    }${wait ? `; you may ask again from ${day(wait)}` : r.invitedAt ? '; the admins invite you to ask again' : ''})</span></li>`;
                }
                const needs =
                    'rooms-offline' === what && !boardHas(bbs.name, 'rooms')
                        ? 'rooms'
                        : 'types' === what && !boardHas(bbs.name, 'objects')
                          ? 'objects'
                          : null;
                if (needs) {
                    return `<li><span class="dim">No: ${name} (ask for ${esc(AskNames[needs])} first)</span></li>`;
                }
                askable.push(what);
                return `<li><span class="dim">No:</span> ${name}${
                    r && 'lapsed' === r.status ? ' <span class="dim">(your last request lapsed unanswered)</span>' : ''
                }</li>`;
            });
            const form = askable.length
                ? `<form method="post" action="/bbs/ask">
<input type="hidden" name="name" value="${esc(bbs.name)}">
<label for="ask-${esc(bbs.name)}">Ask for</label>
<select id="ask-${esc(bbs.name)}" name="what">${askable
                      .map(a => `<option value="${a}">${esc(AskNames[a])}</option>`)
                      .join('')}</select>
${
                      askable.includes('art')
                          ? `<p><label><input type="checkbox" name="rights" value="yes"> If asking for its art: it has the right to publish the art and models it publishes, as their licences and credits say, and lets this hub show them (<a href="/terms">terms</a>, section 5a)</label></p>
`
                          : ''
                  }<label for="note-${esc(bbs.name)}">A note for the admins (optional): what you'll do with it</label>
<textarea id="note-${esc(bbs.name)}" name="note" rows="3" maxlength="${MaxAskNote}"></textarea>
<button>Ask</button>
</form>`
                : '';
            return `<h3>${esc(bbs.name)}</h3>
<ul>${items.join('')}</ul>
${form}`;
        });
        return `<h2 id="access">What your systems may do here</h2>
${notice ? `<p class="notice ${notice.ok ? 'ok' : 'bad'}" role="${notice.ok ? 'status' : 'alert'}">${esc(notice.text)}</p>` : ''}
<p class="hint">The hub's admins decide each request, and their answer shows on this page. After a decline,
you may ask for that again after ${DeclineWaitDays} days. A request nobody answers lapses after ${LapseDays} days.</p>
${boards.join('')}`;
    }

    //  A sysop's mobs, and the places whose rule keeps each out: where it
    //  was kept out lately, and its record's other places; asking each to
    //  let it visit, and what came of asking (build_access_requests.md §3)
    function mobsSection(who: WebSession, notice?: { ok: boolean; text: string }): string {
        const mobs = site.mobs;
        if (!mobs) {
            return '';
        }
        const mine = new Set(registry.listForSysop(who.did).filter(b => 'active' === b.state).map(b => b.name));
        const own = mobs.mobs().filter(o => mine.has(o.bbs));
        if (!own.length) {
            return '';
        }
        const day = (iso: string) => esc(iso.slice(0, 10));
        const whose = (placeId: string) => {
            const board = roomBoardOf({ area: placeId });
            return board ? `${esc(board)}'s room` : "the hub's place";
        };
        const titleOf = (placeId: string) => world?.place(placeId)?.title ?? placeId;
        const items = own.map(o => {
            const places = mobs.askable(o);
            const granted = access.mobGrants().filter(g => g.bbs === o.bbs && g.subject === o.rkey);
            const rows = places.map(({ place, tried }) => {
                const r = access.latestMob(o.bbs, o.rkey, place.id);
                const name = `${esc(place.title)} <span class="dim">(${whose(place.id)}${
                    tried ? `; kept it out ${day(new Date(tried).toISOString())}` : ''
                })</span>`;
                if (r && 'open' === r.status) {
                    return `<li><strong>Asked:</strong> ${name} <span class="dim">(${day(r.askedAt)}, waiting)</span>
<form class="inline" method="post" action="/bbs/ask/withdraw"><input type="hidden" name="id" value="${r.id}"><button class="danger">Withdraw</button></form></li>`;
                }
                const wait = r ? access.askAgainAt(r) : null;
                const declined =
                    r && 'declined' === r.status
                        ? ` <span class="dim">(declined ${day(r.decidedAt ?? r.askedAt)}${r.reason ? `: ${esc(r.reason)}` : ''}${
                              wait ? `; you may ask again from ${day(wait)}` : ''
                          })</span>`
                        : r && 'lapsed' === r.status
                          ? ' <span class="dim">(your last request lapsed unanswered)</span>'
                          : '';
                const ask = wait
                    ? ''
                    : `<form method="post" action="/bbs/ask-mob">
<input type="hidden" name="bbs" value="${esc(o.bbs)}"><input type="hidden" name="mob" value="${esc(o.rkey)}"><input type="hidden" name="place" value="${esc(place.id)}">
<label for="mobnote-${esc(o.rkey)}-${esc(place.id)}">A note (optional)</label>
<input id="mobnote-${esc(o.rkey)}-${esc(place.id)}" name="note" maxlength="${MaxAskNote}">
<button>Ask to visit</button></form>`;
                return `<li>${name}${declined}${ask}</li>`;
            });
            const yes = granted.map(
                g => `<li><strong>May visit:</strong> ${esc(titleOf(g.area))} <span class="dim">(${whose(g.area)}, approved ${day(g.grantedAt)})</span></li>`
            );
            const none =
                rows.length || yes.length
                    ? ''
                    : `<li class="dim">No place keeps it out${'any' === o.mob!.roams ? ' lately' : ''}.</li>`;
            return `<h3>${esc(o.title)} <span class="dim">${esc(o.bbs)}</span></h3>
<ul>${yes.join('')}${rows.join('')}${none}</ul>`;
        });
        return `<h2 id="mobs">Where your mobs may go</h2>
${notice ? `<p class="notice ${notice.ok ? 'ok' : 'bad'}" role="${notice.ok ? 'status' : 'alert'}">${esc(notice.text)}</p>` : ''}
<p class="hint">A place may keep other systems' mobs out. You can ask one to let your mob visit: the hub's
admins decide for the hub's places, a system's sysop for its rooms. After a decline, you may ask that place
again after ${DeclineWaitDays} days; a request nobody answers lapses after ${LapseDays} days.</p>
${items.join('')}`;
    }

    //  The mobs asking into |bbs|'s rooms, for its sysop, and those let in
    function roomRequestsPage(who: WebSession, bbs: string, notice?: { ok: boolean; text: string }): string {
        const rooms = world?.places.filter(p => p.owner === bbs).map(p => p.id) ?? [];
        const titleOf = (placeId: string) => world?.place(placeId)?.title ?? 'a room since gone';
        const mobTitle = (r: { bbs: string; subject: string | null }) =>
            site.mobs?.mobs().find(o => o.bbs === r.bbs && o.rkey === r.subject)?.title ?? r.subject ?? '';
        const when = (iso: string) => esc(iso.slice(0, 16).replace('T', ' '));
        const button = (action: string, id: number, label: string, reason = false) =>
            `<form class="inline" method="post" action="/space/requests"><input type="hidden" name="id" value="${id}"><input type="hidden" name="act" value="${action}">${
                reason ? '<input name="reason" maxlength="300" placeholder="a reason, shown to its keeper"> ' : ''
            }<button>${label}</button></form>`;
        const open = access.open().filter(r => 'mob' === r.kind && rooms.includes(r.area));
        const asking = open.map(
            r => `<article><h3>${esc(mobTitle(r))} <span class="dim">${esc(r.bbs)}'s mob</span> asks to visit ${esc(titleOf(r.area))}</h3>
<p class="dim">#${r.id}, asked ${when(r.askedAt)} UTC by ${esc(adminNameOf(r.owner))}</p>
${r.note ? `<blockquote>${esc(r.note)}</blockquote>` : ''}
<p>${button('approve', r.id, 'Let it visit')} ${button('decline', r.id, 'Decline', true)}</p></article>`
        );
        const granted = access.mobGrants(rooms).map(
            g => `<li>${esc(mobTitle(g))} <span class="dim">(${esc(g.bbs)}'s)</span> may visit ${esc(titleOf(g.area))} <span class="dim">(since ${when(g.grantedAt)} UTC)</span> ${button('revoke', g.id, 'Take back')}</li>`
        );
        const declined = access
            .requests({ kind: 'mob', status: 'declined' })
            .filter(r => rooms.includes(r.area) && !r.invitedAt && null !== access.askAgainAt(r))
            .map(
                r => `<li>Declined: ${esc(mobTitle(r))} <span class="dim">(${esc(r.bbs)}'s)</span> into ${esc(titleOf(r.area))} <span class="dim">(${when(r.decidedAt ?? r.askedAt)} UTC)</span> ${button('invite', r.id, 'Let it ask again')}</li>`
            );
        return page(
            `Mobs asking into ${bbs}'s rooms`,
            `${notice ? `<p class="notice ${notice.ok ? 'ok' : 'bad'}" role="${notice.ok ? 'status' : 'alert'}">${esc(notice.text)}</p>` : ''}
<p>Other systems' mobs your rooms keep out may ask to visit. You decide for ${esc(bbs)}'s rooms; a mob you let
in may visit until you take it back. A decline's reason is shown to its keeper, who may ask again after ${DeclineWaitDays} days.</p>
<h2>Asking</h2>
${asking.join('\n') || '<p class="dim">None.</p>'}
<h2>Let in</h2>
${granted.length ? `<ul>${granted.join('')}</ul>` : '<p class="dim">None.</p>'}
${declined.length ? `<h2>Declined lately</h2><ul>${declined.join('')}</ul>` : ''}
<p><a href="/space">Cyberspace</a> · <a href="/space/reports">Reports in your rooms</a></p>`,
            who
        );
    }

    //  What a sysop confirms of their BBS's content, from the ratings this
    //  hub lists
    function ratingText(): string {
        const ratings = config.directory.ratings;
        const highest = ratings.includes('adult')
            ? 'adult'
            : ratings.includes('mature')
              ? 'mature'
              : 'general';
        return 'general' === highest
            ? 'My system is suitable for everyone: nothing adult, explicit or mature (a "general" rating).'
            : `Nothing on my system goes beyond a "${highest}" rating, and its listing says so.`;
    }

    function dashboard(
        who: WebSession,
        error?: string,
        values: Record<string, string> = {},
        accessNotice?: { ok: boolean; text: string },
        mobsNotice?: { ok: boolean; text: string }
    ): string {
        const mine = registry.systems(who.did);
        const max = config.registration.maxBbsPerSysop;
        const canAdd = config.registration.open && mine.length < max;
        const firstToken = mine.some(b => 'active' === b.state && !b.lastConnectedAt && !b.connected)
            ? '<p class="hint">To connect a system for the first time, press <strong>New token</strong> to get its agent config.</p>'
            : '';
        const list = mine.length
            ? `<table><tr><th>System</th><th>Status</th><th></th></tr>${mine.map(bbsRow).join('')}</table>${firstToken}`
            : '<p class="dim">You have no systems registered here yet.</p>';
        const remove = mine.length
            ? `<h2>Remove a system</h2>
<form method="post" action="/bbs/remove">
<label for="rname">Type the name of the system to remove</label>
<input type="text" id="rname" name="name" autocomplete="off">
<button class="danger">Remove it</button>
</form>
<p class="hint">Its tunnel stops working, and the hub stops showing it and answering for its handle. What the
hub holds about it is deleted, its art among it, except: its name, held for 90 days so nobody else takes it
straight away; its daily usage totals; and any abuse reports or moderation records about it. See the
<a href="/privacy">privacy notice</a>.</p>`
            : '';
        const add = canAdd ? '<p><a href="/register">Register another system</a></p>' : '';
        return page(
            'Your systems',
            `${error ? `<p class="error">${esc(error)}</p>` : ''}${list}${entranceSection(mine)}${boardThemeSection(
                mine.filter(b => 'bbs' === b.kind && 'active' === b.state).map(b => ({ name: b.name, theme: themes.boardTheme(b.name) })),
                [...themes.mine(who.did), ...themes.shared().filter(t => t.owner !== who.did)]
            )}${filesSection(mine)}${accessSection(who, accessNotice)}${mobsSection(who, mobsNotice)}${applicationList(who)}${add}${account(mine)}${remove}`,
            who
        );
    }

    //  What the hub keeps of each of a sysop's boards' files, from its
    //  manifest (build_board_manifest.md), and what it refused and why
    function filesSection(mine: Bbs[]): string {
        const files = deps.boardFiles;
        if (!files) {
            return '';
        }
        const limits = config.assets.boardFiles;
        const parts = mine
            .filter(b => 'bbs' === b.kind && 'active' === b.state)
            .map(b => {
                const u = files.usage(b.name);
                const refused = files.refused(b.name);
                if (!u.files && !refused.length) {
                    return '';
                }
                const list = refused.length
                    ? `<p>Not kept:</p><ul>${refused
                          .slice(0, 50)
                          .map(f => `<li><code>${esc(f.sha256.slice(0, 12))}</code> (${esc(String(f.kind))}): it ${esc(f.reason)}</li>`)
                          .join('')}</ul>${refused.length > 50 ? `<p class="dim">And ${refused.length - 50} more.</p>` : ''}`
                    : '';
                //  its looks at each level, and how each measures against this
                //  hub's budget for it (asset levels, steps 1 and 2)
                const measures = deps.boardManifests?.measures(b.name) ?? [];
                const unmeasured = (deps.boardManifests?.lookFiles(b.name) ?? []).filter(f => !measures.some(m => m.file.sha256 === f.sha256 && m.file.level === f.level));
                const looks =
                    measures.length || unmeasured.length
                        ? `<p>Its looks, each at its level:</p><ul>${[
                              ...measures.map(
                                  m =>
                                      `<li><code>${esc(m.file.sha256.slice(0, 12))}</code> ${esc(m.file.slot ? `slot ${m.file.slot}` : 'a record')}, ${esc(m.file.level ? LevelNames[m.file.level] : 'a level this hub does not know')}${m.file.said ? '' : ' (said by none: its kind’s)'}, ${'checked' === m.file.made ? 'drafted by a tool and checked' : 'made by hand'}: ${esc(m.measured)}${
                                          m.over.length ? `. <strong>Over this hub's budget:</strong> ${esc(m.over.join('; '))}` : ', within its budget'
                                      }${m.refused ? `. <strong>Refused here:</strong> ${esc(m.refused)}; the hub's own look shows instead` : ''}${deps.lookPreviews && m.file.slot && 'model' === m.file.kind ? ` (<a href="${PreviewPath}?board=${encodeURIComponent(b.name)}&amp;slot=${encodeURIComponent(m.file.slot)}">see it</a>)` : ''}</li>`
                              ),
                              ...unmeasured.map(
                                  f =>
                                      `<li><code>${esc(f.sha256.slice(0, 12))}</code> ${esc(f.slot ? `slot ${f.slot}` : 'a record')}, ${esc(f.level ? LevelNames[f.level] : 'a level this hub does not know')}: ${f.level ? 'not fetched yet' : 'kept, not drawn'}</li>`
                              ),
                          ]
                              .slice(0, 50)
                              .join('')}</ul>${rulesText(config.assets.levels.rules).replace('<p>', '<p class="dim">')}`
                        : '';
                return `<h3>${esc(b.name)}</h3>
<p>${u.files} file(s) taken from its manifest, ${esc(sizeText(u.bytes))} of the ${esc(sizeText(limits.totalBytes))} this hub keeps for a board;
${u.kept} fetched from the board so far.${u.kept < u.files ? ' The rest come while it is connected.' : ''}</p>
${list}${looks}`;
            })
            .filter(Boolean);
        return parts.length
            ? `<h2>Files the hub keeps</h2>
<p class="hint">Your board serves its own files (models, art, programs); the hub keeps copies, within the limits on <a href="/protocol">its protocol page</a>.</p>
${parts.join('\n')}`
            : '';
    }

    //  Each of a sysop's active MUDs' entrances (build_headed_leaves.md): its
    //  title and description on the map
    function entranceSection(mine: Bbs[]): string {
        return mine
            .filter(b => 'mud' === b.kind && 'active' === b.state)
            .map(b => {
                const e = registry.entrance(b.name);
                return e
                    ? `<h2>${esc(b.name)}'s entrance</h2>
<p class="hint">The place on the map where players go in, through the portal <code>${esc(e.portal)}</code>.</p>
<form method="post" action="/bbs/entrance"><input type="hidden" name="name" value="${esc(b.name)}">
<label for="etitle-${esc(b.name)}">Title</label>
<input type="text" id="etitle-${esc(b.name)}" name="title" value="${esc(e.title)}" maxlength="${MaxEntranceTitle}" required>
<label for="edesc-${esc(b.name)}">Description</label>
<textarea id="edesc-${esc(b.name)}" name="description" rows="2" maxlength="${MaxEntranceDescription}">${esc(e.description)}</textarea>
<button>Save</button>
</form>`
                    : '';
            })
            .join('');
    }

    //  The form to register a system, or to apply for one (on /register)
    function bbsRegisterForm(who: WebSession, error?: string, values: Record<string, string> = {}): string {
        const mine = registry.systems(who.did);
        const max = config.registration.maxBbsPerSysop;
        const canAdd = config.registration.open && mine.length < max;
        const approval = config.registration.approval;
        const age = config.registration.minAccountAgeDays;
        return canAdd
            ? `<h2>${approval ? 'Apply to register a system' : 'Register a system'}</h2>
${error ? `<p class="error">${esc(error)}</p>` : ''}
${
    approval
        ? `<p class="hint">This hub's admin approves each new system. Once yours is approved, it appears above and you can
get its agent config under <a href="/bbs">Your systems</a>.${age ? ` Your account must be at least ${age} days old.` : ''}</p>`
        : age
          ? `<p class="hint">Your account must be at least ${age} days old.</p>`
          : ''
}
<form method="post" action="/bbs">
<label for="name">Name</label>
<input type="text" id="name" name="name" value="${esc(values.name)}" placeholder="coolbbs" autocomplete="off" required>
<p class="hint">2 to 32 lower-case letters, digits and hyphens. Your system will be at <code>name.${esc(config.domain)}</code>.</p>
<fieldset><legend>What it is</legend>
<label><input type="radio" name="kind" value="bbs"${'mud' === values.kind ? '' : ' checked'}> A BBS (ENiGMA½)</label>
<label><input type="radio" name="kind" value="mud"${'mud' === values.kind ? ' checked' : ''}> A MUD, on its own</label>
</fieldset>
<h3>For a MUD</h3>
<label for="mudPort">The port your MUD listens on, on its own machine</label>
<input type="text" id="mudPort" name="mudPort" value="${esc(values.mudPort ?? '4000')}" inputmode="numeric">
<label for="portal">Its portal's name</label>
<input type="text" id="portal" name="portal" value="${esc(values.portal ?? 'main')}" autocomplete="off" maxlength="24">
<p class="hint">Players go in through a portal in your MUD's entrance on the map: 1 to 24 lower-case letters, digits,
spaces or dashes. A MUD needs no web server: players reach it from MUD clients and the hub's web terminal.</p>
<h3>For a BBS</h3>
<label for="webPort">Your system's web server port</label>
<input type="text" id="webPort" name="webPort" value="${esc(values.webPort ?? '8080')}" inputmode="numeric">
<label for="wsPort">Its WebSocket (web terminal) port</label>
<input type="text" id="wsPort" name="wsPort" value="${esc(values.wsPort ?? '8810')}" inputmode="numeric">
<label for="bbsAccount">Your BBS's own Bluesky account (optional)</label>
<input type="text" id="bbsAccount" name="bbsAccount" value="${esc(values.bbsAccount)}" placeholder="coolbbs.bsky.social" autocomplete="off">
<p class="hint">The account your BBS publishes its listing from. The directory shows that listing here once it
names your BBS's address on this hub (<code>https://name.${esc(config.domain)}</code>).</p>
${
    approval
        ? `<label for="note">Tell the admin about your system: what it is, and who it's for</label>
<textarea id="note" name="note" rows="4" maxlength="${MaxApplicationNote}">${esc(values.note)}</textarea>`
        : ''
}
<p><label><input type="checkbox" name="rating" value="yes" required> ${esc(ratingText())}</label></p>
<button>${approval ? 'Apply' : 'Register'}</button>
</form>`
            : config.registration.open
              ? `<h2>A system</h2><p class="dim">You have ${mine.length} systems, the most this hub allows per sysop.</p>`
              : '<h2>A system</h2><p class="dim">This hub registers new systems by arrangement with its admin.</p>';
    }

    //  Register: a BBS, and a resource node, each asked for here
    function registerPage(
        who: WebSession,
        error?: string,
        values: Record<string, string> = {},
        nodeError = ''
    ): string {
        return page(
            'Register',
            `<p>Run something of your own on this hub: a system, which people visit, or a resource node, which
serves files from your own machine to you here.</p>
${bbsRegisterForm(who, error, values)}
${site.nodeAskForm(nodeError)}`,
            who
        );
    }

    //  Its own Bluesky account, for a sysop's active BBSes
    function account(mine: Bbs[]): string {
        return mine.some(b => 'active' === b.state)
            ? `<h2>Your BBS's Bluesky account</h2>
<form method="post" action="/bbs/account">
<label for="aname">BBS</label>
<input type="text" id="aname" name="name" autocomplete="off" placeholder="coolbbs">
<label for="aaccount">Its Bluesky account (handle or DID; empty to clear)</label>
<input type="text" id="aaccount" name="bbsAccount" autocomplete="off" placeholder="coolbbs.bsky.social">
<button>Save</button>
</form>`
            : '';
    }

    function credentials(who: WebSession, bbs: Bbs, token: string, fresh: boolean): string {
        //  a MUD's agent has its one MUD route (build_headed_leaves.md)
        const entrance = 'mud' === bbs.kind ? registry.entrance(bbs.name) : null;
        const text = entrance
            ? mudAgentConfig(config, { name: bbs.name, token, portal: entrance.portal, localPort: bbs.webPort })
            : agentConfig(config, { name: bbs.name, token, webPort: bbs.webPort, wsPort: bbs.wsPort });
        return page(
            fresh ? 'Registered' : 'New token',
            `<p><strong>${esc(bbs.name)}.${esc(config.domain)}</strong> is ${fresh ? 'registered' : 'given a new token; the old one has stopped working'}.</p>
<p class="warn">This is the only time the hub shows this token. Save the agent config below now:
it is your system's password on this hub. If you lose it, come back for a new token.</p>
<h2>Agent config</h2>
<p>Save this as <code>${esc(bbs.name)}-agent.toml</code> on your system's machine, and run the tunnel agent
(<a href="https://github.com/fatedier/frp/releases">frpc</a>) with it:
<code>frpc -c ${esc(bbs.name)}-agent.toml</code></p>
<textarea rows="${text.split('\n').length}" readonly>${esc(text)}</textarea>
<p>${site.saveLink(`${bbs.name}-agent.toml`, text)}</p>
<p><a href="/bbs">Back to your systems</a></p>`,
            who
        );
    }

    //  A BBS account given as a handle or DID, as a DID; empty for none
    async function accountDid(value: string): Promise<string | null> {
        const v = value.replace(/^@/, '').trim();
        if (!v) {
            return null;
        }
        if (isDid(v)) {
            return v;
        }
        if (!HandleRe.test(v) || v.length > 253) {
            throw new HubError('bad-account', `"${value}" isn't a handle or DID.`);
        }
        if (!deps.at) {
            throw new HubError('bad-account', 'Give the account as a DID (did:plc:...).');
        }
        try {
            return await deps.at.resolveHandle(v);
        } catch (e) {
            throw new HubError('bad-account', `Couldn't confirm the account ${v}: ${(e as Error).message}`);
        }
    }
    return {
        agreementText, landing, accountTooNew, roomRequestsPage, dashboard, registerPage, credentials,
        accountDid,
    };
}
