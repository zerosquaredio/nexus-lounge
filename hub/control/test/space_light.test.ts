//  Rooms of real materials in the 3D view (web/space_light.js): soft light
//  kept in a picture of its own, and the pieces of three.js's shaders that
//  are changed for it, which another release of three.js might word otherwise.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
// @ts-expect-error: three.js as the viewer has it, plain JavaScript
import { AdditiveBlending, Group, Mesh, MeshStandardMaterial, ShaderLib, SRGBColorSpace, Texture, Vector3 } from '../vendor/three/build/three.module.js';
// @ts-expect-error: a viewer script, plain JavaScript
import { RoomLight, softLit } from '../web/space_light.js';

const surface = (extras: object) => {
    const m = new MeshStandardMaterial();
    m.aoMap = new Texture();
    m.userData = extras;
    return m;
};
const of = (...materials: InstanceType<typeof MeshStandardMaterial>[]) => {
    const g = new Group();
    materials.forEach(m => g.add(new Mesh(undefined, m)));
    return g;
};
//  what's said to the console while |run|, and the shader |m| is given
const shaderOf = (m: any) => {
    const said: string[] = [];
    const was = console.warn;
    console.warn = (s: string) => said.push(s);
    const shader = { uniforms: {} as Record<string, { value: unknown }>, fragmentShader: ShaderLib.physical.fragmentShader };
    try {
        m.onBeforeCompile(shader);
    } finally {
        console.warn = was;
    }
    return { said, shader };
};
//  a view with nothing but what the room's light asks of it
const view = (mirror: number) => ({
    shadows: () => true,
    draws: () => ({ mirror, zones: 256, roomShadows: 1 }),
    scene: new Group() as any,
    hemi: { intensity: 1 },
    sun: { visible: true },
    lampLights: [],
    movers: [],
});
const marked = () => {
    const zone = new Group();
    zone.position.set(1, 1.5, 0);
    zone.userData = { hubZone: 'lounge', hubZoneFrom: [-5, 0, -4], hubZoneTo: [5, 3, 4] };
    const lamp = new Group();
    lamp.position.set(0, 2, 0);
    lamp.userData = { hubLamp: [1, 0.5, 0.1, 6] };
    return [zone, lamp];
};

describe("a room's soft light", () => {
    it('is taken from the occlusion picture only where the material says so', () => {
        const lit = surface({ hubSoftLight: 9 });
        const plain = surface({});
        const wild = surface({ hubSoftLight: 'much' });
        softLit(of(lit, plain, wild));
        assert.ok(lit.lightMap && !lit.aoMap);
        assert.equal(lit.lightMap.colorSpace, SRGBColorSpace);
        assert.equal(lit.lightMapIntensity, 9);
        for (const m of [plain, wild]) {
            assert.ok(m.aoMap && !m.lightMap);
        }
    });

    it("finds each piece of three.js's shaders it changes", () => {
        const floor = surface({ hubSoftLight: 9, hubZone: 'lounge', hubMirror: true });
        const model = of(floor);
        softLit(model);
        marked().forEach(o => model.add(o));
        const v = view(0.5);
        v.scene.add(model);
        new RoomLight(v as any).room(model, v.scene);
        const { said, shader } = shaderOf(floor);
        assert.deepEqual(said, []);
        assert.match(shader.fragmentShader, /hubBoxed\( reflectVec \)/);
        assert.match(shader.fragmentShader, /textureLod\( hubMirror/);
    });
});

describe('a room that marks its lamps and zones', () => {
    it('is lit by them, the sun put out, and by the sun again once left', () => {
        const model = of(surface({ hubSoftLight: 9, hubZone: 'lounge' }));
        softLit(model);
        marked().forEach(o => model.add(o));
        const v: any = view(0);
        v.scene.add(model);
        const light = new RoomLight(v);
        light.room(model, v.scene);
        assert.equal(light.on, true);
        assert.equal(v.sun.visible, false);
        assert.equal(v.lampLights.length, 1);
        assert.equal(v.lampLights[0].intensity, 6);
        assert.ok(v.lampLights[0].castShadow);
        assert.deepEqual(v.lampLights[0].position, new Vector3(0, 2, 0));
        light.drop();
        assert.equal(light.on, false);
        assert.equal(v.sun.visible, true);
    });

    it("shows only what a window's glass reflects, all of it", () => {
        const glass = surface({ hubPane: true, hubZone: 'lounge' });
        glass.transparent = true;
        glass.opacity = 0.06;
        const model = of(glass);
        marked().forEach(o => model.add(o));
        const v: any = view(0);
        new RoomLight(v).room(model, v.scene);
        assert.equal(glass.blending, AdditiveBlending);
        assert.equal(glass.opacity, 1);
        assert.equal(glass.color.getHex(), 0);
    });

    it("keeps what the shader was first given when another thing comes in", () => {
        const floor = surface({ hubSoftLight: 9, hubZone: 'lounge', hubMirror: true });
        const model = of(floor);
        softLit(model);
        marked().forEach(o => model.add(o));
        const v: any = view(0.5);
        v.scene.add(model);
        const light = new RoomLight(v);
        light.room(model, v.scene);
        const { shader } = shaderOf(floor);
        light.took(model);
        assert.equal(shaderOf(floor).shader.uniforms.hubMirror, shader.uniforms.hubMirror);
    });

    it('is left as any other where it has no zones, or they make no sense', () => {
        const model = of(surface({}));
        const odd = new Group();
        odd.userData = { hubZone: 'x', hubZoneFrom: [0, 'a', 1], hubZoneTo: [1, 2] };
        model.add(odd);
        const v: any = view(0.5);
        const light = new RoomLight(v);
        light.room(model, v.scene);
        assert.equal(light.on, false);
        assert.equal(v.sun.visible, true);
    });
});
