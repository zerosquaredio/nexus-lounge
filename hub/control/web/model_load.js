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

import { AnimationMixer, LoadingManager, Matrix4, PropertyBinding, Quaternion, QuaternionKeyframeTrack, TextureLoader, Vector3, VectorKeyframeTrack } from '../vendor/three/build/three.module.js';
import { GLTFLoader } from '../vendor/three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from '../vendor/three/examples/jsm/loaders/KTX2Loader.js';
import { VRMLoaderPlugin, VRMUtils } from '../vendor/three/examples/jsm/libs/three-vrm.module.min.js';
import { VRMAnimationLoaderPlugin, VRMLookAtQuaternionProxy, createVRMAnimationClip } from '../vendor/three/examples/jsm/libs/three-vrm-animation.module.min.js';
import { addressesNamed, modelJson } from './model_file.js';
import { softLit } from './space_light.js';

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

//  What one read of an avatar shares with each made from it (anotherOf):
//  its pictures and shapes, given back with the read, not with a wearer
const sharedParts = new WeakSet();
export const isShared = part => sharedParts.has(part);

//  (an avatar's own kind of material keeps its pictures in its uniforms;
//  |keepShared|: those it shares with others of its avatar left)
export function freeMaterial(material, keepShared = false) {
    for (const value of [...Object.values(material), ...Object.values(material.uniforms || {}).map(u => u && u.value)]) {
        if (value && value.isTexture && !(keepShared && sharedParts.has(value))) {
            const image = value.image;
            value.dispose();
            if (image && typeof image.close === 'function') {
                image.close();
            }
        }
    }
    material.dispose();
}

//  Real glass (transmission) drawn as plain see-through where |plain|, or as
//  made again. With any real glass in view three.js draws everything else
//  in the scene a second time, to be seen through it, with a second shader
//  for each material: too much for a crowd (2026-12-25)
export const GlassClear = 0.75;
export function plainGlass(root, plain) {
    root.traverse(o => {
        for (const m of o.material ? [o.material].flat() : []) {
            const was = m.userData.glass;
            if (plain && !was && m.transmission > 0) {
                //  glass here and there (by a picture): see-through there,
                //  if it has a picture of its own to find the place by
                const by = m.transmissionMap;
                if (by && !m.map) {
                    continue;
                }
                m.userData.glass = { transmission: m.transmission, opacity: m.opacity, transparent: m.transparent };
                const clear = GlassClear * m.transmission;
                if (by) {
                    m.onBeforeCompile = shader => {
                        shader.uniforms.glassMap = { value: by };
                        shader.fragmentShader = shader.fragmentShader
                            .replace('#include <common>', '#include <common>\nuniform sampler2D glassMap;')
                            .replace('#include <alphamap_fragment>', `#include <alphamap_fragment>\ndiffuseColor.a *= 1.0 - ${clear.toFixed(3)} * texture2D(glassMap, vMapUv).r;`);
                    };
                    m.customProgramCacheKey = () => 'glass' + clear.toFixed(3);
                } else {
                    m.opacity = Math.min(m.opacity, 1 - clear);
                }
                m.transmission = 0;
                m.transparent = true;
                m.needsUpdate = true;
            } else if (!plain && was) {
                Object.assign(m, was);
                delete m.userData.glass;
                delete m.onBeforeCompile;
                delete m.customProgramCacheKey;
                m.needsUpdate = true;
            }
        }
    });
}

//  Metal drawn as if painted where |plain|, or as made again. All metal
//  shows is what it reflects: at Low nothing is, and it was black (the
//  Long Street's robot cooks, 2026-12-27). Its dark parts are lightened too,
//  for the edges and shine that reflections pick out of them, and chrome
//  brought down from the white of its picture
const MetalLift = 3;
const MetalHold = 5;
const metalLift = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
diffuseColor.rgb *= ${MetalLift.toFixed(1)} / (1.0 + ${MetalHold.toFixed(1)} * max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)));`);
};
export function plainMetal(root, plain) {
    root.traverse(o => {
        for (const m of o.material ? [o.material].flat() : []) {
            const was = m.userData.metal;
            if (plain && undefined === was && m.metalness > 0) {
                m.userData.metal = m.metalness;
                m.metalness = 0;
                //  (glass may have a shader of its own already)
                if (!Object.hasOwn(m, 'onBeforeCompile')) {
                    m.onBeforeCompile = metalLift;
                    m.customProgramCacheKey = () => 'metal';
                    m.needsUpdate = true;
                }
            } else if (!plain && undefined !== was) {
                m.metalness = was;
                delete m.userData.metal;
                if (metalLift === m.onBeforeCompile) {
                    delete m.onBeforeCompile;
                    delete m.customProgramCacheKey;
                    m.needsUpdate = true;
                }
            }
        }
    });
}

//  hands back everything a loaded model holds on the graphics card
export function freeModel(root, keepShared = false) {
    root.traverse(object => {
        if (object.geometry && !(keepShared && sharedParts.has(object.geometry))) {
            object.geometry.dispose();
        }
        if (object.skeleton) {
            object.skeleton.dispose();
        }
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) {
            if (material) {
                freeMaterial(material, keepShared);
            }
        }
    });
}

//  A model's bytes read into three.js's form ({ scene, animations }), or an
//  error if it names anything outside itself
//  (|share|: how its parts are those of one read before; anotherOf alone)
export async function parseGlb(data, share = null) {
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
    if (share) {
        loader.register(share);
    }
    const gltf = await loader.parseAsync(data, '');
    if (outside) {
        if (gltf.scene) {
            freeModel(gltf.scene);
        }
        throw outside;
    }
    //  a room of real materials: its soft light
    if (gltf.scene) {
        softLit(gltf.scene);
    }
    //  a VRM 0.x faces the other way from 1.0 and from glTF's front
    if (gltf.userData && gltf.userData.vrm) {
        VRMUtils.rotateVRM0(gltf.userData.vrm);
        described.set(gltf, descriptionOf(data));
    }
    return gltf;
}

//  Another of the avatar read as |read| (parseGlb's), for one more to wear
//  (2026-12-25): a skeleton, materials, spring bones and expressions of
//  its own, but |read|'s pictures and shapes, so nothing is fetched,
//  unpacked or given to the graphics card again. Those stay |read|'s
//  (isShared): not to be given back while anyone wears one
const described = new WeakMap();
//  (the .glb |data| with its description alone, none of its bytes)
function descriptionOf(data) {
    const end = 20 + new DataView(data).getUint32(12, true);
    const alone = data.slice(0, end);
    new DataView(alone).setUint32(8, end, true);
    return alone;
}
const FromRead = ['buffer', 'bufferView', 'accessor', 'texture'];
export async function anotherOf(read) {
    const first = read.parser;
    //  an outlined toon part has two groups, which reading adds each time
    const groups = new Map();
    for (const kept of Object.values(first.primitiveCache)) {
        const geometry = await kept.promise;
        sharedParts.add(geometry);
        if (!geometry.userData.readGroups) {
            geometry.userData.readGroups = geometry.groups.map(g => ({ ...g }));
        }
        groups.set(geometry, geometry.userData.readGroups);
    }
    const gltf = await parseGlb(described.get(read), parser => {
        parser.primitiveCache = first.primitiveCache;
        const own = parser.getDependency.bind(parser);
        parser.getDependency = (type, index) =>
            FromRead.includes(type)
                ? first.getDependency(type, index).then(part => {
                      if (part && part.isTexture) {
                          sharedParts.add(part);
                      }
                      return part;
                  })
                : own(type, index);
        return { name: 'HUB_shared_parts' };
    });
    for (const [geometry, was] of groups) {
        geometry.groups = was.map(g => ({ ...g }));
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
//  model's own are (idle, walk, run, sit_down, sit, stand_up; jump_start,
//  jump, jump_land, talk, sit_talk, wave, dance). Those the
//  hub hasn't, or that fail to read, are left out.
const SharedClipNames = ['idle', 'walk', 'run', 'sit_down', 'sit', 'stand_up', 'jump_start', 'jump', 'jump_land', 'talk', 'sit_talk', 'wave', 'dance'];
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
    eyesFor(vrm);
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

//  What the clips turn the eyes with, made here rather than by the
//  library, which warns as it makes one
function eyesFor(vrm) {
    if (vrm.lookAt && !vrm.scene.getObjectByName('VRMLookAtQuaternionProxy')) {
        const proxy = new VRMLookAtQuaternionProxy(vrm.lookAt);
        proxy.name = 'VRMLookAtQuaternionProxy';
        vrm.scene.add(proxy);
    }
}

//  A turn of a raw bone, |raw|, as the normalized bone's that three-vrm
//  would make it from (its rig sets raw = parent⁻¹ · normalized · parent ·
//  rest each update, |parent| the bone's parent's turn in the world at
//  rest and |rest| its own): normalized = parent · raw · rest⁻¹ · parent⁻¹.
//  Into |out|, which is returned
export function normalizedTurn(parent, rest, raw, out = new Quaternion()) {
    return out.copy(parent).multiply(raw).multiply(rest.clone().invert()).multiply(parent.clone().invert());
}

//  An avatar's own clips (2026-12-18), made to play as the shared ones do:
//  three-vrm sets each humanoid bone from its normalized one every update,
//  so a clip that turns the raw bones themselves is undone; their tracks
//  are moved to the normalized bones, their turns converted
//  (normalizedTurn), and the hips' place too. Tracks on other bones (a
//  face's, twist bones) are left on them: the rig doesn't touch those.
//  Called before the avatar is moved or scaled, as it was read.
export function normalizedClips(vrm, clips) {
    const h = vrm.humanoid;
    const rig = h && h._normalizedHumanBones;
    if (!rig || !clips.length) {
        return clips;
    }
    //  each humanoid bone by its raw node's name
    const byName = new Map();
    for (const [bone, raw] of Object.entries(h.rawHumanBones || {})) {
        const n = raw && raw.node;
        const norm = h.getNormalizedBoneNode(bone);
        if (n && norm && rig._parentWorldRotations[bone] && rig._boneRotations[bone]) {
            byName.set(PropertyBinding.sanitizeNodeName(n.name), { bone, raw: n, norm });
        }
    }
    vrm.scene.updateWorldMatrix(true, true);
    const sceneInverse = new Matrix4().copy(vrm.scene.matrixWorld).invert();
    const q = new Quaternion();
    const out = new Quaternion();
    const v = new Vector3();
    return clips.map(clip => {
        const tracks = clip.tracks.map(track => {
            const { nodeName, propertyName } = PropertyBinding.parseTrackName(track.name);
            const b = byName.get(nodeName);
            if (!b) {
                return track;
            }
            if ('quaternion' === propertyName) {
                const parent = rig._parentWorldRotations[b.bone];
                const rest = rig._boneRotations[b.bone];
                const values = new Float32Array(track.values.length);
                for (let i = 0; i < values.length; i += 4) {
                    q.fromArray(track.values, i);
                    normalizedTurn(parent, rest, q, out).toArray(values, i);
                }
                return new QuaternionKeyframeTrack(`${b.norm.name}.quaternion`, track.times, values);
            }
            if ('position' === propertyName && 'hips' === b.bone) {
                //  the raw hips' place in the scene, as the normalized hips stand
                const into = new Matrix4().multiplyMatrices(sceneInverse, b.raw.parent.matrixWorld);
                const values = new Float32Array(track.values.length);
                for (let i = 0; i < values.length; i += 3) {
                    v.fromArray(track.values, i).applyMatrix4(into).toArray(values, i);
                }
                return new VectorKeyframeTrack(`${b.norm.name}.position`, track.times, values);
            }
            //  a humanoid bone's other tracks: the rig sets its turn alone
            //  (and the hips' place), so these stay on the raw bone
            return track;
        });
        const made = clip.clone();
        made.tracks = tracks;
        return made;
    });
}

//  An avatar's clips (H43 step e, and 2026-12-18): its own, made to play
//  through its normalized bones (normalizedClips), and the hub's shared
//  ones for each name it hasn't (an avatar with a walk of its own and no
//  sit sits as the hub's do). |shared| is those of the hub's taken, which
//  the arms are fitted to (armFit) as they play.
//  |kept|, an object kept with the read avatar: the shared ones, made for
//  its bones, are the same for each made from it, so made once
export async function avatarClips(vrm, own, fetcher, kept = {}) {
    const mine = normalizedClips(vrm, own || []);
    const names = new Set(mine.map(c => c.name));
    let shared = [];
    try {
        shared = (await (kept.shared ||= sharedClips(vrm, fetcher))).filter(c => !names.has(c.name));
        eyesFor(vrm);
    } catch {
        shared = [];
    }
    return { clips: [...mine, ...shared], shared };
}

//  How far an avatar's arms are turned out from the shared clips' (H43),
//  in radians: the clips are a slim human's, and on a body wider at the
//  thighs, or with legs that bulge forward as a bird's do, the hands swing
//  through the legs. Found by trying: the walk and idle |clips| played on
//  the avatar at a few moments each, and the least turn (0 to 30°, the
//  forearm turned half as much again; spreadArms) at which its hands and
//  forearms stay out of its legs at every one. The legs are capsules, each
//  as thick as nearly all the vertices its bone mostly moves reach
//  (measured as bound), and a twelfth of the leg's length more.
//  Called once, before the clips play; leaves the pose as it found it.
//  An avatar's legs, measured: each segment's thickness (thigh, shin; left,
//  right) from the vertices its bone mostly moves, and the factor from the
//  sizes as bound to the scene's; null where it has no legs to measure
function legsOf(vrm) {
    const h = vrm.humanoid;
    const legBones = ['leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot'].map(n => h && h.getRawBoneNode(n));
    if (legBones.some(x => !x)) {
        return null;
    }
    //  each leg segment's thickness, from the vertices its bone mostly moves
    const meshes = [];
    vrm.scene.traverse(o => {
        if (o.isSkinnedMesh) {
            meshes.push(o);
        }
    });
    const bound = (mesh, bone) => new Vector3().setFromMatrixPosition(new Matrix4().copy(mesh.skeleton.boneInverses[mesh.skeleton.bones.indexOf(bone)]).invert());
    const toLine = (q, a, b) => {
        const ab = b.clone().sub(a);
        const t = Math.max(0, Math.min(1, q.clone().sub(a).dot(ab) / (ab.lengthSq() || 1)));
        return q.distanceTo(a.clone().addScaledVector(ab, t));
    };
    const segments = [
        [0, 1],
        [1, 2],
        [3, 4],
        [4, 5],
    ];
    const radius = segments.map(([from, to]) => {
        const out = [];
        const v = new Vector3();
        for (const mesh of meshes) {
            const sk = mesh.skeleton;
            const at = sk.bones.indexOf(legBones[from]);
            if (at < 0 || !sk.bones.includes(legBones[to])) {
                continue;
            }
            const a0 = bound(mesh, legBones[from]);
            const b0 = bound(mesh, legBones[to]);
            const { position: pos, skinIndex: index, skinWeight: weight } = mesh.geometry.attributes;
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
                if (weight.getComponent(i, best) >= 0.5 && at === index.getComponent(i, best)) {
                    out.push(toLine(v.fromBufferAttribute(pos, i).applyMatrix4(mesh.bindMatrix), a0, b0));
                }
            }
        }
        out.sort((x, y) => x - y);
        return out.length ? out[Math.floor(out.length * 0.98)] : 0;
    });
    const world = x => x.getWorldPosition(new Vector3());
    vrm.scene.updateWorldMatrix(true, true);
    //  (the bound places from a part bound to the legs: not every part is)
    const legged = meshes.find(m => m.skeleton.bones.includes(legBones[0]) && m.skeleton.bones.includes(legBones[2]));
    if (!legged) {
        return null;
    }
    const scale = world(legBones[0]).distanceTo(world(legBones[2])) / Math.max(1e-6, bound(legged, legBones[0]).distanceTo(bound(legged, legBones[2])));
    return { legBones, meshes, segments, radius, scale, toLine };
}

export function armSpread(vrm, clips) {
    const h = vrm.humanoid;
    const legBones = ['leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot'].map(n => h && h.getRawBoneNode(n));
    const armBones = ['leftLowerArm', 'leftHand', 'rightLowerArm', 'rightHand'].map(n => h && h.getRawBoneNode(n));
    const tried = clips.filter(c => 'walk' === c.name || 'idle' === c.name);
    if (legBones.some(x => !x) || armBones.some(x => !x) || !tried.length) {
        return 0;
    }
    const legs0 = legsOf(vrm);
    if (!legs0) {
        return 0;
    }
    const { meshes, segments, radius, scale, toLine } = legs0;
    const world = x => x.getWorldPosition(new Vector3());
    const margin = world(legBones[0]).distanceTo(world(legBones[2])) / 12;
    //  the arms' own surface: a sample of the vertices each forearm, hand
    //  and finger mostly moves (not what hangs from the arm, as feathers
    //  do: the colliders keep those out), each with its bone, as bound
    const armed = new Set();
    for (const side of ['left', 'right']) {
        const hand = h.getRawBoneNode(side + 'Hand');
        armed.add(h.getRawBoneNode(side + 'LowerArm'));
        hand.traverse(o => armed.add(o));
    }
    const surface = [];
    for (const mesh of meshes) {
        const { position: pos, skinIndex: index, skinWeight: weight } = mesh.geometry.attributes;
        if (!pos || !index || !weight) {
            continue;
        }
        const step = Math.max(1, Math.floor(pos.count / 20000));
        for (let i = 0; i < pos.count; i += step) {
            let best = 0;
            for (let k = 1; k < 4; k++) {
                if (weight.getComponent(i, k) > weight.getComponent(i, best)) {
                    best = k;
                }
            }
            const at = index.getComponent(i, best);
            const bone = mesh.skeleton.bones[at];
            if (bone && armed.has(bone) && weight.getComponent(i, best) >= 0.5) {
                //  where the bone holds it, as it stands bound
                surface.push({ mesh, bone, local: new Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.bindMatrix).applyMatrix4(mesh.skeleton.boneInverses[at]) });
            }
        }
    }
    //  no more than a few hundred, evenly
    const every = Math.max(1, Math.floor(surface.length / 400));
    const sampled = surface.filter((_, i) => 0 === i % every);
    const mixer = new AnimationMixer(vrm.scene);
    const moments = [];
    for (const clip of tried) {
        for (let k = 0; k < 16; k++) {
            moments.push([clip, (clip.duration * k) / 16]);
        }
    }
    const placed = new Vector3();
    const clear = angle => {
        for (const [clip, t] of moments) {
            mixer.stopAllAction();
            mixer.clipAction(clip).play();
            mixer.setTime(t);
            spreadArms(vrm, angle);
            h.update();
            vrm.scene.updateWorldMatrix(true, true);
            const [elbowL, handL, elbowR, handR] = armBones.map(world);
            //  the arms' surface where it is now; or, for an avatar whose
            //  arms move no vertices, the hand, its fingers' end (as far
            //  again as a third of the forearm) and the forearm's middle
            const points = sampled.length
                ? sampled.map(({ mesh, bone, local }) => placed.copy(local).applyMatrix4(bone.matrixWorld).applyMatrix4(mesh.bindMatrixInverse).applyMatrix4(mesh.matrixWorld).clone())
                : [
                      [elbowL, handL],
                      [elbowR, handR],
                  ].flatMap(([e, w]) => [w, w.clone().addScaledVector(w.clone().sub(e), 0.35), e.clone().lerp(w, 0.5)]);
            const legs = legBones.map(world);
            for (const q of points) {
                for (let i = 0; i < segments.length; i++) {
                    const [from, to] = segments[i];
                    if (toLine(q, legs[from], legs[to]) < radius[i] * scale + margin) {
                        return false;
                    }
                }
            }
        }
        return true;
    };
    let found = Math.PI / 6;
    for (let d = 0; d <= 30; d += 2) {
        if (clear((d * Math.PI) / 180)) {
            found = (d * Math.PI) / 180;
            break;
        }
    }
    mixer.stopAllAction();
    mixer.uncacheRoot(vrm.scene);
    h.resetNormalizedPose();
    h.update();
    return found;
}

//  An avatar's arms fitted to its shape, on top of the shared clips: turned
//  out as it walks and stands (armSpread), and as it sits its hands on its
//  thighs, a little above them, rather than in them or beside them (each
//  hand's height over its thigh's line, as a share of the thigh's length)
export function armFit(vrm, clips) {
    const spread = armSpread(vrm, clips);
    const legs = clips.some(c => 'sit' === c.name) ? legsOf(vrm) : null;
    let lap = null;
    if (legs) {
        const world = x => x.getWorldPosition(new Vector3());
        const [hipL, kneeL, footL, hipR, kneeR] = legs.legBones.map(world);
        const margin = hipL.distanceTo(footL) / 12;
        lap = {
            left: (legs.radius[0] * legs.scale + margin) / Math.max(1e-6, hipL.distanceTo(kneeL)),
            right: (legs.radius[2] * legs.scale + margin) / Math.max(1e-6, hipR.distanceTo(kneeR)),
        };
    }
    return spread || lap ? { spread, lap } : null;
}

//  armFit for an avatar playing |shared| of the hub's among clips of its
//  own: fitted on those alone, and applied only as they play (fitArms)
export function sharedArmFit(vrm, shared, all) {
    if (!shared.length) {
        return null;
    }
    const fit = armFit(vrm, shared);
    return fit && shared.length < all.length ? { ...fit, shared } : fit;
}

//  how far into sitting an avatar's clips are, 0 to 1: sat, or as far
//  through sitting down, or not yet through standing up
const Seated = { sit: () => 1, sit_down: f => f, stand_up: f => 1 - f };
function seatedShare(mixer, clips) {
    let w = 0;
    for (const c of clips) {
        const share = Seated[c.name];
        const a = share && mixer.existingAction(c);
        if (a && a.isScheduled()) {
            w += a.getEffectiveWeight() * share(Math.min(1, a.time / (c.duration || 1)));
        }
    }
    return Math.min(1, w);
}

//  how much of what's playing is |clips|, 0 to 1
function playingShare(mixer, clips) {
    let w = 0;
    for (const c of clips) {
        const a = mixer.existingAction(c);
        if (a && a.isScheduled()) {
            w += a.getEffectiveWeight();
        }
    }
    return Math.min(1, w);
}

//  The arms fitted (armFit) on what the clips just set, each frame before
//  the avatar's own update: turned out as far as it stands, and the hands
//  brought onto the thighs as far as it sits, the whole arm turned at the
//  shoulder so the hand comes to rest over the middle of its thigh
const turned = new Quaternion();
const parentTurn = new Quaternion();
export function fitArms(vrm, fit, mixer, clips) {
    if (!fit) {
        return;
    }
    //  only on the hub's clips (fit.shared, where the avatar has some of
    //  its own too): its own are already made for its shape
    const shared = fit.shared || clips;
    const w = fit.lap && mixer ? seatedShare(mixer, shared) : 0;
    const standing = fit.shared && mixer ? Math.max(0, playingShare(mixer, shared) - w) : 1 - w;
    if (fit.spread && standing > 0) {
        spreadArms(vrm, fit.spread * standing);
    }
    if (w <= 0) {
        return;
    }
    const h = vrm.humanoid;
    for (const side of ['left', 'right']) {
        const [upper, hand, hip, knee] = ['UpperArm', 'Hand', 'UpperLeg', 'LowerLeg'].map(b => h.getNormalizedBoneNode(side + b));
        if (!upper || !hand || !hip || !knee || !upper.parent) {
            continue;
        }
        upper.parent.updateWorldMatrix(true, false);
        upper.updateWorldMatrix(false, true);
        hip.updateWorldMatrix(true, false);
        knee.updateWorldMatrix(false, false);
        const shoulder = upper.getWorldPosition(new Vector3());
        const wrist = hand.getWorldPosition(new Vector3());
        const a = hip.getWorldPosition(new Vector3());
        const thigh = knee.getWorldPosition(new Vector3()).sub(a);
        //  the nearest place along the thigh, kept from its ends, and above it
        const t = Math.max(0.3, Math.min(0.85, wrist.clone().sub(a).dot(thigh) / (thigh.lengthSq() || 1)));
        const top = a.addScaledVector(thigh, t);
        top.y += fit.lap[side] * thigh.length();
        const target = wrist.clone().lerp(top, w);
        turned.setFromUnitVectors(wrist.sub(shoulder).normalize(), target.sub(shoulder).normalize());
        upper.parent.getWorldQuaternion(parentTurn);
        upper.quaternion.premultiply(parentTurn.clone().invert().multiply(turned).multiply(parentTurn));
    }
}

//  The arms turned out by |angle| (armSpread), on what a clip just set,
//  the forearms half as much again: called after each update of the clip,
//  before the avatar's own
const turnOut = new Quaternion();
const outward = new Vector3(0, 0, 1);
export function spreadArms(vrm, angle) {
    for (const [name, sign, share] of [
        ['leftUpperArm', 1, 1],
        ['rightUpperArm', -1, 1],
        ['leftLowerArm', 1, 0.5],
        ['rightLowerArm', -1, 0.5],
    ]) {
        const node = vrm.humanoid.getNormalizedBoneNode(name);
        if (node) {
            node.quaternion.premultiply(turnOut.setFromAxisAngle(outward, sign * angle * share));
        }
    }
}

//  A model fetched from the hub and read; |signal| stops it; |came| told
//  the bytes it took to send (packed or not) and its address, once here
export async function fetchGlb(url, signal, fetcher = globalThis.fetch.bind(globalThis), came = null) {
    const response = await fetcher(url, { signal, credentials: 'same-origin', redirect: 'error' });
    if (!response.ok) {
        throw new Error(`the model's address answered ${response.status}`);
    }
    const data = await response.arrayBuffer();
    came?.(Number(response.headers.get('content-length')) || data.byteLength, response.url);
    return { gltf: await parseGlb(data), bytes: data.byteLength };
}
