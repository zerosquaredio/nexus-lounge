//  The hub's lighter copies, side by side with their originals, to look at
//  from every side (build_asset_levels.md §10): a page on this computer
//  showing each model as the hub would take it for `3d` and the copy it
//  would make for `3d-low`, one camera turning both, with the figures of
//  each. The share of triangles and the pictures' side can be changed on
//  the page, and the copy is made again (as the hub makes it: cutdown.ts,
//  checked as the hub's own).
//
//      node looks/tools/cut_preview.ts [--port 8930] <model.glb or folder> ...
//
//  then open http://127.0.0.1:8930/. Nothing leaves this computer; the
//  page is served to this computer alone.

import { createServer } from 'node:http';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cutInWorker } from '../../src/hub_cuts.ts';
import { checkGlb, hubCopyBudget, type ModelFigures } from '../../src/gltf.ts';
import { DefaultBudgets } from '../../src/levels.ts';

const control = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
let port = 8930;
const paths: string[] = [];
for (let i = 0; i < args.length; i++) {
    if ('--port' === args[i]) {
        port = Number(args[++i]);
    } else {
        paths.push(resolve(args[i]!));
    }
}
if (0 === paths.length) {
    console.error('usage: node looks/tools/cut_preview.ts [--port 8930] <model.glb or folder> ...');
    process.exit(2);
}

//  every .glb named, or in a folder named (not below it)
const files = paths.flatMap(p => (statSync(p).isDirectory() ? readdirSync(p).filter(f => f.toLowerCase().endsWith('.glb')).map(f => join(p, f)) : [p]));

interface Model {
    name: string;
    original?: Buffer;
    figures?: ModelFigures;
    refused?: string;
}
const models: Model[] = files.map(file => {
    const name = basename(file);
    try {
        //  as the hub takes a model made for `3d`
        const checked = checkGlb(readFileSync(file), hubCopyBudget('3d', 64 * 1024 * 1024));
        return { name, original: checked.cleaned, figures: checked.measured };
    } catch (e) {
        return { name, refused: (e as Error).message };
    }
});
console.log(`${models.length} models: ${models.filter(m => m.refused).length} the hub wouldn't take`);

//  the copies made so far, by model, triangles and side
const cuts = new Map<string, Promise<{ glb: Buffer | null; figures: ModelFigures | null; ms: number; note: string }>>();
function cut(i: number, triangles: number, side: number) {
    const key = `${i}:${triangles}:${side}`;
    let c = cuts.get(key);
    if (!c) {
        c = (async () => {
            const started = performance.now();
            //  in a worker, as the hub makes them, so the page is served meanwhile
            const made = await cutInWorker(models[i]!.original!, { triangles, textureSide: side }, 600_000);
            const ms = Math.round(performance.now() - started);
            if ('error' in made) {
                return { glb: null, figures: null, ms, note: `no copy: ${made.error}` };
            }
            if ('fits' in made) {
                return { glb: null, figures: null, ms, note: 'already within: the hub makes no copy, and Low draws the original' };
            }
            try {
                const checked = checkGlb(made.glb, hubCopyBudget('3d-low', 1024 * 1024 * 1024));
                return { glb: checked.cleaned, figures: checked.measured, ms, note: '' };
            } catch (e) {
                return { glb: null, figures: null, ms, note: `the copy failed the hub's check: ${(e as Error).message}` };
            }
        })();
        cuts.set(key, c);
    }
    return c;
}

const vendor = join(control, 'vendor', 'three');
const types: Record<string, string> = { js: 'text/javascript; charset=utf-8', wasm: 'application/wasm' };

createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const send = (status: number, type: string, body: string | Buffer, headers: Record<string, string> = {}) => {
        res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', ...headers });
        res.end(body);
    };
    try {
        if ('/' === url.pathname) {
            return send(200, 'text/html; charset=utf-8', Page);
        }
        if ('/models' === url.pathname) {
            return send(200, 'application/json', JSON.stringify({ models: models.map(m => ({ name: m.name, figures: m.figures ?? null, refused: m.refused ?? null })), budgets: DefaultBudgets['3d-low'] }));
        }
        const original = /^\/original\/(\d+)$/.exec(url.pathname);
        if (original && models[Number(original[1])]?.original) {
            return send(200, 'model/gltf-binary', models[Number(original[1])]!.original!);
        }
        const copy = /^\/copy\/(\d+)$/.exec(url.pathname);
        if (copy && models[Number(copy[1])]?.original) {
            const triangles = Math.max(1, Number(url.searchParams.get('triangles')) || 5000);
            const side = Math.max(4, Number(url.searchParams.get('side')) || 1024);
            const c = await cut(Number(copy[1]), triangles, side);
            const about = JSON.stringify({ figures: c.figures, ms: c.ms, note: c.note });
            return c.glb ? send(200, 'model/gltf-binary', c.glb, { 'X-Copy': encodeURIComponent(about) }) : send(204, 'text/plain', '', { 'X-Copy': encodeURIComponent(about) });
        }
        //  the copy of three.js, as the hub serves it
        const v = /^\/vendor\/three\/([a-zA-Z0-9_./-]+\.(js|wasm))$/.exec(url.pathname);
        if (v && !v[1]!.includes('..')) {
            return send(200, types[v[2]!]!, readFileSync(join(vendor, ...v[1]!.split('/'))));
        }
        send(404, 'text/plain', 'not here');
    } catch (e) {
        send(500, 'text/plain', (e as Error).message);
    }
}).listen(port, '127.0.0.1', () => console.log(`open http://127.0.0.1:${port}/`));

const Page = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>The hub's lighter copies</title>
<style>
  body { margin: 0; font: 14px system-ui, sans-serif; display: grid; grid-template-columns: 240px 1fr; height: 100vh; background: #1d1f22; color: #ddd; }
  nav { overflow: auto; border-right: 1px solid #333; }
  nav button { display: block; width: 100%; text-align: left; padding: 6px 10px; background: none; border: 0; color: inherit; cursor: pointer; font: inherit; }
  nav button.on { background: #2e4d6b; }
  nav button .dim, .dim { color: #888; font-size: 12px; }
  main { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; min-width: 0; height: 100vh; }
  .bar { padding: 8px; display: flex; flex-wrap: wrap; gap: 10px; align-items: center; border-bottom: 1px solid #333; }
  .bar label { display: flex; gap: 4px; align-items: center; }
  .bar input[type=number] { width: 80px; }
  #views { display: grid; grid-template-columns: 1fr 1fr; min-height: 0; position: relative; }
  #views canvas { width: 100%; height: 100%; display: block; }
  .view { position: relative; min-height: 0; border-right: 1px solid #333; }
  .view h2 { position: absolute; margin: 0; top: 6px; left: 10px; font-size: 14px; font-weight: 600; pointer-events: none; }
  #grab { position: absolute; inset: 0; cursor: grab; }
  .figs { display: grid; grid-template-columns: 1fr 1fr; border-top: 1px solid #333; }
  .figs div { padding: 8px 10px; white-space: pre-wrap; font: 12px ui-monospace, monospace; }
</style></head><body>
<nav id="list"></nav>
<main>
  <div class="bar">
    <label>Share <select id="cls"><option value="person">a person</option><option value="object">an object</option><option value="room">a room</option><option value="custom">custom</option></select></label>
    <label>Triangles <input id="tris" type="number" min="1"></label>
    <label>Picture side <select id="side"><option>128</option><option>256</option><option>512</option><option selected>1024</option><option>2048</option></select></label>
    <button id="make">Make the copy</button>
    <span class="dim">|</span>
    <button data-look="front">Front</button><button data-look="right">Right</button><button data-look="back">Back</button><button data-look="left">Left</button><button data-look="top">Top</button><button data-look="under">Under</button>
    <label><input id="spin" type="checkbox"> Turn</label>
    <label><input id="wire" type="checkbox"> Wireframe</label>
    <label><input id="env" type="checkbox" checked> Soft light (Medium)</label>
    <label>Moving <select id="anim"><option value="">still</option></select></label>
  </div>
  <div id="views">
    <div class="view"><canvas id="a"></canvas><h2>As made (3d)</h2></div>
    <div class="view"><canvas id="b"></canvas><h2 id="bTitle">The hub's copy (3d-low)</h2></div>
    <div id="grab"></div>
  </div>
  <div class="figs"><div id="fa"></div><div id="fb"></div></div>
</main>
<script type="module">
import * as THREE from '/vendor/three/build/three.module.js';
import { GLTFLoader } from '/vendor/three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from '/vendor/three/examples/jsm/loaders/KTX2Loader.js';
import { OrbitControls } from '/vendor/three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from '/vendor/three/examples/jsm/environments/RoomEnvironment.js';

const $ = id => document.getElementById(id);
const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 1000);
const controls = new OrbitControls(camera, $('grab'));
controls.enableDamping = true;
const sides = ['a', 'b'].map(id => {
  const renderer = new THREE.WebGLRenderer({ canvas: $(id), antialias: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x2a2d31);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x404060, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 2); sun.position.set(3, 5, 4); scene.add(sun);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  return { renderer, scene, model: null, mixer: null, clips: [] };
});
const ktx2 = new KTX2Loader().setTranscoderPath('/vendor/three/examples/jsm/libs/basis/').detectSupport(sides[1].renderer);
const loader = new GLTFLoader().setKTX2Loader(ktx2);

let data, current = -1;
const figs = (f, extra) => f ? [
  'triangles   ' + f.triangles.toLocaleString(),
  'draw calls  ' + f.drawCalls,
  'file        ' + (f.bytes / 1048576).toFixed(2) + ' MB',
  'pictures    ' + (f.textureBytes / 1048576).toFixed(2) + ' MB, largest side ' + f.maxTextureSide,
  'bones       ' + f.bones,
].join('\\n') + (extra ? '\\n' + extra : '') : (extra || '');

function frame(model) {
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3()).length() || 1;
  const centre = box.getCenter(new THREE.Vector3());
  controls.target.copy(centre);
  camera.near = size / 100; camera.far = size * 100; camera.updateProjectionMatrix();
  return { centre, size };
}
let framing = null;
function look(where) {
  if (!framing) return;
  const d = framing.size * 1.1, c = framing.centre;
  const at = { front: [0, 0, d], back: [0, 0, -d], right: [d, 0, 0], left: [-d, 0, 0], top: [0, d, 0.001], under: [0, -d, 0.001] }[where];
  camera.position.set(c.x + at[0], c.y + at[1], c.z + at[2]);
  controls.update();
}

function put(side, gltf) {
  const s = sides[side];
  if (s.model) { s.scene.remove(s.model); }
  s.model = gltf ? gltf.scene : null;
  s.mixer = null; s.clips = gltf ? gltf.animations : [];
  if (s.model) {
    s.scene.add(s.model);
    if (s.clips.length) { s.mixer = new THREE.AnimationMixer(s.model); }
  }
  wire(); animate();
}
function wire() {
  for (const s of sides) s.model?.traverse(o => { for (const m of [].concat(o.material || [])) m.wireframe = $('wire').checked; });
}
function animate() {
  const name = $('anim').value;
  for (const s of sides) {
    if (!s.mixer) continue;
    s.mixer.stopAllAction();
    const clip = s.clips.find(c => c.name === name);
    if (clip) s.mixer.clipAction(clip).play();
  }
}

async function show(i) {
  current = i;
  document.querySelectorAll('nav button').forEach((b, n) => b.classList.toggle('on', n === i));
  const m = data.models[i];
  put(0, null); put(1, null);
  $('fa').textContent = m.refused ? 'The hub would not take it: ' + m.refused : figs(m.figures);
  $('fb').textContent = '';
  if (m.refused) return;
  const gltf = await loader.loadAsync('/original/' + i);
  if (i !== current) return; //  another chosen meanwhile
  put(0, gltf);
  $('anim').innerHTML = '<option value="">still</option>' + gltf.animations.map(c => '<option>' + c.name.replace(/[<&]/g, '') + '</option>').join('');
  framing = frame(gltf.scene);
  look('front');
  make();
}

async function make() {
  if (current < 0 || data.models[current].refused) return;
  const i = current;
  $('fb').textContent = 'making the copy… (a few seconds for each picture)';
  const r = await fetch('/copy/' + i + '?triangles=' + $('tris').value + '&side=' + $('side').value);
  const about = JSON.parse(decodeURIComponent(r.headers.get('X-Copy') || '%7B%7D'));
  if (i !== current) return;
  const before = data.models[i].figures.triangles;
  if (204 === r.status) {
    put(1, null);
    $('fb').textContent = about.note + ' (' + about.ms + ' ms)';
    return;
  }
  const gltf = await loader.parseAsync(await r.arrayBuffer(), '');
  put(1, gltf);
  $('fb').textContent = figs(about.figures, Math.round(100 * about.figures.triangles / before) + '% of the triangles, made in ' + about.ms + ' ms; the share was ' + Number($('tris').value).toLocaleString());
}

function share() {
  const c = $('cls').value;
  if ('custom' !== c) $('tris').value = data.budgets[c];
}
$('cls').onchange = () => { share(); make(); };
$('tris').onchange = () => { $('cls').value = 'custom'; make(); };
$('side').onchange = make;
$('make').onclick = make;
$('wire').onchange = wire;
$('anim').onchange = animate;
$('env').onchange = () => sides.forEach(s => { s.scene.environmentIntensity = $('env').checked ? 1 : 0; });
document.querySelectorAll('[data-look]').forEach(b => b.onclick = () => look(b.dataset.look));

data = await (await fetch('/models')).json();
$('side').value = String(data.budgets.textureSide);
share();
data.models.forEach((m, i) => {
  const b = document.createElement('button');
  b.innerHTML = m.name.replace(/[<&]/g, '') + '<br><span class="dim">' + (m.refused ? 'not taken' : m.figures.triangles.toLocaleString() + ' triangles, ' + (m.figures.maxTextureSide ? m.figures.maxTextureSide + ' px' : 'no pictures')) + '</span>';
  b.onclick = () => show(i);
  $('list').append(b);
});

const clock = new THREE.Timer();
(function tick() {
  requestAnimationFrame(tick);
  clock.update();
  const dt = clock.getDelta();
  controls.autoRotate = $('spin').checked;
  controls.update();
  for (const s of sides) {
    const c = s.renderer.domElement;
    if (c.width !== c.clientWidth * s.renderer.getPixelRatio()) s.renderer.setSize(c.clientWidth, c.clientHeight, false);
    camera.aspect = c.clientWidth / Math.max(1, c.clientHeight);
    camera.updateProjectionMatrix();
    s.mixer?.update(dt);
    s.renderer.render(s.scene, camera);
  }
})();
if (data.models.length) show(0);
</script></body></html>`;
