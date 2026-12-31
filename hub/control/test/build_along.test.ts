//  What's under a thing going along while it's dragged (build_tree.md, step 2):
//  the 3D view's and the flat map's own reckoning, before the hub's answer.
//  Drags by a real pointer and by a hand are tried in a browser.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import vm from 'node:vm';
// @ts-expect-error: a browser script
import { Builder } from '../web/space_build.js';
import { type Stand, standsAt, standsFrom } from '../web/stands.js';

const desk = { id: 'desk', type: 'built', zone: 'zone:a', at: { x: 1, y: 0, z: 2 }, facing: 30 };
const lamp = { id: 'lamp', type: 'built', zone: 'zone:a', under: 'desk', at: { x: 1.5, y: 0.8, z: 2.4 }, facing: 75, tilt: { forward: 10, side: -5 } };
const bulb = { id: 'bulb', type: 'built', zone: 'zone:a', under: 'lamp', kind: 'light', at: { x: 1.5, y: 1.2, z: 2.4 }, facing: 0 };
const chair = { id: 'chair', type: 'built', zone: 'zone:a', at: { x: -1, y: 0, z: 0 }, facing: 0 };

function mapPage(more: object = {}) {
    const entities = new Map<string, any>([desk, lamp, bulb, chair].map(t => [t.id, t]));
    entities.set('zone:a', { id: 'zone:a', type: 'zone' });
    const p: any = vm.createContext({ state: { entities }, dragging: null, turning: null, isPicked: () => false, picked: () => [], ...more });
    for (const f of ['map_tree.js', 'map_under.js']) {
        vm.runInContext(readFileSync(new URL(`../web/pages/${f}`, import.meta.url), 'utf8'), p);
    }
    return p;
}
const plain = (v: unknown) => JSON.parse(JSON.stringify(v));

//  a view with these drawn where the hub has them
function view() {
    const p = mapPage();
    const at = (t: any) => ({ x: t.at.x, y: t.at.y, z: t.at.z, clone: () => at(t) });
    const v: any = {
        drag: null,
        settle: null,
        map: { state: () => p.state, withUnder: (ids: string[]) => plain(p.withUnder(ids)) },
        movers: new Map([desk, lamp, bulb, chair].map(t => [t.id, { item: t, group: { position: at(t) } }])),
    };
    const b = Object.create(Builder.prototype);
    b.v = v;
    return { b, v };
}
const near = (got: any, want: Stand) => {
    for (const k of ['x', 'y', 'z'] as const) {
        assert.ok(Math.abs(got[k] - want.at[k]) < 1e-9, `${k}: ${got[k]} for ${want.at[k]}`);
    }
    assert.ok(Math.abs((((got.facing - want.facing) % 360) + 540) % 360 - 180) < 1e-6, `facing ${got.facing} for ${want.facing}`);
    assert.ok(Math.abs(got.tilt.forward - (want.tilt?.forward ?? 0)) < 1e-6 && Math.abs(got.tilt.side - (want.tilt?.side ?? 0)) < 1e-6);
};
const kept = (t: Stand) => standsFrom(desk as Stand, t);

describe('what is under a thing, while it is dragged', () => {
    it('goes along in the view, however deep, moved, turned and leaned, as the hub will have it', () => {
        const { b, v } = view();
        v.drag = { kind: 'thing', id: 'desk', from: desk.at, moved: true, preview: { x: 3, y: 0.5, z: -1, facing: 120 }, tilt: { forward: 20, side: 15 } };
        const top = { at: { x: 3, y: 0.5, z: -1 }, facing: 120, tilt: { forward: 20, side: 15 } };
        near(b.heldAt('lamp', lamp.at), standsAt(top, kept(lamp)));
        near(b.heldAt('bulb', bulb.at), standsAt(top, kept(bulb)));
        assert.equal(b.heldAt('desk', desk.at), v.drag.preview);
        assert.equal(b.heldAt('chair', chair.at), null);
        //  only leaned (shape mode): where it stood
        v.drag = { kind: 'leanF', id: 'desk', moved: true, tilt: { forward: 90, side: 0 } };
        near(b.heldAt('lamp', lamp.at), standsAt({ ...desk, tilt: { forward: 90, side: 0 } }, kept(lamp)));
        assert.equal(b.heldAt('desk', desk.at), null);
    });

    it('stays as it is before the drag moves, when one of them is dragged, in play, and for drags of something else', () => {
        const { b, v } = view();
        const preview = { x: 3, y: 0, z: 3 };
        for (const d of [
            { kind: 'thing', id: 'desk', from: desk.at, moved: false, preview },
            { kind: 'thing', id: 'chair', from: chair.at, moved: true, preview },
            { kind: 'thing', id: 'desk', from: desk.at, moved: true, play: true, preview },
            { kind: 'shape', id: 'desk', moved: true },
            { kind: 'door', name: 'north', moved: true },
        ]) {
            v.drag = d;
            assert.equal(b.heldAt('lamp', lamp.at), null, d.kind);
        }
    });

    it('is drawn where it was left until the hub says the same, its way round and its lean too', () => {
        const { b, v } = view();
        const d = { kind: 'turn', id: 'desk', from: desk.at, moved: true, facing: 120, preview: { ...desk.at, facing: 120 } };
        v.drag = d;
        const left = b.heldAt('lamp', lamp.at);
        v.drag = null;
        b.settle(d);
        assert.deepEqual(b.heldAt('lamp', lamp.at), left);
        //  there, but not turned yet; then all of it, to the whole degree
        const item = { ...lamp, at: { x: left.x, y: left.y, z: left.z } };
        v.movers.get('lamp').item = item;
        assert.deepEqual(b.heldAt('lamp', item.at), left);
        v.movers.get('lamp').item = { ...item, facing: 165, tilt: { forward: 10, side: 0 } };
        assert.deepEqual(b.heldAt('lamp', item.at), left);
        v.movers.get('lamp').item = { ...item, facing: 165 };
        assert.equal(b.heldAt('lamp', item.at), null);
        assert.ok(v.settle, 'the others not there yet');
        //  refused: all as the hub has them
        b.answered({ ok: false });
        assert.equal(b.heldAt('desk', desk.at), null);
    });

    it('counts in the middle several are turned about', () => {
        const { b } = view();
        const { at, middle } = b.middleOf(['desk', 'chair']);
        assert.deepEqual([...at.keys()].sort(), ['bulb', 'chair', 'desk', 'lamp']);
        assert.ok(Math.abs(middle.x - (1 + 1.5 + 1.5 - 1) / 4) < 1e-9);
    });

    it('goes along on the flat map, dragged and turned', () => {
        const p = mapPage({ dragging: { kind: 'thing', id: 'desk', moved: true } });
        assert.deepEqual(plain(p.draggedNow()), ['desk', 'lamp', 'bulb']);
        p.dragging.moved = false;
        assert.deepEqual(plain(p.draggedNow()), []);
        p.dragging = { kind: 'door', moved: true };
        assert.deepEqual(plain(p.draggedNow()), []);
        assert.equal(p.turningNow(), null);
        p.turning = { id: 'desk', from: 30, facing: 120 };
        const going = p.turningNow();
        const top = { ...desk, facing: 120 };
        const got = p.turnedAlong(lamp, going);
        near({ ...got.at, facing: got.facing, tilt: got.tilt }, standsAt(top as Stand, kept(lamp)));
        assert.equal(p.turnedAlong(bulb, going).facing, 0, 'a light shines all round');
        assert.equal(p.turnedAlong(desk, going), desk);
        assert.equal(p.turnedAlong(chair, going), chair);
    });
});
