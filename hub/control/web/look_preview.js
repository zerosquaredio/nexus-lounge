//  The preview page (look_preview.ts, build_asset_levels.md decision 11):
//  a look as made and as a viewer at Low gets it, side by side, one camera
//  turning both, with what the hub makes of each. A file tried is sent to
//  the hub (the page's one fetch, to its own address), which answers with
//  its report; a board's look comes with its report in the page. Models are
//  read as everywhere else, through model_load.js and its checks.
//
//  What it asks of the page's Content-Security-Policy is the model page's
//  (model_files.ts modelPagePolicy): connect-src 'self', img-src blob:, and
//  for KTX2 textures (the hub's copies) 'wasm-unsafe-eval' and worker-src
//  blob:.

import {
    AnimationMixer,
    Box3,
    Color,
    DirectionalLight,
    HemisphereLight,
    PerspectiveCamera,
    PMREMGenerator,
    Scene,
    Timer,
    Vector3,
    WebGLRenderer,
} from '../vendor/three/build/three.module.js';
import { OrbitControls } from '../vendor/three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from '../vendor/three/examples/jsm/environments/RoomEnvironment.js';
import { armFit, fetchGlb, fitArms, freeModel, restingPose, sharedClips, useRenderer } from './model_load.js';
import { StageColours } from './model_viewer.js';

const PreviewPath = '/looks/preview';
const $ = id => document.getElementById(id);
const root = $('preview');
const status = $('preview-status');
const bar = root?.querySelector('.preview-bar');
const views = root?.querySelector('.preview-views');

function say(text) {
    status.textContent = text;
}

//  ---- the two views ----

let camera = null;
let controls = null;
let sides = [];
let framing = null;

function setUp() {
    if (sides.length) {
        return true;
    }
    try {
        sides = ['preview-a', 'preview-b'].map(id => {
            const renderer = new WebGLRenderer({ canvas: $(id), antialias: true });
            renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
            const scene = new Scene();
            scene.background = new Color($('preview-backdrop')?.checked ? StageColours.light : StageColours.dark);
            scene.add(new HemisphereLight(0xffffff, 0x404060, 2.2));
            const sun = new DirectionalLight(0xffffff, 2);
            sun.position.set(3, 5, 4);
            scene.add(sun);
            scene.environment = new PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
            return { renderer, scene, model: null, mixer: null, clips: [] };
        });
    } catch {
        say('This browser could not draw 3D.');
        return false;
    }
    //  KTX2 textures, which the hub's copies have
    useRenderer(sides[1].renderer);
    camera = new PerspectiveCamera(40, 1, 0.01, 1000);
    controls = new OrbitControls(camera, views);
    controls.enableDamping = true;
    const timer = new Timer();
    const tick = () => {
        requestAnimationFrame(tick);
        timer.update();
        const dt = timer.getDelta();
        controls.autoRotate = $('preview-turn').checked;
        controls.update();
        for (const s of sides) {
            const c = s.renderer.domElement;
            if (c.width !== Math.floor(c.clientWidth * s.renderer.getPixelRatio())) {
                s.renderer.setSize(c.clientWidth, c.clientHeight, false);
            }
            camera.aspect = c.clientWidth / Math.max(1, c.clientHeight);
            camera.updateProjectionMatrix();
            s.mixer?.update(dt);
            //  the arms fitted to the avatar (model_load.js armFit): turned
            //  out, or its hands on its thighs as it sits, on what a
            //  playing clip just set
            if (s.playing && s.arms) {
                fitArms(s.vrm, s.arms, s.mixer, s.clips);
            }
            s.vrm?.update(dt);
            s.renderer.render(s.scene, camera);
        }
    };
    tick();
    return true;
}

function put(n, gltf) {
    const s = sides[n];
    if (s.model) {
        s.scene.remove(s.model);
        freeModel(s.model);
    }
    s.model = gltf ? gltf.scene : null;
    s.clips = gltf ? gltf.animations : [];
    //  an avatar (H43): its arms down where it has no clips, and its
    //  spring bones moved each frame
    s.vrm = (gltf && gltf.userData && gltf.userData.vrm) || null;
    if (s.vrm && !s.clips.length) {
        restingPose(s.vrm);
    }
    s.mixer = s.model && s.clips.length ? new AnimationMixer(s.model) : null;
    s.arms = s.vrm && gltf.userData.sharedClips ? armFit(s.vrm, s.clips) : null;
    if (s.arms) {
        restingPose(s.vrm);
    }
    s.playing = false;
    if (s.model) {
        s.scene.add(s.model);
    }
    wire();
    animate();
}

function wire() {
    for (const s of sides) {
        s.model?.traverse(o => {
            for (const m of [].concat(o.material || [])) {
                m.wireframe = $('preview-wire').checked;
            }
        });
    }
}

function animate() {
    const name = $('preview-anim').value;
    for (const s of sides) {
        if (s.mixer) {
            s.mixer.stopAllAction();
            const clip = s.clips.find(c => c.name === name);
            if (clip) {
                s.mixer.clipAction(clip).play();
            }
            s.playing = !!clip;
        }
    }
}

function light() {
    for (const s of sides) {
        s.scene.environmentIntensity = $('preview-light').checked ? 1 : 0;
    }
}

//  the stage dark or light (for the visit)
function backdrop() {
    for (const s of sides) {
        s.scene.background = new Color($('preview-backdrop').checked ? StageColours.light : StageColours.dark);
    }
}

function frame(model) {
    const box = new Box3().setFromObject(model);
    const size = box.getSize(new Vector3()).length() || 1;
    const centre = box.getCenter(new Vector3());
    controls.target.copy(centre);
    camera.near = size / 100;
    camera.far = size * 100;
    camera.updateProjectionMatrix();
    framing = { centre, size };
}

const Looks = { front: [0, 0, 1], back: [0, 0, -1], right: [1, 0, 0], left: [-1, 0, 0], top: [0, 1, 0.001], under: [0, -1, 0.001] };
function look(where) {
    if (!framing) {
        return;
    }
    const d = framing.size * 1.1;
    const at = Looks[where];
    camera.position.set(framing.centre.x + at[0] * d, framing.centre.y + at[1] * d, framing.centre.z + at[2] * d);
    controls.update();
}

//  ---- the report ----

const mb = n => (n / 1048576).toFixed(2) + ' MB';
const num = n => Number(n).toLocaleString('en-US');

function list(box, lines) {
    const ul = document.createElement('ul');
    for (const line of lines) {
        const li = document.createElement('li');
        li.textContent = line;
        ul.append(li);
    }
    box.append(ul);
}

function note(box, text) {
    const p = document.createElement('p');
    p.textContent = text;
    box.append(p);
}

//  an avatar's maker's terms (H43 decision 3), as the file gives them
function terms(t) {
    if (!t) {
        return [];
    }
    return [
        'An avatar (VRM ' + t.version + ')' + (t.name ? ', “' + t.name + '”' : '') + (t.authors.length ? ' by ' + t.authors.join(', ') : '') + '; ' + t.licence,
        (t.authorOnly ? 'only its author may wear it' : 'anyone may wear it') + '; ' + (t.redistribution ? 'it may be passed on' : 'it may not be passed on') + '; ' + (t.commercial ? 'commercial use allowed' : 'not for commercial use'),
    ];
}

function figures(f) {
    return [
        num(f.triangles) + ' triangles, ' + num(f.drawCalls) + ' draw call' + (1 === f.drawCalls ? '' : 's'),
        'the file ' + mb(f.bytes) + '; pictures ' + mb(f.textureBytes) + (f.maxTextureSide ? ', the largest ' + num(f.maxTextureSide) + ' a side' : ''),
        num(f.bones) + ' bones; ' + (f.animations.length ? f.animations.length + ' clip' + (1 === f.animations.length ? '' : 's') : 'no clips'),
        ...terms(f.vrm),
    ];
}

async function load(n, url) {
    const { gltf } = await fetchGlb(url);
    //  an avatar with no clips of its own: the hub's shared ones (H43
    //  step e), as the 3D view gives it, to be tried here
    const vrm = gltf.userData && gltf.userData.vrm;
    if (vrm && !gltf.animations.length) {
        restingPose(vrm);
        try {
            gltf.animations = await sharedClips(vrm);
            gltf.userData.sharedClips = true;
        } catch {
            gltf.animations = [];
        }
    }
    put(n, gltf);
    return gltf;
}

async function show(report, title) {
    const fa = $('preview-fa');
    const fb = $('preview-fb');
    fa.replaceChildren();
    fb.replaceChildren();
    if (!setUp()) {
        return;
    }
    bar.hidden = false;
    views.hidden = false;
    put(0, null);
    put(1, null);
    const o = report.original;
    if (o.refused) {
        say((title ? title + ': ' : '') + 'this hub would not take it.');
        note(fa, 'Refused: ' + o.refused + '.');
        note(fb, report.low.none || '');
        return;
    }
    say((title ? title + ': ' : '') + 'as this hub takes it, as made and at Low. Drag to turn, scroll to come nearer.');
    list(fa, figures(o.figures));
    const t = o.figures.vrm;
    if (t && (t.authorOnly || !t.redistribution)) {
        note(fa, (t.authorOnly ? 'Its maker’s terms let only its author wear it' : 'Its maker’s terms don’t let it be passed on') + ': this hub won’t offer it to others, put it in the library, or show it as a board’s look.');
    }
    note(fa, o.over3d.length ? 'Over this hub’s budget as made: ' + o.over3d.join('; ') + '.' : 'Within this hub’s budget as made.');
    const low = report.low;
    if (low.url) {
        list(fb, figures(low.figures));
        note(
            fb,
            'hub' === low.by
                ? 'The hub’s own copy' + (low.cut ? ', from ' + num(low.cut.trianglesBefore) + ' triangles and ' + num(low.cut.drawCallsBefore) + ' draw call' + (1 === low.cut.drawCallsBefore ? '' : 's') + (low.cut.bonesBefore ? ', its ' + num(low.cut.bonesBefore) + ' bones folded to ' + num(low.cut.bonesAfter) : '') : '') + (undefined !== low.seconds ? ', made in ' + low.seconds + ' s' : '') + '.'
                : 'Its maker’s own lighter version.'
        );
    } else if (low.fits) {
        note(fb, 'Light enough already: a viewer at Low draws it as made, and the hub makes no copy.');
    } else if (low.waiting) {
        note(fb, 'The hub is making its copy; look again in a minute.');
    } else if (low.failed) {
        note(fb, 'No lighter version: the hub’s copy failed (' + low.failed + '). A viewer at Low draws it as made.');
    } else {
        note(fb, 'No lighter version: ' + low.none + '.');
    }
    try {
        const gltf = await load(0, o.url);
        frame(gltf.scene);
        look('front');
        const anim = $('preview-anim');
        const keep = anim.value;
        anim.replaceChildren();
        const still = document.createElement('option');
        still.value = '';
        still.textContent = 'still';
        anim.append(still);
        for (const c of gltf.animations) {
            const opt = document.createElement('option');
            opt.value = c.name;
            opt.textContent = (c.name || 'unnamed') + (gltf.userData.sharedClips ? ' (the hub’s)' : '');
            anim.append(opt);
        }
        anim.value = keep;
        if (low.url) {
            await load(1, low.url);
        } else if (low.fits) {
            await load(1, o.url);
        }
        animate();
    } catch (e) {
        say('The model could not be shown: ' + (e && e.message ? e.message : 'it could not be read') + '.');
    }
}

//  ---- trying a file ----

async function tryFile(event) {
    event.preventDefault();
    const file = $('preview-file').files[0];
    if (!file) {
        return;
    }
    say('Checking it and making the hub’s copy (a few seconds for each picture)…');
    let answer;
    try {
        const reply = await fetch(PreviewPath + '?class=' + encodeURIComponent($('preview-class').value), {
            method: 'POST',
            body: file,
            credentials: 'same-origin',
            redirect: 'error',
            headers: { 'Content-Type': 'model/gltf-binary' },
        });
        answer = await reply.json();
        if (!reply.ok) {
            say(answer.error || 'The hub could not look at it just now.');
            return;
        }
    } catch {
        say('The hub could not be reached.');
        return;
    }
    show(answer, file.name);
}

if (root) {
    $('preview-form')?.addEventListener('submit', tryFile);
    for (const b of root.querySelectorAll('[data-look]')) {
        b.addEventListener('click', () => look(b.dataset.look));
    }
    $('preview-wire').addEventListener('change', wire);
    $('preview-anim').addEventListener('change', animate);
    $('preview-light').addEventListener('change', light);
    $('preview-backdrop').addEventListener('change', backdrop);
    if (root.dataset.report) {
        show(JSON.parse(root.dataset.report), root.dataset.title || '');
    }
}
