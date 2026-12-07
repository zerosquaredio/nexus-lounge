import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeConfig } from '../src/config.ts';
import { answer, manifest, negotiate, offered, Protocols, servedMajors, versionOf } from '../src/protocols.ts';
import { Registry } from '../src/registry.ts';
import { SysopDid } from './helpers.ts';

test('a header offers versions of a protocol, highest first', () => {
    assert.deepEqual(offered('board=1.0, node=2.0, board=2.1', 'board'), [
        { major: 2, minor: 1 },
        { major: 1, minor: 0 },
    ]);
    assert.deepEqual(offered(['board=1.0', 'space=1.0'], 'space'), [{ major: 1, minor: 0 }]);
    assert.deepEqual(offered('board=one, board=1, board=1.0.0', 'board'), []);
    assert.deepEqual(offered(undefined, 'board'), []);
});

test('the version used: the highest major both speak, at the hub minor', () => {
    assert.deepEqual(negotiate('board', []), { major: 0, minor: 0 }, 'none named: the paths from before versions');
    assert.deepEqual(negotiate('board', [{ major: 1, minor: 4 }]), versionOf(Protocols.board.version));
    assert.deepEqual(negotiate('board', [{ major: 9, minor: 0 }, { major: 1, minor: 0 }]), versionOf(Protocols.board.version));
    assert.equal(negotiate('board', [{ major: 9, minor: 0 }]), null, 'only majors the hub does not speak');
    assert.deepEqual(servedMajors('board'), [1]);
    assert.equal(answer('board', { major: 1, minor: 0 }), 'board=1.0');
});

test('the manifest: every protocol, what builds on leaf, the records read', () => {
    const m = manifest(makeConfig({ domain: 'hub.example' })) as {
        hub: string;
        header: string;
        protocols: Record<string, { version: string; includes?: Record<string, string>; serves: string[] }>;
        records: string[];
        extensions: unknown[];
    };
    assert.equal(m.hub, 'hub.example');
    assert.equal(m.header, 'Cyberspace-Protocol');
    assert.deepEqual(Object.keys(m.protocols).sort(), ['board', 'leaf', 'mud', 'node', 'program', 'space', 'tunnel']);
    for (const name of ['board', 'node', 'mud']) {
        assert.deepEqual(m.protocols[name]!.includes, { leaf: '1.0' });
    }
    assert.deepEqual(m.protocols.board!.serves, ['1']);
    assert.ok(m.records.every(r => !r.endsWith('.space')), 'the live model is not a record');
    assert.deepEqual(m.extensions, []);
});

test('what each system last spoke, written when it changes', () => {
    let now = new Date('2026-12-07T00:00:00Z');
    const registry = new Registry(':memory:', { ...makeConfig({ domain: 'hub.example' }).registration, now: () => now });
    registry.add('coolbbs', SysopDid, null, {});
    registry.spoke('coolbbs', 'board', '0.0');
    registry.spoke('coolbbs', 'board', '0.0');
    assert.deepEqual(registry.protocolsSpoken(), [
        { name: 'coolbbs', protocol: 'board', version: '0.0', seenAt: '2026-12-07T00:00:00.000Z' },
    ]);
    now = new Date('2026-12-07T00:01:00Z');
    registry.spoke('coolbbs', 'board', '1.0');
    assert.equal(registry.protocolsSpoken()[0]!.version, '1.0');
    registry.spoke('nosuch', 'board', '1.0');
    assert.equal(registry.protocolsSpoken().length, 1, 'no such system: nothing kept');
    registry.remove('coolbbs');
    assert.deepEqual(registry.protocolsSpoken(), [], 'gone with its system');
});

test('the notice settings: whole days, and how far behind to warn of', () => {
    assert.deepEqual(makeConfig({ domain: 'hub.example' }).protocols, { noticeDays: 30, reminderDays: 30, warningDays: 30, behindMajors: 2 });
    assert.equal(makeConfig({ domain: 'hub.example', protocols: { noticeDays: 90 } }).protocols.noticeDays, 90);
    assert.throws(() => makeConfig({ domain: 'hub.example', protocols: { noticeDays: -1 } }), /protocols/);
    assert.throws(() => makeConfig({ domain: 'hub.example', protocols: { behindMajors: 0 } }), /protocols/);
});

test("a node answering a version the hub doesn't speak: the read fails, saying why", async () => {
    const { createServer } = await import('node:http');
    const { fetchThroughNode } = await import('../src/node_files.ts');
    let answers = 'node=1.0';
    const seen: unknown[] = [];
    const server = createServer((req, res) => {
        seen.push(req.headers['cyberspace-protocol']);
        res.writeHead(200, { 'Cyberspace-Protocol': answers });
        res.end('{}');
    });
    await new Promise<void>(r => server.listen(0, '127.0.0.1', () => r()));
    const port = (server.address() as { port: number }).port;
    const config = makeConfig({ domain: 'hub.example', tunnel: { vhostHttpPort: port } });
    const spoke = (h: string | string[] | undefined) =>
        null === negotiate('node', offered(h, 'node')) ? 'it speaks a node the hub does not' : null;
    try {
        const get = fetchThroughNode(config, spoke);
        assert.equal((await get('anasnode', '/_node/files.json', 1000)).toString(), '{}');
        assert.equal(seen[0], 'node=1.0', 'the hub says its own');
        answers = 'node=9.0';
        await assert.rejects(get('anasnode', '/_node/files.json', 1000), /does not/);
    } finally {
        server.close();
    }
});

test("a program says the program protocol's major it's for: none is 1, one the hub doesn't speak is refused", async () => {
    const { checkProgram } = await import('../src/wasm_meter.ts');
    const { buildModule, HostTypes, I32, I64, i32, op } = await import('./wasm.ts');
    const made = (globals: number[][], abi: { kind: number; index: number } | null) =>
        buildModule({
            types: HostTypes,
            funcs: [{ type: 0, body: [op.end] }],
            memory: { min: 1, max: 16 },
            globals,
            exports: [
                { name: 'step', kind: 0, index: 0 },
                { name: 'memory', kind: 2, index: 0 },
                ...(abi ? [{ name: 'cyberspace_abi', ...abi }] : []),
            ],
        });
    assert.equal(checkProgram(made([], null)).abi, 1, 'none: 1');
    //  after another global, so its index counts
    const other = [I64, 1, 0x42, 7, op.end];
    assert.equal(checkProgram(made([other, [I32, 0, ...i32(1), op.end]], { kind: 3, index: 1 })).abi, 1);
    assert.throws(() => checkProgram(made([[I32, 0, ...i32(2), op.end]], { kind: 3, index: 0 })), /program 2, which this hub doesn't speak/);
    assert.throws(() => checkProgram(made([], { kind: 0, index: 0 })), /not a global/);
});

test('a node asked by the new names, its old paths named', async () => {
    const { NodeFiles } = await import('../src/node_files.ts');
    assert.equal(NodeFiles.xrpcOf('/_node/files.json?max=image:1'), '/xrpc/nexus.cyberspace.node.listFiles?max=image:1');
    assert.equal(NodeFiles.xrpcOf('/_node/sites.json'), '/xrpc/nexus.cyberspace.node.listSites');
    assert.equal(NodeFiles.xrpcOf('/_node/accounts.json'), '/xrpc/nexus.cyberspace.node.listAccounts');
    assert.equal(NodeFiles.xrpcOf(`/_node/files/${'a'.repeat(64)}`), `/xrpc/nexus.cyberspace.leaf.getFile?sha256=${'a'.repeat(64)}`);
    assert.equal(NodeFiles.xrpcOf('/_node/other'), null);
});

test("the tunnel: its config says its protocol, and a login with one the hub doesn't speak is refused", async () => {
    const { decide } = await import('../src/frp_plugin.ts');
    const { agentConfig } = await import('../src/generate.ts');
    const config = makeConfig({ domain: 'hub.example' });
    const registry = new Registry(':memory:', config.registration);
    const { token } = registry.add('coolbbs', SysopDid, null, {});
    const text = agentConfig(config, { name: 'coolbbs', token });
    assert.ok(text.includes('metadatas.protocol = "tunnel=1.0"'));
    assert.ok(text.includes('"/xrpc/nexus.cyberspace.leaf.getFile"'), 'its files by their new name');
    const login = (protocol?: string) =>
        decide('Login', { user: 'coolbbs', metas: { token, ...(protocol ? { protocol } : {}) } }, { registry });
    assert.equal(login().reject, false, 'none: an older config, still taken');
    assert.equal(login('tunnel=1.0').reject, false);
    const nine = login('tunnel=9.0') as { reject: boolean; reject_reason: string };
    assert.equal(nine.reject, true);
    assert.match(nine.reject_reason, /speaks tunnel 1\.x/);
    assert.deepEqual(
        registry.protocolsSpoken().map(r => [r.protocol, r.version]),
        [['tunnel', '9.0']],
        'the last it said, kept'
    );
});

test("a board's file by its new name, at /assets/ where the board doesn't answer to that yet", async () => {
    const { createServer } = await import('node:http');
    const { fetchThroughTunnel } = await import('../src/board_art.ts');
    let knowsNew = false;
    const asked: string[] = [];
    const server = createServer((req, res) => {
        asked.push(req.url ?? '');
        const isNew = (req.url ?? '').startsWith('/xrpc/nexus.cyberspace.leaf.getFile?sha256=');
        res.writeHead(isNew && !knowsNew ? 404 : 200);
        res.end(isNew ? 'new' : 'old');
    });
    await new Promise<void>(r => server.listen(0, '127.0.0.1', () => r()));
    const config = makeConfig({ domain: 'hub.example', tunnel: { vhostHttpPort: (server.address() as { port: number }).port } });
    const bbs = { name: 'coolbbs' } as Parameters<ReturnType<typeof fetchThroughTunnel>>[0];
    try {
        const get = fetchThroughTunnel(config);
        assert.equal((await get(bbs, 'a'.repeat(64))).toString(), 'old');
        knowsNew = true;
        assert.equal((await get(bbs, 'a'.repeat(64))).toString(), 'new');
        assert.deepEqual(asked.map(u => u.split('?')[0]), [
            '/xrpc/nexus.cyberspace.leaf.getFile',
            `/assets/${'a'.repeat(64)}`,
            '/xrpc/nexus.cyberspace.leaf.getFile',
        ]);
    } finally {
        server.close();
    }
});
