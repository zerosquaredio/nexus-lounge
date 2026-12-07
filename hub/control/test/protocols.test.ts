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
