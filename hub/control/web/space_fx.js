//  The 3D view's effects at High detail (build_looks_content.md §15):
//
//  - selective glow: only what its material says glows (its emissive
//    colour and picture: lamps, screens, neon) blooms, however bright
//    anything else is lit. The scene is drawn a second time with every
//    material swapped for its glow (black for one that has none), blurred
//    (three.js's UnrealBloomPass), and added over the frame;
//  - soft shadows in corners and under things (ambient occlusion, three's
//    GTAOPass), drawn from the frame's depth and normals.
//
//  Both draw the scene in materials of their own, which are cut out where the
//  things' are (twigs, grass and wire painted on flat cards): else each card
//  shows as a sheet in the air (the owner's dead tree, 2026-12-27). Thin
//  ones, seen from both sides or marked so, are left out of the corner
//  shadows: a blade has no corner, and shaded all near it in its card's shape.
//
//  Then three's OutputPass: the renderer's tone mapping and colour space,
//  as a plain draw would have them. Everything here is three.js's own,
//  copied into vendor/three from the same release (see its README).

import { Color, DoubleSide, HalfFloatType, Material, MeshBasicMaterial, MeshNormalMaterial, ShaderMaterial, Vector2, WebGLRenderTarget } from '../vendor/three/build/three.module.js';
import { EffectComposer } from '../vendor/three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from '../vendor/three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from '../vendor/three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from '../vendor/three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from '../vendor/three/examples/jsm/postprocessing/OutputPass.js';

//  the glow's strength and spread; the corner shadows' reach, in metres
const GlowStrength = 0.6;
const GlowRadius = 0.15;
const ShadowReach = 0.5;

const Black = new Color(0x000000);

//  whether |m| is cut out by its picture
const isCut = m => !!(m && m.map && m.alphaTest > 0);

//  whether what is cut out is thin, blades or twigs: seen from both sides, or
//  marked in its model (its material's extras, thin: true)
const isThin = m => isCut(m) && (DoubleSide === m.side || true === m.userData.thin);

//  drawn nowhere
const Unseen = Object.assign(new Material(), { visible: false });

//  The way |m|'s surface faces, for the corner shadows, cut out as |m| is
//  (MeshNormalMaterial takes no picture)
export function cutNormals(m) {
    const n = new MeshNormalMaterial({ side: m.side });
    //  drawn as itself while the pass puts its own material on all else
    n.allowOverride = false;
    n.onBeforeCompile = shader => {
        shader.uniforms.cutMap = { value: m.map };
        shader.uniforms.cutAt = { value: m.map.matrix };
        shader.uniforms.cutBelow = { value: m.alphaTest / (m.opacity || 1) };
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nuniform mat3 cutAt;\nvarying vec2 vCut;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCut = (cutAt * vec3(uv, 1.0)).xy;');
        shader.fragmentShader = shader.fragmentShader
            .replace('void main() {', 'uniform sampler2D cutMap;\nuniform float cutBelow;\nvarying vec2 vCut;\nvoid main() {\nif (texture2D(cutMap, vCut).a < cutBelow) discard;');
    };
    n.customProgramCacheKey = () => 'cut';
    return n;
}

export class Effects {
    //  |smooth|: samples a dot, for its edges (0, as drawn); |corners|,
    //  |cornerDots|: samples for a corner's shadow, and the share of the
    //  dots they're worked out at
    constructor(renderer, scene, camera, { smooth = 0, corners = 16, cornerDots = 1 } = {}) {
        this.renderer = renderer;
        this.scene = scene;
        this.camera = camera;
        //  each material's glow, made once: its emissive as unlit colour
        this.glows = new WeakMap();
        this.black = new MeshBasicMaterial({ color: 0x000000 });
        //  and, for one cut out, the way it faces
        this.facings = new WeakMap();
        const size = this.size();

        this.glowComposer = new EffectComposer(renderer);
        this.glowComposer.renderToScreen = false;
        this.glowComposer.addPass(new RenderPass(scene, camera));
        this.bloom = new UnrealBloomPass(new Vector2(size.x, size.y), GlowStrength, GlowRadius, 0);
        this.glowComposer.addPass(this.bloom);

        this.composer = new EffectComposer(renderer, smooth ? new WebGLRenderTarget(size.x, size.y, { type: HalfFloatType, samples: smooth }) : undefined);
        this.composer.addPass(new RenderPass(scene, camera));
        this.corners = new GTAOPass(scene, camera, size.x, size.y);
        this.corners.updateGtaoMaterial({ radius: ShadowReach, distanceFallOff: 1, thickness: 1, scale: 1, samples: corners });
        //  the shadows worked out from solid things only: names, lines and
        //  points (drawn over everything, or as thin as a line) hidden
        //  while the pass reads the scene's depth, then shown again
        const cornersSize = this.corners.setSize.bind(this.corners);
        this.corners.setSize = (w, h) => cornersSize(Math.ceil(w * cornerDots), Math.ceil(h * cornerDots));
        const cornersRender = this.corners.render.bind(this.corners);
        this.corners.render = (...args) => {
            const hidden = [];
            scene.traverseVisible(o => {
                if (o.isSprite || o.isLine || o.isPoints) {
                    hidden.push(o);
                }
            });
            for (const o of hidden) {
                o.visible = false;
            }
            const swapped = this.swap(scene, m => this.facingOf(m));
            cornersRender(...args);
            for (const [o, m] of swapped) {
                o.material = m;
            }
            for (const o of hidden) {
                o.visible = true;
            }
        };
        this.composer.addPass(this.corners);
        this.composer.addPass(
            new ShaderPass(
                new ShaderMaterial({
                    uniforms: { baseTexture: { value: null }, glowTexture: { value: this.glowComposer.renderTarget2.texture } },
                    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
                    fragmentShader:
                        'uniform sampler2D baseTexture; uniform sampler2D glowTexture; varying vec2 vUv; void main() { gl_FragColor = texture2D(baseTexture, vUv) + texture2D(glowTexture, vUv); }',
                }),
                'baseTexture'
            )
        );
        this.composer.addPass(new OutputPass());
    }

    //  Every mesh's material changed by |to|: those changed, with what they had
    swap(scene, to) {
        const swapped = [];
        scene.traverseVisible(o => {
            if (!o.isMesh) {
                return;
            }
            const many = Array.isArray(o.material);
            const now = many ? o.material.map(to) : to(o.material);
            if (many ? now.some((m, i) => m !== o.material[i]) : now !== o.material) {
                swapped.push([o, o.material]);
                o.material = now;
            }
        });
        return swapped;
    }

    //  |m| as the corner shadows are worked out from it
    facingOf(m) {
        if (!isCut(m)) {
            return m;
        }
        if (isThin(m)) {
            return Unseen;
        }
        let n = this.facings.get(m);
        if (!n) {
            n = cutNormals(m);
            this.facings.set(m, n);
        }
        return n;
    }

    size() {
        const v = new Vector2();
        return this.renderer.getSize(v);
    }

    //  the view's new size, in its own pixels (the renderer's pixel ratio
    //  applied by the composers)
    setSize(w, h) {
        this.glowComposer.setPixelRatio(this.renderer.getPixelRatio());
        this.composer.setPixelRatio(this.renderer.getPixelRatio());
        this.glowComposer.setSize(w, h);
        this.composer.setSize(w, h);
    }

    //  |m|'s glow: its emissive colour (times its strength, and how much of
    //  it glows, userData.glow) and picture, unlit; black for a material with none
    glowOf(m) {
        let g = this.glows.get(m);
        if (!g) {
            const e = m.emissive && m.emissive.isColor ? m.emissive.clone().multiplyScalar((m.emissiveIntensity ?? 1) * (m.userData.glow ?? 1)) : null;
            g =
                e && e.r + e.g + e.b > 0.001
                    ? new MeshBasicMaterial({
                          color: e,
                          map: m.emissiveMap || null,
                          side: m.side,
                          transparent: m.transparent,
                          opacity: m.opacity,
                          alphaTest: m.alphaTest,
                      })
                    : isCut(m)
                      ? new MeshBasicMaterial({ color: 0x000000, map: m.map, side: m.side, transparent: m.transparent, opacity: m.opacity, alphaTest: m.alphaTest })
                      : this.black;
            this.glows.set(m, g);
        }
        return g;
    }

    //  A frame: the glow drawn first (everything swapped for its glow,
    //  lines and labels hidden, on black), then the frame with its
    //  corner shadows and the glow added
    render() {
        const scene = this.scene;
        const swapped = this.swap(scene, m => this.glowOf(m));
        const hidden = [];
        scene.traverseVisible(o => {
            if (o.isSprite || o.isLine || o.isPoints) {
                hidden.push(o);
            }
        });
        for (const o of hidden) {
            o.visible = false;
        }
        //  (the glows are unlit: the lights and the sky's light are left as
        //  they are, so no material is made again; the sun's shadows aren't
        //  drawn again for them)
        const background = scene.background;
        const shadows = this.renderer.shadowMap.autoUpdate;
        scene.background = Black;
        this.renderer.shadowMap.autoUpdate = false;
        this.glowComposer.render();
        this.renderer.shadowMap.autoUpdate = shadows;
        scene.background = background;
        for (const [o, m] of swapped) {
            o.material = m;
        }
        for (const o of hidden) {
            o.visible = true;
        }
        this.composer.render();
    }

    dispose() {
        this.glowComposer.dispose();
        this.composer.dispose();
        this.bloom.dispose();
        this.corners.dispose();
        this.black.dispose();
    }
}
