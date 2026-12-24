//  MUD clients over TLS (build_mud_clients.md): the frp hook's MUD proxies,
//  players' keys, the gate, and the key page

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, connect, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect as tlsConnect } from 'node:tls';
import { describe, it, beforeEach, afterEach } from 'node:test';
import { BoardPlaces } from '../src/board_places.ts';
import { makeConfig } from '../src/config.ts';
import { decide, type Decision } from '../src/frp_plugin.ts';
import { frpsConfig, mudProxyConfig } from '../src/generate.ts';
import { handshakeWhy, KeyReader, MaxWrong, MudGate } from '../src/mud_gate.ts';
import { MudKeyRe, MudKeys } from '../src/mud_keys.ts';
import { Access, takesMudClients } from '../src/access.ts';
import { Profiles } from '../src/profiles.ts';
import { Registry } from '../src/registry.ts';
import { createSite } from '../src/site.ts';
import { World } from '../src/world.ts';
import { OtherSysopDid, SysopDid, testRegistry } from './helpers.ts';

const Ana = SysopDid;
const Ben = OtherSysopDid;
const Carl = 'did:plc:carlcarlcarlcarlcarlcarl';
const Board = 'did:plc:coolboardcoolboardcoolbo';

const IAC = 255;
const WILL = 251;
const DO = 253;
const SB = 250;
const SE = 240;
const GMCP = 201;
const TTYPE = 24;

function hubConfig(mud: object = {}) {
    return makeConfig({
        domain: 'hub.test',
        database: ':memory:',
        site: { publicUrl: 'https://hub.test' },
        space: {
            enabled: true,
            join: 'anyone',
            chat: { enabled: true },
            live: { enabled: true },
            places: [{ id: 'entry', title: 'The Entryway' }],
            boardPlaces: { coolbbs: { rooms: 'free', whileOffline: true } },
        },
        mudClients: { enabled: true, boards: ['coolbbs'], ...mud },
    });
}

describe("the frp hook's MUD proxies", () => {
    let registry: Registry;
    let token: string;
    const mudProxy = (overrides: Record<string, unknown> = {}) => ({
        user: { user: 'coolbbs', metas: { token }, run_id: 'run1' },
        proxy_name: 'coolbbs.mud-awake',
        proxy_type: 'tcpmux',
        multiplexer: 'httpconnect',
        subdomain: 'coolbbs',
        route_by_http_user: 'awake mud',
        ...overrides,
    });
    const refused = (d: Decision, reason: RegExp) => {
        assert.equal(d.reject, true);
        assert.match((d as { reject_reason: string }).reject_reason, reason);
    };
    beforeEach(() => {
        registry = testRegistry();
        token = registry.add('coolbbs', SysopDid).token;
        registry.add('other', OtherSysopDid);
    });

    it('lets one through only for a board allowed MUD clients, and remembers its portal', () => {
        const run = (content: unknown, allowed: (bbs: string) => boolean = b => 'coolbbs' === b) =>
            decide('NewProxy', content, { registry, mudClients: allowed });
        refused(decide('NewProxy', mudProxy(), { registry }), /doesn't let coolbbs take MUD clients/);
        refused(run(mudProxy(), () => false), /doesn't let coolbbs take MUD clients/);
        assert.deepEqual(registry.mudRoutes('coolbbs'), []);

        const d = run(mudProxy());
        assert.equal(d.reject, false);
        assert.deepEqual(registry.mudRoutes('coolbbs'), ['awake mud']);
        assert.equal(registry.get('coolbbs')!.connected, true);
        decide('CloseProxy', { user: { user: 'coolbbs' }, proxy_name: 'coolbbs.mud-awake' }, { registry });
        assert.deepEqual(registry.mudRoutes('coolbbs'), []);

        //  only its own name, a portal's name to route by, and nothing more
        refused(run(mudProxy({ subdomain: 'other' })), /not this BBS's/);
        refused(run(mudProxy({ route_by_http_user: '' })), /names its portal/);
        refused(run(mudProxy({ route_by_http_user: 'Bad!' })), /names its portal/);
        refused(run(mudProxy({ multiplexer: 'other' })), /httpconnect/);
        refused(run(mudProxy({ http_user: 'x', http_pwd: 'y' })), /http_user is not allowed/);
        refused(run(mudProxy({ custom_domains: ['evil.example'] })), /custom_domains is not allowed/);
        refused(run(mudProxy({ locations: ['/'] })), /locations is not allowed/);
        //  and an http proxy is still only an http proxy
        refused(run({ ...mudProxy(), proxy_type: 'tcp', remote_port: 4000 }), /is not allowed|only http/);
    });

    it('is allowed by hub.json, or by a grant', () => {
        const config = hubConfig({ boards: [] });
        const access = new Access(registry.db);
        const takes = (bbs: string) => takesMudClients(config, bbs, w => access.has(bbs, w));
        assert.equal(takes('coolbbs'), false);
        assert.equal(takesMudClients(hubConfig(), 'coolbbs', () => false), true, 'named in hub.json');
        assert.equal(takesMudClients(hubConfig({ boards: 'all' }), 'other', () => false), true);
        assert.equal(takesMudClients(hubConfig({ enabled: false }), 'coolbbs', () => true), false, 'the gate off');
        const { request } = access.ask(registry.get('coolbbs')!, SysopDid, 'mud-clients', '', () => false, ['mud-clients']);
        access.approve(request.id);
        assert.equal(takes('coolbbs'), true);
    });
});

describe("the MUD gate's settings", () => {
    it('checks them, and gives frps the port only when the gate is on', () => {
        assert.throws(() => makeConfig({ mudClients: { boards: 'some' } }), /mudClients.boards/);
        assert.throws(() => makeConfig({ mudClients: { port: 0 } }), /mudClients.port/);
        assert.throws(() => makeConfig({ mudClients: { perKey: 0 } }), /mudClients.perKey/);
        assert.doesNotMatch(frpsConfig(makeConfig()), /tcpmuxHTTPConnectPort/);
        const on = frpsConfig(makeConfig({ mudClients: { enabled: true, connectPort: 7481 } }));
        assert.match(on, /^tcpmuxHTTPConnectPort = 7481$/m);
        //  where frps listens for it: this machine only
        assert.match(on, /^proxyBindAddr = "127.0.0.1"$/m);
    });

    it("gives a board the lines for its agent", () => {
        const text = mudProxyConfig('coolbbs', 'awake mud', 4001);
        assert.match(text, /^type = "tcpmux"$/m);
        assert.match(text, /^multiplexer = "httpconnect"$/m);
        assert.match(text, /^subdomain = "coolbbs"$/m);
        assert.match(text, /^routeByHTTPUser = "awake mud"$/m);
        assert.match(text, /^name = "mud-awake-mud"$/m);
        assert.match(text, /^localPort = 4001$/m);
    });
});

describe("players' MUD keys", () => {
    it('are made, found, replaced and removed; only their hash is kept', () => {
        const registry = testRegistry();
        registry.add('coolbbs', SysopDid);
        const keys = new MudKeys(registry.db);
        const ended: number[] = [];
        keys.onEnded(id => ended.push(id));
        const { key, made } = keys.make(Carl, 'coolbbs', 'awake mud');
        assert.match(key, MudKeyRe);
        assert.equal(keys.find(key)!.id, made.id);
        assert.equal(keys.find(`${key}x`), null);
        assert.equal(keys.find('not a key'), null);
        const stored = registry.db.prepare('SELECT hash FROM mud_key').all() as { hash: string }[];
        assert.ok(!JSON.stringify(stored).includes(key.slice(4)), 'not kept as it is');

        //  one per person per MUD: a new one ends the old
        const again = keys.make(Carl, 'coolbbs', 'awake mud');
        assert.equal(keys.find(key), null);
        assert.equal(keys.find(again.key)!.did, Carl);
        assert.deepEqual(ended, [made.id]);
        keys.make(Carl, 'coolbbs', 'other mud');
        keys.make(Ana, 'coolbbs', 'awake mud');
        assert.equal(keys.list({ did: Carl }).length, 2);
        assert.equal(keys.list({ bbs: 'coolbbs' }).length, 3);

        keys.used(again.made.id);
        assert.ok(keys.get(again.made.id)!.usedAt);
        assert.equal(keys.remove(again.made.id, true)!.did, Carl);
        assert.equal(keys.find(again.key), null);
        assert.deepEqual(ended, [made.id, again.made.id]);
        const logged = registry.db.prepare("SELECT action, subject FROM moderation_log WHERE action = 'mud-key-revoke'").all();
        assert.equal(logged.length, 1);

        //  a board's go with it
        registry.remove('coolbbs');
        assert.equal(keys.list().length, 0);
    });
});

describe("the gate's reading of a key", () => {
    it('keeps the telnet negotiation around it for the MUD, in order', () => {
        const r = new KeyReader();
        const ttype = [IAC, SB, TTYPE, 0, ...Buffer.from('Mudlet'), IAC, SE];
        assert.equal(r.push(Buffer.from([IAC, WILL, GMCP, ...Buffer.from('mud_ab')])), false);
        assert.equal(r.push(Buffer.from([...ttype, ...Buffer.from('cd\r\n'), ...Buffer.from('Mux\r\n')])), true);
        assert.equal(r.key, 'mud_abcd');
        assert.deepEqual([...r.forward()], [IAC, WILL, GMCP, ...ttype, ...Buffer.from('Mux\r\n')]);
    });

    it("takes CR alone, CR LF or CR NUL as the line's end, and nothing of it after", () => {
        for (const end of [[13], [13, 10], [13, 0], [10]]) {
            const r = new KeyReader();
            assert.equal(r.push(Buffer.from([...Buffer.from('k'), end[0]!])), true);
            r.push(Buffer.from([...end.slice(1), ...Buffer.from('x')]));
            assert.equal(r.key, 'k');
            assert.deepEqual([...r.forward()], [...Buffer.from('x')], JSON.stringify(end));
        }
    });

    it('gives up on a line, or negotiation, that goes on too long', () => {
        const r = new KeyReader();
        assert.equal(r.push(Buffer.alloc(300, 0x61)), true);
        assert.equal(r.tooLong, true);
        const n = new KeyReader();
        assert.equal(n.push(Buffer.from(Array.from({ length: 2000 }, () => [IAC, DO, 1]).flat())), true);
        assert.equal(n.tooLong, true);
    });
});

//  A stand-in for frps's tcpmux port: answers a CONNECT for coolbbs's
//  "awake mud" with the MUD, which greets and echoes; anything else, 404
function fakeFrps(seen: { requests: string[]; received: Buffer[] }): Server {
    return createServer(sock => {
        let buf = Buffer.alloc(0);
        const onData = (chunk: Buffer) => {
            buf = Buffer.concat([buf, chunk]);
            const end = buf.indexOf('\r\n\r\n');
            if (end < 0) {
                return;
            }
            sock.removeListener('data', onData);
            const head = buf.subarray(0, end).toString('latin1');
            seen.requests.push(head);
            const auth = /Proxy-Authorization: Basic (\S+)/.exec(head)?.[1];
            const user = auth ? Buffer.from(auth, 'base64').toString('utf8') : '';
            if (!/^CONNECT coolbbs\.hub\.test:\d+ HTTP\/1\.1/.test(head) || 'awake mud:' !== user) {
                sock.end('HTTP/1.1 404 Not Found\r\n\r\n');
                return;
            }
            sock.write('HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\nWelcome to the MUD\r\n');
            const rest = buf.subarray(end + 4);
            const take = (b: Buffer) => {
                seen.received.push(b);
                sock.write(b);
            };
            if (rest.length) take(rest);
            sock.on('data', take);
        };
        sock.on('data', onData);
        sock.on('error', () => {});
    });
}

class Client {
    sock: Socket;
    got = Buffer.alloc(0);
    closed = false;
    constructor(port: number) {
        this.sock = connect(port, '127.0.0.1');
        this.sock.on('data', d => (this.got = Buffer.concat([this.got, d])));
        this.sock.on('close', () => (this.closed = true));
        this.sock.on('error', () => {});
    }
    text(): string {
        return this.got.toString('latin1');
    }
    async until(test: () => boolean, what: string): Promise<void> {
        const start = Date.now();
        while (!test()) {
            if (Date.now() - start > 3000) {
                throw new Error(`waited for ${what}; got ${JSON.stringify(this.text())}`);
            }
            await new Promise(r => setTimeout(r, 10));
        }
    }
    saw(re: RegExp): Promise<void> {
        return this.until(() => re.test(this.text()), String(re));
    }
    gone(): Promise<void> {
        return this.until(() => this.closed, 'the close');
    }
}

describe('the MUD gate', () => {
    let registry: Registry;
    let keys: MudKeys;
    let frps: Server;
    let gateServer: Server;
    let gate: MudGate;
    let port: number;
    let shut: string | null;
    let address: string;
    const seen = { requests: [] as string[], received: [] as Buffer[] };

    beforeEach(async () => {
        registry = testRegistry();
        registry.add('coolbbs', SysopDid);
        keys = new MudKeys(registry.db);
        seen.requests = [];
        seen.received = [];
        shut = null;
        address = '192.0.2.1';
        frps = fakeFrps(seen);
        await new Promise<void>(r => frps.listen(0, '127.0.0.1', () => r()));
        const frpsPort = (frps.address() as { port: number }).port;
        gate = new MudGate({
            config: hubConfig({ perKey: 2, maxConnections: 50 }),
            keys,
            shut: () => shut,
            connect: () => connect(frpsPort, '127.0.0.1'),
            keyTimeoutMs: 300,
        });
        gateServer = createServer(sock => gate.handle(sock, address));
        await new Promise<void>(r => gateServer.listen(0, '127.0.0.1', () => r()));
        port = (gateServer.address() as { port: number }).port;
    });

    afterEach(async () => {
        gate.stop();
        await new Promise(r => gateServer.close(r));
        frps.close();
    });

    it("passes the right key through to the board's MUD, with the stream untouched", async () => {
        const { key } = keys.make(Carl, 'coolbbs', 'awake mud');
        const c = new Client(port);
        //  the prompt, and telnet's go ahead: it's whole without a newline
        await c.saw(/hub\.test MUD gate\r\nYour MUD key: \xff\xf9$/);
        //  the client's negotiation before the key, then its key, then more
        c.sock.write(Buffer.from([IAC, WILL, GMCP]));
        c.sock.write(`${key}\r\nMux\r\n`);
        await c.saw(/Welcome to the MUD/);
        await c.saw(/Mux/);
        //  the MUD got the negotiation first, and never the key
        const first = Buffer.concat(seen.received);
        assert.deepEqual([...first.subarray(0, 3)], [IAC, WILL, GMCP]);
        assert.ok(!first.toString('latin1').includes(key));
        assert.match(seen.requests[0]!, /^CONNECT coolbbs\.hub\.test:\d+ HTTP\/1\.1\r\nHost: coolbbs\.hub\.test/);
        //  every byte both ways, 255s and all
        const bytes = Buffer.from([0, 1, IAC, IAC, IAC, SB, GMCP, 13, 10, 200]);
        c.got = Buffer.alloc(0);
        c.sock.write(bytes);
        await c.until(() => c.got.length >= bytes.length, 'the echo');
        assert.deepEqual([...c.got], [...bytes]);
        assert.ok(keys.get(keys.find(key)!.id)!.usedAt, 'its use noted');
        assert.equal(gate.onKey(keys.find(key)!.id), 1);
        c.sock.destroy();
    });

    it('takes only so much after the key while the MUD is slow to answer, and loses none of it', async () => {
        const { key } = keys.make(Carl, 'coolbbs', 'awake mud');
        let open = (): void => {};
        const waits = new Promise<void>(r => (open = r));
        let sock: Socket | null = null;
        const got: Buffer[] = [];
        const slow = createServer(s => {
            sock = s;
            s.on('error', () => {});
            s.once('data', () =>
                void waits.then(() => {
                    s.on('data', d => got.push(d));
                    s.write('HTTP/1.1 200 OK\r\n\r\n');
                })
            );
        });
        await new Promise<void>(r => slow.listen(0, '127.0.0.1', () => r()));
        const to = (slow.address() as { port: number }).port;
        gate.deps.connect = () => connect(to, '127.0.0.1');
        let taken: Socket | null = null;
        gateServer.once('connection', s => (taken = s));
        const c = new Client(port);
        await c.saw(/MUD key/);
        c.sock.write(`${key}\r\n`);
        const much = Buffer.alloc(8 * 1024 * 1024, 0x61);
        c.sock.write(much);
        await new Promise(r => setTimeout(r, 300));
        const read = (taken as Socket | null)!.bytesRead;
        assert.ok(read < 1024 * 1024, `the rest waits with the client: ${read} read`);
        open();
        await c.until(() => got.reduce((n, b) => n + b.length, 0) >= much.length, 'all of it');
        c.sock.destroy();
        sock!.destroy();
        slow.close();
    });

    it('closes on a wrong key, or none in time, and makes an address wait after many wrong ones', async () => {
        const wrong = new Client(port);
        await wrong.saw(/Your MUD key: /);
        wrong.sock.write('mud_nothingnothingnothingnothingnot\r\n');
        await wrong.saw(/That isn't a MUD key here/);
        await wrong.gone();
        assert.equal(seen.requests.length, 0, 'never reached the board');

        const slow = new Client(port);
        await slow.saw(/No key given in time/);
        await slow.gone();

        for (let i = 1; i < MaxWrong; i++) {
            const c = new Client(port);
            await c.saw(/Your MUD key: /);
            c.sock.write('wrong\n');
            await c.gone();
        }
        const { key } = keys.make(Carl, 'coolbbs', 'awake mud');
        const late = new Client(port);
        await late.saw(/Too many wrong keys from your address/);
        await late.gone();
        //  another address isn't held up
        address = '192.0.2.2';
        const other = new Client(port);
        await other.saw(/Your MUD key: /);
        other.sock.write(`${key}\n`);
        await other.saw(/Welcome to the MUD/);
        other.sock.destroy();
    });

    it('counts how clients fail before a key, and logs the counts without addresses', async () => {
        const logs: string[] = [];
        const g = new MudGate({
            config: hubConfig({ perKey: 2, maxConnections: 50 }),
            keys,
            shut: () => null,
            connect: () => connect(1, '127.0.0.1'),
            keyTimeoutMs: 300,
            log: line => logs.push(line),
        });
        const s = createServer(sock => g.handle(sock, address));
        await new Promise<void>(r => s.listen(0, '127.0.0.1', () => r()));
        const p = (s.address() as { port: number }).port;
        try {
            const quiet = new Client(p);
            await quiet.saw(/Your MUD key: /);
            quiet.sock.destroy();
            const wrong = new Client(p);
            await wrong.saw(/Your MUD key: /);
            wrong.sock.write('wrong\n');
            await wrong.gone();
            const empty = new Client(p);
            await empty.saw(/Your MUD key: /);
            empty.sock.write('\r\n');
            await empty.gone();
            const slow = new Client(p);
            await slow.saw(/No key given in time/);
            await slow.gone();
            await new Promise(r => setTimeout(r, 50));
            //  as Node gives it, for a client sending a line of plain text
            g.tally(`TLS failed (${handshakeWhy(Object.assign(new Error('packet length too long'), { code: 'ERR_SSL_PACKET_LENGTH_TOO_LONG' }))})`);
            g.logFailed();
            assert.equal(logs.length, 1);
            const line = logs[0]!;
            assert.match(line, /^mud gate: before a key, since the last report: /);
            for (const what of [
                /1 left before sending anything/,
                /1 gave a line that isn't a key \(5 characters\)/,
                /1 gave an empty line/,
                /1 gave no key in time/,
                /1 TLS failed \(plain text, not TLS\)/,
            ]) {
                assert.match(line, what);
            }
            assert.doesNotMatch(line, /192\.0\.2/);
            g.logFailed();
            assert.equal(logs.length, 1, 'nothing new, nothing logged');
        } finally {
            g.stop();
            await new Promise(r => s.close(r));
        }
        assert.equal(handshakeWhy(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' })), 'client left before TLS was set up');
    });

    //  a certificate made for the test, with openssl where there is one
    const selfSigned = (): { cert: Buffer; key: Buffer } | null => {
        const dir = mkdtempSync(join(tmpdir(), 'mudgate-'));
        try {
            execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=hub.test',
                '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem')], { stdio: 'ignore', env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
            return { cert: readFileSync(join(dir, 'c.pem')), key: readFileSync(join(dir, 'k.pem')) };
        } catch {
            return null;
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    };

    it('on its port, takes TLS, and tells a client speaking plain text to use it', async t => {
        const tls = selfSigned();
        if (!tls) {
            return t.skip('no openssl to make a certificate');
        }
        const logs: string[] = [];
        const g = new MudGate({
            config: hubConfig({ perKey: 2, maxConnections: 50 }),
            keys,
            shut: () => null,
            connect: () => connect((frps.address() as { port: number }).port, '127.0.0.1'),
            keyTimeoutMs: 2000,
            plainWaitMs: 150,
            log: line => logs.push(line),
        });
        const { server, setSecureContext } = g.listen(tls, 0);
        await new Promise(r => server.once('listening', r));
        const p = (server.address() as { port: number }).port;
        try {
            //  TLS, through to the MUD
            const { key } = keys.make(Carl, 'coolbbs', 'awake mud');
            const secure = tlsConnect({ port: p, host: '127.0.0.1', rejectUnauthorized: false });
            let got = '';
            secure.on('data', d => (got += d.toString('latin1')));
            const until = async (test: () => boolean, what: string) => {
                const start = Date.now();
                while (!test()) {
                    if (Date.now() - start > 3000) throw new Error(`waited for ${what}; got ${JSON.stringify(got)}`);
                    await new Promise(r => setTimeout(r, 10));
                }
            };
            await until(() => /Your MUD key: /.test(got), 'the prompt over TLS');
            secure.write(`${key}\r\n`);
            await until(() => /Welcome to the MUD/.test(got), 'the MUD');
            secure.destroy();

            //  plain text: told at once; silence: told after a moment
            for (const send of [Buffer.from([IAC, WILL, GMCP]), null]) {
                const c = new Client(p);
                if (send) c.sock.write(send);
                await c.saw(/takes secure connections only: turn on TLS \(or SSL\) in your MUD client for hub\.test, port \d+/);
                await c.gone();
            }
            //  a new certificate is taken without a restart
            setSecureContext(tls);
            const again = tlsConnect({ port: p, host: '127.0.0.1', rejectUnauthorized: false });
            got = '';
            again.on('data', d => (got += d.toString('latin1')));
            await until(() => /Your MUD key: /.test(got), 'the prompt after the change');
            again.destroy();

            await new Promise(r => setTimeout(r, 50));
            g.logFailed();
            assert.match(logs.join('\n'), /1 no TLS \(sent plain text\): told to use it/);
            assert.match(logs.join('\n'), /1 no TLS \(sent nothing\): told to use it/);
        } finally {
            g.stop();
            await new Promise(r => server.close(r));
        }
    });

    it("says why when its owner may not go in, the key is in use too often, or the MUD isn't there", async () => {
        const { key } = keys.make(Carl, 'coolbbs', 'awake mud');
        shut = 'The Old MUD is open only to members of coolbbs.';
        const c = new Client(port);
        await c.saw(/Your MUD key: /);
        c.sock.write(`${key}\n`);
        await c.saw(/open only to members of coolbbs/);
        await c.gone();
        shut = null;

        const open = [new Client(port), new Client(port)];
        for (const o of open) {
            await o.saw(/Your MUD key: /);
            o.sock.write(`${key}\n`);
            await o.saw(/Welcome/);
        }
        const third = new Client(port);
        await third.saw(/Your MUD key: /);
        third.sock.write(`${key}\n`);
        await third.saw(/in use 2 times already/);
        open.forEach(o => o.sock.destroy());

        //  the board's MUD proxy isn't up: frps says 404
        const elsewhere = keys.make(Carl, 'coolbbs', 'other mud');
        const d = new Client(port);
        await d.saw(/Your MUD key: /);
        d.sock.write(`${elsewhere.key}\n`);
        await d.saw(/isn't taking MUD clients just now/);
        await d.gone();
    });

    it('closes what a key opened when it is replaced or removed, or its owner may no longer go in', async () => {
        const { key, made } = keys.make(Carl, 'coolbbs', 'awake mud');
        const c = new Client(port);
        await c.saw(/Your MUD key: /);
        c.sock.write(`${key}\n`);
        await c.saw(/Welcome/);
        keys.make(Carl, 'coolbbs', 'awake mud');
        await c.saw(/\[hub\.test: Your MUD key was replaced or removed\.\]/);
        await c.gone();
        assert.equal(gate.onKey(made.id), 0);

        //  as hubctl would, from another process: found by the check
        const fresh = keys.make(Carl, 'coolbbs', 'awake mud');
        const d = new Client(port);
        await d.saw(/Your MUD key: /);
        d.sock.write(`${fresh.key}\n`);
        await d.saw(/Welcome/);
        registry.db.prepare('DELETE FROM mud_key WHERE id = ?').run(fresh.made.id);
        gate.recheck();
        await d.saw(/Your MUD key was removed/);
        await d.gone();

        const again = keys.make(Carl, 'coolbbs', 'awake mud');
        const e = new Client(port);
        await e.saw(/Your MUD key: /);
        e.sock.write(`${again.key}\n`);
        await e.saw(/Welcome/);
        shut = 'The Old MUD is open only to members of coolbbs.';
        gate.recheck();
        await e.saw(/open only to members/);
        await e.gone();
    });
});

describe('the MUD key page, and what the gate asks the site', () => {
    it("makes a key for those the portal's room lets in, and tells others why not", async () => {
        const config = hubConfig();
        const registry = new Registry(':memory:', config.registration);
        //  Ben is coolbbs's sysop; Carl no member of it
        registry.add('coolbbs', Ben, Board, { web: 8080, ws: 8810 });
        registry.proxyOpened('coolbbs', 'web', null);
        const profiles = new Profiles(registry.db);
        for (const did of [Ben, Carl]) {
            profiles.signedIn({ did, handle: `${did.slice(8, 12)}.example` });
        }
        const world = new World(config);
        world.later = (_ms, fn) => fn();
        const chat = {
            rooms: [] as string[], bind() {}, present: () => [], connected: () => [], sweep() {}, recent: () => [],
            roomsOf: () => [], relocate() {}, activeAt: () => null, connections: () => 0,
            setRooms() {}, holds: () => true,
        };
        const sessions: Record<string, string> = { ben: Ben, carl: Carl };
        const signin = {
            async start() { return ''; }, async finish() { throw new Error('unused'); }, createSession() { return ''; },
            session: (token: string) =>
                sessions[token] ? { did: sessions[token]!, handle: null, expiresAt: Date.now() + 60_000 } : null,
            endSession() {},
        };
        const terminal = (enter: string[]) => ({
            title: 'The Shadowrun Terminal',
            door: { name: 'the terminal' },
            enter,
            portals: [{ name: 'awake mud', title: 'AwakeMUD' }],
        });
        const records: Record<string, unknown> = { terminal: terminal(['board:coolbbs']) };
        const at = { listRecords: async () => Object.entries(records).map(([rkey, value]) => ({ rkey, cid: 'c', value })) } as never;
        const boardPlaces = new BoardPlaces({ config, list: () => registry.list(), at, linked: () => true });
        const mudKeys = new MudKeys(registry.db);
        const site = createSite({ config, registry, signin: signin as never, chat: chat as never, world, boardPlaces, mudKeys, log: () => {} });
        await new Promise<void>(r => site.listen(0, '127.0.0.1', () => r()));
        const port = (site.address() as { port: number }).port;
        const get = async (who: string, path = '/mud?bbs=coolbbs&portal=awake%20mud') => {
            const res = await fetch(`http://127.0.0.1:${port}${path}`, { redirect: 'manual', headers: { Cookie: `hub_session=${who}` } });
            return { status: res.status, body: await res.text(), location: res.headers.get('location'), cache: res.headers.get('cache-control') };
        };
        const post = async (who: string, form: Record<string, string>) => {
            const res = await fetch(`http://127.0.0.1:${port}/mud`, {
                method: 'POST',
                redirect: 'manual',
                headers: { Cookie: `hub_session=${who}`, Origin: 'https://hub.test', 'Content-Type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams(form).toString(),
            });
            return { status: res.status, body: await res.text(), location: res.headers.get('location'), cache: res.headers.get('cache-control') };
        };
        const make = { bbs: 'coolbbs', portal: 'awake mud', act: 'make' };
        try {
            await boardPlaces.refresh();

            //  Carl, kept out by the room: told why, and given no key
            assert.equal(site.mudShut(Carl, 'coolbbs', 'awake mud'), 'The Shadowrun Terminal is open only to members of coolbbs.');
            const carl = await get('carl');
            assert.match(carl.body, /open only to members of coolbbs/);
            assert.doesNotMatch(carl.body, /Make a key/);
            assert.equal((await post('carl', make)).status, 403);
            assert.equal(mudKeys.list().length, 0);

            //  Ben, its sysop, may: the address, and a key shown once
            assert.equal(site.mudShut(Ben, 'coolbbs', 'awake mud'), null);
            const page = await get('ben');
            assert.match(page.body, /<code>hub\.test<\/code>/);
            assert.match(page.body, /<code>4443<\/code>/);
            assert.match(page.body, /isn't connected to the hub just now/, 'its MUD proxy not up');
            assert.match(page.body, /Make a key/);
            const made = await post('ben', make);
            assert.equal(made.status, 200);
            assert.equal(made.cache, 'no-store');
            const key = /<code class="key">(mud_[A-Za-z0-9_-]+)<\/code>/.exec(made.body)?.[1];
            assert.ok(key && mudKeys.find(key)?.did === Ben);
            const after = await get('ben');
            assert.doesNotMatch(after.body, new RegExp(key!), 'never shown again');
            assert.match(after.body, /You have one, made/);
            assert.match((await get('ben', '/me')).body, /Your MUD keys[\s\S]*awake mud on coolbbs/);

            //  the MUD's proxy up: the map links the page
            registry.proxyOpened('coolbbs', 'mud-awake-mud', null, 'awake mud');
            assert.doesNotMatch((await get('ben')).body, /isn't connected/);

            //  removed from /me
            const removed = await post('ben', { ...make, act: 'remove', back: 'me' });
            assert.equal(removed.location, '/me');
            assert.equal(mudKeys.list().length, 0);

            //  the room opened to all: Carl may too
            records.terminal = terminal([]);
            await boardPlaces.refresh();
            assert.equal(site.mudShut(Carl, 'coolbbs', 'awake mud'), null);

            //  and nobody, where the board may not take MUD clients, or
            //  the portal isn't on the map
            assert.match(site.mudShut(Carl, 'coolbbs', 'nowhere')!, /no portal called "nowhere"/);
            registry.setState('coolbbs', 'suspended');
            assert.match(site.mudShut(Carl, 'coolbbs', 'awake mud')!, /isn't open on this hub/);
            registry.setState('coolbbs', 'active');
            config.mudClients.boards = [];
            assert.match(site.mudShut(Carl, 'coolbbs', 'awake mud')!, /doesn't take MUD clients/);

            //  forms from elsewhere, and odd ones, aren't taken
            assert.equal((await get('ben', '/mud?bbs=Bad!&portal=x')).status, 404);
            assert.equal((await post('ben', { ...make, act: 'other' })).status, 400);

            //  removing your profile removes your keys
            config.mudClients.boards = ['coolbbs'];
            assert.equal((await post('carl', make)).status, 200);
            assert.equal(mudKeys.list({ did: Carl }).length, 1);
            const forgot = await fetch(`http://127.0.0.1:${port}/me/forget`, {
                method: 'POST',
                redirect: 'manual',
                headers: { Cookie: 'hub_session=carl', Origin: 'https://hub.test', 'Content-Type': 'application/x-www-form-urlencoded' },
                body: '',
            });
            assert.equal(forgot.status, 303);
            assert.equal(mudKeys.list({ did: Carl }).length, 0);
        } finally {
            site.closeAllConnections();
            await new Promise(r => site.close(r));
        }
    });
});
