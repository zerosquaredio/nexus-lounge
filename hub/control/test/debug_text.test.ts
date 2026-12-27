import { test } from 'node:test';
import assert from 'node:assert/strict';
import { debugReply, wireWords } from '../src/debug_text.ts';
import { linksOf, type LiveState } from '../src/live.ts';

//  a den with a chess table, white's chair (me in it), Ben by the table,
//  and a board's chessboard on the table
const entities = [
    { id: 'zone:den', type: 'zone', name: 'den', title: 'The Den', description: '', owner: null, layout: { size: { x: 8, z: 6 } } },
    { id: 'person:me', type: 'person', label: '@me.example', did: null, kind: 'account', picture: null },
    { id: 'person:ben', type: 'person', label: '@ben.example', did: null, kind: 'account', picture: null, model: { url: '/x', sha256: 'a', credit: { text: 'Someone', licence: 'CC0' } } },
    { id: 'built:t', type: 'built', zone: 'zone:den', kind: 'decoration', title: 'chess table', at: { x: 0, z: 1 }, facing: 0, game: 'object:did:plc:b/chess', model: { url: '/t', sha256: 'b', credit: { text: 'Kirill Sannikov, Poly Haven', licence: 'CC0' } } },
    { id: 'built:c1', type: 'built', zone: 'zone:den', kind: 'seat', title: "white's chair", at: { x: 0, z: 0 }, facing: 180, seats: [{ at: { x: 0, y: 0.5, z: 0 } }], plays: { game: 'object:did:plc:b/chess', side: 'white' } },
    { id: 'object:did:plc:b/chess', type: 'object', owner: 'test2', title: 'Chessboard', zone: 'zone:den' },
];
const links = linksOf(entities as never);
const view = {
    entities,
    presence: [
        { id: 'p1', person: 'person:me', place: 'zone:den', since: null, source: 'world', at: { x: 0, y: 0.5, z: 0 }, facing: 180, seat: { thing: 'c1', index: 0 } },
        { id: 'p2', person: 'person:ben', place: 'zone:den', since: null, source: 'world', at: { x: 1, z: 1 }, facing: 270, near: 'built:t' },
    ],
    groups: [],
    links: links.map(l => ('link:object:did:plc:b/chess' === l.id ? { ...l, busy: 1 } : l)),
} as unknown as LiveState;

test("the text view's Debug and Wires", async t => {
    await t.test('leave other lines alone', () => {
        assert.equal(debugReply(view, 'person:me', '/make chair'), null);
    });

    await t.test('the place: its things, objects, people and wires, with ids, places and credits', () => {
        const lines = debugReply(view, 'person:me', '/debug')!;
        assert.equal(lines[0], 'Debug: The Den (zone:den), 8 × 6 m; you at 0, 0, 0.5 m up facing 180°.');
        assert.ok(lines.includes('  chess table (built:t) at 0, 1 facing 0°; holds Chessboard; model: Kirill Sannikov, Poly Haven (CC0).'), lines.join('\n'));
        assert.ok(lines.includes("  white's chair (built:c1) at 0, 0 facing 180°; 1 seat, sitting: @me.example; a player's seat (white) at Chessboard."));
        assert.ok(lines.includes('  Chessboard (object:did:plc:b/chess); node test2.'));
        assert.ok(lines.includes('  @ben.example (person:ben) at 1, 1 facing 270°, by chess table; model: Someone (CC0).'));
        assert.ok(lines.includes("  @me.example (person:me) at 0, 0, 0.5 m up facing 180°, sitting on white's chair."));
        assert.ok(lines.includes("  white's chair → chess table: a player's seat, white."));
        assert.ok(lines.includes("  Chessboard → the room's node interface: data from test2, a little busy."));
    });

    await t.test('one thing, by the start of its name, with its own wires; a person by their label', () => {
        assert.deepEqual(debugReply(view, 'person:me', '/debug white'), [
            "white's chair (built:c1) at 0, 0 facing 180°; 1 seat, sitting: @me.example; a player's seat (white) at Chessboard.",
            'Wires:',
            "  white's chair → chess table: a player's seat, white.",
        ]);
        assert.match(debugReply(view, 'person:me', '/debug @ben')![0] ?? '', /^@ben\.example \(person:ben\)/);
        assert.deepEqual(debugReply(view, 'person:me', '/debug lamp'), ['Nothing here called lamp.']);
    });

    await t.test("the wires alone, the place's or one thing's", () => {
        assert.deepEqual(debugReply(view, 'person:me', '/wires chess table'), ['Wires (1):', "  white's chair → chess table: a player's seat, white."]);
        assert.equal(debugReply(view, 'person:me', 'wires')![0], 'Wires (2):');
        assert.deepEqual(debugReply(view, 'person:ben', '/wires @me'), ['No wires to @me.example.']);
    });

    await t.test('say so out of the world', () => {
        assert.deepEqual(debugReply(view, 'person:nobody', '/debug'), ["You aren't standing anywhere in the world."]);
    });

    await t.test('word a wire, busy or streaming, and its program', () => {
        assert.equal(wireWords({ id: 'l', from: 'a', to: 'b', kind: 'data', node: 'hub', streaming: true }), 'data from hub, streaming');
        assert.equal(wireWords({ id: 'l', from: 'a', to: 'b', kind: 'data', node: 'n', busy: 3, compute: 2, rate: 60 }), 'data from n, very busy; a program working 2 of 4, 60 steps a minute');
        assert.equal(wireWords({ id: 'l', from: 'a', to: 'b', kind: 'cast', streaming: true }), "what's played, cast to it, streaming");
        assert.equal(wireWords({ id: 'l', from: 'a', to: 'b', kind: 'terminal', nodes: ['hub', 'n'] }), 'a node terminal opening hub, n');
    });
});
