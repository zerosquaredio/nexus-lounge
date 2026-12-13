//  Reading a .glb model in the page, safely, for the model viewer
//  (model_viewer.js) and the 3D view of the world (space_3d.js). A plain
//  module the browser runs as it is.
//
//  A model is one file, with everything inside it. The hub's checker
//  refuses any model that names an address; this holds the same rule again
//  in the page, two ways: from the file's own description before the loader
//  sees it, and in the loader, which may open only the blob: addresses it
//  makes itself for the pictures inside. A model that asks for anything else
//  is not shown at all.
//
//  What it asks of the page's Content-Security-Policy: connect-src 'self'
//  (the fetch of the model, and of the KTX2 transcoder's files) and img-src
//  blob: (its pictures, through <img> and not fetch(), which would need
//  connect-src blob:); and for KTX2 textures, which only the hub's own
//  lighter copies have (build_asset_levels decision 10), script-src
//  'wasm-unsafe-eval' and worker-src blob: (model_files.ts DrawingModels).

import { LoadingManager, Matrix4, Quaternion, TextureLoader, Vector3 } from '../vendor/three/build/three.module.js';
import { GLTFLoader } from '../vendor/three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from '../vendor/three/examples/jsm/loaders/KTX2Loader.js';
import { VRMLoaderPlugin, VRMUtils } from '../vendor/three/examples/jsm/libs/three-vrm.module.min.js';
import { VRMAnimationLoaderPlugin, VRMLookAtQuaternionProxy, createVRMAnimationClip } from '../vendor/three/examples/jsm/libs/three-vrm-animation.module.min.js';
import { addressesNamed, modelJson } from './model_file.js';

//  KTX2 textures need to know what the graphics card takes, so the loader
//  is made once a page has its renderer; without one, a model with them
//  isn't shown
let ktx2 = null;
export function useRenderer(renderer) {
    if (!ktx2) {
        //  its own manager: it fetches the transcoder from the hub, which
        //  parseGlb's, allowing blob: addresses only, would refuse
        ktx2 = new KTX2Loader().setTranscoderPath('/vendor/three/examples/jsm/libs/basis/').setWorkerLimit(2);
    }
    ktx2.detectSupport(renderer);
}

//  the loader's plugin hook, used for one thing: pictures inside the model go
//  through <img> (img-src blob:) and not fetch() (which would need
//  connect-src blob:)
function useImageElements(parser) {
    parser.textureLoader = new TextureLoader(parser.options.manager);
    return { name: 'HUB_image_elements' };
}

function freeMaterial(material) {
    for (const value of Object.values(material)) {
        if (value && value.isTexture) {
            const image = value.image;
            value.dispose();
            if (image && typeof image.close === 'function') {
                image.close();
            }
        }
    }
    material.dispose();
}

//  hands back everything a loaded model holds on the graphics card
export function freeModel(root) {
    root.traverse(object => {
        if (object.geometry) {
            object.geometry.dispose();
        }
        if (object.skeleton) {
            object.skeleton.dispose();
        }
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) {
            if (material) {
                freeMaterial(material);
            }
        }
    });
}

//  A model's bytes read into three.js's form ({ scene, animations }), or an
//  error if it names anything outside itself
export async function parseGlb(data) {
    const named = addressesNamed(modelJson(data));
    if (named.length > 0) {
        throw new Error(`the model names an address outside its own file (${named.join(', ')})`);
    }
    let outside = null;
    const manager = new LoadingManager();
    manager.setURLModifier(address => {
        if (typeof address === 'string' && address.startsWith('blob:')) {
            return address;
        }
        outside = outside || new Error('the model names an address outside its own file');
        throw outside;
    });
    const loader = new GLTFLoader(manager);
    loader.register(useImageElements);
    //  avatars (H43): a VRM look's skeleton, toon materials, spring bones
    //  and expressions, as the hub's checker kept them (vrm.ts)
    loader.register(parser => new VRMLoaderPlugin(parser));
    //  and VRM Animation clips (.vrma), the hub's shared ones
    loader.register(parser => new VRMAnimationLoaderPlugin(parser));
    if (ktx2) {
        loader.setKTX2Loader(ktx2);
    }
    const gltf = await loader.parseAsync(data, '');
    if (outside) {
        if (gltf.scene) {
            freeModel(gltf.scene);
        }
        throw outside;
    }
    //  a VRM 0.x faces the other way from 1.0 and from glTF's front
    if (gltf.userData && gltf.userData.vrm) {
        VRMUtils.rotateVRM0(gltf.userData.vrm);
    }
    return gltf;
}

//  A VRM avatar with no clips of its own stands with its arms down, not
//  out in the pose it was made in (its normalized bones: the same for
//  every VRM)
export function restingPose(vrm) {
    const set = (bone, z) => {
        const node = vrm.humanoid && vrm.humanoid.getNormalizedBoneNode(bone);
        if (node) {
            node.rotation.z = z;
        }
    };
    set('leftUpperArm', -1.2);
    set('rightUpperArm', 1.2);
    vrm.update(0);
}

//  The hub's shared clips (H43 step e, model_files.ts SharedClips): each
//  read once for the page, from the hub, then made a clip for each avatar
//  that wears none of its own, through its normalized bones; named as a
//  model's own are (idle, walk, run, sit_down, sit, stand_up). Those the
//  hub hasn't, or that fail to read, are left out.
const SharedClipNames = ['idle', 'walk', 'run', 'sit_down', 'sit', 'stand_up'];
let sharedRead = null;
export async function sharedClips(vrm, fetcher = globalThis.fetch.bind(globalThis)) {
    if (!sharedRead) {
        sharedRead = Promise.all(
            SharedClipNames.map(name =>
                fetchGlb(`/web/clips/${name}.vrma`, undefined, fetcher).then(
                    read => ({ name, animation: (read.gltf.userData.vrmAnimations || [])[0] || null }),
                    () => ({ name, animation: null })
                )
            )
        );
    }
    const read = await sharedRead;
    //  what the clips turn the eyes with, made here rather than by the
    //  library, which warns as it makes one
    if (vrm.lookAt && !vrm.scene.getObjectByName('VRMLookAtQuaternionProxy')) {
        const proxy = new VRMLookAtQuaternionProxy(vrm.lookAt);
        proxy.name = 'VRMLookAtQuaternionProxy';
        vrm.scene.add(proxy);
    }
    const clips = [];
    for (const { name, animation } of read) {
        if (animation) {
            const clip = createVRMAnimationClip(animation, vrm);
            clip.name = name;
            clips.push(clip);
        }
    }
    return clips;
}

//  How far an avatar's arms are turned out from the shared clips' (H43),
//  in radians: the clips are a slim human's, and on a body wider at the
//  thighs than at the shoulders the hands swing through the legs. Just
//  enough for an arm hanging from its shoulder to clear the thigh, by an
//  eighth of the drop from shoulder to hip, beyond what the clips' own
//  body needs (so none for a body like theirs), at most 30°.
//  Measured once, from the avatar as it was bound to its skeleton: where
//  its shoulders and hips are, and how far out reach the vertices its
//  thigh bones mostly move.
export function armSpread(vrm) {
    const h = vrm.humanoid;
    const raw = name => h && h.getRawBoneNode(name);
    const bones = ['leftUpperArm', 'rightUpperArm', 'leftUpperLeg', 'rightUpperLeg'].map(raw);
    if (bones.some(b => !b)) {
        return 0;
    }
    //  every part bound to those bones (a model's materials are parts of
    //  their own), the bones' places from the first
    const meshes = [];
    vrm.scene.traverse(o => {
        if (o.isSkinnedMesh && bones.every(b => o.skeleton.bones.includes(b))) {
            meshes.push(o);
        }
    });
    if (!meshes.length) {
        return 0;
    }
    const sk = meshes[0].skeleton;
    //  each bone's place as bound: its inverse undone
    const at = bone => new Vector3().setFromMatrixPosition(new Matrix4().copy(sk.boneInverses[sk.bones.indexOf(bone)]).invert());
    const [armL, armR, legL, legR] = bones.map(at);
    const middle = (legL.x + legR.x) / 2;
    const v = new Vector3();
    const out = [];
    for (const mesh of meshes) {
        const legs = new Set([mesh.skeleton.bones.indexOf(bones[2]), mesh.skeleton.bones.indexOf(bones[3])]);
        const pos = mesh.geometry.attributes.position;
        const index = mesh.geometry.attributes.skinIndex;
        const weight = mesh.geometry.attributes.skinWeight;
        if (!pos || !index || !weight) {
            continue;
        }
        for (let i = 0; i < pos.count; i++) {
            let best = 0;
            for (let k = 1; k < 4; k++) {
                if (weight.getComponent(i, k) > weight.getComponent(i, best)) {
                    best = k;
                }
            }
            if (weight.getComponent(i, best) >= 0.5 && legs.has(index.getComponent(i, best))) {
                v.fromBufferAttribute(pos, i).applyMatrix4(mesh.bindMatrix);
                out.push(Math.abs(v.x - middle));
            }
        }
    }
    if (out.length < 8) {
        return 0;
    }
    out.sort((a, b) => a - b);
    const thigh = out[Math.floor(out.length * 0.9)];
    const shoulder = (Math.abs(armL.x - middle) + Math.abs(armR.x - middle)) / 2;
    const drop = (armL.y + armR.y) / 2 - (legL.y + legR.y) / 2;
    if (drop <= 0) {
        return 0;
    }
    //  the room to make: past the thigh by an eighth of the drop (some 3 cm
    //  on a small avatar, 6 on a grown human), for the arm's own thickness
    const clear = thigh + drop / 8 - shoulder;
    const needs = clear <= 0 ? 0 : Math.asin(Math.min(1, clear / drop));
    //  less what the clips' own body needs by the same measure: their arms
    //  already clear it
    return Math.max(0, Math.min(Math.PI / 6, needs - ClipsOwnSpread));
}

//  armSpread's measure of the body the shared clips were made on
//  (Quaternius's mannequin: thighs reaching 0.151 m out, shoulders 0.192 m,
//  0.509 m above the hips): 2.5°
const ClipsOwnSpread = (2.5 * Math.PI) / 180;

//  The arms turned out by |angle| (armSpread), on what a clip just set:
//  called after each update of the clip, before the avatar's own
const turnOut = new Quaternion();
const outward = new Vector3(0, 0, 1);
export function spreadArms(vrm, angle) {
    for (const [name, sign] of [['leftUpperArm', 1], ['rightUpperArm', -1]]) {
        const node = vrm.humanoid.getNormalizedBoneNode(name);
        if (node) {
            node.quaternion.premultiply(turnOut.setFromAxisAngle(outward, sign * angle));
        }
    }
}

//  A model fetched from the hub and read; |signal| stops it
export async function fetchGlb(url, signal, fetcher = globalThis.fetch.bind(globalThis)) {
    const response = await fetcher(url, { signal, credentials: 'same-origin', redirect: 'error' });
    if (!response.ok) {
        throw new Error(`the model's address answered ${response.status}`);
    }
    const data = await response.arrayBuffer();
    return { gltf: await parseGlb(data), bytes: data.byteLength };
}
