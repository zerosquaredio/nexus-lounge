//  The hub's 3D model viewer: shows one .glb model in a page, to be turned,
//  zoomed and played. A plain module the browser runs as it is: no build
//  step, nothing fetched but the model itself (docs/development/
//  build_3d_slice.md, decision 1 and §5). It comes with model_file.js beside
//  it, which reads the model's own description before the 3D library does.
//
//  What it asks of the page's Content-Security-Policy, and nothing more:
//
//      script-src 'self'     this file and the copy of three.js beside it
//                            (../vendor/three), all from the hub's own address
//      connect-src 'self'    the one fetch of the model file (and of the
//                            KTX2 transcoder's two files)
//      img-src blob:         pictures inside the model: the loader hands each
//                            to an <img> as a blob: address made in the page
//      script-src 'wasm-unsafe-eval', worker-src blob:
//                            KTX2 textures, which only the hub's own lighter
//                            copies of models have (build_asset_levels
//                            decision 10): three.js's loader runs Basis
//                            Universal's transcoder, WebAssembly from the
//                            hub, in workers it makes from blob: addresses
//
//  It needs no style-src: every style it sets goes through an element's
//  style object, which a policy does not govern, and it writes no style
//  attribute and no <style>. This file itself uses no eval, no workers and
//  no WebAssembly; nothing needs 'unsafe-eval'.
//
//  The loader would by itself read those pictures with fetch() where the
//  browser can decode them off the main thread, which needs blob: in
//  connect-src. The viewer tells it to use <img> instead (useImageElements,
//  below), so connect-src stays at 'self'.
//
//  Use:
//
//      import { createModelViewer } from './model_viewer.js';
//      const viewer = createModelViewer(container, '/art/file/<hash>.glb',
//          { stats: element, label: "the model's name", spin: false, backdrop: true });
//      button.addEventListener('click', () => viewer.load());
//      ...
//      viewer.dispose();
//
//  How a gallery shows it (show, build_galleries.md §4): { backdrop
//  ("#rrggbb", on the dark stage), light (0.25 to 2), glow (0 to 3, how
//  strongly its glowing parts glow), spin, animation (a clip's name to
//  start with), view ("front", "three-quarter", "side", "back", "top"),
//  zoom (0.5 to 2: nearer or farther than the whole model in view) },
//  each held to its range here too. Where the page asks for spin, a
//  Spin button turns it off and on; a model may ask to start still (its
//  scene's extras, viewerSpin: false, as fit_model.ts --viewer-still
//  writes: a projector whose own globe turns), the gallery's spin over it.
//
//  A look with options for its wearer (look_options.js): choices: the
//  choices drawn at first; onReady(lookOptions): called once it's drawn,
//  with the options its file gives ([] for none); viewer.choose(choices)
//  draws others. Its parts' colours (look_colours.js) likewise: colours,
//  {part: '#rrggbb'}; onReady's second, its parts by name; and
//  viewer.colour(colours).
//
//  Nothing is fetched or drawn until load() is called. The viewer puts its
//  own elements inside the container (a status line, the canvas, a row of
//  buttons) and takes them out again on dispose(). The container's
//  data-state says where it is: "idle", "loading", "ready", "failed" or
//  "closed". The canvas is see-through, so the page's own background shows
//  behind the model in whatever colours the page has.
//
//  The canvas takes keys (arrows, plus, minus, Home), so a screen reader is
//  told it is an application and passes the keys on. It is named "3D model",
//  with the label after it when the page gives one, and described by a line
//  of key help the viewer keeps hidden beside it. A picture cannot be read
//  out: the page should keep the model's description as text near by.
//
//  Classes for the page to style: model-viewer-status, model-viewer-canvas,
//  model-viewer-keys (the hidden help line), model-viewer-buttons.
//
//  Below the model: a button for each animation and Pause, if it has any,
//  then Reset view (as Home does) and Full screen. Full screen is the
//  browser's own where it lets a page have it; where it doesn't (an
//  iPhone's Safari gives it only to video), the viewer fills the window
//  instead, over the page, until the button is pressed again or Escape.
//  Either way the container's data-expanded is "true" while it lasts.
//  With backdrop, a last button, Light background, sets the container's
//  data-backdrop "dark" (as it starts, unless the page set it) or "light",
//  for the page to colour the stage by (model_files.ts ViewerStyle); kept
//  on the container, so a viewer made again in it keeps it, and never
//  anywhere else (the viewer keeps nothing in the browser).

import {
    AnimationMixer,
    DirectionalLight,
    HemisphereLight,
    LoopRepeat,
    PerspectiveCamera,
    Scene,
    Spherical,
    Vector3,
} from '../vendor/three/build/three.module.js';
import { OrbitControls } from '../vendor/three/examples/jsm/controls/OrbitControls.js';
import { animationLabel } from './model_file.js';
import { recolour } from './look_colours.js';
import { applyOptions, readOptions, readParts } from './look_options.js';
import { freeModel, parseGlb, restingPose } from './model_load.js';
import { backdropButton, fitStage, frameOn, stageRenderer } from './model_stage.js';

//  the camera's angle of view, top to bottom, in degrees
const FieldOfView = 40;
//  one press of an arrow key turns the model this far, in radians
const KeyTurn = Math.PI / 24;
//  one press of + or - moves the camera to this share of its distance
const KeyZoom = 0.85;
//  the frames-per-second figure is the mean of this many latest frames
const FrameWindow = 60;
//  and is written to the page this often, in milliseconds
const StatsEvery = 500;

const Messages = {
    loading: 'Loading the model…',
    failed: 'This model could not be loaded.',
    //  a file not there (404): on a node, most often one changed since the
    //  page was opened, the page naming the file as it was; or its node away
    gone: "This model isn't there as the page knew it: it may have changed since the page was opened, or its node be away. Reload the page to see it as it is now.",
    noWebGL: 'This browser or device cannot show 3D models here.',
    lost: 'The 3D view stopped: the device took its graphics memory back. Load the page again to see the model.',
    name: '3D model',
    keys: 'Arrow keys turn the model, plus and minus zoom, Home puts it back.',
    reset: 'Reset view',
    expand: 'Full screen',
    shrink: 'Exit full screen',
    light: 'Light background',
    spin: 'Spin',
};

//  each viewer's line of key help needs an id of its own in the page
let viewersMade = 0;

//  where the camera starts, by a gallery's view: the way to it from the
//  model (three-quarter is the stage's own, FrameFrom)
const Views = {
    front: new Vector3(0, 0.15, 1).normalize(),
    side: new Vector3(1, 0.15, 0).normalize(),
    back: new Vector3(0, 0.15, -1).normalize(),
    top: new Vector3(0, 1, 0.02).normalize(),
};

//  a gallery's show settings held to their ranges, the rest as the viewer has them
function showOf(given) {
    const g = given && 'object' === typeof given ? given : {};
    const within = (v, lo, hi, d) => ('number' === typeof v && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
    return {
        light: within(g.light, 0.25, 2, 1),
        glow: within(g.glow, 0, 3, 1),
        zoom: within(g.zoom, 0.5, 2, 1),
        spin: 'boolean' === typeof g.spin ? g.spin : undefined,
        animation: 'string' === typeof g.animation && g.animation.length <= 60 ? g.animation : null,
        view: 'string' === typeof g.view && Object.hasOwn(Views, g.view) ? g.view : null,
        backdrop: 'string' === typeof g.backdrop && /^#[0-9a-f]{6}$/i.test(g.backdrop) ? g.backdrop : null,
    };
}

export function createModelViewer(container, url, options = {}) {
    const statsElement = options.stats || null;
    //  the model's name, from the page, for the canvas's spoken name
    const label = typeof options.label === 'string' ? options.label.replace(/\s+/g, ' ').trim() : '';
    const keysId = `model-viewer-keys-${++viewersMade}`;
    const doc = container.ownerDocument;
    const view = doc.defaultView;

    let state = 'idle';
    let abort = null;
    let status = null;
    let canvas = null;
    let keysHelp = null;
    let buttonRow = null;
    let pauseButton = null;
    let expandButton = null;
    let animationButtons = [];
    //  while filling the screen: how, and the styles it replaced
    let expanded = null;
    let renderer = null;
    let scene = null;
    let camera = null;
    let controls = null;
    let spinButton = null;
    let resizeWatch = null;
    let root = null;
    //  how a gallery shows it, held to the ranges it may have
    const show = showOf(options.show);
    //  the options its file gives its wearer (look_options.js), once read
    let lookOptions = [];
    let mixer = null;
    //  a VRM avatar's own (H43): its spring bones and expressions, moved
    //  each frame
    let vrm = null;
    let clips = [];
    let current = -1;
    let playing = false;
    let frameRequest = 0;
    let needsDraw = false;
    let lastTick = 0;
    let lastDrawn = false;
    let frameTimes = [];
    let statsWritten = 0;
    let home = null;
    const figures = { loadMs: null, bytes: null, fps: null, triangles: null, drawCalls: null };

    function setState(next) {
        state = next;
        container.dataset.state = next;
    }

    function say(text) {
        if (!status) {
            status = doc.createElement('p');
            status.className = 'model-viewer-status';
            status.setAttribute('role', 'status');
            container.prepend(status);
        }
        status.textContent = text;
        status.hidden = text === '';
    }

    function writeStats() {
        if (!statsElement) {
            return;
        }
        const parts = [];
        if (figures.loadMs !== null) {
            parts.push(`Loaded in ${Math.round(figures.loadMs)} ms (${Math.ceil(figures.bytes / 1024)} kB).`);
            statsElement.dataset.loadMs = String(Math.round(figures.loadMs));
            statsElement.dataset.bytes = String(figures.bytes);
        }
        if (figures.fps !== null) {
            parts.push(`${Math.round(figures.fps)} frames a second.`);
            statsElement.dataset.fps = figures.fps.toFixed(1);
        }
        if (figures.triangles !== null) {
            parts.push(`${figures.triangles} triangles in ${figures.drawCalls} draw calls.`);
            statsElement.dataset.triangles = String(figures.triangles);
            statsElement.dataset.drawCalls = String(figures.drawCalls);
        }
        statsElement.textContent = parts.join(' ');
    }

    function clearStats() {
        if (!statsElement) {
            return;
        }
        statsElement.textContent = '';
        for (const key of ['loadMs', 'bytes', 'fps', 'triangles', 'drawCalls']) {
            delete statsElement.dataset[key];
        }
    }

    //  the canvas's size on the page, in CSS pixels, to the drawing's size
    function fitToPage() {
        if (!renderer || !canvas) {
            return;
        }
        if (fitStage(renderer, camera)) {
            needsDraw = true;
        }
    }

    //  puts the camera where the whole model fits the view, whatever its size
    //  and wherever its maker put it, and remembers that place for Home
    function frameModel() {
        const at = frameOn(camera, controls, root, Views[show.view] || undefined);
        //  nearer or farther than the whole model in view
        if (1 !== show.zoom) {
            camera.position.sub(at.centre).multiplyScalar(show.zoom).add(at.centre);
            controls.update();
        }
        home = { position: camera.position.clone(), target: at.centre, radius: at.radius };
        needsDraw = true;
    }

    //  the lights are the viewer's own and the same for every model: a soft
    //  light from all round, brighter from above, and one plain white lamp
    function addLights() {
        const sky = new HemisphereLight(0xffffff, 0x8c8c8c, 2.2 * show.light);
        const lamp = new DirectionalLight(0xffffff, 2.4 * show.light);
        lamp.position.set(1.5, 3, 2.5);
        scene.add(sky, lamp);
    }

    function showButtons() {
        for (let index = 0; index < animationButtons.length; index++) {
            animationButtons[index].setAttribute('aria-pressed', index === current ? 'true' : 'false');
        }
        if (pauseButton) {
            pauseButton.textContent = playing ? 'Pause' : 'Play';
        }
    }

    //  starts one animation from its beginning, looping, in place of whichever
    //  was running. With moving false it is put in its first pose and held
    function chooseAnimation(index, moving) {
        mixer.stopAllAction();
        const action = mixer.clipAction(clips[index]);
        action.setLoop(LoopRepeat, Infinity);
        action.reset().play();
        mixer.update(0);
        current = index;
        playing = moving;
        needsDraw = true;
        showButtons();
    }

    //  the camera back where it started, the whole model in view
    function resetView() {
        if (!controls || !home) {
            return;
        }
        camera.position.copy(home.position);
        controls.target.copy(home.target);
        controls.update();
        needsDraw = true;
    }

    //  the styles the viewer sets to fill the screen, and on what
    function fillStyles() {
        return [
            [
                container,
                {
                    position: 'fixed',
                    inset: '0',
                    zIndex: '2147483647',
                    margin: '0',
                    display: 'flex',
                    flexDirection: 'column',
                    boxSizing: 'border-box',
                    padding:
                        'env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)',
                    background: view.getComputedStyle(doc.body).backgroundColor || 'Canvas',
                },
            ],
            [
                canvas,
                {
                    flex: '1 1 0',
                    minHeight: '0',
                    maxHeight: 'none',
                    width: '100%',
                    height: 'auto',
                    aspectRatio: 'auto',
                },
            ],
            [doc.documentElement, { overflow: 'hidden' }],
        ];
    }

    function setStyles(list) {
        const before = [];
        for (const [element, styles] of list) {
            const kept = {};
            for (const [name, value] of Object.entries(styles)) {
                kept[name] = element.style[name];
                element.style[name] = value;
            }
            before.push([element, kept]);
        }
        return before;
    }

    //  fill the screen, or stop filling it
    function expand(on) {
        if (on === !!expanded || !canvas) {
            return;
        }
        if (on) {
            expanded = { native: false, before: setStyles(fillStyles()) };
            container.dataset.expanded = 'true';
            if (doc.fullscreenEnabled && typeof container.requestFullscreen === 'function') {
                expanded.native = true;
                //  refused (no gesture, a policy): it stays filling the window
                container.requestFullscreen().catch(() => {
                    if (expanded) {
                        expanded.native = false;
                    }
                });
            }
            doc.addEventListener('keydown', onEscape);
        } else {
            const was = expanded;
            expanded = null;
            setStyles(was.before);
            delete container.dataset.expanded;
            doc.removeEventListener('keydown', onEscape);
            if (was.native && doc.fullscreenElement === container) {
                doc.exitFullscreen().catch(() => {});
            }
        }
        if (expandButton) {
            expandButton.textContent = on ? Messages.shrink : Messages.expand;
            expandButton.setAttribute('aria-pressed', on ? 'true' : 'false');
        }
        //  once the new size has taken, the camera placed again for its
        //  shape: a view framed for a wide box cuts a model off on a tall one
        view.requestAnimationFrame(() =>
            view.requestAnimationFrame(() => {
                if (controls && root) {
                    fitToPage();
                    frameModel();
                }
            })
        );
        needsDraw = true;
    }

    //  the browser's full screen ended its own way (Escape, a gesture)
    function onFullscreenChange() {
        if (expanded && expanded.native && doc.fullscreenElement !== container) {
            expand(false);
        }
    }

    //  Escape ends filling the window, as it ends the browser's full screen
    function onEscape(event) {
        if (event.key === 'Escape' && expanded && !expanded.native) {
            expand(false);
        }
    }

    function makeButtons() {
        buttonRow = doc.createElement('div');
        buttonRow.className = 'model-viewer-buttons';
        const viewButtons = () => {
            const reset = doc.createElement('button');
            reset.type = 'button';
            reset.textContent = Messages.reset;
            reset.addEventListener('click', resetView);
            expandButton = doc.createElement('button');
            expandButton.type = 'button';
            expandButton.textContent = Messages.expand;
            expandButton.setAttribute('aria-pressed', 'false');
            expandButton.addEventListener('click', () => expand(!expanded));
            buttonRow.append(reset, expandButton);
            if (options.spin) {
                spinButton = doc.createElement('button');
                spinButton.type = 'button';
                spinButton.textContent = Messages.spin;
                spinButton.addEventListener('click', () => {
                    if (controls) {
                        spinning(!controls.autoRotate);
                    }
                });
                buttonRow.append(spinButton);
                spinning(!!(controls && controls.autoRotate));
            }
            if (options.backdrop) {
                buttonRow.append(backdropButton(container, Messages.light));
            }
        };
        if (clips.length === 0) {
            viewButtons();
            container.append(buttonRow);
            return;
        }
        clips.forEach((clip, index) => {
            const button = doc.createElement('button');
            button.type = 'button';
            //  the name is the model maker's own words: shown as text, never
            //  as markup, and never left blank or overlong
            button.textContent = animationLabel(clip.name, index);
            button.addEventListener('click', () => chooseAnimation(index, true));
            animationButtons.push(button);
            buttonRow.append(button);
        });
        pauseButton = doc.createElement('button');
        pauseButton.type = 'button';
        pauseButton.addEventListener('click', () => {
            playing = !playing;
            needsDraw = true;
            showButtons();
        });
        buttonRow.append(pauseButton);
        viewButtons();
        container.append(buttonRow);
    }

    //  the model turning by itself, or not, and its button saying which
    function spinning(on) {
        if (controls) {
            controls.autoRotate = on;
            needsDraw = true;
        }
        if (spinButton) {
            spinButton.setAttribute('aria-pressed', on ? 'true' : 'false');
        }
    }

    //  turning and zooming from the keyboard, done here and not by the
    //  controls, whose own arrow keys slide the view sideways
    function onKey(event) {
        if (!controls || event.altKey || event.ctrlKey || event.metaKey) {
            return;
        }
        const offset = camera.position.clone().sub(controls.target);
        const round = new Spherical().setFromVector3(offset);
        switch (event.key) {
            case 'ArrowLeft':
                round.theta -= KeyTurn;
                break;
            case 'ArrowRight':
                round.theta += KeyTurn;
                break;
            case 'ArrowUp':
                round.phi -= KeyTurn;
                break;
            case 'ArrowDown':
                round.phi += KeyTurn;
                break;
            case '+':
            case '=':
                round.radius *= KeyZoom;
                break;
            case '-':
            case '_':
                round.radius /= KeyZoom;
                break;
            case 'Home':
                resetView();
                event.preventDefault();
                return;
            default:
                return;
        }
        event.preventDefault();
        round.makeSafe();
        round.radius = Math.min(Math.max(round.radius, controls.minDistance), controls.maxDistance);
        camera.position.copy(controls.target).add(offset.setFromSpherical(round));
        controls.update();
        needsDraw = true;
    }

    //  one turn of the browser's drawing clock. The scene is drawn again only
    //  when something moved, so a still model costs nothing while it is left
    //  alone; the frames-per-second figure counts only frames drawn back to back
    function tick(now) {
        frameRequest = view.requestAnimationFrame(tick);
        const elapsed = lastTick === 0 ? 0 : now - lastTick;
        lastTick = now;
        if (playing && mixer) {
            //  a tab left in the background comes back with one very long
            //  step, which is not played out
            mixer.update(Math.min(elapsed, 250) / 1000);
            needsDraw = true;
        }
        if (vrm) {
            vrm.update(Math.min(elapsed, 250) / 1000);
            needsDraw = true;
        }
        controls.update();
        if (!needsDraw) {
            lastDrawn = false;
            return;
        }
        needsDraw = false;
        renderer.render(scene, camera);
        if (lastDrawn && elapsed > 0) {
            frameTimes.push(elapsed);
            if (frameTimes.length > FrameWindow) {
                frameTimes.shift();
            }
        }
        lastDrawn = true;
        figures.triangles = renderer.info.render.triangles;
        figures.drawCalls = renderer.info.render.calls;
        if (now - statsWritten >= StatsEvery) {
            statsWritten = now;
            if (frameTimes.length >= 5) {
                const mean = frameTimes.reduce((sum, time) => sum + time, 0) / frameTimes.length;
                figures.fps = 1000 / mean;
            }
            writeStats();
        }
    }

    function onContextLost() {
        //  not asked to come back: the model's data went with it, and the
        //  person can load the page again
        release();
        setState('failed');
        say(Messages.lost);
    }

    //  frees everything the viewer holds, leaving only the status line
    function release() {
        if (expanded) {
            expand(false);
        }
        doc.removeEventListener('fullscreenchange', onFullscreenChange);
        if (abort) {
            abort.abort();
            abort = null;
        }
        if (frameRequest) {
            view.cancelAnimationFrame(frameRequest);
            frameRequest = 0;
        }
        if (resizeWatch) {
            resizeWatch.disconnect();
            resizeWatch = null;
        }
        if (mixer) {
            mixer.stopAllAction();
            if (root) {
                mixer.uncacheRoot(root);
            }
            mixer = null;
        }
        vrm = null;
        if (root) {
            freeModel(root);
            root = null;
        }
        if (controls) {
            controls.dispose();
            controls = null;
        }
        if (canvas) {
            canvas.removeEventListener('webglcontextlost', onContextLost);
            canvas.removeEventListener('keydown', onKey);
        }
        if (renderer) {
            renderer.dispose();
            //  gives the graphics memory back now, not when the page goes
            if (!renderer.getContext().isContextLost()) {
                renderer.forceContextLoss();
            }
            renderer = null;
        }
        if (canvas) {
            canvas.remove();
            canvas = null;
        }
        if (keysHelp) {
            keysHelp.remove();
            keysHelp = null;
        }
        if (buttonRow) {
            buttonRow.remove();
            buttonRow = null;
            spinButton = null;
        }
        pauseButton = null;
        expandButton = null;
        animationButtons = [];
        scene = null;
        camera = null;
        clips = [];
        current = -1;
        playing = false;
        needsDraw = false;
        lastTick = 0;
        lastDrawn = false;
        frameTimes = [];
        home = null;
    }

    function fail(message, error) {
        release();
        setState('failed');
        say(message);
        if (error) {
            console.error('model viewer:', error);
        }
    }

    function makeCanvas() {
        canvas = doc.createElement('canvas');
        canvas.className = 'model-viewer-canvas';
        canvas.tabIndex = 0;
        //  not role "img": a screen reader keeps the arrow keys for itself
        //  over a picture, and here they turn the model
        canvas.setAttribute('role', 'application');
        canvas.setAttribute('aria-label', label === '' ? Messages.name : `${Messages.name}: ${label}`);
        canvas.setAttribute('aria-describedby', keysId);
        //  set through the style object, which needs no style-src. A page's
        //  own stylesheet can give the canvas another shape with !important
        canvas.style.display = 'none';
        canvas.style.width = '100%';
        canvas.style.aspectRatio = '4 / 3';
        canvas.style.maxHeight = '80vh';
        //  hidden, and still read out as the canvas's description
        keysHelp = doc.createElement('p');
        keysHelp.id = keysId;
        keysHelp.className = 'model-viewer-keys';
        keysHelp.hidden = true;
        keysHelp.textContent = Messages.keys;
        container.append(canvas, keysHelp);
    }

    async function load() {
        if (state !== 'idle' && state !== 'failed') {
            return;
        }
        release();
        setState('loading');
        say(Messages.loading);
        clearStats();
        const started = view.performance.now();
        abort = new AbortController();
        const signal = abort.signal;

        makeCanvas();
        try {
            //  see-through: the page's stage shows behind the model
            renderer = stageRenderer(canvas);
        } catch (error) {
            fail(Messages.noWebGL, error);
            return;
        }
        canvas.addEventListener('webglcontextlost', onContextLost);

        let gltf;
        let bytes;
        try {
            const response = await view.fetch(url, {
                signal,
                credentials: 'same-origin',
                redirect: 'error',
            });
            if (404 === response.status) {
                fail(Messages.gone, new Error("the model's address answered 404"));
                return;
            }
            if (!response.ok) {
                throw new Error(`the model's address answered ${response.status}`);
            }
            const data = await response.arrayBuffer();
            bytes = data.byteLength;
            //  checked for addresses outside the file, twice (model_load.js)
            gltf = await parseGlb(data);
        } catch (error) {
            if (signal.aborted) {
                return;
            }
            fail(Messages.failed, error);
            return;
        }
        if (signal.aborted) {
            //  disposed, or the graphics context lost, while the model was read
            if (gltf && gltf.scene) {
                freeModel(gltf.scene);
            }
            return;
        }
        abort = null;

        //  the model is read; now it is set up and drawn. Anything that goes
        //  wrong here ends the same way as a model that could not be read,
        //  and not with the page left saying "Loading" for ever
        try {
            scene = new Scene();
            camera = new PerspectiveCamera(FieldOfView, 4 / 3, 0.1, 100);
            root = gltf.scene || new Scene();
            scene.add(root);
            //  as its wearer chose, where the page says (options.choices)
            lookOptions = readOptions(gltf.userData);
            applyOptions(root, lookOptions, options.choices);
            if (options.colours) {
                recolour(root, options.colours);
            }
            //  its glowing parts as strong as the gallery says
            if (1 !== show.glow) {
                root.traverse(o => {
                    for (const m of o.isMesh ? [].concat(o.material) : []) {
                        if (m && 'emissiveIntensity' in m) {
                            m.emissiveIntensity *= show.glow;
                        }
                    }
                });
            }
            //  behind it, on the dark stage, the gallery's colour
            //  (and the last model's taken away: the container is reused)
            if (show.backdrop) {
                container.style.setProperty('--stage-backdrop', show.backdrop);
            } else {
                container.style.removeProperty('--stage-backdrop');
            }
            addLights();

            const stillness = view.matchMedia('(prefers-reduced-motion: reduce)').matches;
            controls = new OrbitControls(camera, canvas);
            //  the view glides to a stop after a drag, except for people who have
            //  asked their device for less motion
            controls.enableDamping = !stillness;
            //  turning slowly by itself, where the page asks (a stage to
            //  choose from), until it's dragged or its Spin button pressed;
            //  not at first for a model that asks to start still, nor for
            //  those who've asked for less motion (the button still theirs)
            const still = gltf.scene && gltf.scene.userData && false === gltf.scene.userData.viewerSpin;
            controls.autoRotateSpeed = 1.5;
            controls.autoRotate = !!(undefined === show.spin ? options.spin && !still : show.spin) && !stillness;
            controls.addEventListener('start', () => {
                spinning(false);
            });
            controls.addEventListener('change', () => {
                needsDraw = true;
            });

            canvas.style.display = 'block';
            fitToPage();
            frameModel();
            resizeWatch = new view.ResizeObserver(fitToPage);
            resizeWatch.observe(canvas);
            canvas.addEventListener('keydown', onKey);

            clips = gltf.animations || [];
            if (clips.length > 0) {
                mixer = new AnimationMixer(root);
            }
            vrm = (gltf.userData && gltf.userData.vrm) || null;
            if (vrm && !clips.length) {
                restingPose(vrm);
            }
            makeButtons();
            doc.addEventListener('fullscreenchange', onFullscreenChange);
            if (clips.length > 0) {
                //  the one the gallery names, else idle, else the first
                const named = show.animation ? clips.findIndex(clip => clip.name === show.animation) : -1;
                const idle = clips.findIndex(clip => clip.name === 'idle');
                chooseAnimation(named >= 0 ? named : idle === -1 ? 0 : idle, !stillness);
            }

            //  the first picture, so the load time counts the model being on screen
            renderer.render(scene, camera);
            figures.loadMs = view.performance.now() - started;
            figures.bytes = bytes;
            figures.fps = null;
            figures.triangles = renderer.info.render.triangles;
            figures.drawCalls = renderer.info.render.calls;
            writeStats();
            say('');
            setState('ready');
            frameRequest = view.requestAnimationFrame(tick);
            if (options.onReady) {
                options.onReady(lookOptions, readParts(gltf.parser && gltf.parser.json.materials));
            }
        } catch (error) {
            if (!root && gltf.scene) {
                freeModel(gltf.scene);
            }
            fail(Messages.failed, error);
        }
    }

    function dispose() {
        release();
        if (status) {
            status.remove();
            status = null;
        }
        clearStats();
        setState('closed');
    }

    setState('idle');
    return {
        load,
        dispose,
        //  what was measured, for the trials: load time in milliseconds, the
        //  file's size, frames a second, and what the last frame drew
        figures: () => ({ ...figures }),
        state: () => state,
        //  the options its file gives (none before it's read), and choices
        //  of them drawn
        lookOptions: () => lookOptions,
        choose: chosen => applyOptions(root, lookOptions, chosen),
        colour: colours => recolour(root, colours),
    };
}
