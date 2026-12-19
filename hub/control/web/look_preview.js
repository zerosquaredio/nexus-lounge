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
    BoxGeometry,
    DirectionalLight,
    EdgesGeometry,
    LineBasicMaterial,
    LineSegments,
    HemisphereLight,
    PerspectiveCamera,
    PMREMGenerator,
    Scene,
    Timer,
} from '../vendor/three/build/three.module.js';
import { OrbitControls } from '../vendor/three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from '../vendor/three/examples/jsm/environments/RoomEnvironment.js';
import { avatarClips, fetchGlb, fitArms, freeModel, restingPose, sharedArmFit } from './model_load.js';
import { backdropButton, fitStage, frameOn, stageRenderer } from './model_stage.js';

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
            //  the stage's (model_stage.js), the page's dark or light behind it;
            //  lit as the world's 3D view is, not as the plain viewer
            const renderer = stageRenderer($(id));
            const scene = new Scene();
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
            fitStage(s.renderer, camera);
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
    s.arms = s.vrm && gltf.userData.sharedClips ? sharedArmFit(s.vrm, gltf.userData.sharedClips, s.clips) : null;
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

//  where the model fits the view (model_stage.js), for the looks from each side
function frame(model) {
    framing = frameOn(camera, controls, model);
}

//  ---- its height (H46) ----

//  A door, for scale: the hub's, 1.4 m wide and 2.3 m tall, as an outline
const Door = { width: 1.4, height: 2.3 };
function doorOutline() {
    const box = new BoxGeometry(Door.width, Door.height, 0.1);
    const door = new LineSegments(new EdgesGeometry(box), new LineBasicMaterial({ color: 0x00ff9f }));
    box.dispose();
    door.position.y = Door.height / 2;
    return door;
}

//  Each side's model as tall as the height given (as made where none), its
//  feet on the floor, and the door beside it; the view framed on both
function sizeAll() {
    const want = Number($('preview-height').value);
    let tall = 0;
    for (const s of sides) {
        if (!s.model) {
            continue;
        }
        s.model.scale.setScalar(1);
        s.model.position.y = 0;
        const natural = new Box3().setFromObject(s.model);
        const height = natural.max.y - natural.min.y;
        const k = want >= 0.1 && want <= 10 && height > 0 ? want / height : 1;
        s.model.scale.setScalar(k);
        s.model.position.y = -natural.min.y * k;
        tall = tall || height * k;
        const right = natural.max.x * k;
        if (!s.door) {
            s.door = doorOutline();
            s.scene.add(s.door);
        }
        s.door.visible = $('preview-door').checked;
        s.door.position.x = right + 0.3 + Door.width / 2;
    }
    $('preview-tall').textContent = tall ? 'Drawn ' + tall.toFixed(2) + ' m tall' + (Number($('preview-height').value) ? ', as given' : ', as made') + '.' : '';
    const s = sides[0];
    if (s && s.model) {
        frame(s.door && s.door.visible ? s.scene : s.model);
    }
}

const Looks = { front: [0, 0, 1], back: [0, 0, -1], right: [1, 0, 0], left: [-1, 0, 0], top: [0, 1, 0.001], under: [0, -1, 0.001] };
function look(where) {
    if (!framing) {
        return;
    }
    const d = framing.distance;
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
    //  an avatar: its own clips and the hub's shared ones for each it
    //  hasn't (H43 step e; 2026-12-18), as the 3D view gives it, to be
    //  tried here
    const vrm = gltf.userData && gltf.userData.vrm;
    if (vrm) {
        if (!gltf.animations.length) {
            restingPose(vrm);
        }
        const made = await avatarClips(vrm, gltf.animations);
        gltf.animations = made.clips;
        gltf.userData.sharedClips = made.shared;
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
            opt.textContent = (c.name || 'unnamed') + ((gltf.userData.sharedClips || []).includes(c) ? ' (the hub’s)' : '');
            anim.append(opt);
        }
        anim.value = keep;
        if (low.url) {
            await load(1, low.url);
        } else if (low.fits) {
            await load(1, o.url);
        }
        animate();
        sizeAll();
        look('front');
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
    $('preview-height').addEventListener('change', () => {
        sizeAll();
        look('front');
    });
    $('preview-door').addEventListener('change', () => {
        sizeAll();
        look('front');
    });
    //  the stage dark or light, as everywhere a model is shown (for the visit)
    bar.append(backdropButton(views));
    if (root.dataset.report) {
        show(JSON.parse(root.dataset.report), root.dataset.title || '');
    }
}
