//  Nodes connected by themselves (node_lines.ts), with the node program's own
//  half (node/src/line.ts) at the other end

import assert from 'node:assert/strict';
import { createServer, type RequestListener, type Server } from 'node:http';
import { connect, createServer as createRelay, type AddressInfo, type Socket } from 'node:net';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { HubLine } from '../../../node/src/line.ts';
import { makeConfig } from '../src/config.ts';
import { NodeConnectPath, NodeLines, Pace } from '../src/node_lines.ts';
import { DirectPrefix, Registry } from '../src/registry.ts';

const Ana = 'did:plc:anaanaanaanaanaanaanaana';
const Board = 'did:plc:boardboardboardboardboar';

describe('a node connected by itself', () => {
    let registry: Registry;
    let lines: NodeLines;
    let server: Server;
    let hub: string;
    let token: string;
    let logs: string[];
    let sockets: Socket[];
    let nodes: HubLine[];

    const until = async (what: () => boolean, ms = 4000) => {
        const end = Date.now() + ms;
        while (!what()) {
            assert.ok(Date.now() < end, `waited too long: ${what.toString()}\n${logs.join('\n')}`);
            await new Promise(r => setTimeout(r, 5));
        }
    };
    const start = (handler: RequestListener, more: Partial<ConstructorParameters<typeof HubLine>[0]> = {}) => {
        const line = new HubLine({
            hub, name: 'anasnode', domain: 'hub.test', token: () => token, protocol: 'node=1.6',
            handler, log: l => logs.push(`node: ${l}`), firstWaitMs: 30, refusedWaitMs: 60_000, ...more,
        });
        nodes.push(line);
        line.start();
        return line;
    };
    const setUp = async (tunnel: object = {}) => {
        const config = makeConfig({ domain: 'hub.test', nodes: { enabled: true, direct: true }, tunnel });
        registry = new Registry(':memory:', config.registration);
        token = registry.add('anasnode', Ana, null, {}, 'node').token;
        lines = new NodeLines({ config, registry, log: l => logs.push(`hub: ${l}`), beatMs: 50 });
        server = createServer();
        server.on('connection', s => sockets.push(s));
        server.on('upgrade', (req, socket, head) => {
            const no = lines.accept(req, socket, head, 'here');
            if (no) {
                const body = JSON.stringify(no.error);
                socket.end(`HTTP/1.1 ${no.status} No\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n${body}`);
            }
        });
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        hub = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    };

    beforeEach(() => {
        logs = [];
        sockets = [];
        nodes = [];
    });
    afterEach(() => {
        nodes.forEach(n => void n.stop());
        lines.stop();
        sockets.forEach(s => s.destroy());
        server.close();
    });

    it('answers the hub as itself, many questions at once', async () => {
        await setUp();
        const asked: string[] = [];
        start((req, res) => {
            asked.push(`${req.method} ${req.headers.host} ${req.url}`);
            res.setHeader('Cyberspace-Protocol', 'node=1.6');
            //  the first is held until the others are answered
            setTimeout(() => res.end(`said ${req.url}`), '/0' === req.url ? 200 : 0);
        });
        await until(() => lines.has('anasnode'));
        assert.equal(registry.getLeaf('anasnode')?.connected, true);
        const order: string[] = [];
        const headers: unknown[] = [];
        await Promise.all(
            Array.from({ length: 30 }, async (_, i) => {
                const body = await lines.fetch('anasnode', `/${i}`, 100, 2000, h => (headers.push(h), null));
                assert.equal(body.toString(), `said /${i}`);
                order.push(`/${i}`);
            })
        );
        assert.equal(order.at(-1), '/0', 'a held question holds up no other');
        assert.ok(asked.includes('GET anasnode.hub.test /3'), asked[0]);
        assert.ok(headers.every(h => 'node=1.6' === h));
    });

    it('is held to a size, to silence, and to whole answers', async () => {
        await setUp({ bandwidthLimit: '' });
        const big = Buffer.alloc(3 * 1024 * 1024, 7);
        start((req, res) => {
            switch (req.url) {
                case '/big':
                    return void res.end(big);
                case '/missing':
                    res.statusCode = 404;
                    return void res.end('no');
                case '/cut':
                    res.writeHead(200, { 'Content-Length': 1000 });
                    res.write('only this');
                    return void setTimeout(() => res.destroy(), 20);
                case '/old':
                    return void res.end('here');
            }
        });
        await until(() => lines.has('anasnode'));
        assert.ok((await lines.fetch('anasnode', '/big', big.length, 2000)).equals(big));
        await assert.rejects(lines.fetch('anasnode', '/big', 1000, 2000), /larger than it may be/);
        await assert.rejects(lines.fetch('anasnode', '/silent', 1000, 80), /no answer in time/);
        await assert.rejects(lines.fetch('anasnode', '/missing', 1000, 2000), /the node answered 404/);
        await assert.rejects(lines.fetch('anasnode', '/cut', 1000, 2000));
        await assert.rejects(lines.fetch('anasnode', '/old', 1000, 2000, () => 'an old version'), /an old version/);
        assert.ok(lines.has('anasnode'), 'none of it ends the line');
    });

    it('sends no faster than the hub lets it', async () => {
        await setUp({ bandwidthLimit: '500KB' });
        const body = Buffer.alloc(1000 * 1024);
        start((_req, res) => void res.end(body));
        await until(() => lines.has('anasnode'));
        const from = Date.now();
        await lines.fetch('anasnode', '/', body.length, 5000);
        const took = Date.now() - from;
        assert.ok(took > 700 && took < 3000, `1000 KB at 500 a second, the first at once: ${took} ms`);
    });

    it('says when the hub refuses its token, and connects at once with a new one', async () => {
        await setUp();
        const right = token;
        token = `${right}x`;
        const line = start((_req, res) => void res.end('here'));
        await until(() => 'refused' === line.state);
        assert.ok(logs.some(l => l.includes("node: the hub refused this node's token")), logs.join('\n'));
        token = right;
        line.retry();
        await until(() => 'connected' === line.state);
        //  a hub that isn't there is another matter
        const lost = start(() => {}, { hub: 'http://127.0.0.1:9' });
        await until(() => logs.some(l => l.includes("couldn't connect to the hub")));
        assert.equal(lost.state, 'trying');
    });

    it('is refused with a wrong token, from a browser, or for a board', async () => {
        await setUp();
        const board = registry.add('anasbbs', Ana, Board, { web: 8080 }).token;
        const ask = (headers: Record<string, string>) =>
            new Promise<number>((resolve, reject) => {
                const s = connect(Number(new URL(hub).port), '127.0.0.1', () =>
                    s.write(
                        `GET ${NodeConnectPath} HTTP/1.1\r\nHost: hub.test\r\nConnection: Upgrade\r\n` +
                            Object.entries({ Upgrade: 'cyberspace-node', 'Cyberspace-Protocol': 'node=1.6', ...headers }).map(([k, v]) => `${k}: ${v}\r\n`).join('') + '\r\n'
                    )
                );
                s.on('error', reject);
                s.once('data', d => (resolve(Number(d.toString().split(' ')[1])), s.destroy()));
            });
        const mine = { 'Cyberspace-Node': 'anasnode', Authorization: `Bearer ${token}` };
        assert.equal(await ask({ ...mine, Authorization: 'Bearer wrong' }), 401);
        assert.equal(await ask({ 'Cyberspace-Node': 'anasnode' }), 401);
        assert.equal(await ask({ 'Cyberspace-Node': 'anasbbs', Authorization: `Bearer ${board}` }), 401);
        assert.equal(await ask({ ...mine, Origin: 'https://hub.test' }), 403);
        assert.equal(await ask({ ...mine, Upgrade: 'websocket' }), 426);
        assert.equal(await ask({ ...mine, 'Cyberspace-Protocol': 'node=9.0' }), 400);
        assert.equal(lines.has('anasnode'), false);
        for (let i = 0; i < 17; i++) {
            await ask({ ...mine, Authorization: 'Bearer wrong' });
        }
        assert.equal(await ask(mine), 429, 'after 20 wrong tokens, not even the right one');
        assert.ok(!logs.some(l => l.includes(token)));
    });

    it('is cut when its token changes, and connects with the new one', async () => {
        await setUp();
        start((_req, res) => void res.end('here'), { refusedWaitMs: 50 });
        await until(() => lines.has('anasnode'));
        const next = registry.rotateToken('anasnode');
        await until(() => logs.some(l => l.includes('its token changed')));
        await until(() => logs.some(l => l.includes('answered 401')));
        assert.equal(registry.getLeaf('anasnode')?.connected, false);
        token = next;
        await until(() => lines.has('anasnode'));
        assert.equal((await lines.fetch('anasnode', '/', 10, 1000)).toString(), 'here');
    });

    it('is cut when suspended', async () => {
        await setUp();
        start((_req, res) => void res.end('here'));
        await until(() => lines.has('anasnode'));
        registry.setState('anasnode', 'suspended');
        await until(() => !lines.has('anasnode'));
        await until(() => logs.some(l => l.includes('answered 401')));
    });

    it('is gone as soon as it says it\'s stopping, though the way between stays open', async t => {
        await setUp();
        const relay = createRelay(near => {
            const far = connect(Number(new URL(hub).port), '127.0.0.1');
            sockets.push(near, far);
            for (const [from, to] of [[near, far], [far, near]] as const) {
                from.on('error', () => {});
                from.on('data', d => void to.write(d));
            }
        });
        await new Promise<void>(r => relay.listen(0, '127.0.0.1', r));
        t.after(() => relay.close());
        const node = start(() => {}, { hub: `http://127.0.0.1:${(relay.address() as AddressInfo).port}` });
        await until(() => lines.has('anasnode'));
        const asked = assert.rejects(lines.fetch('anasnode', '/', 10, 10_000));
        await new Promise(r => setTimeout(r, 30));
        await node.stop();
        await asked;
        assert.equal(lines.has('anasnode'), false);
        assert.ok(!logs.some(l => l.includes('heartbeats')));
    });

    it('cut by the hub while asked something, connects again, though the way between stays open', async t => {
        await setUp();
        const relay = createRelay(near => {
            const far = connect(Number(new URL(hub).port), '127.0.0.1');
            sockets.push(near, far);
            for (const [from, to] of [[near, far], [far, near]] as const) {
                from.on('error', () => {});
                from.on('data', d => void to.write(d));
            }
        });
        await new Promise<void>(r => relay.listen(0, '127.0.0.1', r));
        t.after(() => relay.close());
        //  far fewer than three heartbeats: told, not found out
        start(() => {}, { hub: `http://127.0.0.1:${(relay.address() as AddressInfo).port}`, beatMs: 700, refusedWaitMs: 50 });
        await until(() => lines.has('anasnode'));
        const asked = assert.rejects(lines.fetch('anasnode', '/', 10, 10_000));
        await new Promise(r => setTimeout(r, 30));
        const next = registry.rotateToken('anasnode');
        await until(() => !lines.has('anasnode'));
        token = next;
        await asked;
        await until(() => lines.has('anasnode'), 1500);
        //  past a heartbeat of the old line's
        await new Promise(r => setTimeout(r, 900));
        assert.ok(lines.has('anasnode'));
    });

    it('is given up when it stops answering, and a question with it', async t => {
        await setUp();
        //  a relay between them that, once deaf, passes nothing on and
        //  tells neither, as a network that's gone does
        let deaf = false;
        const target = Number(new URL(hub).port);
        const relay = createRelay(near => {
            const far = connect(target, '127.0.0.1');
            sockets.push(near, far);
            for (const [from, to] of [[near, far], [far, near]] as const) {
                from.on('error', () => {});
                from.on('data', d => void (deaf || to.write(d)));
            }
        });
        await new Promise<void>(r => relay.listen(0, '127.0.0.1', r));
        t.after(() => relay.close());
        const node = start(() => {}, { hub: `http://127.0.0.1:${(relay.address() as AddressInfo).port}`, beatMs: 50 });
        await until(() => lines.has('anasnode'));
        const asked = assert.rejects(lines.fetch('anasnode', '/', 10, 10_000));
        await new Promise(r => setTimeout(r, 300));
        assert.ok(lines.has('anasnode') && node.connected, 'kept while heartbeats are answered');
        deaf = true;
        await asked;
        await until(() => !lines.has('anasnode'));
        assert.equal(registry.getLeaf('anasnode')?.connected, false);
        assert.ok(logs.some(l => /hub: .*no answer to 3 heartbeats/.test(l)));
        await until(() => logs.some(l => l.includes('the hub stopped answering')));
    });

    it('comes back after the line drops', async () => {
        await setUp();
        start((_req, res) => void res.end('here'));
        await until(() => lines.has('anasnode'));
        sockets.forEach(s => s.destroy());
        await until(() => !lines.has('anasnode'));
        await until(() => lines.has('anasnode'));
        assert.equal((await lines.fetch('anasnode', '/', 10, 1000)).toString(), 'here');
    });

    it('keeps the newest of two, and the older waits', async () => {
        await setUp();
        start((_req, res) => void res.end('first'));
        await until(() => lines.has('anasnode'));
        const second = start((_req, res) => void res.end('second'));
        await until(() => second.connected);
        await until(() => logs.some(l => l.includes('another copy of this node')));
        assert.equal((await lines.fetch('anasnode', '/', 10, 1000)).toString(), 'second');
        assert.equal(registry.getLeaf('anasnode')?.connected, true);
    });

    it('is left alone by what the tunnel server says it has', async () => {
        await setUp();
        const later = new Date(Date.now() + 60_000).toISOString();
        registry.proxyOpened('anasnode', `${DirectPrefix}anasnode`, null);
        registry.proxyOpened('anasnode', 'anasnode.node', null);
        assert.deepEqual(registry.reconcileProxies(new Set(), later), ['anasnode/anasnode.node']);
        assert.deepEqual(registry.closeAllProxies(), []);
        assert.equal(registry.getLeaf('anasnode')?.connected, true);
        assert.deepEqual(registry.closeDirectProxies(), [`anasnode/${DirectPrefix}anasnode`]);
        assert.equal(registry.getLeaf('anasnode')?.connected, false);
    });
});

describe('the pace of a line', () => {
    it('lets a second\'s worth through, then waits for the rest', () => {
        let now = 0;
        const pace = new Pace(1000, () => now);
        assert.equal(pace.take(1000), 0);
        assert.equal(pace.take(500), 500);
        now = 1500;
        assert.equal(pace.take(1000), 0);
    });
});
