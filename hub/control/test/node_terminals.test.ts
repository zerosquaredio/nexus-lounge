import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { libraryFiles, NodeTerminals } from '../src/node_terminals.ts';
import type { KeptGallery } from '../src/library_import.ts';
import type { LibraryName, OfferedLook } from '../src/looks.ts';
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
        folderWords: (node: string, paths: string[]): Record<string, string> => ('hubnode' === node && paths.some(p => p.startsWith('models/')) ? { models: 'Statues and lamps' } : {}),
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
                      { node: 'hubnode', owner: Ana, path: 'models/still.glb', sha256: 'd'.repeat(64), size: 3 * 1048576, form: 'model' as const, credit: 'Still by Dee, CC-BY', description: 'A stone still' },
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
        assert.equal(t.text(Ben, 'built:t1'), "Street terminal opens 1 drive.\nThe hub's own node: models/still.glb (model, 3 MB; Still by Dee, CC-BY).", 'and whose it is');
        //  what it is and whose, and what's said of the folder it's in
        assert.deepEqual([bens.drives[0]!.files[0]!.credit, bens.drives[0]!.files[0]!.description, bens.drives[0]!.folders], ['Still by Dee, CC-BY', 'A stone still', { models: 'Statues and lamps' }]);
        assert.equal(anas.drives[0]!.folders, undefined, 'none said');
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
            nodeFiles: { files: () => [], sharedWith: () => [], folderWords: () => ({}) } as never,
            leaves: () => [],
            hubNode: null,
            placeOf: () => 'garden',
            thingsIn: () => [{ id: 'built:t1', type: 'built', zone: 'zone:garden', title: 'T', terminal: ['hub'] } as unknown as Entity],
            zone: zone => ({ id: zone, type: 'zone' }) as unknown as Entity,
        });
        assert.equal(none.text(Ben, 'built:t1'), "T opens 1 drive.\nThe hub's own node (away): The hub has no node of its own yet.");
    });

    it("lays out the hub's library as folders: its galleries' headings, deeper ones within, the rest by kind (2026-12-21)", () => {
        const sha = (c: string) => c.repeat(64);
        const v = (n: number, c: string, kind = 'model', status = 'reviewed') => ({ n, sha256: sha(c), size: 1000 * n, kind, mediaType: '', words: `words ${n}`, credit: { text: 'x' }, status, by: '', addedAt: '' });
        const library = [
            { name: 'statue', about: '', suits: ['decoration'], tags: [], default: 1, variants: [v(1, 'a'), v(2, 'b'), v(3, 'c', 'model', 'proposed')] },
            { name: 'chair', about: '', suits: ['seat'], tags: [], default: 1, variants: [v(1, 'd')] },
            { name: 'tiles', about: '', suits: ['floor', 'wall'], tags: [], default: 1, variants: [v(1, 'e', 'picture')] },
            { name: 'plaster', about: '', suits: ['wall'], tags: [], default: 1, variants: [v(1, 'f', 'picture')] },
        ] as unknown as LibraryName[];
        const offered = [{ sha256: sha('9'), size: 5, title: 'Knight' }] as unknown as OfferedLook[];
        const kept = [{
            name: 'library', title: 'The library', show: {}, importedAt: '', from: '',
            items: [
                { kind: 'heading', heading: 'Objects', level: 0 },
                { kind: 'heading', heading: 'Decor', level: 1 },
                { kind: 'heading', heading: 'Statues', level: 2 },
                { kind: 'model', title: 'Warrior', look: { library: 'statue', n: 2 } },
                { kind: 'model', title: 'By reference', look: { ref: 'library:statue#1' } },
                { kind: 'model', title: 'Not reviewed', look: { library: 'statue', n: 3 } },
                { kind: 'heading', heading: 'Furniture', level: 1 },
                { kind: 'model', title: 'A/B chair', look: { library: 'chair', n: 1 } },
                { kind: 'heading', heading: 'Empty', level: 0 },
                { kind: 'heading', heading: 'Looks', level: 0 },
                { kind: 'model', title: 'Knight', look: { offered: sha('9') } },
                { kind: 'model', title: 'Again', look: { library: 'chair', n: 1 } },
            ],
        }] as unknown as KeptGallery[];
        const files = libraryFiles(kept, library, offered, s => s === sha('f'));
        assert.deepEqual(files.map(f => [f.path, f.form]), [
            ['Objects/Decor/Statues/Warrior', 'model'],
            ['Objects/Decor/Statues/By reference', 'model'],
            ['Objects/Furniture/A-B chair', 'model'],
            ['Looks/Knight', 'model'],
            //  in no gallery: by kind; once each; nothing blocked or unreviewed
            ['Surfaces/Floors/tiles (words 1)', 'image'],
        ]);
        assert.equal(files[0]!.credit, 'x', 'whose each is');
        assert.equal(files[0]!.url, `/space/library/model/${sha('b')}`);
        assert.equal(files[4]!.url, `/assets/${sha('e')}`);
        assert.equal(files[1]!.url, `/space/library/model/${sha('a')}`, 'a reference by name and number');
        //  an old kept gallery, no levels: its headings side by side
        const old = [{ ...kept[0]!, items: [{ kind: 'heading', heading: 'A' }, { kind: 'heading', heading: 'B' }, { kind: 'model', title: 'C', look: { library: 'chair', n: 1 } }] }] as unknown as KeptGallery[];
        assert.equal(libraryFiles(old, library, [])[0]!.path, 'B/C');
    });

    it("shows the hub's library as a drive beside the hub's node, and only there", () => {
        const lib = () => [{ path: 'Objects/x', sha256: 'f'.repeat(64), size: 1, form: 'model', url: '/space/library/model/x' }];
        const base = {
            nodeFiles: { files: () => [], sharedWith: () => [], folderWords: () => ({}) } as never,
            leaves: () => [],
            hubNode: 'hubnode',
            placeOf: () => 'garden',
            zone: (zone: string) => ({ id: zone, type: 'zone' }) as unknown as Entity,
            library: lib,
        };
        const withHub = new NodeTerminals({ ...base, thingsIn: () => [{ id: 'built:t1', type: 'built', zone: 'zone:garden', title: 'T', terminal: ['hub'] } as unknown as Entity] });
        const v = withHub.view(Ana, 'built:t1');
        assert.ok('string' !== typeof v);
        assert.deepEqual(v.drives.map(d => [d.title, !!d.library, d.files.length]), [["The hub's own node", false, 0], ["The hub's library", true, 1]]);
        const boardOnly = new NodeTerminals({
            ...base,
            thingsIn: () => [
                { id: 'built:t1', type: 'built', zone: 'zone:garden', title: 'T', terminal: 'all' } as unknown as Entity,
                { id: 'object:x', type: 'object', zone: 'zone:garden', owner: 'leaf:coolbbs' } as unknown as Entity,
            ],
        });
        const b = boardOnly.view(Ana, 'built:t1');
        assert.ok('string' !== typeof b);
        assert.ok(!b.drives.some(d => d.library), "not on a terminal that doesn't open the hub's node");
    });
});
