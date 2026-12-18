//  Mouths moving (build_voice.md step 6), on a figure in the 3D view: the
//  five weights voice works out (voice/mouths.js: aa, ih, ou, ee, oh, 0 to
//  1) set on a VRM look's mouth expressions, or on a model's VRChat mouth
//  shape keys (vrc.v_aa and the rest).

export const Shapes = ['aa', 'ih', 'ou', 'ee', 'oh'];

//  VRChat's mouth shape keys for VRM's five
const VrcKeys = { aa: 'vrc.v_aa', ih: 'vrc.v_ih', ou: 'vrc.v_ou', ee: 'vrc.v_e', oh: 'vrc.v_oh' };

//  The meshes of |root| with VRChat's mouth keys, each with its keys'
//  places, found once: [{ mesh, at: { aa: n, ... } }]
export function mouthMeshes(root) {
    const out = [];
    root.traverse(o => {
        const dict = o.morphTargetDictionary;
        if (!dict || !o.morphTargetInfluences) {
            return;
        }
        const at = {};
        for (const s of Shapes) {
            if (undefined !== dict[VrcKeys[s]]) {
                at[s] = dict[VrcKeys[s]];
            }
        }
        if (Object.keys(at).length) {
            out.push({ mesh: o, at });
        }
    });
    return out;
}

//  |weights| (null: closed) on a figure: its VRM's expressions, else its
//  meshes' VRChat keys
export function applyMouth(vrm, meshes, weights) {
    const w = weights || {};
    if (vrm && vrm.expressionManager) {
        for (const s of Shapes) {
            vrm.expressionManager.setValue(s, Math.min(1, Math.max(0, w[s] || 0)));
        }
        return;
    }
    for (const { mesh, at } of meshes || []) {
        for (const s of Shapes) {
            if (undefined !== at[s]) {
                mesh.morphTargetInfluences[at[s]] = Math.min(1, Math.max(0, w[s] || 0));
            }
        }
    }
}
