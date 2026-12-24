//  Avatars (build_avatars.md, H43 phase 1): the VRM extensions a model may
//  carry, checked and kept by the model checker (gltf.ts). VRM 1.0
//  (`VRMC_vrm`, `VRMC_materials_mtoon`, `VRMC_springBone`) and 0.x (`VRM`).
//
//  Every byte comes from outside, and the viewer's VRM loader (pixiv's
//  three-vrm) acts on what's left, so this is the checker's own rule
//  again: each part kept is read against a schema of what it may be (the
//  VRM consortium's, vrm-c/vrm-specification, cut to what's used), every
//  index it gives held in range of the file's own lists, every number
//  finite and bounded, every text short and free of control characters;
//  the part is rebuilt from what passed, and anything else (an unknown
//  field, the `extensions` and `extras` inside) left out. One that doesn't
//  hold is refused with the reason, as the rest of a model is.
//
//  What it gives back besides: the maker's terms (`meta`), as the hub
//  reads them to keep a look's credit and to decide whether it may be
//  offered to others (H43 decision 3).

import { HubError } from './errors.ts';
import type { Json } from './input.ts';

//  the lists of the file an index may name
export interface VrmCounts {
    nodes: number;
    meshes: number;
    materials: number;
    textures: number;
    images: number;
    //  each mesh's morph targets (the most of its primitives')
    targets: number[];
    //  each node's mesh, if any
    nodeMesh: (number | undefined)[];
}

type Schema =
    | { t: 'num'; min?: number; max?: number }
    | { t: 'int'; min?: number; max?: number }
    | { t: 'bool' }
    | { t: 'text'; max: number }
    | { t: 'enum'; of: readonly string[] }
    | { t: 'vec'; n: number }
    | { t: 'index'; of: 'nodes' | 'meshes' | 'materials' | 'textures' | 'images' }
    | { t: 'obj'; props: Record<string, Schema>; req?: readonly string[] }
    | { t: 'list'; of: Schema; max: number }
    | { t: 'map'; of: Schema; max: number }
    //  a map whose keys are its own (0.x's material properties)
    | { t: 'named'; of: Schema; max: number };

const refuse = (reason: string): never => {
    throw new HubError('asset', reason);
};

//  as large as any sane avatar's figures go
const Big = 1e6;
const num = (min = -Big, max = Big): Schema => ({ t: 'num', min, max });
const int = (min = 0, max = Big): Schema => ({ t: 'int', min, max });
const text = (max = 200): Schema => ({ t: 'text', max });
const bool: Schema = { t: 'bool' };
const vec = (n: number): Schema => ({ t: 'vec', n });
const index = (of: 'nodes' | 'meshes' | 'materials' | 'textures' | 'images'): Schema => ({ t: 'index', of });
const obj = (props: Record<string, Schema>, req: readonly string[] = []): Schema => ({ t: 'obj', props, req });
const list = (of: Schema, max = 256): Schema => ({ t: 'list', of, max });
const oneOf = (...of: string[]): Schema => ({ t: 'enum', of });

//  a texture as glTF names one
const textureInfo = obj({ index: index('textures'), texCoord: int(0, 8) }, ['index']);

//  ---- VRM 1.0 ----

const HumanBones1 = [
    'hips', 'spine', 'chest', 'upperChest', 'neck', 'head', 'leftEye', 'rightEye', 'jaw',
    'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'leftToes', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot', 'rightToes',
    'leftShoulder', 'leftUpperArm', 'leftLowerArm', 'leftHand', 'rightShoulder', 'rightUpperArm', 'rightLowerArm', 'rightHand',
    ...['Thumb', 'Index', 'Middle', 'Ring', 'Little'].flatMap(f =>
        ['left', 'right'].flatMap(side => ('Thumb' === f ? ['Metacarpal', 'Proximal', 'Distal'] : ['Proximal', 'Intermediate', 'Distal']).map(p => `${side}${f}${p}`))
    ),
];
const RequiredBones1 = ['hips', 'spine', 'head', 'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot', 'leftUpperArm', 'leftLowerArm', 'leftHand', 'rightUpperArm', 'rightLowerArm', 'rightHand'];

const Expression1 = obj({
    morphTargetBinds: list(obj({ node: index('nodes'), index: int(0, 1000), weight: num(0, 1) }, ['node', 'index', 'weight'])),
    materialColorBinds: list(obj({ material: index('materials'), type: oneOf('color', 'emissionColor', 'shadeColor', 'matcapColor', 'rimColor', 'outlineColor'), targetValue: vec(4) }, ['material', 'type', 'targetValue'])),
    textureTransformBinds: list(obj({ material: index('materials'), scale: vec(2), offset: vec(2) }, ['material'])),
    isBinary: bool,
    overrideBlink: oneOf('none', 'block', 'blend'),
    overrideLookAt: oneOf('none', 'block', 'blend'),
    overrideMouth: oneOf('none', 'block', 'blend'),
});
const Presets1 = ['happy', 'angry', 'sad', 'relaxed', 'surprised', 'aa', 'ih', 'ou', 'ee', 'oh', 'blink', 'blinkLeft', 'blinkRight', 'lookUp', 'lookDown', 'lookLeft', 'lookRight', 'neutral'];
const RangeMap = obj({ inputMaxValue: num(0, 180), outputScale: num() });

const Meta1 = obj(
    {
        name: text(),
        version: text(60),
        authors: list(text(), 32),
        copyrightInformation: text(2000),
        contactInformation: text(600),
        references: list(text(600), 16),
        thirdPartyLicenses: text(4000),
        thumbnailImage: index('images'),
        licenseUrl: text(600),
        avatarPermission: oneOf('onlyAuthor', 'onlySeparatelyLicensedPerson', 'everyone'),
        allowExcessivelyViolentUsage: bool,
        allowExcessivelySexualUsage: bool,
        commercialUsage: oneOf('personalNonProfit', 'personalProfit', 'corporation'),
        allowPoliticalOrReligiousUsage: bool,
        allowAntisocialOrHateUsage: bool,
        creditNotation: oneOf('required', 'unnecessary'),
        allowRedistribution: bool,
        modification: oneOf('prohibited', 'allowModification', 'allowModificationRedistribution'),
        otherLicenseUrl: text(600),
    },
    ['name', 'authors', 'licenseUrl']
);

const Vrm1 = obj(
    {
        specVersion: text(20),
        meta: Meta1,
        humanoid: obj({ humanBones: obj(Object.fromEntries(HumanBones1.map(b => [b, obj({ node: index('nodes') }, ['node'])])), RequiredBones1) }, ['humanBones']),
        firstPerson: obj({ meshAnnotations: list(obj({ node: index('nodes'), type: oneOf('auto', 'both', 'thirdPersonOnly', 'firstPersonOnly') }, ['node', 'type'])) }),
        lookAt: obj({
            offsetFromHeadBone: vec(3),
            type: oneOf('bone', 'expression'),
            rangeMapHorizontalInner: RangeMap,
            rangeMapHorizontalOuter: RangeMap,
            rangeMapVerticalDown: RangeMap,
            rangeMapVerticalUp: RangeMap,
        }),
        expressions: obj({
            preset: obj(Object.fromEntries(Presets1.map(p => [p, Expression1]))),
            custom: { t: 'map', of: Expression1, max: 64 },
        }),
    },
    ['specVersion', 'meta', 'humanoid']
);

const MToon = obj(
    {
        specVersion: text(20),
        transparentWithZWrite: bool,
        renderQueueOffsetNumber: int(-9, 9),
        shadeColorFactor: vec(3),
        shadeMultiplyTexture: textureInfo,
        shadingShiftFactor: num(),
        shadingShiftTexture: obj({ index: index('textures'), texCoord: int(0, 8), scale: num() }, ['index']),
        shadingToonyFactor: num(0, 1),
        giEqualizationFactor: num(0, 1),
        matcapFactor: vec(3),
        matcapTexture: textureInfo,
        parametricRimColorFactor: vec(3),
        rimMultiplyTexture: textureInfo,
        rimLightingMixFactor: num(0, 1),
        parametricRimFresnelPowerFactor: num(0),
        parametricRimLiftFactor: num(),
        outlineWidthMode: oneOf('none', 'worldCoordinates', 'screenCoordinates'),
        outlineWidthFactor: num(0),
        outlineWidthMultiplyTexture: textureInfo,
        outlineColorFactor: vec(3),
        outlineLightingMixFactor: num(0, 1),
        uvAnimationMaskTexture: textureInfo,
        uvAnimationScrollXSpeedFactor: num(),
        uvAnimationScrollYSpeedFactor: num(),
        uvAnimationRotationSpeedFactor: num(),
    },
    ['specVersion']
);

const SpringBone = obj(
    {
        specVersion: text(20),
        colliders: list(
            obj(
                {
                    node: index('nodes'),
                    shape: obj({ sphere: obj({ offset: vec(3), radius: num(0) }), capsule: obj({ offset: vec(3), radius: num(0), tail: vec(3) }) }),
                },
                ['node', 'shape']
            ),
            512
        ),
        colliderGroups: list(obj({ name: text(), colliders: list(int(0, 511), 512) }, ['colliders']), 256),
        springs: list(
            obj(
                {
                    name: text(),
                    joints: list(obj({ node: index('nodes'), hitRadius: num(0), stiffness: num(0), gravityPower: num(0), gravityDir: vec(3), dragForce: num(0, 1) }, ['node']), 256),
                    colliderGroups: list(int(0, 255), 256),
                    center: index('nodes'),
                },
                ['joints']
            ),
            512
        ),
    },
    ['specVersion']
);

//  ---- VRM 0.x ----

//  0.x's bones: as 1.0's, but a thumb's are proximal, intermediate, distal
const HumanBones0 = [
    ...HumanBones1.filter(b => !/Thumb/.test(b)),
    ...['left', 'right'].flatMap(side => ['Proximal', 'Intermediate', 'Distal'].map(p => `${side}Thumb${p}`)),
];
const Xyz = obj({ x: num(), y: num(), z: num() });
const DegreeMap = obj({ curve: list(num(), 64), xRange: num(), yRange: num() });
const Vrm0 = obj({
    exporterVersion: text(100),
    specVersion: text(20),
    meta: obj({
        title: text(),
        version: text(60),
        author: text(),
        contactInformation: text(600),
        reference: text(600),
        texture: index('textures'),
        allowedUserName: oneOf('OnlyAuthor', 'ExplicitlyLicensedPerson', 'Everyone'),
        violentUssageName: oneOf('Disallow', 'Allow'),
        sexualUssageName: oneOf('Disallow', 'Allow'),
        commercialUssageName: oneOf('Disallow', 'Allow'),
        otherPermissionUrl: text(600),
        licenseName: oneOf('Redistribution_Prohibited', 'CC0', 'CC_BY', 'CC_BY_NC', 'CC_BY_SA', 'CC_BY_NC_SA', 'CC_BY_ND', 'CC_BY_NC_ND', 'Other'),
        otherLicenseUrl: text(600),
    }),
    humanoid: obj({
        humanBones: list(obj({ bone: oneOf(...HumanBones0), node: index('nodes'), useDefaultValues: bool, min: Xyz, max: Xyz, center: Xyz, axisLength: num() }, ['bone', 'node']), 64),
        armStretch: num(),
        legStretch: num(),
        upperArmTwist: num(),
        lowerArmTwist: num(),
        upperLegTwist: num(),
        lowerLegTwist: num(),
        feetSpacing: num(),
        hasTranslationDoF: bool,
    }),
    firstPerson: obj({
        firstPersonBone: index('nodes'),
        firstPersonBoneOffset: Xyz,
        meshAnnotations: list(obj({ mesh: index('meshes'), firstPersonFlag: oneOf('Auto', 'Both', 'ThirdPersonOnly', 'FirstPersonOnly') }, ['mesh'])),
        lookAtTypeName: oneOf('Bone', 'BlendShape'),
        lookAtHorizontalInner: DegreeMap,
        lookAtHorizontalOuter: DegreeMap,
        lookAtVerticalDown: DegreeMap,
        lookAtVerticalUp: DegreeMap,
    }),
    blendShapeMaster: obj({
        blendShapeGroups: list(
            obj({
                name: text(),
                presetName: oneOf('unknown', 'neutral', 'a', 'i', 'u', 'e', 'o', 'blink', 'joy', 'angry', 'sorrow', 'fun', 'lookup', 'lookdown', 'lookleft', 'lookright', 'blink_l', 'blink_r'),
                binds: list(obj({ mesh: index('meshes'), index: int(0, 1000), weight: num(0, 100) }, ['mesh', 'index'])),
                materialValues: list(obj({ materialName: text(), propertyName: text(100), targetValue: list(num(), 4) })),
                isBinary: bool,
            }),
            128
        ),
    }),
    secondaryAnimation: obj({
        boneGroups: list(
            obj({ comment: text(), stiffiness: num(), gravityPower: num(), gravityDir: Xyz, dragForce: num(), center: { t: 'int', min: -1, max: Big }, hitRadius: num(), bones: list(index('nodes'), 256), colliderGroups: list(int(0, 255), 256) }),
            512
        ),
        colliderGroups: list(obj({ node: index('nodes'), colliders: list(obj({ offset: Xyz, radius: num(0) }), 64) }, ['node']), 256),
    }),
    materialProperties: list(
        obj({
            name: text(),
            shader: text(100),
            renderQueue: int(-1, 10000),
            floatProperties: { t: 'named', of: num(), max: 200 },
            vectorProperties: { t: 'named', of: list(num(), 4), max: 200 },
            textureProperties: { t: 'named', of: index('textures'), max: 64 },
            keywordMap: { t: 'named', of: bool, max: 64 },
            tagMap: { t: 'named', of: text(100), max: 16 },
        }),
        1024
    ),
});

//  ---- the reading ----

//  text a model may carry: no control or direction characters but line
//  breaks and tabs, which a credit or a licence may have
const OddText = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/;
const KeyRe = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/;

function clean(value: unknown, s: Schema, counts: VrmCounts, where: string): unknown {
    const isObj = (v: unknown): v is Json => 'object' === typeof v && null !== v && !Array.isArray(v);
    switch (s.t) {
        case 'num':
        case 'int':
            if ('number' !== typeof value || !Number.isFinite(value) || value < (s.min ?? -Big) || value > (s.max ?? Big) || ('int' === s.t && !Number.isInteger(value))) {
                return refuse(`an avatar's ${where} that isn't a number it may be`);
            }
            return value;
        case 'bool':
            return 'boolean' === typeof value ? value : refuse(`an avatar's ${where} that isn't true or false`);
        case 'text':
            if ('string' !== typeof value || value.length > s.max || OddText.test(value)) {
                return refuse(`an avatar's ${where} that isn't text it may be (at most ${s.max} characters, no control characters)`);
            }
            return value;
        case 'enum':
            return 'string' === typeof value && s.of.includes(value) ? value : refuse(`an avatar's ${where} that isn't one of ${s.of.join(', ')}`);
        case 'vec':
            if (!Array.isArray(value) || value.length !== s.n) {
                return refuse(`an avatar's ${where} that isn't ${s.n} numbers`);
            }
            return value.map((v, i) => clean(v, num(), counts, `${where}[${i}]`));
        case 'index': {
            const n = counts[s.of];
            if (!Number.isInteger(value) || (value as number) < 0 || (value as number) >= n) {
                return refuse(`an avatar's ${where} naming one of its ${s.of} it hasn't`);
            }
            return value;
        }
        case 'list':
            if (!Array.isArray(value) || value.length > s.max) {
                return refuse(`an avatar's ${where} that isn't a list of at most ${s.max}`);
            }
            return value.map((v, i) => clean(v, s.of, counts, `${where}[${i}]`));
        case 'map':
        case 'named': {
            if (!isObj(value) || Object.keys(value).length > s.max) {
                return refuse(`an avatar's ${where} that isn't a map of at most ${s.max}`);
            }
            const out: Json = {};
            for (const [k, v] of Object.entries(value)) {
                if (!KeyRe.test(k) || '__proto__' === k || 'constructor' === k || 'prototype' === k) {
                    return refuse(`an avatar's ${where} with a name it may not have`);
                }
                out[k] = clean(v, s.of, counts, `${where}.${k}`);
            }
            return out;
        }
        case 'obj': {
            if (!isObj(value)) {
                return refuse(`an avatar's ${where} that isn't an object`);
            }
            for (const r of s.req ?? []) {
                if (undefined === value[r]) {
                    return refuse(`an avatar's ${where} without its ${r}`);
                }
            }
            const out: Json = {};
            for (const [k, sub] of Object.entries(s.props)) {
                if (undefined !== value[k]) {
                    out[k] = clean(value[k], sub, counts, `${where}.${k}`);
                }
            }
            return out;
        }
    }
}

//  The names of the extensions this reads, by their glTF names
export const VrmExtensions = ['VRMC_vrm', 'VRMC_materials_mtoon', 'VRMC_springBone', 'VRM'] as const;

//  What a VRM's maker allows (H43 decision 3), from either version: may
//  others than its author wear it, and may it be passed on
export interface VrmTerms {
    version: '1.0' | '0.x';
    name: string;
    authors: string[];
    licence: string; //  in words, for the credit
    licenceUrl?: string;
    //  only its author (or those they licensed separately) may wear it
    authorOnly: boolean;
    //  it may be passed on (offered to others, put in a library)
    redistribution: boolean;
    commercial: boolean;
}

//  Why a model's maker's terms keep the hub from passing it on (offering it
//  to others, putting it in the library, serving a board's look to its
//  visitors: H43 decision 3); null where they don't, or it's no avatar
export function termsForbid(t: VrmTerms | undefined | null): string | null {
    if (!t) {
        return null;
    }
    if (t.authorOnly) {
        return "its maker's terms (in the file) let only its author wear it";
    }
    if (!t.redistribution) {
        return "its maker's terms (in the file) don't allow passing it on";
    }
    return null;
}

function termsOf(vrm1: Json | undefined, vrm0: Json | undefined): VrmTerms | null {
    const httpsUrl = (u: unknown) => ('string' === typeof u && /^https:\/\/\S{3,600}$/.test(u) ? u : undefined);
    if (vrm1) {
        const m = vrm1.meta as Json;
        const permission = (m.avatarPermission as string | undefined) ?? 'onlyAuthor';
        //  the maker's own terms, given beside VRM's, are the ones the
        //  credit should lead to: they are what adds to the file's
        const own = httpsUrl(m.otherLicenseUrl);
        const licenceUrl = own ?? httpsUrl(m.licenseUrl);
        return {
            version: '1.0',
            name: m.name as string,
            authors: m.authors as string[],
            licence: own
                ? "VRM Public License and its maker's own terms"
                : httpsUrl(m.licenseUrl)
                  ? 'VRM Public License (its terms in the file)'
                  : 'its terms in the file',
            ...(licenceUrl ? { licenceUrl } : {}),
            authorOnly: 'everyone' !== permission,
            redistribution: true === m.allowRedistribution,
            commercial: 'personalNonProfit' !== ((m.commercialUsage as string | undefined) ?? 'personalNonProfit'),
        };
    }
    if (vrm0) {
        const m = (vrm0.meta as Json | undefined) ?? {};
        const licence = (m.licenseName as string | undefined) ?? 'Redistribution_Prohibited';
        return {
            version: '0.x',
            name: (m.title as string | undefined) ?? '',
            authors: m.author ? [m.author as string] : [],
            licence: licence.replace(/_/g, ' ').replace(/^CC /, 'CC-').replace(/ /g, '-').replace(/^Redistribution-Prohibited$/, 'redistribution prohibited').replace(/^Other$/, 'its own terms'),
            ...(httpsUrl(m.otherLicenseUrl) ? { licenceUrl: httpsUrl(m.otherLicenseUrl)! } : {}),
            authorOnly: 'Everyone' !== ((m.allowedUserName as string | undefined) ?? 'OnlyAuthor'),
            redistribution: 'Redistribution_Prohibited' !== licence && !/_ND$/.test(licence) && 'Other' !== licence,
            commercial: 'Allow' === m.commercialUssageName,
        };
    }
    return null;
}

//  A model's VRM parts, checked and rebuilt in place (|json|'s own
//  `extensions` and each material's), and its maker's terms; null terms
//  where it's no avatar. Refuses one that doesn't hold
export function cleanVrm(json: Json, counts: VrmCounts): VrmTerms | null {
    const ext = (json.extensions ?? {}) as Json;
    let vrm1: Json | undefined;
    let vrm0: Json | undefined;
    if (undefined !== ext.VRMC_vrm) {
        vrm1 = ext.VRMC_vrm = clean(ext.VRMC_vrm, Vrm1, counts, 'VRMC_vrm') as Json;
        //  each expression's morph target is one its node's mesh has
        for (const e of [...Object.values(((vrm1.expressions as Json | undefined)?.preset ?? {}) as Json), ...Object.values(((vrm1.expressions as Json | undefined)?.custom ?? {}) as Json)]) {
            for (const b of ((e as Json).morphTargetBinds ?? []) as Json[]) {
                const mesh = counts.nodeMesh[b.node as number];
                if (undefined === mesh || (b.index as number) >= (counts.targets[mesh] ?? 0)) {
                    refuse("an avatar's expression naming a morph target its mesh hasn't");
                }
            }
        }
    }
    if (undefined !== ext.VRMC_springBone) {
        const sb = (ext.VRMC_springBone = clean(ext.VRMC_springBone, SpringBone, counts, 'VRMC_springBone') as Json);
        const colliders = ((sb.colliders ?? []) as unknown[]).length;
        const groups = (sb.colliderGroups ?? []) as Json[];
        if (groups.some(g => (g.colliders as number[]).some(c => c >= colliders)) || ((sb.springs ?? []) as Json[]).some(s => ((s.colliderGroups ?? []) as number[]).some(c => c >= groups.length))) {
            refuse("an avatar's spring bones naming a collider it hasn't");
        }
    }
    if (undefined !== ext.VRM) {
        vrm0 = ext.VRM = clean(ext.VRM, Vrm0, counts, 'VRM') as Json;
        for (const g of (((vrm0.blendShapeMaster as Json | undefined)?.blendShapeGroups ?? []) as Json[])) {
            for (const b of (g.binds ?? []) as Json[]) {
                if ((b.index as number) >= (counts.targets[b.mesh as number] ?? 0)) {
                    refuse("an avatar's blend shape naming a morph target its mesh hasn't");
                }
            }
        }
        const sa = vrm0.secondaryAnimation as Json | undefined;
        const groups = ((sa?.colliderGroups ?? []) as unknown[]).length;
        if (((sa?.boneGroups ?? []) as Json[]).some(bg => ((bg.colliderGroups ?? []) as number[]).some(c => c >= groups) || ((bg.center as number | undefined) ?? -1) >= counts.nodes)) {
            refuse("an avatar's spring bones naming a collider or a node it hasn't");
        }
    }
    for (const m of (Array.isArray(json.materials) ? json.materials : []) as Json[]) {
        const mext = m?.extensions as Json | undefined;
        if (mext && undefined !== mext.VRMC_materials_mtoon) {
            mext.VRMC_materials_mtoon = clean(mext.VRMC_materials_mtoon, MToon, counts, 'VRMC_materials_mtoon');
        }
    }
    return termsOf(vrm1, vrm0);
}
