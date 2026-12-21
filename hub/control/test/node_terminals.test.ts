import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NodeTerminals } from '../src/node_terminals.ts';
import type { Entity } from '../src/live.ts';

//  Node terminals' default view (resource_node.md §1.2, step 1)
const Ana = 'did:plc:ana';
const Ben = 'did:plc:ben';
const Cy = 'did:plc:cy';

function made(terminal: unknown = 'all') {
    const where = new Map<string, string>([[Ana, 'garden'], [Ben, 'garden'], [Cy, 'hall']]);
    const things: Entity[] = [
        { id: 'built:t1', type: 'built', zone: 'zone:garden', title: 'Street terminal', terminal } as unknown as Entity,
        { id: 'built:lamp', type: 'built', zone: 'zone:garden', title: 'Lamp' } as unknown as Entity,
        //  a board's object here: its board merged into the room
        { id: 'object:x', type: 'object', zone: 'zone:garden', owner: 'leaf:coolbbs', title: 'Chess' } as unknown as Entity,
    ];
    const files = {
        files: (node: string) =>
            'hubnode' === node
                ? [
                      { node, path: 'art/cat.png', sha256: 'a'.repeat(64), size: 2048, type: 'image/png', form: 'image' as const, cached: true, problem: null },
                      { node, path: '@sites/feed.png', sha256: 'b'.repeat(64), size: 10, type: 'image/png', form: 'image' as const, cached: true, problem: null },
                      { node, path: 'odd.bin', sha256: 'c'.repeat(64), size: 10, type: 'application/octet-stream', form: null, cached: false, problem: "a kind of file the hub can't open yet" },
                  ]
                : [],
        sharedWith: (did: string, owner?: string) =>
            Ben === did && Ana === owner
                ? [
                      { node: 'hubnode', owner: Ana, path: 'models/still.glb', sha256: 'd'.repeat(64), size: 3 * 1048576, form: 'model' as const },
                      { node: 'othernode', owner: Ana, path: 'x.txt', sha256: 'e'.repeat(64), size: 5, form: 'text' as const },
                  ]
                : [],
    };
    const leaves = [
        { name: 'hubnode', kind: 'node' as const, sysopDid: Ana, connected: true, lastConnectedAt: '2026-12-21T10:00:00.000Z' },
        { name: 'coolbbs', kind: 'bbs' as const, sysopDid: Cy, connected: false },
    ];
    return new NodeTerminals({
        nodeFiles: files as never,
        leaves: () => leaves as never,
        hubNode: 'hubnode',
        placeOf: did => where.get(did) ?? null,
        thingsIn: zone => things.filter(t => (t as { zone?: string }).zone === zone),
        zone: zone => ({ id: zone, type: 'zone' }) as unknown as Entity,
    });
}

describe('node terminals', () => {
    it("opens each node merged into its room as a drive, listing what that node shares with the one using it", () => {
        const t = made();
        const bens = t.view(Ben, 'built:t1');
        assert.ok('string' !== typeof bens);
        assert.equal(bens.title, 'Street terminal');
        //  'all': the nodes merged here, a board's among them
        assert.deepEqual(bens.drives.map(d => d.node), ['leaf:coolbbs']);
        assert.match(bens.drives[0]!.note!, /A board/);
    });

    it("lists a node's files by its rules: its owner sees all the hub can open, another what's shared with them", () => {
        const t = made(['hub']);
        const anas = t.view(Ana, 'built:t1');
        assert.ok('string' !== typeof anas);
        assert.deepEqual(anas.drives.map(d => [d.title, d.own, d.online]), [["The hub's own node", true, true]]);
        assert.equal(anas.drives[0]!.since, '2026-12-21T10:00:00.000Z', 'connected since');
        assert.deepEqual(anas.drives[0]!.ids, ['hub', 'leaf:hubnode'], 'the names its wires give it');
        assert.deepEqual(anas.drives[0]!.files.map(f => [f.path, f.url]), [['art/cat.png', `/node/files/${'a'.repeat(64)}`]], 'no site pictures, nothing it can\'t open');
        const bens = t.view(Ben, 'built:t1');
        assert.ok('string' !== typeof bens);
        assert.equal(bens.drives[0]!.own, false);
        assert.deepEqual(bens.drives[0]!.files.map(f => [f.path, f.url]), [['models/still.glb', `/node/model/${'d'.repeat(64)}`]], "that node's alone, a model in the viewer");
        assert.equal(t.text(Ben, 'built:t1'), "Street terminal opens 1 drive.\nThe hub's own node: models/still.glb (model, 3 MB).");
    });

    it('is used from its room alone, and only a node terminal', () => {
        const t = made(['hub']);
        assert.match(t.view(Cy, 'built:t1') as string, /no node terminal by that name here/);
        assert.match(t.view('did:plc:nobody', 'built:t1') as string, /Go to its room/);
        assert.match(t.view(Ana, 'built:lamp') as string, /isn't a node terminal/);
        assert.match(t.text(Ana, 'built:lamp'), /isn't a node terminal/);
    });

    it('says when a drive has nothing for someone, or the hub has no node', () => {
        const t = made(['hub']);
        assert.match(t.text(Cy, 'built:t1'), /no node terminal/);
        const none = new NodeTerminals({
            nodeFiles: { files: () => [], sharedWith: () => [] } as never,
            leaves: () => [],
            hubNode: null,
            placeOf: () => 'garden',
            thingsIn: () => [{ id: 'built:t1', type: 'built', zone: 'zone:garden', title: 'T', terminal: ['hub'] } as unknown as Entity],
            zone: zone => ({ id: zone, type: 'zone' }) as unknown as Entity,
        });
        assert.equal(none.text(Ben, 'built:t1'), "T opens 1 drive.\nThe hub's own node (away): The hub has no node of its own yet.");
    });
});
