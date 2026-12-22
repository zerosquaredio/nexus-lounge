//  Avatars (build_avatars.md, H43 phase 1): the VRM parts the model checker
//  takes (vrm.ts), each held to the file and rebuilt from what holds, and
//  the maker's terms read; and sparse accessors, as avatars' shape keys
//  come

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { budgetForLevel, checkGlb } from '../src/gltf.ts';
import { box, buildGlb, editGlb, packGlb, readGlb, type Json } from './glb.ts';
import { SharedClips, viewerFile } from '../src/model_files.ts';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HubLooks } from '../src/looks.ts';
import { termsForbid } from '../src/vrm.ts';

const MB = 1024 * 1024;
const Full = budgetForLevel('3d', 32 * MB);
const Bones = ['hips', 'spine', 'head', 'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot', 'leftUpperArm', 'leftLowerArm', 'leftHand', 'rightUpperArm', 'rightLowerArm', 'rightHand'];

//  a box shown by the first of sixteen nodes, the rest a skeleton's places
function avatar(edit: (json: Json) => void): Buffer {
    const glb = buildGlb({ meshes: [{ primitives: [{ ...box(), material: 0 }] }], materials: [{ colour: [1, 1, 1, 1] }], nodes: [{ mesh: 0 }, ...Bones.map(name => ({ name }))] });
    return editGlb(glb, json => {
        json.scenes[0].nodes = json.nodes.map((_: unknown, i: number) => i);
        edit(json);
    });
}

const vrm1 = (over: Json = {}): Json => ({
    specVersion: '1.0',
    meta: { name: 'Ada', authors: ['Ana'], licenseUrl: 'https://vrm.dev/licenses/1.0/', avatarPermission: 'everyone', allowRedistribution: true, commercialUsage: 'personalNonProfit', extras: { anything: 1 } },
    humanoid: { humanBones: Object.fromEntries(Bones.map((b, i) => [b, { node: i + 1 }])) },
    extras: { secret: 'left out' },
    ...over,
});

const withVrm = (ext: Json, used = ['VRMC_vrm']) =>
    avatar(json => {
        json.extensionsUsed = used;
        json.extensions = ext;
    });

test('a VRM 1.0 avatar taken: its bones, its terms read, and what the checker knows nothing of left out', () => {
    const c = checkGlb(withVrm({ VRMC_vrm: vrm1() }), Full);
    assert.deepEqual(c.measured.vrm, {
        version: '1.0',
        name: 'Ada',
        authors: ['Ana'],
        licence: 'VRM Public License (its terms in the file)',
        licenceUrl: 'https://vrm.dev/licenses/1.0/',
        authorOnly: false,
        redistribution: true,
        commercial: false,
    });
    const kept = readGlb(c.cleaned).json.extensions.VRMC_vrm;
    assert.equal(Object.keys(kept.humanoid.humanBones).length, 15);
    assert.equal(kept.extras, undefined);
    assert.equal(kept.meta.extras, undefined);
    //  and checked again, the same
    assert.ok(checkGlb(c.cleaned, Full).cleaned.equals(c.cleaned));
});

test("an avatar's terms when it says little: only its author may wear it, not to be passed on", () => {
    const c = checkGlb(withVrm({ VRMC_vrm: vrm1({ meta: { name: 'Bo', authors: ['Bo'], licenseUrl: 'https://vrm.dev/licenses/1.0/' } }) }), Full);
    assert.equal(c.measured.vrm!.authorOnly, true);
    assert.equal(c.measured.vrm!.redistribution, false);
});

test("an avatar with its maker's own terms beside VRM's: the credit leads to those", () => {
    const meta = { name: 'Cy', authors: ['Cy'], licenseUrl: 'https://vrm.dev/licenses/1.0/', otherLicenseUrl: 'https://example.com/terms', avatarPermission: 'everyone', allowRedistribution: true };
    const c = checkGlb(withVrm({ VRMC_vrm: vrm1({ meta }) }), Full);
    assert.equal(c.measured.vrm!.licence, "VRM Public License and its maker's own terms");
    assert.equal(c.measured.vrm!.licenceUrl, 'https://example.com/terms');
});

test('a VRM that does not hold is refused, saying why', () => {
    const refused = (ext: Json, reason: RegExp) => assert.throws(() => checkGlb(withVrm(ext), Full), reason);
    refused({ VRMC_vrm: vrm1({ humanoid: { humanBones: { hips: { node: 99 } } } }) }, /without its spine/);
    const far = vrm1();
    (far.humanoid as Json).humanBones = { ...((far.humanoid as Json).humanBones as Json), head: { node: 99 } };
    refused({ VRMC_vrm: far }, /humanBones\.head\.node naming one of its nodes it hasn't/);
    refused({ VRMC_vrm: vrm1({ meta: { name: 'A\u0007da', authors: ['Ana'], licenseUrl: 'x' } }) }, /meta\.name that isn't text it may be/);
    refused({ VRMC_vrm: vrm1({ meta: { name: 'Ada', authors: ['Ana'], licenseUrl: 'x', avatarPermission: 'anyone' } }) }, /avatarPermission that isn't one of/);
    //  an expression naming a morph target the box hasn't
    refused({ VRMC_vrm: vrm1({ expressions: { preset: { happy: { morphTargetBinds: [{ node: 0, index: 0, weight: 1 }] } } } }) }, /morph target its mesh hasn't/);
    //  a key that would reach an object's prototype: refused as the JSON is
    //  read, before the avatar's parts are
    refused({ VRMC_vrm: vrm1({ expressions: { custom: JSON.parse('{"__proto__": {"isBinary": true}}') } }) }, /a name in the JSON that the hub does not take \(__proto__\)/);
});

test("VRM 0.x: its bones and its terms, read as 1.0's", () => {
    const vrm0 = (meta: Json) => ({
        VRM: {
            specVersion: '0.0',
            meta: { title: 'Cleo', author: 'Cleo', ...meta },
            humanoid: { humanBones: Bones.map((bone, i) => ({ bone, node: i + 1 })) },
            secondaryAnimation: { boneGroups: [{ bones: [2, 3], colliderGroups: [0], center: -1 }], colliderGroups: [{ node: 3, colliders: [{ offset: { x: 0, y: 0, z: 0 }, radius: 0.1 }] }] },
        },
    });
    const open = checkGlb(withVrm(vrm0({ allowedUserName: 'Everyone', licenseName: 'CC_BY', commercialUssageName: 'Allow' }), ['VRM']), Full).measured.vrm!;
    assert.deepEqual([open.version, open.authorOnly, open.redistribution, open.commercial, open.licence], ['0.x', false, true, true, 'CC-BY']);
    const closed = checkGlb(withVrm(vrm0({ allowedUserName: 'OnlyAuthor', licenseName: 'Redistribution_Prohibited' }), ['VRM']), Full).measured.vrm!;
    assert.deepEqual([closed.authorOnly, closed.redistribution], [true, false]);
    assert.throws(() => checkGlb(withVrm({ VRM: { ...vrm0({}).VRM, secondaryAnimation: { boneGroups: [{ colliderGroups: [3] }] } } }, ['VRM']), Full), /collider or a node it hasn't/);
});

test('MToon kept on a material, its textures held to the file', () => {
    const toon = (tex: number) =>
        avatar(json => {
            json.extensionsUsed = ['VRMC_materials_mtoon'];
            json.materials[0].extensions = { VRMC_materials_mtoon: { specVersion: '1.0', shadeColorFactor: [0.5, 0.5, 0.5], matcapTexture: { index: tex }, outlineWidthMode: 'none', unknown: true } };
        });
    assert.throws(() => checkGlb(toon(5), Full), /matcapTexture\.index naming one of its textures it hasn't/);
    const c = checkGlb(
        avatar(json => {
            json.extensionsUsed = ['VRMC_materials_mtoon'];
            json.materials[0].extensions = { VRMC_materials_mtoon: { specVersion: '1.0', shadeColorFactor: [0.5, 0.5, 0.5], outlineWidthMode: 'none', unknown: true } };
        }),
        Full
    );
    assert.deepEqual(readGlb(c.cleaned).json.materials[0].extensions.VRMC_materials_mtoon, { specVersion: '1.0', shadeColorFactor: [0.5, 0.5, 0.5], outlineWidthMode: 'none' });
});

test('a sparse accessor (shape keys as avatars come) taken where it holds, refused where it does not', () => {
    //  a morph target of the box's 24 vertices, two of them moved: given
    //  sparse, with no buffer view of its own
    const morph = (indices: number[]) => {
        const { json, bin } = readGlb(buildGlb({ meshes: [{ primitives: [box()] }], nodes: [{ mesh: 0 }] }));
        {
            const start = bin.length;
            const idx = Buffer.alloc(indices.length * 2);
            indices.forEach((v, i) => idx.writeUInt16LE(v, i * 2));
            const vals = Buffer.alloc(indices.length * 12);
            vals.writeFloatLE(0.5, 4);
            json.bufferViews.push({ buffer: 0, byteOffset: start, byteLength: idx.length + (4 - (idx.length % 4)) % 4 }, { buffer: 0, byteOffset: start + idx.length + ((4 - (idx.length % 4)) % 4), byteLength: vals.length });
            json.accessors.push({ componentType: 5126, count: 24, type: 'VEC3', sparse: { count: indices.length, indices: { bufferView: json.bufferViews.length - 2, componentType: 5123 }, values: { bufferView: json.bufferViews.length - 1 } } });
            json.meshes[0].primitives[0].targets = [{ POSITION: json.accessors.length - 1 }];
            json.buffers[0].byteLength = start + idx.length + ((4 - (idx.length % 4)) % 4) + vals.length;
            return packGlb(json, Buffer.concat([bin, idx, Buffer.alloc((4 - (idx.length % 4)) % 4), vals]));
        }
    };
    checkGlb(morph([2, 7]), Full);
    assert.throws(() => checkGlb(morph([7, 2]), Full), /indices not each above the last/);
    assert.throws(() => checkGlb(morph([2, 24]), Full), /indices not each above the last and within it/);
    //  unpacked, it is held to the budget's own ceiling for sparse data,
    //  not to the file's size (24 vertices of 12 bytes: 288)
    checkGlb(morph([2, 7]), { ...Full, sparseBytes: 288 });
    assert.throws(() => checkGlb(morph([2, 7]), { ...Full, sparseBytes: 287 }), /sparse data of 288 bytes as drawn, over the limit of 287/);
});

test("the hub's shared clips (H43 step e): each served, a VRM Animation of the bones every avatar has, naming no address", () => {
    assert.deepEqual(SharedClips, ['idle', 'walk', 'run', 'sit_down', 'sit', 'stand_up', 'jump_start', 'jump', 'jump_land', 'talk', 'sit_talk', 'wave', 'dance']);
    for (const name of SharedClips) {
        const file = viewerFile(`/web/clips/${name}.vrma`);
        assert.ok(file, name);
        assert.equal(file.type, 'model/gltf-binary');
        const { json } = readGlb(file.body);
        const bones = json.extensions.VRMC_vrm_animation.humanoid.humanBones;
        for (const bone of ['hips', 'spine', 'head', 'leftUpperArm', 'rightUpperArm', 'leftUpperLeg', 'rightUpperLeg', 'leftFoot', 'rightFoot']) {
            assert.ok(bones[bone], `${name}: ${bone}`);
        }
        assert.equal(json.animations.length, 1);
        assert.equal(json.animations[0].name, name);
        assert.ok(!JSON.stringify(json).includes('://'), name);
        assert.ok(!json.buffers.some((b: Json) => b.uri) && !(json.images ?? []).length, name);
    }
    assert.equal(viewerFile('/web/clips/swim.vrma'), null, 'none the hub has not');
});

test("an avatar's terms enforced (H43 step d): one only its author may wear, or not to be passed on, is never offered, a slot's or in the library; one that allows it is, its credit from its terms", () => {
    const dir = mkdtempSync(join(tmpdir(), 'hub-vrm-terms-'));
    try {
        const looks = new HubLooks(dir, () => ({ model: 4 * MB, picture: 64 * 1024, sound: 64 * 1024 }));
        const meta = (over: Json) => ({ name: 'Ada', authors: ['Ana'], licenseUrl: 'https://vrm.dev/licenses/1.0/', ...over });
        const authorOnly = withVrm({ VRMC_vrm: vrm1({ meta: meta({ avatarPermission: 'onlyAuthor', allowRedistribution: true }) }) });
        const kept = withVrm({ VRMC_vrm: vrm1({ meta: meta({ avatarPermission: 'everyone', allowRedistribution: false }) }) });
        assert.match(termsForbid(checkGlb(authorOnly, Full).measured.vrm)!, /only its author/);
        assert.match(termsForbid(checkGlb(kept, Full).measured.vrm)!, /passing it on/);
        for (const body of [authorOnly, kept]) {
            assert.throws(() => looks.offer(body, 'Ada', 'ada.vrm'), /won't pass this on/);
            assert.throws(() => looks.set('person', body, 'ada.vrm'), /won't pass this on/);
            assert.throws(
                () => looks.addVariant('statue', body, { words: 'a statue', suits: ['decoration'], credit: { text: 'Ana', licence: 'VRM' }, by: 'did:plc:someone', reviewed: false }),
                /won't pass this on/
            );
        }
        assert.equal(looks.offered().length, 0);
        assert.equal(looks.library().length, 0);
        //  one whose terms allow it: offered, credited from its terms
        const o = looks.offer(withVrm({ VRMC_vrm: vrm1() }), 'Ada', 'ada.vrm');
        assert.deepEqual(o.credit, { text: 'Ada by Ana', licence: 'VRM Public License (its terms in the file)', licenceUrl: 'https://vrm.dev/licenses/1.0/' });
        //  and a model that's no avatar, as before
        assert.equal(termsForbid(undefined), null);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
