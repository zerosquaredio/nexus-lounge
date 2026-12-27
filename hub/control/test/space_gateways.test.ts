//  See-through gates in the 3D view (web/space_gateways.js): what is beyond
//  one is built only once somebody comes near it and looks its way.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
// @ts-expect-error: three.js as the viewer has it, plain JavaScript
import { Group, PerspectiveCamera, Vector2 } from '../vendor/three/build/three.module.js';
// @ts-expect-error: a viewer script, plain JavaScript
import { Gateways } from '../web/space_gateways.js';

const layout = { size: { x: 20, z: 20 } };
const zone = { id: 'city', layout, gates: [{ name: 'arch', wall: 'south', at: 0, width: 2, height: 2.2, see: true, to: 'street', toGate: 'arch' }] };
const street = { id: 'street', layout, gates: [{ name: 'arch', wall: 'north', at: 0 }] };

const made = (detail = 'high', beyond: object[] = [street]) => {
    const built: string[] = [];
    const v: any = {
        detail,
        colours: { bg: '#000', accent: '#0ff', dim: '#444' },
        portals: [],
        portalPanes: new Map(),
        pockets: new Map(),
        people: { dropMovers: () => {}, syncMovers: () => built.push('people') },
        map: { state: () => ({ entities: new Map(beyond.map((b: any) => [b.id, b])) }) },
        roomMaker: { buildRoom: (far: any) => (built.push(far.id), new Group()) },
        dispose: () => built.push('dropped'),
        camera: new PerspectiveCamera(60, 1, 0.1, 100),
        draws: () => ({ gates: 1, smooth: 0 }),
        renderer: { getDrawingBufferSize: () => new Vector2(4, 4) },
    };
    const gateways = new Gateways(v);
    const group = new Group();
    group.position.set(0, 0, 10);
    gateways.gatePane(group, zone.gates[0], false);
    group.updateWorldMatrix(true, true);
    //  what's built is all that's asked here, not the drawing of it
    const look = (z: number, towards: number) => {
        v.camera.position.set(0, 1.6, z);
        v.camera.lookAt(0, 1.6, towards);
        v.renderer.getRenderTarget = () => {
            throw new Error('drawn');
        };
        try {
            gateways.drawPortals();
        } catch (e) {
            assert.equal((e as Error).message, 'drawn');
        }
    };
    gateways.syncPortals(zone);
    return { v, gateways, built, look };
};

describe('a gate one sees through', () => {
    it('builds what is beyond once one is near and looks its way, and once only', () => {
        const { v, built, look } = made();
        look(-9, 10);
        look(5, -10);
        assert.deepEqual(built, []);
        assert.equal(v.portals[0].waits.id, 'city');
        look(5, 10);
        look(6, 10);
        assert.deepEqual(built, ['street', 'people']);
        assert.equal(v.portals[0].far.id, 'street');
    });

    it('stays looked through as the place changes, until one leaves it', () => {
        const { gateways, built, look } = made();
        look(5, 10);
        built.length = 0;
        gateways.syncPortals({ ...zone, gates: [{ ...zone.gates[0], at: 1 }] });
        assert.deepEqual(built, ['dropped', 'street']);
        built.length = 0;
        gateways.syncPortals({ ...zone, id: 'other' });
        assert.deepEqual(built, ['dropped']);
    });

    it('builds nothing at Low, nor of a place shut to one', () => {
        const low = made('low');
        low.look(5, 10);
        assert.deepEqual(low.built, []);
        const shut = made('high', []);
        shut.look(5, 10);
        assert.deepEqual(shut.built, []);
        assert.equal(shut.v.portals[0].waits, undefined);
    });
});
