//  Ways in: signing on to a board from the hub, MUDs and their keys, and connecting a
//  node (build_hub_sign_on.md, build_mud_clients.md).
import type { IncomingMessage, ServerResponse } from 'node:http';
import { NodeHolds } from './node_holds.ts';
import { nodeAgentConfig, tunnelName } from './generate.ts';
import { esc, page } from './html.ts';
import { aboutNodes, Guide as NodeGuide, installNode, moreAboutNodes, nodeFilesView, NodePageStyle, nodeSettings } from './node_page.ts';
import { type MudKey, MudPagePath } from './mud_keys.ts';
import { type Bbs, MaxApplicationNote } from './registry.ts';
import type { WebSession } from './signin.ts';
import {
    HandOffPath, portalOf, SessionCookie, SessionSeconds, SignOnPath, SignOnScriptPath, TicketCookie,
    TicketSeconds,
} from './signon.ts';
import { HostPrefix, readForm } from './site_http.ts';
import { hashToken } from './tokens.ts';
import { WebTermPath } from './webterm.ts';
import type { SiteContext } from './site_context.ts';

export function makeSignOnPages(site: SiteContext) {
    const {
        deps, config, registry, log, secure, profiles, mudKeys, signOn, world, send, redirect, blockedFrom,
        hubUrl,
    } = site;

    //  The way into a BBS's terminal from the hub's pages: signed in here,
    //  at a board that takes sign-on, with a ticket on the way; otherwise
    //  straight to the terminal, as before. From a portal on the map, the
    //  ticket carries its name, if the board's rooms have that portal.
    //  |sure|: begun on the hub's own pages. From anywhere else (a link, a
    //  board's own page) it asks first, as the board learns who they are
    function signOnStart(res: ServerResponse, sure: boolean, who: WebSession | null, name: string, portal: string | null, webToken: string | undefined): void {
        const bbs = registry.get(name.toLowerCase());
        if (!bbs || 'active' !== bbs.state) {
            return send(res, 404, page('Not found', `<p>No system is registered as ${esc(name)}.</p>`, who ?? undefined));
        }
        const address = hubUrl(`${bbs.name}.${config.domain}`);
        const terminal = `${address}${WebTermPath}?connect=1`;
        const through = portalOf(world?.places, bbs.name, portal);
        const shut = through ? portalShut(who?.did ?? null, bbs.name, through) : null;
        if (shut) {
            return send(res, 403, page(shut.title, shut.body, who ?? undefined));
        }
        if (!who || !bbs.connected || !signOn.offers(bbs.name) || false === profiles?.get(who.did)?.signOn) {
            return redirect(res, terminal);
        }
        const name1 = who.handle ? `@${who.handle}` : who.did;
        const title = `${bbs.name}.${config.domain}`;
        if (!sure) {
            return send(
                res,
                200,
                page(
                    title,
                    `<p>Open ${esc(bbs.name)} signed in as <strong>${esc(name1)}</strong>? It will know who you are.</p>
<form method="post" action="${esc(`${SignOnPath}${bbs.name}`)}">${through ? `<input type="hidden" name="portal" value="${esc(through)}">` : ''}
<button class="primary">Continue as ${esc(name1)}</button></form>
<p class="hint"><a href="${esc(terminal)}">Open it without signing in</a>.</p>`,
                    who
                )
            );
        }
        const ticket = signOn.make(who, bbs.name, through, webToken ? hashToken(webToken) : null);
        if (!ticket) {
            log(`sign-on: no ticket for ${who.did} at ${bbs.name} (too many)`);
            return redirect(res, terminal);
        }
        //  posted from this page, so that the board's address sees the hub
        //  sent it: other boards' pages can make a link there, not this
        return send(
            res,
            200,
            page(
                title,
                `<p>Opening ${esc(bbs.name)}…</p>
<form id="go" method="post" action="${esc(`${address}${HandOffPath}`)}"><input type="hidden" name="t" value="${esc(ticket)}">
<button class="primary">Open ${esc(bbs.name)}</button></form>
<script src="${SignOnScriptPath}"></script>`,
                who
            ),
            {
                //  (under the usual "same-origin", the board would see
                //  "Origin: null")
                'Referrer-Policy': 'strict-origin',
                'Content-Security-Policy': `default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' ${config.site.publicUrl}; font-src 'self'; form-action 'self' https:; frame-ancestors 'none'; base-uri 'none'`,
            }
        );
    }

    //  Whether a portal's room keeps |did| out (or someone not signed in,
    //  where the room names who may go in): what they're told, and whether
    //  its portal offers outsiders the board's front door; null if they may
    //  go through
    function roomKeepsOut(
        did: string | null,
        bbs: string,
        portal: string
    ): { title: string; text: string; join: boolean } | null {
        const place = world?.places.find(p => p.portals?.some(x => x.board === bbs && x.name === portal));
        const room = place ? site.boardPlaces?.shown(place.id) : null;
        if (!place || !room) {
            return null;
        }
        const x = place.portals!.find(p => p.board === bbs && p.name === portal)!;
        const sysop = registry.get(bbs)?.sysopDid;
        if (did && site.boardPlaces!.blocked(bbs, did)) {
            return { title: place.title, text: `You've been asked to keep out of ${bbs}'s rooms.`, join: false };
        }
        const enter = room.enter ?? [];
        if (!enter.length || (did && (did === sysop || site.inSetsNamed(did, enter)))) {
            return null;
        }
        const who = 1 === enter.length && `board:${bbs}` === enter[0] ? `members of ${bbs}` : `those ${bbs} names`;
        return { title: place.title, text: `${place.title} is open only to ${who}.`, join: 'join' === x.outsiders };
    }

    //  The page someone the room keeps out gets in place of the board, with
    //  the board's front door if its portal says 'join'; null if they may
    //  go through
    function portalShut(did: string | null, bbs: string, portal: string): { title: string; body: string } | null {
        const shut = roomKeepsOut(did, bbs, portal);
        if (!shut) {
            return null;
        }
        const door = shut.join
            ? `<p><a href="${esc(`${SignOnPath}${bbs}`)}">Go to ${esc(bbs)}'s front door</a> to join it.</p>`
            : '';
        return { title: shut.title, body: `<p>${esc(shut.text)}</p>${door}` };
    }

    //  Why |did| may not reach |name|'s MUD through |portal| from a MUD
    //  client now, or null (build_mud_clients.md): the board is active and
    //  takes MUD clients, the portal is on the map, they aren't blocked from
    //  the common space, and the portal's room lets them in. The gate asks
    //  at every connection, and every minute for those through it
    //  A MUD of its own (build_headed_leaves.md) takes MUD clients by being
    //  one, while the hub has the gate on; its portal is its entrance's.
    function mudShut(did: string, name: string, portal: string): string | null {
        const bbs = registry.system(name);
        if (!bbs || 'active' !== bbs.state) {
            return `${name} isn't open on this hub.`;
        }
        if (!site.takesMud(bbs.name)) {
            return `${bbs.name} doesn't take MUD clients through this hub.`;
        }
        if (!portalOf(world?.places, bbs.name, portal)) {
            return `${bbs.name} has no portal called "${portal}" on the map.`;
        }
        const blocked = blockedFrom(did, 'space');
        if (blocked) {
            return blocked;
        }
        return roomKeepsOut(did, bbs.name, portal)?.text ?? null;
    }

    function mudUrl(bbs: string, portal: string): string {
        return `${MudPagePath}?bbs=${encodeURIComponent(bbs)}&portal=${encodeURIComponent(portal)}`;
    }

    function mudKeyForm(bbs: string, portal: string, act: 'make' | 'remove', label: string, back = ''): string {
        return `<form class="inline" method="post" action="${MudPagePath}"><input type="hidden" name="bbs" value="${esc(
            bbs
        )}"><input type="hidden" name="portal" value="${esc(portal)}"><input type="hidden" name="act" value="${act}">${
            back ? `<input type="hidden" name="back" value="${esc(back)}">` : ''
        }<button>${esc(label)}</button></form>`;
    }

    //  Someone's key to a board's MUD (build_mud_clients.md): how to
    //  connect, and their key, shown once just after it's made (|made|)
    function mudPage(who: WebSession, name: string, portal: string, made?: string): string {
        const place = world?.places.find(p => p.portals?.some(x => x.board === name && x.name === portal));
        const title = place?.portals?.find(x => x.board === name && x.name === portal)?.title ?? portal;
        const mine = mudKeys.mine(who.did, name, portal);
        const shut = mudShut(who.did, name, portal);
        if (shut) {
            return page(
                title,
                `<p>${esc(shut)}</p>${
                    mine
                        ? `<p>You have a key for it, which works only while you may go in.</p>
<p>${mudKeyForm(name, portal, 'remove', 'Remove your key')}</p>`
                        : ''
                }<p><a href="/me">Your profile</a></p>`,
                who
            );
        }
        const host = tunnelName(config);
        const port = config.mudClients.port;
        const up = registry.mudRoutes(name).includes(portal);
        const used = (k: MudKey) => (k.usedAt ? `last used ${esc(k.usedAt.slice(0, 16).replace('T', ' '))} UTC` : 'not used yet');
        const keyPart = made
            ? `<h2>Your key</h2>
<p><code class="key">${esc(made)}</code></p>
<p><strong>Copy it now.</strong> The hub keeps only a fingerprint of it and can't show it again; if you
lose it, make another.</p>`
            : mine
              ? `<h2>Your key</h2>
<p>You have one, made ${esc(mine.madeAt.slice(0, 16).replace('T', ' '))} UTC, ${used(mine)}.</p>
<p>${mudKeyForm(name, portal, 'make', 'Replace it')} ${mudKeyForm(name, portal, 'remove', 'Remove it')}</p>
<p class="hint">Replacing it ends the old one, and anything connected with it.</p>`
              : `<h2>Your key</h2>
<p>The gate asks for a key of your own, for this MUD alone. ${mudKeyForm(name, portal, 'make', 'Make a key')}</p>`;
        return page(
            title,
            `<p>Play <strong>${esc(title)}</strong> (on ${esc(name)}) from a MUD client, such as Mudlet or
TinTin++, over a secure connection.</p>
<table>
<tr><th>Server</th><td><code>${esc(host)}</code></td></tr>
<tr><th>Port</th><td><code>${port}</code>, with TLS (secure connection) on</td></tr>
</table>
${up ? '' : `<p class="hint">${esc(name)}'s MUD isn't connected to the hub just now. Your key works once it is.</p>`}
${keyPart}
<h2>Connecting</h2>
<p>The gate asks for your MUD key: paste it and press Enter. Then you're at the MUD's own login, as in
the browser.</p>
<ul>
<li><strong>Mudlet:</strong> a new profile with server <code>${esc(host)}</code> and port <code>${port}</code>,
and "Secure" ticked. Leave its character name and password empty: the gate wants the key first.</li>
<li><strong>TinTin++:</strong> <code>#ssl ${esc(name)} ${esc(host)} ${port}</code></li>
</ul>
<p class="hint">Your key works while you may go through this portal on the map. Anyone with it gets in as
you, so keep it to yourself, and replace it if it gets out. The hub logs each connection through its gate
(who, which MUD, when, and from what address) for three months; see the privacy notice.</p>
<p><a href="/me">Your profile</a></p>`,
            who
        );
    }

    //  Someone's MUD keys, on their profile
    //  "Your node" (build_resource_nodes.md): a resource node of one's own,
    //  asked for here, approved by an admin, and its token made here
    function nodePage(who: WebSession | null, query: URLSearchParams): string {
        const mine = who && registry.leavesOf(who.did).some(l => 'node' === l.kind && l.sysopDid === who.did && l.lastConnectedAt);
        //  one's own node first, once it has run; what one is, for the rest
        const own = who ? nodeSection(who, '', query) : '<p><a href="/signin">Sign in</a> to ask for a node of your own.</p>';
        return mine
            ? `<style>${NodePageStyle}</style>${own}${moreAboutNodes(true)}`
            : `${aboutNodes()}<h2>Your own</h2>${own}${installNode()}${moreAboutNodes()}`;
    }

    function nodeSection(who: WebSession, error = '', query = new URLSearchParams()): string {
        if (!config.nodes.enabled) {
            return '';
        }
        const problem = error ? `<p class="warn">${esc(error)}</p>` : '';
        const node = registry.leavesOf(who.did).find(l => 'node' === l.kind && l.sysopDid === who.did);
        if (node) {
            const state =
                'active' === node.state
                    ? node.connected
                        ? 'connected'
                        : node.lastConnectedAt
                          ? `not connected (last ${esc(node.lastConnectedAt.slice(0, 16).replace('T', ' '))} UTC)`
                          : 'not connected yet: press New token to set it up'
                    : `suspended by the hub's admin${node.stateReason ? `: ${esc(node.stateReason)}` : ''}`;
            const act = (path: string, label: string, look = '') =>
                `<form class="inline" method="post" action="${path}"><input type="hidden" name="name" value="${esc(
                    node.name
                )}"><button${look ? ` class="${look}"` : ''}>${label}</button></form>`;
            const nodeFiles = deps.nodeFiles;
            const listed = (nodeFiles?.files(node.name) ?? []).filter(f => !f.path.startsWith('@sites/'));
            const list = nodeFiles?.listState(node.name);
            const held = nodeFiles
                ? `<p>${
                      list?.listedAt
                          ? `${listed.length} file${1 === listed.length ? '' : 's'} on it; the hub has a copy of ${listed.filter(f => f.cached).length}. Last looked at ${esc(
                                list.listedAt.slice(0, 16).replace('T', ' ')
                            )} UTC.`
                          : 'No files yet: the hub reads your node’s list once it’s connected, then every few minutes.'
                  }${list?.problem ? ` <span class="warn">${esc(list.problem)}</span>` : ''}</p>`
                : '';
            const note = nodeFiles?.noteFor(who.did);
            const holds = new NodeHolds(registry.db).list(node.name);
            const kept = holds.length
                ? `<div class="notice caution"><p>This hub's admin holds back from others, so only you see it here:</p><ul>${holds
                      .map(h => `<li>${h.path ? `<code>${esc(h.path)}</code>` : 'everything on your node (it’s on probation)'}${h.reason ? `: ${esc(h.reason)}` : ''}</li>`)
                      .join('')}</ul><p>Your own files stay as they are. If it’s a mistake, say so with <a href="/report">the report form</a>.</p></div>`
                : '';
            return `${problem}
<p><strong>${esc(node.name)}</strong>: ${state}.</p>
${node.lastConnectedAt ? `<section id="files"><h2>Files</h2>
${note ? `<p class="notice ${note.ok ? 'ok' : 'bad'}" role="status">${esc(note.text)}</p>` : ''}
${held}
${kept}
${nodeFilesView(listed, query, { folders: nodeFiles?.takesUploads(node.name) ?? [], maxMB: config.nodes.uploadMB, connected: node.connected && 'active' === node.state, hidden: nodeFiles?.hiddenTags(node.name) ?? null, ...nodeFiles?.keeping(node.name) })}</section>
${nodeSettings()}` : ''}
<h2>Its connection to the hub</h2>
<p>${'active' === node.state ? `${act('/me/node/token', 'New token')} ` : ''}${act('/me/node/remove', 'Remove it', 'danger')}</p>
<p class="hint">A new token stops the old one at once. Removing the node deletes what the hub keeps of it; your own files stay as they are.</p>`;
        }
        const app = registry.applicationsFor(who.did, 'node')[0];
        if (app) {
            return `${problem}
${
    'pending' === app.status
        ? `<p>You asked for <strong>${esc(app.name)}</strong> on ${esc(app.createdAt.slice(0, 10))}; it waits for the hub's admin.</p>
<form method="post" action="/me/node/withdraw"><input type="hidden" name="name" value="${esc(app.name)}"><button class="danger">Withdraw it</button></form>`
        : `<p>Your request for <strong>${esc(app.name)}</strong> was turned down${app.reason ? `: ${esc(app.reason)}` : ''}.</p>
<form method="post" action="/me/node/withdraw"><input type="hidden" name="name" value="${esc(app.name)}"><button>Clear it</button></form>`
}`;
        }
        return `${problem}<p class="dim">You have no node here.${
            config.nodes.maxPerPerson > 0 ? ' <a href="/register">Ask for one</a> on the Register page.' : ''
        }</p>`;
    }

    //  The form to ask for a resource node (on /register)
    function nodeAskForm(error = ''): string {
        if (!config.nodes.enabled) {
            return '';
        }
        if (config.nodes.maxPerPerson < 1) {
            return '<h2>A resource node</h2><p class="dim">This hub takes no resource nodes just now.</p>';
        }
        return `<h2>A resource node</h2>${error ? `<p class="error">${esc(error)}</p>` : ''}
<p>A resource node is a small program you run on your own computer. It connects out to the hub and serves files
from folders you choose. The hub shows them to you, and to others only where you share a folder.
<a href="/node">What a node is, and how to run one</a>.</p>
<form method="post" action="/me/node">
<label for="nodeName">Its name</label>
<input id="nodeName" name="name" required pattern="[a-z0-9][a-z0-9-]{0,30}[a-z0-9]" maxlength="32">
<p class="hint">2 to 32 lower-case letters, digits and hyphens; systems and nodes share names.</p>
${
    config.nodes.approval
        ? `<label for="nodeNote">A note for the admin (optional)</label>
<textarea id="nodeNote" name="note" rows="2" maxlength="${MaxApplicationNote}"></textarea>`
        : ''
}
<button>${config.nodes.approval ? 'Ask for a node' : 'Register a node'}</button>
</form>`;
    }

    //  A link that saves |text| as the file |name|, with no script: the
    //  page's own copy, in a data: address with a download name
    function saveLink(name: string, text: string): string {
        return `<a download="${esc(name)}" href="data:text/plain;charset=utf-8,${encodeURIComponent(text)}">Save as ${esc(name)}</a>`;
    }

    function nodeCredentials(who: WebSession, name: string, token: string, fresh: boolean): string {
        const text = nodeAgentConfig(config, { name, token });
        const direct = config.nodes.direct;
        //  one that has run has its settings, which these mustn't replace
        const running = !!registry.getLeaf(name)?.lastConnectedAt;
        const nodeJson = JSON.stringify(
            {
                name,
                domain: config.domain,
                owner: who.did,
                folders: [{ name: 'art', path: 'D:/Art' }],
                ...(direct ? { direct: { tokenFile: 'node-token.txt' } } : {}),
            },
            null,
            4
        );
        const agent = `<p>Save this as <code>${esc(name)}-agent.toml</code> beside your node, and run the tunnel agent
(<a href="https://github.com/fatedier/frp/releases">frpc</a>) with it:
<code>frpc -c ${esc(name)}-agent.toml</code></p>
<textarea rows="${text.split('\n').length}" readonly aria-label="Agent config">${esc(text)}</textarea>
<p>${saveLink(`${name}-agent.toml`, text)}</p>`;
        const settings = `<p>Save this beside your node, and put the folders it should serve in place of the example.
<code>owner</code> is you, the account this node belongs to. Only you see its files until you share a folder.</p>
<textarea rows="${nodeJson.split('\n').length}" readonly aria-label="node.json">${esc(nodeJson)}</textarea>
<p>${saveLink('node.json', nodeJson)}</p>`;
        return page(
            fresh ? 'Your node' : 'New token',
            `<p><strong>${esc(name)}</strong> is ${fresh ? 'registered' : 'given a new token; the old one has stopped working'}.</p>
<p class="warn">This is the only time the hub shows this token. Save it now: it is your node's password on this hub,
so keep it private. If you lose it, come back for a new one.</p>
${
    direct
        ? `<h2>The token</h2>
<p>Save this as <code>node-token.txt</code> beside your node${running ? ', in place of the old one. Your node connects again by itself, within a few minutes' : ''}.</p>
<p><input readonly aria-label="Token" value="${esc(token)}" size="60"></p>
<p>${saveLink('node-token.txt', `${token}\n`)}</p>`
        : `<h2>Agent config</h2>${agent}`
}
${running ? `<details><summary>A new node.json, if you’ve lost yours</summary>${settings}</details>` : `<h2>node.json</h2>${settings}`}
${direct ? `<details><summary>${running ? 'If yours uses' : 'Using'} the tunnel agent (frpc)${running ? '' : ' instead'}</summary>${agent}${running ? '' : '<p>Leave <code>direct</code> out of <code>node.json</code>.</p>'}</details>` : ''}
${running ? '' : `<p>Then start it, as <a href="${NodeGuide}" rel="noopener">the node’s guide</a> says.</p>`}
<p><a href="/node">Back to your node</a></p>`,
            who
        );
    }

    function mudKeysSection(who: WebSession): string {
        const keys = mudKeys.list({ did: who.did });
        if (!keys.length) {
            return '';
        }
        const rows = keys
            .map(
                k => `<tr><td><a href="${esc(mudUrl(k.bbs, k.portal))}">${esc(k.portal)} on ${esc(k.bbs)}</a></td>
<td class="dim">made ${esc(k.madeAt.slice(0, 10))}${k.usedAt ? `, last used ${esc(k.usedAt.slice(0, 10))}` : ', not used yet'}</td>
<td>${mudKeyForm(k.bbs, k.portal, 'remove', 'Remove', 'me')}</td></tr>`
            )
            .join('');
        return `<h2>Your MUD keys</h2>
<p class="hint">For playing MUDs on this hub from a MUD client, through the hub's gate.</p>
<table>${rows}</table>`;
    }

    //  At a BBS's address: the ticket goes into a cookie for that address
    //  alone, and on to the terminal. Taken only
    //  as posted from the hub's own page (signOnStart); brought by a link,
    //  from elsewhere or from another board's page, it may be someone
    //  else's sign-in planted here, so a page names whose it is first, and
    //  its button posts from this address
    async function signOnHandOff(req: IncomingMessage, res: ServerResponse, bbs: Bbs): Promise<void> {
        const address = hubUrl(`${bbs.name}.${config.domain}`);
        const terminal = `${address}${WebTermPath}?connect=1`;
        let ticket: string | null;
        let sure: boolean;
        if ('POST' === req.method) {
            if (req.headers.origin !== address && req.headers.origin !== config.site.publicUrl) {
                return send(res, 403, page('Not allowed', '<p>Not allowed.</p>'));
            }
            ticket = (await readForm(req)).get('t');
            sure = true;
        } else {
            ticket = new URL(req.url ?? '/', address).searchParams.get('t');
            sure = false;
        }
        const who = signOn.peek(ticket, bbs.name);
        if (!who) {
            return redirect(res, terminal);
        }
        if (!sure) {
            const name = who.handle ? `@${who.handle}` : who.did;
            return send(
                res,
                200,
                page(
                    `${bbs.name}.${config.domain}`,
                    `<p>Open ${esc(bbs.name)} signed in as <strong>${esc(name)}</strong>?</p>
<form method="post" action="${HandOffPath}"><input type="hidden" name="t" value="${esc(ticket ?? '')}">
<button class="primary">Continue as ${esc(name)}</button></form>
<p class="hint">Not you? <a href="${esc(terminal)}">Open it without signing in</a>.</p>`
                ),
                { 'Referrer-Policy': 'no-referrer' }
            );
        }
        //  and a sign-on session, so that reconnecting signs them in again
        const session = signOn.session(ticket, bbs.name);
        //  Each under two names: with the prefix that keeps other addresses
        //  from setting it (which needs Path=/ and https), and as boards
        //  from before that read it, until none are left (plan H54)
        const cookie = (name: string, value: string, seconds: number) => {
            const rest = `Max-Age=${seconds}; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;
            return [
                `${name}=${value}; Path=/ws; ${rest}`,
                ...(secure ? [`${HostPrefix}${name}=${value}; Path=/; ${rest}`] : []),
            ];
        };
        return redirect(res, terminal, {
            'Set-Cookie': [
                ...cookie(TicketCookie, ticket ?? '', TicketSeconds),
                ...(session ? cookie(SessionCookie, session, SessionSeconds) : []),
            ],
            'Referrer-Policy': 'no-referrer',
        });
    }
    return {
        signOnStart, mudShut, mudUrl, mudPage, nodeSection, nodePage, nodeAskForm, saveLink, nodeCredentials,
        mudKeysSection, signOnHandOff,
    };
}
