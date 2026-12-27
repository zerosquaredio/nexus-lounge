//  What a node serves, on 127.0.0.1 only, for its tunnel agent to pass the
//  hub (build_resource_nodes.md, decision 5). The hub's tunnel lets nothing
//  else reach it, and the node checks anyway: GET only, these two paths
//  only, and only for its own name under the hub's domain (or its own
//  loopback address, for its owner to look).
//
//    GET /_node/files.json        the files, each with whom it's for (a
//                                 site's latest picture and Dropbox's files
//                                 among them)
//    GET /_node/files/<sha256>    a file's bytes
//    GET /_node/sites.json        the sites, each with its last answer
//    GET /_node/accounts.json     its owner's accounts, and how they are
//    GET /_node/screens.json      its screens' programs' values, once newer
//                                 than ?since (or after ?wait ms)
//    GET /_node/changes.json      its list's seq, once it differs from
//                                 ?since (or after ?wait ms): changes.ts
//
//  The hub reads files.json with "?max=image:N,text:N,..." for the most of
//  each kind it opens, which the node keeps for what it fetches from Dropbox.

import { createReadStream } from 'node:fs';
import { createServer, type RequestListener, type Server } from 'node:http';
import { forOf, type NodeConfig } from './config.ts';
import type { Abouts } from './about.ts';
import { worksIn } from './credits.ts';
import { CorrectionError } from './corrections.ts';
import type { Files } from './files.ts';
import { parseLimits, type Dropbox } from './dropbox.ts';
import type { Inbox } from './inbox.ts';
import type { ScreenPrograms } from './screens.ts';
import type { Sites } from './sites.ts';
import { MaxWaitMs, type ListChanges } from './changes.ts';
import { ManageError, MaxAtOnce, type Asked, type Manager } from './manage.ts';
import { FetchError } from './net.ts';

//  The files as the hub reads them (listFiles), each with whom it's for:
//  its owner, and those the rules let read its folder (sites' pictures and
//  Dropbox's files, its owner's). The same list is what ListChanges
//  fingerprints, so any change the hub would see is told it
export function listedFiles(config: NodeConfig, files: Files, sites: Sites | null, dropbox: Dropbox | null, abouts: Abouts | null = null) {
    return [
        ...files.list().map(f => {
            const about = abouts?.of(f.path);
            if (!about) {
                return { ...f, for: forOf(config, f.path) };
            }
            const { works, ...told } = about;
            const sources = worksIn(works ?? '');
            return { ...f, for: forOf(config, f.path), about: { ...told, ...(sources.length ? { sources } : {}) } };
        }),
        ...[...(sites?.files() ?? []), ...(dropbox?.list() ?? [])].map(f => ({ ...f, for: [config.owner] })),
    ];
}

const FileRe = /^\/_node\/files\/([0-9a-f]{64})$/;

//  Listening on loopback, for a tunnel agent
export function createNodeServer(...of: Parameters<typeof nodeHandler>): Server {
    return createServer(nodeHandler(...of));
}

//  Its answers, however the hub's questions reach it: a tunnel agent, or the
//  node's own line (line.ts)
export function nodeHandler(
    config: NodeConfig,
    files: Files,
    log: (line: string) => void = () => {},
    sites: Sites | null = null,
    dropbox: Dropbox | null = null,
    screens: ScreenPrograms | null = null,
    inbox: Inbox | null = null,
    changes: ListChanges | null = null,
    //  called once a file is kept, to have it listed before the hub is told
    stored: (() => Promise<void>) | null = null,
    abouts: Abouts | null = null,
    manager: Manager | null = null
): RequestListener {
    const hosts = new Set([
        `${config.name}.${config.domain}`,
        `127.0.0.1:${config.port}`,
        `localhost:${config.port}`,
    ]);
    return (req, res) => {
        const send = (status: number, text: string) => {
            res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
            res.end(`${text}\n`);
        };
        const host = (req.headers.host ?? '').toLowerCase();
        if (!hosts.has(host)) {
            return send(421, 'Not this node.');
        }
        //  the node protocol's version it speaks, on every answer
        //  (the hub's build_versioned_interfaces.md decision 4)
        res.setHeader('Cyberspace-Protocol', NodeProtocol);
        if ('GET' !== req.method && 'HEAD' !== req.method) {
            return send(405, 'Only GET.');
        }
        const [asked = '', query = ''] = (req.url ?? '').split('?');
        //  its calls by their XRPC names (decision 3), and the paths they
        //  had before, which an older hub asks
        const path = pathOf(asked, query);
        if (null === path) {
            res.writeHead(501, { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' });
            return res.end(JSON.stringify({ error: 'MethodNotImplemented', message: 'No such call on this node.' }));
        }
        const json = (value: unknown) => {
            const body = JSON.stringify(value);
            res.writeHead(200, {
                'Content-Type': 'application/json',
                'Cache-Control': 'no-store',
                'Content-Length': Buffer.byteLength(body),
            });
            return res.end('HEAD' === req.method ? undefined : body);
        };
        if ('/_node/accounts.json' === path) {
            return json({ node: config.name, accounts: dropbox?.accounts() ?? [], for: [config.owner] });
        }
        //  a copy sent to it (inbox.ts): taken at once, fetched and kept after
        //  From the hub alone, through the tunnel: not from a page in a
        //  browser, on this computer or another
        const fromHub = host === `${config.name}.${config.domain}` && !req.headers.origin && !req.headers.referer && !req.headers['sec-fetch-site'];
        //  what its owner says of a file, or of a tag, on the hub's page (1.9;
        //  corrections.ts): answered once kept, or with why not
        if ('/_node/describe' === path || '/_node/hide-tag' === path) {
            if (!fromHub || 'GET' !== req.method) {
                return send(403, 'Only the hub says this here.');
            }
            const q = new URLSearchParams(query);
            const said = (k: string) => (q.has(k) ? { [k]: q.get(k)! } : {});
            const work = async () => {
                if (q.get('owner') !== config.owner) {
                    throw new CorrectionError("this node isn't theirs");
                }
                if (!abouts) {
                    throw new CorrectionError('this node keeps no corrections');
                }
                await ('/_node/hide-tag' === path
                    ? abouts.hideTag(q.get('tag') ?? '', 'false' !== q.get('hidden'))
                    : abouts.change(q.get('path') ?? '', q.get('sha256') ?? '', {
                          ...said('title'),
                          ...said('by'),
                          ...said('licence'),
                          ...said('description'),
                          ...said('source'),
                          ...said('changes'),
                          add: q.getAll('add'),
                          remove: q.getAll('remove'),
                          reset: 'true' === q.get('reset'),
                      }));
                changes?.check();
            };
            void work()
                .then(() => json({ node: config.name, accepted: true }))
                .catch((e: Error) => {
                    log(`a correction wasn't kept: ${e.message}`);
                    json({ node: config.name, accepted: false, why: e instanceof CorrectionError ? e.message : "it couldn't be written there; the node's log says why" });
                });
            return;
        }
        //  tags added to many files at once, or taken off (1.11): answered
        //  once kept, with those it couldn't be done to
        if ('/_node/tag' === path) {
            if (!fromHub || 'GET' !== req.method) {
                return send(403, 'Only the hub says this here.');
            }
            const q = new URLSearchParams(query);
            const work = async () => {
                if (q.get('owner') !== config.owner) {
                    throw new CorrectionError("this node isn't theirs");
                }
                if (!abouts) {
                    throw new CorrectionError('this node keeps no corrections');
                }
                const said = await abouts.tagAll(q.getAll('path').slice(0, MaxAtOnce), { add: q.getAll('add'), remove: q.getAll('remove') });
                changes?.check();
                return { tagged: said.tagged, failed: said.failed.slice(0, MaxAtOnce) };
            };
            void work()
                .then(said => json({ node: config.name, accepted: true, ...said }))
                .catch((e: Error) => {
                    log(`nothing was tagged: ${e.message}`);
                    json({ node: config.name, accepted: false, why: e instanceof CorrectionError ? e.message : "it couldn't be written there; the node's log says why" });
                });
            return;
        }
        //  its files moved, renamed, deleted (to the bin) and put back, and
        //  folders made, by its owner on the hub's page (1.10; manage.ts):
        //  answered once done, thing by thing
        if ('/_node/arrange' === path) {
            if (!fromHub || 'GET' !== req.method) {
                return send(403, 'Only the hub asks this here.');
            }
            const q = new URLSearchParams(query);
            const what = q.get('do') ?? '';
            const work = async () => {
                if (q.get('owner') !== config.owner) {
                    throw new ManageError("this node isn't theirs");
                }
                if (!manager || !['folder', 'rename', 'move', 'delete', 'restore'].includes(what)) {
                    throw new ManageError("this node doesn't do that");
                }
                const said = await manager.arrange({ do: what, paths: q.getAll('path'), to: q.get('to') ?? '', name: q.get('name') ?? '' } as Asked);
                if (said.done.length) {
                    await stored?.();
                }
                changes?.check();
                return said;
            };
            void work()
                .then(said => json({ node: config.name, accepted: true, ...said }))
                .catch((e: Error) => {
                    log(`nothing was arranged: ${e.message}`);
                    json({ node: config.name, accepted: false, why: e instanceof ManageError ? e.message : "it couldn't be done; the node's log says why" });
                });
            return;
        }
        if ('/_node/receive' === path) {
            if (!fromHub) {
                return send(403, 'Only the hub sends copies here.');
            }
            const q = new URLSearchParams(query);
            const d = {
                token: q.get('token') ?? '',
                sha256: q.get('sha256') ?? '',
                size: Number(q.get('size') ?? 'NaN'),
                name: q.get('name') ?? '',
                from: q.get('from') ?? '',
                ...(q.get('owner') ? { owner: q.get('owner')! } : {}),
                ...(q.get('path') ? { path: q.get('path')! } : {}),
            };
            //  put here by its owner on the hub's page (1.7), into a folder
            //  marked for it: answered once it's kept, or why it wasn't
            const into = q.get('into');
            if (null !== into) {
                void (inbox ? inbox.put(d, into) : Promise.reject(new FetchError('this node takes no files')))
                    .then(async kept => {
                        await stored?.();
                        json({ node: config.name, accepted: true, kept });
                    })
                    .catch((e: Error) => {
                        log(`${d.name}, put here by its owner, wasn't kept: ${e.message}`);
                        json({ node: config.name, accepted: false, why: e instanceof FetchError ? e.message : 'it couldn\'t be written there; the node\'s log says why' });
                    });
                return;
            }
            const why = inbox ? inbox.refuse(d) : 'this node has no inbox';
            if (why) {
                res.writeHead(409, { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' });
                return res.end(JSON.stringify({ error: 'Refused', message: why }));
            }
            void inbox!.receive(d).catch(e => log(`inbox: ${d.name} from ${d.from}: ${(e as Error).message}`));
            return json({ node: config.name, accepted: true });
        }
        //  its screens' programs' values, once newer than ?since, or after ?wait ms
        if ('/_node/screens.json' === path) {
            const q = new URLSearchParams(query);
            const since = Number(q.get('since') ?? '-1');
            const wait = Number(q.get('wait') ?? '0');
            //  the screens someone is in a room with (comma-separated)
            const watched = q.get('watched');
            if (screens && null !== watched) {
                screens.watch(watched.split(',').map(n => n.trim()).filter(Boolean).slice(0, 20));
            }
            void (screens ? screens.after(Number.isFinite(since) ? since : -1, Number.isFinite(wait) ? wait : 0) : Promise.resolve({ seq: 0, screens: [] })).then(list =>
                json({ node: config.name, ...list })
            );
            return;
        }
        //  its list's seq, once it differs from ?since, or after ?wait ms
        if ('/_node/changes.json' === path) {
            const q = new URLSearchParams(query);
            const since = Number(q.get('since') ?? '-1');
            const wait = Number(q.get('wait') ?? '0');
            //  (without changes told, the question still held its wait, so a
            //  hub asking again isn't answered at once, over and over)
            const held = (w: number) => new Promise<number>(r => setTimeout(() => r(0), Math.max(0, Math.min(w, MaxWaitMs))));
            void (changes ? changes.after(Number.isFinite(since) ? since : -1, Number.isFinite(wait) ? wait : 0) : held(Number.isFinite(wait) ? wait : 0)).then(seq => json({ node: config.name, seq }));
            return;
        }
        if ('/_node/sites.json' === path) {
            return json({ node: config.name, sites: sites?.list() ?? [], for: [config.owner] });
        }
        if ('/_node/files.json' === path) {
            const limits = parseLimits(new URLSearchParams(query).get('max'));
            if (limits) {
                void dropbox?.setLimits(limits);
            }
            const body = JSON.stringify({
                node: config.name,
                scannedAt: files.scannedAt,
                truncated: files.truncated,
                uploads: config.folders.filter(f => f.uploads).map(f => f.name),
                ...(abouts?.own ? { hidden: abouts.own.hidden, tagsMany: true, describes: true, credits: true } : {}),
                ...(abouts?.folders.length ? { folders: abouts.folders } : {}),
                ...(manager ? { manages: manager.manages, shared: [...new Set(config.rules.map(r => r.folder))], empty: files.empty, bin: manager.bin } : {}),
                files: listedFiles(config, files, sites, dropbox, abouts),
            });
            res.writeHead(200, {
                'Content-Type': 'application/json',
                'Cache-Control': 'no-store',
                'Content-Length': Buffer.byteLength(body),
            });
            return res.end('HEAD' === req.method ? undefined : body);
        }
        const m = FileRe.exec(path);
        if (!m) {
            return send(404, 'Nothing here.');
        }
        const picture = sites?.picture(m[1]!);
        if (picture) {
            res.writeHead(200, {
                'Content-Type': 'application/octet-stream',
                'Content-Length': picture.body.length,
                'Cache-Control': 'no-store',
            });
            return res.end('HEAD' === req.method ? undefined : picture.body);
        }
        void files
            .find(m[1]!)
            .then(async found => found ?? (await dropbox?.find(m[1]!)) ?? null)
            .then(found => {
            if (!found) {
                return send(404, 'No such file, or it changed since it was listed.');
            }
            res.writeHead(200, {
                'Content-Type': 'application/octet-stream',
                'Content-Length': found.size,
                'Cache-Control': 'no-store',
            });
            if ('HEAD' === req.method) {
                return res.end();
            }
            log(`served ${m[1]!.slice(0, 12)}… (${found.size} bytes)`);
            createReadStream(found.file)
                .on('error', () => res.destroy())
                .pipe(res);
        });
    };
}

//  The version of the hub's node protocol this program speaks
export const NodeProtocol = 'node=1.14';

//  A call by its XRPC name, as the path it had before; |asked| itself when
//  it isn't one; null for an XRPC name this node doesn't have
export function pathOf(asked: string, query: string): string | null {
    if (!asked.startsWith('/xrpc/')) {
        return asked;
    }
    const lists: Record<string, string> = {
        'nexus.cyberspace.node.listFiles': '/_node/files.json',
        'nexus.cyberspace.node.listSites': '/_node/sites.json',
        'nexus.cyberspace.node.listAccounts': '/_node/accounts.json',
        'nexus.cyberspace.node.watchScreens': '/_node/screens.json',
        'nexus.cyberspace.node.watchFiles': '/_node/changes.json',
        'nexus.cyberspace.node.receiveFile': '/_node/receive',
        'nexus.cyberspace.node.describeFile': '/_node/describe',
        'nexus.cyberspace.node.hideTag': '/_node/hide-tag',
        'nexus.cyberspace.node.arrangeFiles': '/_node/arrange',
        'nexus.cyberspace.node.tagFiles': '/_node/tag',
    };
    const name = asked.slice('/xrpc/'.length);
    if (lists[name]) {
        return lists[name]!;
    }
    if ('nexus.cyberspace.leaf.getFile' === name) {
        const sha256 = new URLSearchParams(query).get('sha256') ?? '';
        return /^[0-9a-f]{64}$/.test(sha256) ? `/_node/files/${sha256}` : '/_node/files/-';
    }
    return null;
}
