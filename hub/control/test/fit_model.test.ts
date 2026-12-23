//  looks/tools/fit_model.ts: a body measured where its bones hold it, and
//  what's painted in a colour made to glow.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Document, NodeIO } from '@gltf-transform/core';
import jpeg from 'jpeg-js';
import { modelSize } from '../src/model_bounds.ts';

const Tool = new URL('../looks/tools/fit_model.ts', import.meta.url);

//  a body 2 m tall, its mesh in metres under a skeleton in centimetres,
//  its picture teal on the left and grey on the right
async function body(): Promise<Uint8Array> {
    const doc = new Document();
    const buffer = doc.createBuffer();
    const data = Buffer.alloc(16 * 16 * 4, 255);
    for (let i = 0; i < 256; i++) {
        data.set(i % 16 < 8 ? [24, 144, 128] : [90, 90, 90], i * 4);
    }
    const picture = doc.createTexture('paint').setMimeType('image/jpeg').setImage(new Uint8Array(jpeg.encode({ width: 16, height: 16, data }, 95).data));
    const accessor = (type: 'VEC3' | 'VEC4' | 'VEC2' | 'MAT4', array: Float32Array | Uint16Array) => doc.createAccessor().setType(type).setArray(array as Float32Array<ArrayBuffer>).setBuffer(buffer);
    const prim = doc
        .createPrimitive()
        .setAttribute('POSITION', accessor('VEC3', new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0, 2, 0.2])))
        .setAttribute('TEXCOORD_0', accessor('VEC2', new Float32Array([0, 0, 1, 0, 0, 1])))
        .setAttribute('JOINTS_0', accessor('VEC4', new Uint16Array(12)))
        .setAttribute('WEIGHTS_0', accessor('VEC4', new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0])))
        .setMaterial(doc.createMaterial('suit').setBaseColorTexture(picture));
    const hips = doc.createNode('Hips').setTranslation([0, 100, 0]);
    const skin = doc.createSkin().addJoint(hips).setInverseBindMatrices(accessor('MAT4', new Float32Array([100, 0, 0, 0, 0, 100, 0, 0, 0, 0, 100, 0, 0, -100, 0, 1])));
    const mesh = doc.createNode('mesh').setMesh(doc.createMesh('mesh').addPrimitive(prim)).setSkin(skin);
    doc.createScene().addChild(doc.createNode('Armature').setScale([0.01, 0.01, 0.01]).addChild(hips).addChild(mesh));
    return new NodeIO().writeBinary(doc);
}

test('a skinned body is fitted by where its bones hold it, and reads that tall after; a teal stripe glows', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fit-'));
    try {
        writeFileSync(join(dir, 'in.glb'), await body());
        const said = execFileSync(process.execPath, [Tool.pathname.replace(/^\/([A-Z]:)/i, '$1'), join(dir, 'in.glb'), join(dir, 'out.glb'), '--height', '1.8', '--glow', 'suit=#189080:1.5'], { encoding: 'utf8' });
        assert.match(said, /size 0\.900 by 1\.800 by/);
        const out = readFileSync(join(dir, 'out.glb'));
        assert.ok(Math.abs(modelSize(out)!.y - 1.8) < 1e-3, 'what reads only its nodes agrees');
        const glow = (await new NodeIO().readBinary(out)).getRoot().listMaterials()[0]!.getEmissiveTexture()!;
        const lit = jpeg.decode(Buffer.from(glow.getImage()!)).data;
        const at = (x: number) => [...lit.subarray((8 * 16 + x) * 4, (8 * 16 + x) * 4 + 3)];
        assert.ok(at(2)[1]! > 180, `the stripe: ${at(2)}`);
        assert.ok(Math.max(...at(13)) < 20, `the grey: ${at(13)}`);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a plain material, with no picture, glows all over in the colour given', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fit-'));
    try {
        const doc = await new NodeIO().readBinary(await body());
        doc.getRoot().listTextures()[0]!.dispose();
        writeFileSync(join(dir, 'in.glb'), await new NodeIO().writeBinary(doc));
        execFileSync(process.execPath, [Tool.pathname.replace(/^\/([A-Z]:)/i, '$1'), join(dir, 'in.glb'), join(dir, 'out.glb'), '--height', '1.8', '--glow', 'suit=#FFFFFF:0.35'], { encoding: 'utf8' });
        const m = (await new NodeIO().readBinary(readFileSync(join(dir, 'out.glb')))).getRoot().listMaterials()[0]!;
        assert.equal(m.getEmissiveTexture(), null);
        assert.ok(m.getEmissiveFactor().every(v => Math.abs(v - 0.35) < 1e-6), `${m.getEmissiveFactor()}`);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
