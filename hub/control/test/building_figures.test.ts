//  Avatars standing as things (building_figures.ts), and how they hang
//  (web/figure_pose.js).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { BuildRights } from '../src/build_rights.ts';
import { Building } from '../src/building.ts';
import type { Wearing } from '../src/profiles.ts';
import { type FigureLooks, MaxFigures, Poses } from '../src/building_figures.ts';
import type { EditReply } from '../src/building_ops.ts';
import { makeConfig } from '../src/config.ts';
import { Drafts } from '../src/drafts.ts';
import { Registry } from '../src/registry.ts';
import { LocalesDir, Strings } from '../src/strings.ts';
import { World } from '../src/world.ts';
import { WorldStore } from '../src/world_store.ts';
// @ts-expect-error: plain JS
import { holdPose, Limp, PoseMoments, withinCone } from '../web/figure_pose.js';
// @ts-expect-error: plain JS
import { AnimationClip, Group, NumberKeyframeTrack, Object3D, Vector3 } from '../vendor/three/build/three.module.js';

const Ana = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const Ben = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';
const Sha = 'a'.repeat(64);

function made() {
    const config = makeConfig({ space: { enabled: true, places: [{ id: 'garden', title: 'The Garden', size: [20, 20], owners: [Ana, Ben] }] } });
    const registry = new Registry(':memory:', config.registration);
    let now = Date.UTC(2026, 11, 28);
    const store = new WorldStore(registry.db, () => now);
    const world = new World(store.configFor(config));
    const rights = new BuildRights({ store, config, inAny: (p, sets) => sets.some(s => 'person' === s.kind && s.did === p.did), isAdmin: () => false });
    //  what each wears, and the looks there are
    const wears = new Map<string, NonNullable<ReturnType<FigureLooks['worn']>>>([[Ana, { from: `offer:${Sha}`, title: 'Fox', height: 150, options: [0, 2] }]]);
    const looks = new Set([`offer:${Sha}`, 'hub']);
    //  their profiles, as Undo keeps them
    const none = { lookFrom: null, lookHeight: null, lookOptions: null, lookColours: null, deckFrom: null };
    const profiles = new Map<string, Wearing>([[Ana, { ...none, lookFrom: `offer:${Sha}`, lookHeight: 150, lookOptions: [0, 2] }], [Ben, none]]);
    const figures: FigureLooks = {
        worn: did => wears.get(did) ?? null,
        look: (_did, from) => (looks.has(from) ? { look: { url: `/assets/${Sha}`, sha256: Sha }, tall: 1.7, options: Options, parts: ['Body', 'Alt Tail'] } : null),
        title: from => ('hub' === from ? 'avatar' : 'Fox'),
        wearing: did => profiles.get(did) ?? null,
        wear: (did, w) => void profiles.set(did, w),
        decks: () => [{ name: 'deck hip worn 2', title: 'Tablet' }],
        deck: name => ('deck hip worn 2' === name ? { url: '/assets/deck', sha256: 'd', hip: true } : undefined),
    };
    const building = new Building({ config, store, rights, world, strings: Strings.fromDir(LocalesDir), now: () => now, drafts: new Drafts(registry.db, () => now), figures, nameOf: did => (Ana === did ? '@ana' : '@ben') });
    world.enter(Ana);
    world.enter(Ben);
    const edit = (did: string, op: Record<string, unknown>): Promise<EditReply> => building.edit(did, op);
    const stand = async () => (await edit(Ana, { op: 'make', kind: 'figure', at: { x: 1, z: 1 } })).ids![0]!;
    return { building, store, edit, stand, profiles, wears, looks, wait: (ms: number) => (now += ms) };
}

const option = (name: string, ...labels: string[]) => ({ name, choices: labels.map(label => ({ label, shapes: [], show: [], hide: [] })) });
const Options = [option('Build', 'Slim', 'Standard'), option('Tail', 'Feathered', 'Thin', 'Fan')];

describe('an avatar changed where it stands', () => {
    it('has its own height, options, colours and deck, and leaves what one wears alone', async () => {
        const { building, edit, stand, wears } = made();
        const id = await stand();
        const worn = structuredClone(wears.get(Ana));
        const fit = (f: unknown, who = Ana) => edit(who, { op: 'facts', thing: id, fit: f });
        const r = await fit({ height: 1.234, options: { tail: 'thin' }, colours: { body: 'red', 'alt tail': '#102030' }, deck: 'tablet' });
        assert.equal(r.code, 'build.figure.fitted');
        assert.match(r.said, /1\.23 m tall, Tail: Thin, body: red/);
        let e = building.entities()[0]!;
        assert.deepEqual([e.size!.y, (e.model as { heightCm: number }).heightCm, (e.model as { options: number[] }).options], [1.23, 123, [0, 1]]);
        assert.match(e.figure!.colours!.Body!, /^#/);
        assert.equal(e.figure!.colours!['Alt Tail'], '#102030');
        assert.deepEqual(e.figure!.deck, { url: '/assets/deck', sha256: 'd', hip: true, name: 'deck hip worn 2' });
        assert.deepEqual(wears.get(Ana), worn);
        //  back as made, each by itself
        await fit({ height: null, options: { Tail: 'Feathered' }, colours: { Body: null }, deck: 'none' });
        e = building.entities()[0]!;
        assert.deepEqual([e.size!.y, e.model, e.figure], [1.7, { url: `/assets/${Sha}`, sha256: Sha }, { of: `person:${Ana}`, pose: 'floppy', colours: { 'Alt Tail': '#102030' } }]);
        //  and undone
        await edit(Ana, { op: 'undo' });
        assert.equal(building.entities()[0]!.size!.y, 1.23);
    });

    it('refuses what its look has none of, anyone else, and what is no such change', async () => {
        const { building, edit, stand } = made();
        const id = await stand();
        const code = async (f: unknown, who = Ana) => (await edit(who, { op: 'facts', thing: id, fit: f })).code;
        const before = JSON.stringify(building.entities());
        assert.equal(await code({ height: 9 }), 'build.figure.height');
        assert.equal(await code({ options: { Wings: 'Large' } }), 'build.figure.option.unknown');
        assert.equal(await code({ options: { Tail: 'Square' } }), 'build.figure.choice.unknown');
        assert.equal(await code({ colours: { Hat: 'red' } }), 'build.figure.part.unknown');
        assert.equal(await code({ colours: { Body: 'plaid' } }), 'build.figure.colour.unknown');
        assert.equal(await code({ deck: 'brick' }), 'build.figure.deck.unknown');
        for (const bad of [{}, [], 'red', { height: '1.6' }, { options: [1] }, { colours: { Body: 3 } }, { deck: '' }]) {
            assert.equal((await edit(Ana, { op: 'facts', thing: id, fit: bad })).ok, false, JSON.stringify(bad));
        }
        assert.notEqual(await code({ height: 1.5 }, Ben), 'build.figure.fitted');
        assert.equal(JSON.stringify(building.entities()), before, 'none of it changed anything');
    });

    it('is told what there is to change, and takes it typed', async () => {
        const { building, edit, stand } = made();
        const id = await stand();
        const f = (await edit(Ana, { op: 'fitting', thing: id })).fitting!;
        assert.deepEqual([f.tall, f.parts, f.options[1], f.decks[0]!.title], [1.7, ['Body', 'Alt Tail'], { name: 'Tail', choices: ['Feathered', 'Thin', 'Fan'], now: 2 }, 'Tablet']);
        assert.equal((await edit(Ben, { op: 'fitting', thing: id })).fitting, undefined);
        assert.match(await building.say(Ana, '/fit fox'), /Tail \(Feathered, Thin, Fan\).*Body, Alt Tail/);
        assert.match(await building.say(Ana, '/fit fox tail thin'), /Tail: Thin/);
        assert.match(await building.say(Ana, '/fit fox colour alt tail teal'), /alt tail: teal/i);
        assert.match(await building.say(Ana, '/fit fox colour alt tail as made'), /as made/);
        assert.match(await building.say(Ana, '/fit fox height 2 m'), /2 m tall/);
        assert.match(await building.say(Ana, '/fit fox deck auto'), /the room's deck/);
        assert.equal(building.entities()[0]!.figure!.deck, 'room');
        assert.match(await building.say(Ana, '/fit fox hat big'), /no option/);
    });
});

describe('an avatar standing as a thing', () => {
    it("is a copy of what one wears, limp, and what one wears next leaves it alone", async () => {
        const { building, edit, stand, wears } = made();
        await stand();
        wears.set(Ana, { from: 'hub', title: 'avatar', height: 200, options: [] });
        const e = building.entities()[0]!;
        assert.equal(e.title, 'Fox');
        assert.deepEqual(e.figure, { of: `person:${Ana}`, pose: 'floppy' });
        assert.deepEqual(e.model, { url: `/assets/${Sha}`, sha256: Sha, heightCm: 150, options: [0, 2] });
        assert.equal(e.size!.y, 1.5);
        assert.equal((await edit(Ben, { op: 'make', kind: 'figure', at: { x: 0, z: 0 } })).code, 'build.figure.none');
    });

    it('are put on by whose they are, exactly as they look, builder or not', async () => {
        const { building, edit, stand, profiles, store } = made();
        const id = await stand();
        await edit(Ana, { op: 'facts', thing: id, fit: { height: 1.2, colours: { body: '#102030' }, deck: 'tablet' } });
        const was = profiles.get(Ana);
        assert.equal((await edit(Ben, { op: 'wear', thing: id })).code, 'build.figure.wear.theirs');
        assert.equal((await edit(Ana, { op: 'wear', thing: id })).code, 'build.figure.worn');
        assert.deepEqual(profiles.get(Ana), { lookFrom: `offer:${Sha}`, lookHeight: 120, lookOptions: [0, 2], lookColours: { Body: '#102030' }, deckFrom: 'deck hip worn 2' });
        assert.equal(store.instances('garden').length, 1, 'it stays');
        assert.match(await building.say(Ana, '/undo'), /Undone: changing what you wear/);
        assert.deepEqual(profiles.get(Ana), was);
        //  and what Undo would do is told after each, in build mode
        await edit(Ana, { op: 'mode', on: true });
        assert.match((await edit(Ana, { op: 'facts', thing: id, pose: 'sit' })).undoing!.undo!, /changing Fox/);
        assert.match((await edit(Ana, { op: 'undo' })).undoing!.redo!, /changing Fox/);
        assert.match((await edit(Ana, { op: 'wear', thing: id })).undoing!.undo!, /what you wear/);
        await edit(Ana, { op: 'mode', on: false });
        await building.say(Ana, '/undo');
        assert.match(await building.say(Ana, '/redo'), /changing what you wear/);
        assert.equal(profiles.get(Ana)!.lookHeight, 120);
        assert.match(await building.say(Ana, '/wear fox'), /You wear Fox now/);
        assert.match(await building.say(Ana, '/wear nobody'), /\/wear THING/);
        assert.match(await building.say(Ana, '/wear fox sideways'), /\/wear THING/);
        const box = (await edit(Ana, { op: 'make', kind: 'decoration', title: 'box', at: { x: 0, z: 0 } })).ids![0]!;
        assert.equal((await edit(Ana, { op: 'wear', thing: box })).code, 'build.figure.not');
    });

    it('are swapped for the one worn, which stands as it stood; Undo puts both back', async () => {
        const { building, edit, stand, profiles, wears } = made();
        const id = await stand();
        await edit(Ana, { op: 'facts', thing: id, pose: 'wave' });
        wears.set(Ana, { from: 'hub', title: 'avatar', height: 200, colours: { Body: '#ff0000' }, deck: 'auto' });
        profiles.set(Ana, { lookFrom: 'hub', lookHeight: 200, lookOptions: null, lookColours: { Body: '#ff0000' }, deckFrom: null });
        const was = profiles.get(Ana);
        const before = building.entities()[0]!;
        assert.equal((await edit(Ana, { op: 'wear', thing: id, swap: true })).code, 'build.figure.swapped');
        assert.deepEqual(profiles.get(Ana), { lookFrom: `offer:${Sha}`, lookHeight: 150, lookOptions: [0, 2], lookColours: null, deckFrom: 'none' });
        const e = building.entities()[0]!;
        assert.deepEqual([e.title, e.size!.y, e.at, e.figure], ['avatar', 2, before.at, { of: `person:${Ana}`, pose: 'wave', colours: { Body: '#ff0000' }, deck: 'room' }]);
        assert.equal((await edit(Ana, { op: 'undo' })).ok, true);
        assert.deepEqual(profiles.get(Ana), was);
        assert.deepEqual(building.entities()[0]!.figure, before.figure);
        assert.equal(building.entities()[0]!.title, 'Fox');
        //  one given a name of its own keeps it
        await edit(Ana, { op: 'set', thing: id, title: 'Reynard' });
        assert.match(await building.say(Ana, '/wear reynard swap'), /stands in its place/);
        assert.equal(building.entities()[0]!.title, 'Reynard');
        //  nothing to leave
        wears.delete(Ana);
        assert.equal((await edit(Ana, { op: 'wear', thing: id, swap: true })).code, 'build.figure.wear.plain');
    });

    it('is posed by its owner alone, by an edit or typed', async () => {
        const { building, edit, stand } = made();
        const thing = await stand();
        assert.equal((await edit(Ana, { op: 'facts', thing, pose: 'wave' })).code, 'build.figure.posed');
        assert.equal(building.entities()[0]!.figure!.pose, 'wave');
        assert.equal((await edit(Ben, { op: 'facts', thing, pose: 'dance' })).code, 'build.figure.theirs');
        assert.equal((await edit(Ana, { op: 'facts', thing, pose: 'fly' })).code, 'build.figure.pose.unknown');
        assert.match(await building.say(Ana, '/pose Fox floppy'), /hangs limp/);
        assert.equal(building.entities()[0]!.figure!.pose, 'floppy');
        await edit(Ana, { op: 'undo' });
        assert.equal(building.entities()[0]!.figure!.pose, 'wave');
        //  moving it is any builder's
        assert.equal((await edit(Ben, { op: 'move', thing, at: { x: 2, z: 2 } })).ok, true);
    });

    it('is copied by its owner, by others only where they say so, and never as a kit', async () => {
        const { building, edit, stand } = made();
        const thing = await stand();
        assert.equal((await edit(Ben, { op: 'clone', thing })).code, 'build.figure.copy');
        assert.equal((await edit(Ben, { op: 'group', act: 'copy', things: [thing] })).ok, false);
        assert.equal((await edit(Ben, { op: 'facts', thing, copies: 'any' })).code, 'build.figure.theirs');
        assert.equal((await edit(Ana, { op: 'clone', thing })).ok, true);
        assert.equal((await edit(Ana, { op: 'kit', name: 'fox', thing })).code, 'build.figure.kit');
        assert.equal((await edit(Ana, { op: 'facts', thing, copies: 'any' })).code, 'build.figure.copies.any');
        const copy = await edit(Ben, { op: 'clone', thing });
        assert.equal(copy.ok, true);
        assert.equal(building.entities().find(e => e.id === `built:${copy.ids![0]}`)!.figure!.of, `person:${Ana}`, 'still its owner’s');
    });

    it('takes no model, shape, colour or size but its look’s; other things take no pose', async () => {
        const { edit, stand } = made();
        const thing = await stand();
        for (const f of [{ size: { x: 1, y: 1, z: 1 } }, { ownSize: true }, { shape: 'ball' }, { look: 'crate' }, { colour: 'red' }, { globe: 'earth' }]) {
            assert.equal((await edit(Ana, { op: 'facts', thing, ...f })).code, 'build.figure.asLook', JSON.stringify(f));
        }
        const box = (await edit(Ana, { op: 'make', kind: 'decoration', at: { x: 3, z: 3 } })).ids![0]!;
        assert.equal((await edit(Ana, { op: 'facts', thing: box, pose: 'sit' })).code, 'build.figure.not');
    });

    it('stands with so many others in a place at most, several copied at once counted too', async () => {
        const { edit, stand } = made();
        const ids: string[] = [];
        for (let i = 0; i < MaxFigures - 1; i++) {
            ids.push(await stand());
        }
        assert.equal((await edit(Ana, { op: 'group', act: 'copy', things: ids.slice(0, 2) })).code, 'build.limit.figures');
        assert.equal((await edit(Ana, { op: 'clone', thing: ids[0] })).ok, true);
        assert.equal((await edit(Ana, { op: 'clone', thing: ids[0] })).code, 'build.limit.figures');
        assert.equal((await edit(Ana, { op: 'make', kind: 'figure', at: { x: 0, z: 0 } })).code, 'build.limit.figures');
        assert.equal((await edit(Ana, { op: 'make', kind: 'seat', at: { x: 0, z: 0 } })).ok, true);
    });

    it('is unseen while its look is gone, back if the look is, and taken away after a day', async () => {
        const { building, store, stand, looks, wait } = made();
        await stand();
        const count = () => store.instances().filter(i => 'figure' === i.data.kind).length;
        looks.clear();
        assert.equal(building.entities().length, 0);
        building.sweep();
        wait(23 * 3600_000);
        looks.add(`offer:${Sha}`);
        building.sweep();
        assert.equal(building.entities().length, 1);
        looks.clear();
        building.sweep();
        wait(23 * 3600_000);
        building.sweep();
        assert.equal(count(), 1);
        wait(2 * 3600_000);
        building.sweep();
        assert.equal(count(), 0);
    });

    it('goes at once when its owner is forgotten', async () => {
        const { building, store, stand } = made();
        await stand();
        building.figures.forget(Ben, 'hub');
        assert.equal(building.entities().length, 1);
        building.figures.forget(Ana, 'hub');
        assert.equal(store.instances().filter(i => 'figure' === i.data.kind).length, 0);
    });

    it('has the same poses in the hub, in the views and on the page', () => {
        assert.deepEqual(['floppy', ...Object.keys(PoseMoments)], [...Poses]);
        const page = readFileSync(new URL('../web/pages/map_build.js', import.meta.url), 'utf8');
        const list = /var PoseList = (\[.*\]);/.exec(page)![1]!;
        assert.deepEqual([...list.matchAll(/\['([a-z]+)'/g)].map(m => m[1]), [...Poses]);
    });
});

//  a body of normalized bones, as three-vrm has them, facing +z
function body() {
    const bones = new Map<string, InstanceType<typeof Object3D>>();
    const model = new Group();
    const bone = (name: string, parent: string | null, x: number, y: number, z = 0) => {
        const b = new Object3D();
        b.position.set(x, y, z);
        (parent ? bones.get(parent)! : model).add(b);
        bones.set(name, b);
    };
    bone('hips', null, 0, 1);
    bone('spine', 'hips', 0, 0.1);
    bone('chest', 'spine', 0, 0.15);
    bone('neck', 'chest', 0, 0.25);
    bone('head', 'neck', 0, 0.08);
    for (const [s, k] of [['left', 1], ['right', -1]] as const) {
        bone(`${s}UpperArm`, 'chest', 0.18 * k, 0.2);
        bone(`${s}LowerArm`, `${s}UpperArm`, 0.28 * k, 0);
        bone(`${s}Hand`, `${s}LowerArm`, 0.25 * k, 0);
        bone(`${s}MiddleProximal`, `${s}Hand`, 0.09 * k, 0);
        bone(`${s}UpperLeg`, 'hips', 0.1 * k, -0.05);
        bone(`${s}LowerLeg`, `${s}UpperLeg`, 0, -0.43);
        bone(`${s}Foot`, `${s}LowerLeg`, 0, -0.44);
        bone(`${s}Toes`, `${s}Foot`, 0, -0.06, 0.14);
    }
    const group = new Group();
    group.add(model);
    const at = (name: string) => bones.get(name)!.getWorldPosition(new Vector3());
    return { vrm: { humanoid: { getNormalizedBoneNode: (n: string) => bones.get(n) ?? null } }, model, group, at };
}

describe('a pose', () => {
    it('of walking is its widest stride, wherever that comes in the walk', () => {
        const model = new Group();
        const feet = ['footl', 'footr'].map(name => {
            const f = new Object3D();
            f.name = name;
            model.add(f);
            return f;
        });
        const times = [0, 1, 2, 3, 4];
        const walk = new AnimationClip('walk', 4, [
            new NumberKeyframeTrack('footl.position[z]', times, [0, 0.1, 0.2, 0.6, 0]),
            new NumberKeyframeTrack('footr.position[z]', times, [0, -0.1, -0.2, -0.6, 0]),
        ]);
        holdPose(model, [walk], 'walk');
        assert.ok(feet[0].position.z - feet[1].position.z > 1.19);
    });
});

describe('hanging limp', () => {
    it('keeps a way within its joint’s cone', () => {
        const out = withinCone(new Vector3(1, 0, 0), new Vector3(0, -1, 0), Math.PI / 4);
        assert.ok(Math.abs(out.angleTo(new Vector3(0, -1, 0)) - Math.PI / 4) < 1e-6);
        assert.ok(out.x > 0.7);
        const near = new Vector3(0.1, -1, 0).normalize();
        assert.ok(withinCone(near.clone(), new Vector3(0, -1, 0), 0.5).distanceTo(near) < 1e-9);
        assert.ok(Number.isFinite(withinCone(new Vector3(0, 1, 0), new Vector3(0, -1, 0), 0.5).x));
    });

    it('hangs with its arms down beside it, its head bowed ahead, its toes clear of the floor, and at rest', () => {
        const { vrm, model, at } = body();
        const limp = new Limp(vrm, model);
        for (const [s, k] of [['left', 1], ['right', -1]] as const) {
            assert.ok(at(`${s}Hand`).y < at(`${s}UpperArm`).y - 0.45, `${s} arm down`);
            assert.ok(at(`${s}Hand`).x * k > 0.17, `${s} hand clear of its thigh`);
            assert.ok(at(`${s}Foot`).y < at(`${s}UpperLeg`).y - 0.8, `${s} leg down`);
            assert.ok(at(`${s}Toes`).y >= 0.02);
        }
        assert.ok(at('head').z > at('neck').z + 0.01);
        for (let i = 0; i < 200; i++) {
            limp.tick(1 / 60);
        }
        assert.ok(limp.calm >= 40, 'at rest');
    });

    it('swings as it is carried, then comes to rest again; not for those who want it still', () => {
        const { vrm, model, group, at } = body();
        const limp = new Limp(vrm, model);
        const off = () => at('leftHand').x - group.position.x;
        const rest = off();
        let most = 0;
        for (let i = 0; i < 40; i++) {
            group.position.x += 0.04;
            limp.tick(1 / 60);
            most = Math.max(most, Math.abs(off() - rest));
        }
        assert.ok(most > 0.05, `it trails behind (${most})`);
        for (let i = 0; i < 900; i++) {
            limp.tick(1 / 60);
        }
        assert.ok(Math.abs(off() - rest) < 0.03, `back (${off() - rest})`);
        const b = body();
        const quiet = new Limp(b.vrm, b.model, true);
        const was = b.at('leftHand').x;
        b.group.position.x += 0.04;
        quiet.tick(1 / 60);
        assert.ok(Math.abs(b.at('leftHand').x - was - 0.04) < 0.002);
    });
});
