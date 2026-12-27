import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error: a browser script, plain JavaScript without types
import { cssColour, HubColour, ifaceSpot, nodeHex, SeatColour, waysOf, White, wireHex, wireWords } from '../web/wire_plan.js';
// @ts-expect-error: a browser script, plain JavaScript without types
import { nodeColour } from '../web/space_wires.js';

test("the map's wires and the 3D view's", async t => {
    await t.test('give each node the same colour in both', () => {
        for (const id of ['hub', 'leaf:hubnode', 'board:test2', 'person:did:plc:abc', 'did:plc:6nl7vndf3py6txnghvdujcgp', 'node7']) {
            for (const whose of ['board', 'person', 'hub', undefined]) {
                assert.equal(nodeColour(id, whose).getHex(), nodeHex(id, whose), `${id} (${whose})`);
            }
        }
        assert.equal(nodeHex('hub'), HubColour);
    });

    await t.test("colour a seat's link gold, a terminal opening several white, and name each", () => {
        assert.equal(wireHex({ kind: 'seat', side: 'white' }), SeatColour);
        assert.equal(wireHex({ kind: 'terminal', nodes: ['hub', 'leaf:x'] }), White);
        assert.equal(wireHex({ kind: 'cast', colour: '#ff2f86' }), 0xff2f86);
        assert.equal(wireHex({ kind: 'cast' }), 0x35d6ff);
        assert.equal(wireHex({ kind: 'data', node: 'hub', of: 'hub' }), HubColour);
        assert.equal(cssColour(SeatColour), '#e8c547');
        assert.equal(wireWords({ kind: 'seat', side: 'black' }), 'seat: black');
        assert.equal(wireWords({ kind: 'cast', streaming: true }), 'cast, streaming');
        assert.equal(wireWords({ kind: 'terminal', nodes: ['hub', 'leaf:x'] }), 'terminal: hub, leaf:x');
        assert.equal(wireWords({ kind: 'data', node: 'leaf:x', busy: 2 }), 'data: leaf:x, busy 2');
    });

    await t.test("put the room's node interface on a wall clear of its ways through", () => {
        const zone = { layout: { size: { x: 10, z: 8 }, spots: { 'exit:north': { x: 0, z: -4 } } }, exits: [{ name: 'north' }], gates: [{ wall: 'east', at: 0 }] };
        const ways = waysOf(zone);
        assert.deepEqual(ways, [{ x: 0, z: -4 }, { x: 5, z: 0, turn: -Math.PI / 2 }]);
        const spot = ifaceSpot(zone, ways, 4, [{ x: -3, z: 1 }]);
        assert.deepEqual([spot.x, spot.z, spot.y], [-5, 0, 2]);
    });
});
