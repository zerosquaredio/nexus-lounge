//  The 3D view of the world (docs/development/build_3d_view.md): the
//  Doom-style preset of world.md §2.2, the place one is in raised from its
//  plan, people as pictures facing the viewer. A plain module the browser
//  runs as it is, with the hub's copy of three.js beside it; loaded by the
//  map's page only when someone chooses 3D.
//
//  It draws from the map's state and moves by its messages, through the
//  view API alone (web/view_api.js, build_view_host.md step 1: the map
//  page's calls a view may use, given it by the page): one live stream, so
//  the list of who is where and the "you're by" line stay under it. It
//  works out where each thing is by time with the map's own posAt, so both
//  views agree.
//
//  What it asks of the page's Content-Security-Policy: script-src 'self'
//  (this file and three.js), img-src 'self' (people's pictures and boards'
//  emblems, from the hub). No eval, no workers, no WebAssembly; labels are
//  drawn on canvases in the page.
//
//  Use:  const view = start(container, viewApi(page));  ...  view.stop();

import {
    Box3, BufferGeometry, Color, DirectionalLight, Float32BufferAttribute, HemisphereLight, Line,
    LineBasicMaterial, MeshLambertMaterial, MeshStandardMaterial, NeutralToneMapping, NoToneMapping,
    PCFShadowMap, PerspectiveCamera, PMREMGenerator, Quaternion, Raycaster, Scene, TextureLoader, Vector2, Vector3,
    WebGLRenderer,
} from '../vendor/three/build/three.module.js';
import { RoomEnvironment } from '../vendor/three/examples/jsm/environments/RoomEnvironment.js';
import './bone_pick.js';
import { dotsFor, Meter, offersUltra } from './detail_guess.js';
import { fitArms, freeMaterial, freeModel, isShared, useRenderer } from './model_load.js';
import { StageColours } from './model_stage.js';
import { blockHit, solidBlocks, thingBlocks } from './partition.js';
import { outlineOf } from './room_shape.js';
import { Benching } from './space_bench.js';
import { Builder } from './space_build.js';
import { Grab } from './space_grab.js';
import { Fly } from './space_fly.js';
import { Rides } from './space_rides.js';
import { ChessPlay } from './space_chess_play.js';
import {
    DetailNames, drawsAt, flipFrame, IndoorSun,
    isAncestor, isLook, OutdoorSun, Over, PlainLight, ScreenSeen, unseen, WalkHelp, WallHeight,
} from './space_common.js';
import { Cables } from './space_cables.js';
import { Taken } from './space_taken.js';
import { HipDecks } from './space_decks.js';
import { DevTools } from './space_tool.js';
import { Grounds } from './space_ground.js';
import { Effects } from './space_fx.js';
import { Lines } from './space_lines.js';
import { Gateways } from './space_gateways.js';
import { PickPixels, StarSky } from './space_globe.js';
import {
    faces, label, LabelLayer, LabelSizes, NearLabelMetres, PersonLabelScale, tagAt, tagEye, Tags, tagScale,
} from './space_labels.js';
import { StandingPanels } from './space_panel.js';
import { Painting } from './space_paint.js';
import { Textures } from './space_textures.js';
import { People } from './space_people.js';
import { RoomLight } from './space_light.js';
import { RoomMaker } from './space_room.js';
import { CastScreen, Casts } from './space_casts.js';
import { RainScreen, screenParts, showOn } from './space_screens.js';
import { Headset } from './space_vr.js';
import { Wearing } from './space_wear.js';
import { meshBox, Wires } from './space_wires.js';
import { waysOf } from './wire_plan.js';

//  how near a dot over the globe's face must be to be picked, pixels
const FacePickPixels = 4;

//  how far the camera sits behind someone, in metres: from the start, and
//  as near or as far as the wheel and - + take it
const Behind = 3.5;

const NearBehind = 1.5;

const FarBehind = 12;

//  how long after turning oneself the hub's echo of one's facing is let
//  catch up, not followed (it lags behind a drag)
const OwnTurnMs = 800;

//  The furthest from |near| toward |far| that |fits|, to a millimetre or so:
//  the camera by a wall moved a quarter metre at a time as one turned
const furthest = (near, far, fits) => {
    if (far <= near || fits(far)) {
        return Math.max(near, far);
    }
    for (let i = 0; i < 8; i++) {
        const mid = (near + far) / 2;
        if (fits(mid)) {
            near = mid;
        } else {
            far = mid;
        }
    }
    return near;
};

//  in first person, how far ahead of one's eyes the view may go (a pinch,
//  the wheel, - +), never behind them
const FarAhead = 8;

const EyeHeight = 1.6;

//  the camera kept this far out of a place's own buildings (closer than one
//  walks to them), and no nearer one than this for them
const CameraClear = 0.2;
const NearestBehind = 0.6;
//  a solid part of a place lower than this is looked over
const LookOver = 3;
//  (half) how wide what's built must be for the camera to stay out of it
const WideEnough = 1.2;

//  turning, radians a second, by the arrows or a controller's right stick
const TurnSpeed = 2.2;

//  at Debug, the names of things this near one are shown (thingTags_)
const ThingTagMetres = 6;

//  how quickly figures turn to the way they walk (a share of what's left
//  a second: most of a turn in a quarter of a second)
const FaceSpeed = 10;

//  the camera turning with one when the hub turns one: as fast as the hub
//  turns one before a walk (world.ts TurnDegPerSecond, 540 degrees a second)
const FollowRadPerSecond = (540 * Math.PI) / 180;

//  how far one may turn from a seat's facing while sitting on it, when the
//  seat doesn't say: [left, right] degrees (as the hub's SeatTurning)
const SeatTurning = [-45, 45];

//  looking up and down: radians a second (Page Up, Page Down, the right
//  stick), and as far as one may look either way
const PitchSpeed = 1.4;

const MaxPitch = 1.25;

//  How much the view draws (build_looks_content.md decision 7): debug, the
//  plain look with what's underneath shown (each thing's box, its id, its
//  path), no one's models; light, the plain light with true colours (a
//  phone's start); standard, materials, a room's soft light and a sun's
//  soft shadows; full, sharper shadows; ultra (2026-12-26), all a computer's
//  graphics card has (space_common.js, drawsAt). The map page keeps the choice
const Details = ['debug', 'low', 'medium', 'high', 'ultra'];

//  what a browser kept from before they were renamed (2026-12-12)
const OldDetails = { light: 'low', standard: 'medium', full: 'high' };

const turnOf = facing => Math.PI - (facing * Math.PI) / 180;

export function start(box, map) {
    const view = new View3D(box, map);
    return {
        stop: () => view.stop(),
        //  build mode's bar and panel (the map page's), shown in this
        //  view's frame
        adopt: (bar, panel) => view.adopt(bar, panel),
        //  the view's buttons and its line of help, for the page to put in
        //  its menu (off the view)
        tools: view.tools,
        help: view.help,
        showBuild: () => view.builder.showBuild(),
        //  nothing drawn while something else fills the screen (a game at
        //  an arcade's terminal), then on again
        rest: on => view.rest(on),
        //  what a thing comes to as drawn now, for build mode's panel
        modelOf: id => view.modelOf(id),
        //  a panel of the page's stood beside a thing (build mode), and away
        stand: (el, id, again) => view.panels.stand(el, id, again),
        unstand: el => view.panels.drop(el),
        //  build mode's camera round a thing, from near
        lookAt: id => view.builder.lookAt(id),
        focus: () => view.canvas?.focus(),
        //  how much it draws, for the page's Debug button; null for its own
        toDetail: detail => view.toDetail(detail),
        //  where the camera is and which way it looks, for voices heard
        //  from where their speakers stand (voice/space_voice.js)
        ears: () => {
            if (!view.camera) {
                return null;
            }
            const at = view.camera.getWorldPosition(new Vector3());
            const ahead = view.camera.getWorldDirection(new Vector3());
            return { x: at.x, y: at.y, z: at.z, ahead: { x: ahead.x, y: ahead.y, z: ahead.z } };
        },
        //  the tracer: a thing's, a person's or the node interface's links
        //  shown or hidden (|on| left out: the other way), and all hidden
        trace: (id, on) => view.trace(id, on),
        traced: () => [...view.traced],
        untrace: () => {
            view.traced.clear();
            view.syncWires(view.map.zone());
        },
    };
}

//  The page's colours, so the view follows the page theme
function colours() {
    const css = getComputedStyle(document.documentElement);
    const get = (name, fallback) => (css.getPropertyValue(name) || '').trim() || fallback;
    return {
        bg: get('--bg', '#101018'),
        fg: get('--fg', '#e0e0e0'),
        dim: get('--dim', '#808090'),
        line: get('--line', '#404050'),
        accent: get('--accent', '#40e0ff'),
        warn: get('--warn', '#ffb040'),
        build: get('--build', '#ff8c1a'),
    };
}

class View3D {
    constructor(box, map) {
        this.box = box;
        this.map = map;
        //  its parts, each its own file; what they share is kept here
        this.wearing = new Wearing(this);
        this.grounds = new Grounds(this);
        this.lines = new Lines();
        this.gateways = new Gateways(this);
        this.light = new RoomLight(this);
        this.roomMaker = new RoomMaker(this);
        this.people = new People(this);
        this.hipDecks = new HipDecks(this);
        this.devTools = new DevTools(this);
        this.chessPlay = new ChessPlay(this);
        this.builder = new Builder(this);
        this.grab = new Grab(this);
        this.rides = new Rides(this);
        this.painting = new Painting(this);
        this.laying = new Textures(this);
        this.fly = new Fly(this);
        this.vr = new Headset(this);
        this.benching = new Benching(this);
        //  E by a chessboard: looked at, or back (H49)
        if (map.onUse) {
            map.onUse(id => this.chessPlay.useNear(id));
            //  E and F on what the pointer is over, within reach
            if (map.onAim) {
                map.onAim(how => this.chessPlay.aimUse(how));
            }
        }
        this.colours = colours();
        //  build mode's colour, the map's (set on the view's box)
        this.colours.build = getComputedStyle(box).getPropertyValue('--build').trim() || this.colours.build;
        this.still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
        this.yaw = 0;
        this.pitch = 0;
        //  the gates' frames here, by name (space_gateways.js)
        this.gateFrames = new Map();
        this.behind = Behind;
        this.ahead = 0;
        this.ceiling = 0;
        //  where one is now, for clicks (placeCamera)
        this.me = null;
        this.orbit = 0;
        this.firstPerson = false;
        //  the free look's turn of the camera, over the way one faces
        this.look = { yaw: 0, pitch: 0, held: false };
        this.turning = { left: false, right: false, up: false, down: false };
        this.room = null;
        this.roomKey = '';
        //  the place's own sky (#rrggbb, or stars: H50), where its builders
        //  chose one (not this.sky, the outdoor light's picture)
        this.placeSky = '';
        //  the real stars, in a place whose sky they are (H50)
        this.starSky = null;
        //  globes drawn now (H50), each turned every frame
        this.globes = new Set();
        this.movers = new Map();
        //  the places seen through see-through gates (syncPortals)
        this.portals = [];
        this.boards = new Map();
        //  chessboards drawn as sets (H49), by object id; the one played over
        this.chess = new Map();
        this.overBoard = null;
        //  looks' models by address, each read once (a promise of the
        //  model, null if it couldn't be), and those playing
        this.models = new Map();
        this.mixers = new Set();
        //  flipbook screens (H45), stepped each frame
        this.flipbooks = new Set();
        //  what fills gates' openings, moved each frame (space_gates.js), and
        //  the gates whose frames reach behind their walls, by name
        this.fills = new Set();
        this.pockets = new Map();
        //  doors and gates whose looks open and close (their "open" and
        //  "close" clips), checked each frame (doorsAt)
        this.doors = new Set();
        //  the VRM avatars worn (H43), each updated each frame: its spring
        //  bones, its expressions
        this.vrms = new Set();
        //  the room's sound (its "sound" look, decision 11): played, quietly
        //  and looped, only once the viewer turns sound on; off again on
        //  the next visit, since nothing is kept about the person
        this.audio = null;
        this.soundOn = false;
        this.stopped = false;
        this.frames = 0;
        this.fpsAt = performance.now();
        this.last = performance.now();
        this.listeners = [];
        //  build mode (build_building.md §9): the camera round the room
        //  (what it circles: the room's middle or oneself), what's being
        //  dragged, a dragged thing kept where it was let go until the hub
        //  answers, the handles on the thing selected, the room's own
        //  (its spots, its corner), and the fingers down
        this.build = { on: false };
        this.press = null;
        this.drag = null;
        this.settle = null;
        this.handles = null;
        this.handlesKey = '';
        this.turner = null;
        this.buildLayer = null;
        this.buildLayerKey = '';
        this.sizeOutline = null;
        this.fingers = new Map();
        this.pinch = null;
        //  shape mode (5b): the chosen thing's facts and lean, by hand
        this.shape = false;
        this.shapeParts = null;

        //  the page's parts: a line of help, then the stage (the canvas,
        //  its buttons over it, the frame rate, and in full screen the
        //  "you're by" line), which goes full screen on its own
        box.textContent = '';
        const help = document.createElement('p');
        help.className = 'bar dim';
        help.textContent = WalkHelp;
        this.stage = document.createElement('div');
        this.stage.className = 'stage';
        const tools = document.createElement('div');
        tools.className = 'tools';
        const button = (text, title, fn) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = text;
            b.title = title;
            b.setAttribute('aria-label', title);
            b.addEventListener('click', () => {
                fn(b);
                this.canvas.focus();
            });
            tools.append(b);
            return b;
        };
        this.fullButton = button('Full screen', 'Full screen (V)', () => this.toggleFull());
        //  (the page's own, where it has one)
        this.fullButton.hidden = !!map.toggleFull;
        //  shown where there's a headset to draw to
        this.vrButton = button('Enter VR', 'See the place in your headset, and leave it again', () => this.vr.toggle());
        this.vrButton.hidden = true;
        this.vrMovesButton = button('', 'How you move in VR: by jumps (kinder to the stomach), or smoothly by the sticks', () => this.vr.nextMoves());
        this.vrMovesButton.hidden = true;
        this.vr.showMoves();
        this.fpButton = button('First person', 'First person (P)', b => this.toggleFirstPerson(b));
        this.fpButton.setAttribute('aria-pressed', 'false');
        //  nearer and farther: only behind oneself, so hidden in first person
        this.zoomButtons = [button('−', 'Camera farther (-)', () => this.zoom(1)), button('+', 'Camera nearer (+)', () => this.zoom(-1))];
        this.soundButton = button('Sound', "Play the room's sound, if it has one", () => this.toggleSound());
        this.soundButton.setAttribute('aria-pressed', this.soundOn ? 'true' : 'false');
        //  behind the place: the page's own colour, or the stage's dark or
        //  light, as switched (kept on this device by the map page)
        this.backdropButton = button('Light background', 'A light background behind the place, or a dark one', () => this.toggleBackdrop());
        //  a chessboard one stands by (H49): looked at from one's side, as a
        //  player sitting at it would, then from any angle (E)
        this.boardButton = button('Board', 'Look at the chessboard you stand by, from your side; drag to look from any angle (E)', () => this.chessPlay.toggleBoard());
        this.boardButton.hidden = true;
        //  build mode: the view by itself, or one's own (G; space_fly.js)
        this.flyButton = button('Fly', 'Fly the view by itself, your figure staying where it is, or come back to it (G)', () => {
            this.fly.toggle();
            this.canvas.focus({ preventScroll: true });
        });
        this.flyButton.setAttribute('aria-pressed', 'false');
        this.flyButton.hidden = true;
        this.shapeButton = button('Shape', 'Set its size, its front, how it leans, its seats and hand holds', () => this.builder.toggleShape());
        this.shapeButton.setAttribute('aria-pressed', 'false');
        this.shapeButton.hidden = true;
        //  how much it draws: debug, low, medium, high
        const was = map.detail ? map.detail() : null;
        const kept = OldDetails[was] || was;
        //  every device starts at Medium (a recent phone draws a busy room
        //  at High: build_asset_levels.md §7), stepping down if frames are
        //  slow, unless the person chose (adapt)
        this.detailChosen = Details.includes(kept);
        this.detail = this.detailChosen ? kept : 'medium';
        this.gaps = [];
        this.adaptAt = 0;
        this.settleUntil = 0;
        this.slowWindows = 0;
        this.pace = 0;
        //  looks drawn as their low version as the room is over its total
        this.lowered = new Set();
        //  (kept while the room stays as it is, however often it's redrawn)
        this.loweredIn = '';
        this.lowering = new Set();
        //  light models first, then better ones (sharpen): those to better,
        //  the addresses read, how many first ones and better ones are on
        //  their way, light ones perhaps not needed any more, and how fast
        //  files come. |lightBy|: staying with the light ones, as the
        //  browser 'asked' or as files came 'slow'
        this.better = new Set();
        this.ready = new Set();
        this.firsts = 0;
        this.bettering = 0;
        this.spare = new Set();
        //  models nothing shows now, since when, and what they hold; and
        //  those about to be put on, how many times each
        this.idle = new Map();
        this.wanted = new Map();
        this.idleAt = 0;
        this.meter = new Meter();
        this.lightBy = null;
        this.sharpenAt = 0;
        //  when a model last came, and whether any did in this stretch of
        //  frames (adapt)
        this.cameAt = 0;
        this.cameNow = false;
        //  built things' name tags, by id, and the one under the pointer
        this.thingTags = new Map();
        this.hovered = null;
        this.detailButton = button('Detail: ' + DetailNames[this.detail], 'How much the view draws: Debug, Low, Medium, High, and Ultra on a computer', () => this.cycleDetail());
        //  data connections (resource_node.md §1.2): all of the room's
        //  when switched on (always at Debug), else those of the things
        //  traced alone
        this.wires = new Wires();
        this.cables = new Cables(this);
        this.taken = new Taken(this);
        this.traced = new Set();
        this.wiresOn = !!(map.wires && map.wires());
        this.wiresButton = button('Wires', "Show the room's data connections: each thing a node drives wired to the room's node interface, in its node's colour (always shown at Debug)", () => this.toggleWires());
        this.wiresButton.setAttribute('aria-pressed', this.wiresOn ? 'true' : 'false');
        //  the bench (build_asset_levels.md §7), from the debug view
        this.bench = null;
        this.benchButton = button('Bench', 'Measure how this device draws this room at each Detail, and the largest crowd each holds (about two minutes)', () => this.benching.runBench());
        this.longBenchButton = button('Long bench', 'High with a crowd for three minutes, to see the device slow as it warms', () => this.benching.runBench(true));
        this.benchButton.hidden = this.longBenchButton.hidden = 'debug' !== this.detail;
        this.canvas = document.createElement('canvas');
        this.canvas.tabIndex = 0;
        //  it takes keys, so a screen reader passes them on (H44 step 4)
        this.canvas.setAttribute('role', 'application');
        this.canvas.setAttribute('aria-roledescription', '3D view');
        this.canvas.setAttribute(
            'aria-label',
            'The place in 3D. While it has focus, move with your keys (forward is where you look), the arrows turn, Page Up and Page Down look up and down, E uses what the pointer is over, within reach (else what you stand by): goes through a door or gate, looks at a chessboard, opens a node terminal (then the arrows choose a square, Enter picks up and puts down, N turns the board, Escape leaves), F shows the status and settings of what you stand by (as a right-click on it does), P switches first person, V full screen, L shows labels: all, nearby, people only or none. The place in words, beside the view, says who and what is here.'
        );
        this.fps = document.createElement('span');
        this.fps.className = 'fps';
        this.by = document.createElement('p');
        this.by.className = 'by';
        //  the playing sound's credit, as its licence asks (the map's text
        //  beside has its links)
        this.soundCredit = document.createElement('p');
        this.soundCredit.className = 'credit';
        this.soundCredit.hidden = true;
        //  in full screen, what an object tapped says (its panel beside
        //  the view can't be seen then), for a few seconds
        this.told = document.createElement('p');
        this.told.className = 'told';
        this.told.setAttribute('role', 'status');
        this.told.hidden = true;
        //  the view itself, its buttons over it; build mode's bar goes above
        //  it and its panel below (adopt)
        this.view = document.createElement('div');
        this.view.className = 'view';
        this.view.append(this.canvas, tools, this.fps, this.by, this.soundCredit, this.told);
        this.stage.append(this.view);
        this.panels = new StandingPanels(this);
        this.tools = tools;
        this.help = help;
        box.append(help, this.stage);

        try {
            this.renderer = new WebGLRenderer({ canvas: this.canvas, antialias: true });
            //  a gate's frame cut at its wall (framed)
            this.renderer.localClippingEnabled = true;
        } catch (e) {
            box.textContent = 'This browser could not draw the 3D view.';
            this.stopped = true;
            return;
        }
        //  Ultra, where the device may take it (kept, but not: High)
        this.ultra = offersUltra({ maxTexture: this.renderer.capabilities.maxTextureSize, coarse: window.matchMedia('(pointer: coarse)').matches });
        if ('ultra' === this.detail && !this.ultra) {
            this.detail = 'high';
            this.detailButton.textContent = 'Detail: ' + DetailNames[this.detail];
        }
        this.renderer.setPixelRatio(dotsFor(this.detail, window.devicePixelRatio, 600, 400));
        //  for the KTX2 textures of the hub's lighter copies
        useRenderer(this.renderer);
        this.scene = new Scene();
        this.scene.background = new Color(this.colours.bg);
        this.showBackdrop();
        this.hemi = new HemisphereLight(0xffffff, 0x404060, PlainLight);
        this.scene.add(this.hemi);
        this.wearing.firstGuess();
        this.applyDetail(false);
        this.camera = new PerspectiveCamera(65, 1.5, 0.1, 400);
        //  the labels' layer too, for a plain draw (drawFrame)
        this.camera.layers.enable(LabelLayer);
        this.raycaster = new Raycaster();
        //  a line counts as clicked only right on it (three.js takes a metre
        //  either side, so a door's outline near the camera took every
        //  click); all one clicks has a surface too
        this.raycaster.params.Line.threshold = 0.05;
        this.textures = new TextureLoader();

        this.size();
        this.resizer = new ResizeObserver(() => this.size());
        this.resizer.observe(box);
        this.resizer.observe(this.stage);
        this.resizer.observe(this.view);
        this.on(document, 'fullscreenchange', () => this.fullChanged());
        //  no sound from a tab out of sight
        this.on(document, 'visibilitychange', () => this.playSound());

        //  moving: the map's keys on the canvas, but the arrows left and
        //  right turn, Page Up and Page Down look up and down
        const looks = { ArrowLeft: 'left', ArrowRight: 'right', PageUp: 'up', PageDown: 'down' };
        //  (over a chessboard, its keys are the board's: chessKey)
        map.keysOn(this.canvas, code => code in looks || this.chessPlay.chessKey({ code }, false));
        this.on(this.canvas, 'keydown', e => {
            if (e.ctrlKey || e.metaKey || e.altKey) {
                return;
            }
            if (this.chessPlay.chessKey(e, !e.repeat || /^Arrow/.test(e.code))) {
                return;
            }
            if (e.code in looks) {
                e.preventDefault();
                this.turning[looks[e.code]] = true;
                return;
            }
            if (e.repeat) {
                return;
            }
            if (map.bound('throw', e.code) && !this.build.on) {
                //  winding up a throw (10b): the longer held, the harder
                this.charge = performance.now();
            } else if (map.bound('fly', e.code) && this.build.on) {
                this.fly.toggle();
            } else if (map.bound('firstPerson', e.code) && !this.fly.on) {
                this.toggleFirstPerson(this.fpButton);
            } else if (map.bound('fullscreen', e.code)) {
                this.toggleFull();
            } else if ('Home' === e.code) {
                e.preventDefault();
                this.lookUp(this.restPitch || 0);
            } else if ('Minus' === e.code || 'NumpadSubtract' === e.code) {
                this.zoom(1);
            } else if ('Equal' === e.code || 'NumpadAdd' === e.code) {
                this.zoom(-1);
            } else if ('Escape' === e.code && this.full() && !document.fullscreenElement) {
                this.toggleFull();
            }
        });
        this.on(this.canvas, 'keyup', e => {
            if (e.code in looks) {
                this.turning[looks[e.code]] = false;
            }
            //  let go: thrown the way one looks, a little up
            if (map.bound('throw', e.code) && this.charge) {
                const strength = Math.min(1, Math.max(0.15, (performance.now() - this.charge) / 1200));
                this.charge = 0;
                const facing = Math.round((this.yaw * 180) / Math.PI);
                const pitch = Math.round(Math.min(80, Math.max(-30, (this.pitch * 180) / Math.PI + 25)));
                this.map.edit({ op: 'throw', facing: ((facing % 360) + 360) % 360, pitch, strength: Math.round(strength * 100) / 100 });
            }
        });
        this.on(this.canvas, 'blur', () => {
            this.turning.left = this.turning.right = this.turning.up = this.turning.down = false;
        });
        this.on(
            this.canvas,
            'wheel',
            e => {
                e.preventDefault();
                if (this.grab.turnBy(e) || this.builder.carryBy(e)) {
                    return;
                }
                this.zoom(e.deltaY > 0 ? 1 : -1);
            },
            { passive: false }
        );
        this.pointer();

        //  start facing the way one faces
        const mine = map.standing();
        this.yawTarget = null;
        this.facingSeen = null;
        this.seatSeen = mine && mine.seat ? mine.seat.thing + '#' + mine.seat.index : null;
        this.sayTurned = false;
        if (mine && 'number' === typeof mine.facing) {
            this.yaw = (mine.facing * Math.PI) / 180;
            this.facingSeen = mine.facing;
        }
        map.setYaw(this.yaw);
        map.onDraw(() => this.sync());
        this.sync();
        this.vr.offer([this.vrButton, this.vrMovesButton]);
        this.frame = requestAnimationFrame(t => this.tick(t));
    }

    on(target, type, fn, options) {
        target.addEventListener(type, fn, options);
        this.listeners.push([target, type, fn, options]);
    }

    //  the stage fills the screen when full, else the pane's width; where
    //  the page has a frame of its own (the world's), full screen is that
    full() {
        if (this.map.isFull) {
            return this.map.isFull();
        }
        return document.fullscreenElement === this.stage || this.stage.classList.contains('full');
    }

    size() {
        //  (the headset's own size, while it's worn)
        if (this.vr.on) {
            return;
        }
        let w, h;
        if (this.full()) {
            w = Math.max(200, this.view.clientWidth || this.stage.clientWidth || window.innerWidth);
            h = Math.max(150, this.view.clientHeight || this.stage.clientHeight || window.innerHeight);
        } else {
            w = Math.max(200, this.box.clientWidth || 600);
            h = Math.round(Math.min(w * 0.65, window.innerHeight * 0.7));
        }
        if (w === this.w && h === this.h) {
            return;
        }
        this.w = w;
        this.h = h;
        this.dots();
        this.renderer.setSize(w, h, false);
        this.fx?.setSize(w, h);
        this.canvas.style.height = `${h}px`;
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
    }

    //  How finely it's drawn, for its Detail, its size and its screen
    dots() {
        if (this.vr.on) {
            return;
        }
        const dots = dotsFor(this.detail, window.devicePixelRatio, this.w || 600, this.h || 400);
        if (dots !== this.renderer.getPixelRatio()) {
            this.renderer.setPixelRatio(dots);
            this.fx?.setSize(this.w || 600, this.h || 400);
        }
    }

    //  Full screen: the browser's own where it has it for a part of the
    //  page, else the stage made to fill the window (phones without it)
    toggleFull() {
        if (this.map.toggleFull) {
            this.map.toggleFull();
            return;
        }
        if (document.fullscreenElement === this.stage) {
            document.exitFullscreen?.();
        } else if (this.stage.classList.contains('full')) {
            this.stage.classList.remove('full');
            this.fullChanged();
        } else if (this.stage.requestFullscreen && document.fullscreenEnabled !== false) {
            this.stage.requestFullscreen().catch(() => {
                this.stage.classList.add('full');
                this.fullChanged();
            });
        } else {
            this.stage.classList.add('full');
            this.fullChanged();
        }
    }

    fullChanged() {
        const full = this.full();
        //  the panel of what one clicked (a radio's buttons, say) over the
        //  view in full screen, as it can't be seen beside it then; back
        //  where it was after
        const panel = this.map.isFull ? null : document.getElementById('space-object');
        if (panel && full && panel.parentNode !== this.view) {
            this.panelHome = { parent: panel.parentNode, next: panel.nextSibling };
            this.view.append(panel);
        } else if (panel && !full && this.panelHome) {
            this.panelHome.parent.insertBefore(panel, this.panelHome.next);
            this.panelHome = null;
        }
        this.fullButton.textContent = full ? 'Exit full screen' : 'Full screen';
        this.fullButton.title = full ? 'Exit full screen (V or Esc)' : 'Full screen (V)';
        this.fullButton.setAttribute('aria-label', this.fullButton.title);
        this.showBy();
        this.size();
        this.canvas.focus();
    }

    //  In full screen, what object |id| says, over the view for a while
    tell(id) {
        //  (none where its panel shows over the view)
        const shows =
            document.getElementById('space-object')?.parentNode === this.view ||
            (!!this.map.isFull && !document.getElementById('world')?.classList.contains('no-text'));
        const o = this.full() && !shows ? this.map.state()?.entities?.get(id) : null;
        clearTimeout(this.toldTimer);
        this.told.textContent = o ? this.map.describe(o) : '';
        this.told.hidden = !o;
        if (o) {
            this.toldTimer = setTimeout(() => {
                this.told.hidden = true;
            }, 6000);
        }
    }

    //  in full screen the "you're by" line under the view can't be seen:
    //  the stage shows it over the view
    showBy() {
        const line = document.getElementById('space-by');
        const text = this.full() && line && !line.hidden ? line.textContent : '';
        if (this.by.textContent !== text) {
            this.by.textContent = text;
        }
        this.by.hidden = !text;
    }

    toggleSound() {
        this.soundOn = !this.soundOn;
        this.soundButton.setAttribute('aria-pressed', this.soundOn ? 'true' : 'false');
        this.playSound();
    }

    //  The room's sound playing, or not: while sound is on, the tab is in
    //  sight and the room has one; looped, and quiet
    playSound() {
        const zone = this.map.zone();
        const look = zone && zone.looks && zone.looks.sound;
        //  only ever the hub's own /assets/<hash> (isLook), which the
        //  page's policy (media-src 'self') holds it to as well
        const url = this.soundOn && !this.stopped && !document.hidden && isLook(look) ? look.url : null;
        const credit = url && look.credit && 'string' === typeof look.credit.text ? look.credit : null;
        this.soundCredit.textContent = credit
            ? 'Sound: ' + credit.text + ('string' === typeof credit.licence ? ' (' + credit.licence + ')' : '')
            : '';
        this.soundCredit.hidden = !credit;
        if (!url) {
            this.audio?.pause();
            return;
        }
        if (!this.audio || this.audio.dataset.url !== url) {
            this.audio?.pause();
            this.audio = new Audio(url);
            this.audio.dataset.url = url;
            this.audio.loop = true;
            this.audio.volume = 0.3;
        }
        //  a browser that won't play before a click on the page: the button
        //  is one, so it plays when turned on
        this.audio.play().catch(() => {});
    }

    toggleFirstPerson(button) {
        this.firstPerson = !this.firstPerson;
        button.setAttribute('aria-pressed', this.firstPerson ? 'true' : 'false');
        this.ahead = 0;
        this.people.syncMovers();
    }

    //  A pointer's moves and lift sent to the view, wherever it goes; a
    //  browser that no longer counts it (a quick tap, already over) says
    //  so by throwing, which mustn't stop the press being taken
    capture(id) {
        try {
            this.canvas.setPointerCapture?.(id);
        } catch (e) {
            //  not captured: its lift may come elsewhere, or not at all
        }
    }

    //  nearer (-1) or farther (1), behind oneself
    zoom(way) {
        if (this.overBoard && !this.build.on) {
            this.overBoard.dist = Math.min(3, Math.max(0.6, this.overBoard.dist * (way > 0 ? 1.12 : 1 / 1.12)));
            return;
        }
        if (this.fly.on) {
            this.fly.nearer(-way);
            return;
        }
        if (this.firstPerson) {
            this.ahead = Math.min(FarAhead, Math.max(0, (this.ahead || 0) + (way > 0 ? -0.5 : 0.5)));
            return;
        }
        this.behind = Math.min(FarBehind, Math.max(NearBehind, this.behind * (way > 0 ? 1.15 : 1 / 1.15)));
    }

    setPitch(pitch) {
        this.pitch = Math.min(MaxPitch, Math.max(-MaxPitch, pitch));
    }

    //  How far up the camera looks, one's own or flying by itself
    lookUp(pitch) {
        this.fly.on ? this.fly.look(pitch) : this.setPitch(pitch);
    }

    lookedUp() {
        return this.fly.on ? this.fly.pitch : this.pitch;
    }

    //  Whether the camera's way isn't one's figure's: flying, or building in a
    //  headset
    apart() {
        return this.build.on && (this.fly.on || this.vr.on);
    }

    //  Whether one looks from one's own eyes, one's figure not drawn
    ownEyes() {
        return this.firstPerson && !this.fly.on;
    }

    //  The free look: the camera round one without turning one, |dx|, |dy|
    //  pixels from |from|; let go, it stays till one moves; or dropped
    lookBy(from, dx, dy) {
        this.look.held = true;
        this.look.yaw = from.yaw + dx * 0.008;
        this.look.pitch = Math.min(1.2, Math.max(-1.2, from.pitch - dy * 0.005));
    }

    keepLook() {
        this.look.held = false;
        this.look.kept = this.me ? { x: this.me.x, y: this.me.y || 0, z: this.me.z } : null;
    }

    dropLook() {
        this.look = { yaw: 0, pitch: 0, held: false };
    }

    //  Two fingers: how far apart and their middle, and the camera as they
    //  came down; then as they move, nearer or farther (ahead, in first person)
    pinchFrom() {
        const [a, b] = [...this.fingers.values()];
        return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, behind: this.behind, ahead: this.ahead || 0, at: this.fly.at.clone() };
    }

    pinched() {
        const { pinch } = this;
        const now = this.pinchFrom();
        const k = now.d / pinch.d;
        if (this.fly.on) {
            this.fly.spread(pinch.at, k);
            this.fly.slide(this.fly.at.clone(), now.x - pinch.x, now.y - pinch.y);
        } else if (this.firstPerson) {
            //  spread: forward, three metres for each time as far apart;
            //  pinched in: back, to the eyes at most
            this.ahead = Math.min(FarAhead, Math.max(0, pinch.ahead + 3 * Math.log(k)));
        } else {
            this.behind = Math.min(FarBehind, Math.max(NearBehind, pinch.behind / k));
        }
    }

    //  Drag to look round; a click or tap that didn't drag goes to what it
    //  hits, and one held (the map's holdMs) or a right-click uses it
    //  (facing.md, after Minecraft's go and use)
    pointer() {
        let down = null;
        this.on(this.canvas, 'pointerdown', e => {
            //  (the page staying where it is: what's pressed is under the pointer)
            this.canvas.focus({ preventScroll: true });
            if (this.build.on) {
                down = null;
                this.builder.buildDown(e);
                return;
            }
            //  the middle button held (the owner's, 2026-12-21): a free look,
            //  the camera round one without turning one, back when let go
            if ('mouse' === e.pointerType && 1 === e.button) {
                e.preventDefault();
                down = { x: e.clientX, y: e.clientY, free: { yaw: this.look.yaw, pitch: this.look.pitch }, moved: true, kept: this.look.kept, at: performance.now() };
                this.look.held = true;
                this.capture(e.pointerId);
                return;
            }
            //  the right button: takes hold of a thing, if it's dragged
            if ('mouse' === e.pointerType && 2 === e.button) {
                this.grab.down(e);
                return;
            }
            //  the main button, a finger or a pen
            if ('mouse' === e.pointerType && 0 !== e.button) {
                return;
            }
            //  two fingers: a pinch, nearer or farther (ahead, in first
            //  person), not a turn or a tap
            if ('touch' === e.pointerType) {
                //  the first finger of a new touch: any still counted was lifted
                //  without a word (over a button, or the browser took it), so
                //  this is a tap or a drag, not a pinch (as buildDown)
                if (e.isPrimary) {
                    this.fingers.clear();
                    this.pinch = null;
                } else if (this.grab.second(e)) {
                    //  turns what the first one holds, or takes it farther
                    this.capture(e.pointerId);
                    return;
                }
                this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
                if (this.fingers.size >= 2) {
                    down = null;
                    this.pinch = this.pinchFrom();
                    this.capture(e.pointerId);
                    return;
                }
                this.grab.finger(e);
            }
            down = { x: e.clientX, y: e.clientY, yaw: this.yaw, pitch: this.pitch, moved: false, at: performance.now() };
            this.capture(e.pointerId);
        });
        //  (the middle button's scrolling, the browser's, kept away)
        //  With the right button held it opens the wheel of what's under the
        //  pointer (the owner's, 2026-12-28, as Resonite's), in place of
        //  what the right one began; a thing held stays so.
        //  (A second button pressed is a mousedown, not a pointerdown)
        this.on(this.canvas, 'mousedown', e => {
            if (1 !== e.button) {
                return;
            }
            e.preventDefault();
            if (e.buttons & 2) {
                this.grab.keep();
                this.press = null;
                this.drag = null;
                this.wheelAt(e);
            }
        });
        this.on(this.canvas, 'pointerleave', () => {
            this.hovered = null;
            this.pointerAt = null;
        });
        this.on(this.canvas, 'pointermove', e => {
            //  where the pointer is, for E and F (aimUse)
            this.pointerAt = { clientX: e.clientX, clientY: e.clientY };
            if (this.grab.move(e)) {
                //  (a finger that holds something no longer looks round)
                if (this.grab.press?.drag) {
                    down = null;
                }
                return;
            }
            if (this.build.on) {
                this.builder.buildMove(e);
                return;
            }
            if (this.fingers.has(e.pointerId)) {
                this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
            }
            if (this.pinch && this.fingers.size >= 2) {
                this.pinched();
                return;
            }
            if (!down) {
                this.hover(e);
                return;
            }
            const dx = e.clientX - down.x;
            const dy = e.clientY - down.y;
            if (down.free) {
                //  (a few pixels are a click's: the wheel, as it's let go)
                down.swung ||= Math.abs(dx) + Math.abs(dy) > 6;
                if (!down.swung) {
                    return;
                }
                this.lookBy(down.free, dx, dy);
                return;
            }
            if (Math.abs(dx) + Math.abs(dy) > 6) {
                down.moved = true;
            }
            if (down.moved && this.overBoard) {
                //  over a chessboard: round it, and up and down
                const ob = this.overBoard;
                down.board ??= { yaw: ob.yaw, pitch: ob.pitch };
                ob.yaw = down.board.yaw - dx * 0.006;
                ob.pitch = Math.min(1.45, Math.max(0.2, down.board.pitch + dy * 0.005));
                return;
            }
            if (down.moved) {
                this.yawTarget = null;
                this.turnedAt = performance.now();
                this.setYaw(down.yaw + dx * 0.006);
                this.setPitch(down.pitch - dy * 0.005);
            }
        });
        //  the button still held after a turn: the hub's late word of one's
        //  facing doesn't pull the camera meanwhile
        this.turningByHand = () => !!(down && down.moved && !down.free) || this.builder.looking();
        const hold = this.map.holdMs || 450;
        this.on(this.canvas, 'pointerup', e => {
            //  (first, as build mode may have come on meanwhile)
            if (this.grab.up(e)) {
                down = null;
                this.fingers.delete(e.pointerId);
                return;
            }
            if (this.build.on) {
                this.builder.buildUp(e);
                return;
            }
            if (this.fingers.delete(e.pointerId) && this.pinch) {
                if (this.fingers.size < 2) {
                    this.pinch = null;
                }
                //  a pinch's last finger lifting isn't a tap
                down = null;
                return;
            }
            const was = down;
            down = null;
            if (was && was.free) {
                //  let go: the camera stays where it was looked (the owner's,
                //  2026-12-22), till one moves; then it goes back behind
                if (!was.swung) {
                    this.look.held = false;
                    this.look.kept = was.kept;
                    this.map.ownWheel(this.canvas, { x: e.clientX, y: e.clientY });
                    return;
                }
                this.keepLook();
                return;
            }
            if (was && !was.moved && !was.used) {
                this.click(e, performance.now() - was.at >= hold ? 'use' : 'go');
            }
        });
        //  a right-click uses; a held finger's menu is the browser's, kept
        //  away (used when it lifts, or here if the browser takes the touch)
        this.on(this.canvas, 'contextmenu', e => {
            e.preventDefault();
            //  in build mode a right-click is taken as it's let go (buildUp)
            if (this.build.on || ('mouse' === e.pointerType && this.grab.menu())) {
                return;
            }
            if ('mouse' === e.pointerType || !e.pointerType) {
                this.click(e, 'configure');
            }
        });
        this.on(this.canvas, 'pointercancel', e => {
            if (this.grab.up(e)) {
                down = null;
                this.fingers.delete(e.pointerId);
                return;
            }
            if (this.build.on) {
                this.builder.buildCancel(e);
                return;
            }
            if (this.fingers.delete(e.pointerId) && this.fingers.size < 2) {
                this.pinch = null;
            }
            const was = down;
            down = null;
            if (was && !was.moved && performance.now() - was.at >= hold) {
                this.click({ clientX: was.x, clientY: was.y, pointerType: e.pointerType }, 'use');
            }
        });
        //  a finger the view no longer hears from (it comes after a lift
        //  too, when it's already gone): not counted any more
        this.on(this.canvas, 'lostpointercapture', e => {
            if (this.fingers.delete(e.pointerId) && this.fingers.size < 2) {
                this.pinch = null;
            }
        });
    }

    setYaw(yaw, quiet = false) {
        //  sitting: not past SeatTurnRad either side of the seat's facing
        //  (the camera flies freely)
        const seat = this.apart() ? null : this.seatFacing();
        const turning = null === seat ? null : this.seatTurning();
        if (null !== seat && turning[1] - turning[0] < 360) {
            const left = (turning[0] * Math.PI) / 180;
            const right = (turning[1] * Math.PI) / 180;
            const off = Math.atan2(Math.sin(yaw - seat), Math.cos(yaw - seat));
            let held = off;
            if (off < left || off > right) {
                //  past both ends (behind): the nearer end
                const away = end => Math.abs(Math.atan2(Math.sin(off - end), Math.cos(off - end)));
                held = away(left) <= away(right) ? left : right;
            }
            yaw = seat + held;
        }
        this.yaw = ((yaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        this.map.setYaw(this.yaw, quiet);
    }

    //  The way the seat one sits on faces, in radians as yaw, or null
    seatFacing() {
        const mine = this.map && this.map.standing();
        return mine && mine.seat && 'number' === typeof mine.seat.facing ? (mine.seat.facing * Math.PI) / 180 : null;
    }

    //  How far one may turn on the seat one sits on: [left, right] degrees
    seatTurning() {
        const mine = this.map && this.map.standing();
        const t = mine && mine.seat && mine.seat.turning;
        return Array.isArray(t) && 2 === t.length ? t : SeatTurning;
    }

    //  Come into another place (through a gate, a door): looking the way the
    //  hub faces one, at once. Turned to bit by bit, as in the same place,
    //  someone still walking would set off the way they half faced, and the
    //  hub's word of that would be turned to in its place
    newPlace(mine) {
        const was = this.placeSeen;
        this.placeSeen = mine ? mine.place : null;
        if (!was || !mine || was === mine.place || mine.seat || 'number' !== typeof mine.facing) {
            return false;
        }
        this.yawTarget = null;
        this.facingSeen = mine.facing;
        this.turnedAt = performance.now();
        this.setYaw((mine.facing * Math.PI) / 180);
        return true;
    }

    //  One's facing is where one looks (facing.md). When the hub turns one
    //  (walking up to someone, a door), the camera turns with it, as fast
    //  as the hub turns one, saying nothing back meanwhile
    followFacing() {
        const mine = this.map.standing();
        if (this.newPlace(mine)) {
            return;
        }
        //  sitting down: turned to face the way the seat does, saying so
        //  once there (whatever one looked at before)
        const seatNow = mine && mine.seat ? mine.seat.thing + '#' + mine.seat.index : null;
        if (seatNow !== this.seatSeen) {
            this.seatSeen = seatNow;
            const seat = this.seatFacing();
            if (null !== seat) {
                this.facingSeen = mine.facing;
                this.yawTarget = seat;
                this.sayTurned = true;
                return;
            }
        }
        const f = mine && 'number' === typeof mine.facing ? mine.facing : null;
        if (null === f || f === this.facingSeen) {
            return;
        }
        this.facingSeen = f;
        const looking = (this.yaw * 180) / Math.PI;
        if (Math.abs((((f - looking + 540) % 360) + 360) % 360 - 180) > 12) {
            this.yawTarget = (f * Math.PI) / 180;
        }
    }

    turnToTarget(dt) {
        if (null === this.yawTarget || undefined === this.yawTarget) {
            return;
        }
        const by = Math.atan2(Math.sin(this.yawTarget - this.yaw), Math.cos(this.yawTarget - this.yaw));
        const step = FollowRadPerSecond * dt;
        if (Math.abs(by) <= step || this.still) {
            this.setYaw(this.yawTarget, !this.sayTurned);
            this.yawTarget = null;
            this.sayTurned = false;
            return;
        }
        this.setYaw(this.yaw + Math.sign(by) * step, true);
    }

    //  What the first of |hits| to be seen is (its userData), oneself aside
    firstOf(hits) {
        return this.firstHit(hits)?.d || null;
    }

    firstHit(hits, but = null) {
        for (const hit of hits) {
            let o = hit.object;
            while (o && !o.userData.kind) {
                o = o.parent;
            }
            const d = o && o.userData;
            const past = 'function' === typeof but ? d && but(d, o) : but && d && but === d.id;
            if (d && !unseen(hit, d.kind) && !('person' === d.kind && d.id === this.map.you()) && !past) {
                return { d, point: hit.point, far: hit.distance, hit };
            }
        }
        return null;
    }

    //  What's under the pointer at |e|, and the point of it; |but|: other than
    //  that thing (or those it says so of)
    under(e, but = null) {
        this.builder.rayAt(e);
        return this.firstHit(this.raycaster.intersectObjects(this.scene.children, true), but);
    }

    //  The wheel of what's under the pointer at |e|: a thing, a board's
    //  object or a person; one's own where it's none of them
    wheelAt(e) {
        const d = this.under(e)?.d;
        const at = { x: e.clientX, y: e.clientY };
        if (d && ['built', 'object', 'chess', 'person'].includes(d.kind)) {
            this.map.wheelOn(d.id, this.canvas, at);
        } else {
            this.map.ownWheel(this.canvas, at);
        }
    }

    //  What a click at |e| is on, and |how|: 'go' (turn and walk there, or
    //  through a door) or 'use' (open it, enter it, or face someone)
    click(e, how) {
        const playing = this.overBoard && this.overBoard.key;
        //  a satellite round a globe (H50 step 3): what it is, its orbit
        if (!playing && !e.ray && 'configure' !== how && this.satClick(e)) {
            return;
        }
        this.builder.rayAt(e);
        const hits = this.raycaster.intersectObjects(this.scene.children, true);
        const here = this.map.here();
        const go = 'go' === how;
        //  a right-click (the secondary use, F's): a thing's status and
        //  settings, in its panel; on anything else, as a held click
        if ('configure' === how) {
            const d = this.firstOf(hits);
            if (d && ('object' === d.kind || 'built' === d.kind || 'chess' === d.kind)) {
                this.map.openObject(d.id, 'configure');
                this.tell(d.id);
                return;
            }
            how = 'use';
        }
        //  looking at a board: a click is the board's (whoever's head is in
        //  the way); off it, the piece held is put down. One leaves by
        //  Escape, B, the Board button, or walking away
        if (playing) {
            for (const hit of hits) {
                for (let o = hit.object; o; o = o.parent) {
                    if ('chess' === o.userData.kind && o.userData.key === playing) {
                        this.chessPlay.chessClick(playing, hit);
                        return;
                    }
                }
            }
            this.overBoard.set.pick(-1);
            return;
        }
        //  the eyedropper: the colour there, of whatever it is
        if (here && this.map.useAim && this.map.useAim()?.pick) {
            const taken = this.painting.taken(hits);
            this.map.pickedColour(taken && taken.colour, taken && taken.finish, taken && taken.texture, taken && taken.from);
            return;
        }
        for (const hit of hits) {
            let o = hit.object;
            while (o && !o.userData.kind) {
                o = o.parent;
            }
            if (!o) {
                continue;
            }
            const d = o.userData;
            if (unseen(hit, d.kind)) {
                continue;
            }
            //  a throw being aimed (10b), or where to put down what one holds:
            //  there, on whatever it is (someone's looked past)
            if (here && this.map.throwAim && this.map.throwAim()) {
                if ('person' === d.kind) {
                    continue;
                }
                const cm = v => Math.round(v * 100) / 100;
                this.map.throwAt({ x: cm(hit.point.x), y: cm(hit.point.y), z: cm(hit.point.z) });
                return;
            }
            //  a chessboard's set: a piece picked, or where it goes
            if ('chess' === d.kind) {
                this.chessPlay.chessClick(d.key, hit);
                return;
            }
            //  a thing's or a gate's own ground (space_ground.js) is walked on
            //  as the floor is; held or right-clicked, or a tool aimed, it's
            //  the thing
            const ground = go && here && ('built' === d.kind || 'gate' === d.kind) && !(this.map.useAim && this.map.useAim()) && this.grounds.clicked(hit);
            //  a way through that one is in, or the camera is (the door
            //  one just came through, the camera against the wall behind),
            //  isn't what one clicks at until one is out of it: look past
            //  it, and past oneself
            if (!ground && ('door' === d.kind || 'gate' === d.kind || 'portal' === d.kind) && this.past(e, o)) {
                continue;
            }
            if ('person' === d.kind && d.id === this.map.you()) {
                continue;
            }
            //  the tracer aimed: what's clicked, its connections shown or hidden
            const aim = this.map.useAim && this.map.useAim();
            if (aim && aim.trace && ('built' === d.kind || 'object' === d.kind || 'person' === d.kind || 'deck' === d.kind || 'iface' === d.kind)) {
                this.map.useOn(d.id);
                return;
            }
            //  a person's deck: what their node offers here
            if ('deck' === d.kind) {
                if (this.map.openDeck) {
                    this.map.openDeck(d.id);
                }
                return;
            }
            //  a room's node interface: its plain panel
            if ('iface' === d.kind) {
                if (this.map.openIface) {
                    this.map.openIface(d.zone);
                }
                return;
            }
            if ('floor' === d.kind || ground) {
                //  nothing to use: either walks
                if (here) {
                    this.map.send('walk', { x: Math.round(hit.point.x * 10) / 10, z: Math.round(hit.point.z * 10) / 10 });
                }
                return;
            }
            if ('person' === d.kind) {
                if (here) {
                    this.map.send(go ? 'approach' : 'face', go ? { near: d.id } : { toward: d.id });
                }
                return;
            }
            //  a piece of furniture with seats: sat on (the nearest free
            //  seat; walking over first)
            if ('furniture' === d.kind) {
                if (here && d.seats && this.map.sitOn) {
                    this.map.sitOn('furniture:' + d.name);
                }
                return;
            }
            if ('door' === d.kind || 'gate' === d.kind) {
                //  either: up to it and through
                if (here) {
                    this.map.send('go', { exit: d.name });
                }
                return;
            }
            if ('portal' === d.kind) {
                if (go && here) {
                    this.map.send('approach', { near: 'portal:' + d.name });
                } else {
                    this.map.enterPortal(d.name);
                }
                return;
            }
            if ('board' === d.kind) {
                if (go && here) {
                    this.map.send('approach', { near: d.leaf.id });
                } else {
                    this.map.openBoard(d.leaf);
                    if (here) {
                        this.map.send('approach', { near: d.leaf.id });
                    }
                }
                return;
            }
            //  a tool aimed (10d): this thing
            if ('built' === d.kind && here && this.map.useAim && this.map.useAim()) {
                if (this.map.useAim().paint && !this.map.useAim().off) {
                    this.painting.on(e, d.id, at => this.map.useOn(d.id, at));
                } else {
                    this.map.useOn(d.id);
                }
                return;
            }
            //  a thing that takes one somewhere: held or right-clicked, gone by
            if ('built' === d.kind && here && !go) {
                const m = this.movers.get(d.id);
                if (m && m.item.takes && !m.item.draft) {
                    this.map.send('go', { exit: d.id });
                    return;
                }
            }
            //  a seat that stays where it is (H43 step c): held or
            //  right-clicked, sat on, on the seat nearest where it was
            //  pressed; one that may be carried, its panel, to choose
            if ('built' === d.kind && here && !go && this.map.sitOn) {
                const m = this.movers.get(d.id);
                const t = m && m.item;
                if (t && (t.seats || []).length && !t.carry && !t.heldBy) {
                    this.map.sitOn(d.id, this.people.seatAimed(d.id, t, hit.point));
                    return;
                }
            }
            if ('object' === d.kind || 'built' === d.kind) {
                const mob = here && this.map.mobsAt(this.map.zone().id).some(m => m.id === d.id);
                if (go && mob) {
                    this.map.send('approach', { near: d.id });
                } else {
                    this.map.openObject(d.id);
                    this.tell(d.id);
                }
                return;
            }
        }
    }

    //  The thing under the pointer, for its name (thingTags), a few times a
    //  second at most
    //  The satellite dot nearest the pointer at |e| (round a globe in this
    //  place, not one seen through a gate): { globe, hit } or null; a
    //  finger reaches further than a mouse
    satAt(e) {
        const r = this.canvas.getBoundingClientRect();
        const finger = 'touch' === e.pointerType ? 2 : 1;
        this.raycaster.setFromCamera(new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
        let best = null;
        for (const g of this.globes) {
            if (!g.satellites || !g.shown) {
                continue;
            }
            let o = g.group;
            while (o.parent) {
                o = o.parent;
            }
            if (o !== this.scene) {
                continue;
            }
            //  over the globe's face: the globe itself is what's clicked
            //  (its panel) unless the pointer is right on a dot, and those
            //  behind it are hidden
            const face = this.raycaster.intersectObject(g.mesh, false)[0];
            const within = (face ? FacePickPixels : PickPixels) * finger;
            const hit = g.satellites.near(this.camera, e.clientX - r.left, e.clientY - r.top, r.width, r.height, within, face ? face.distance : Infinity);
            if (hit && (!best || hit.d < best.hit.d)) {
                best = { globe: g, hit };
            }
        }
        return best;
    }

    //  A click near a satellite: picked (its name over it, its orbit drawn,
    //  what it is said), or let go if it was; a click elsewhere lets go of
    //  one picked and goes on as a click. True if it was a satellite's
    satClick(e) {
        const at = this.satAt(e);
        let dropped = false;
        for (const g of this.globes) {
            if (g.satellites && g.satellites.picked && (!at || at.globe !== g)) {
                g.satellites.pick(null);
                dropped = true;
            }
        }
        if (!at) {
            if (dropped) {
                this.showPicked();
            }
            return false;
        }
        const s = at.globe.satellites;
        if (s.isPicked(at.hit)) {
            s.pick(null);
            this.say('Let go of the satellite.');
            this.showPicked();
            return true;
        }
        s.pick(at.hit);
        this.say(s.pickedWords());
        this.showPicked();
        return true;
    }

    //  The satellite picked round a globe here, on the page's world map
    //  too (or none)
    showPicked() {
        if (!this.map.showSatellite) {
            return;
        }
        for (const g of this.globes) {
            const p = g.satellites && g.satellites.picked;
            if (p) {
                this.map.showSatellite(p.set.sats[p.i], '#' + new Color(g.satellites.colourOf(p.set, p.i)).getHexString());
                return;
            }
        }
        this.map.showSatellite(null);
    }

    hover(e) {
        //  a chess piece held follows the pointer at once
        if (this.chessPlay.chessHover(e)) {
            return;
        }
        const now = performance.now();
        if (now - (this.hoverAt || 0) < 100) {
            return;
        }
        this.hoverAt = now;
        //  a satellite under the pointer: a hand, to say it can be clicked
        if (this.globes.size) {
            this.canvas.style.cursor = this.satAt(e) ? 'pointer' : '';
        }
        const r = this.canvas.getBoundingClientRect();
        this.raycaster.setFromCamera(new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
        this.hovered = null;
        for (const hit of this.raycaster.intersectObjects(this.scene.children, true)) {
            let o = hit.object;
            while (o && !o.userData.kind) {
                o = o.parent;
            }
            if (o && unseen(hit, o.userData.kind)) {
                continue;
            }
            if (o && 'built' === o.userData.kind) {
                this.hovered = o.userData.id;
            }
            if (o && 'person' !== o.userData.kind) {
                break;
            }
        }
    }

    //  Things' names (the owner's, 2026-12-12): not shown by default, as one
    //  needs a thing's name to do something with it; shown for the thing
    //  under the pointer, for every thing in build mode, and at Debug for
    //  those within a few metres. People's, boards' and ways' names stay
    thingTags_() {
        const near = 'debug' === this.detail && this.me ? this.me : null;
        for (const [id, tag] of this.thingTags) {
            if (!tag.parent || tag.userData.gone) {
                this.thingTags.delete(id);
                continue;
            }
            let show = this.build.on || id === this.hovered;
            if (!show && near) {
                const at = new Vector3();
                tag.getWorldPosition(at);
                show = Math.hypot(at.x - near.x, at.z - near.z) <= ThingTagMetres;
            }
            //  (what's wanted of it; the label mode has the last word: capTags)
            tag.userData.own = show;
        }
    }

    //  The box round |o|, as it stands
    boxOf(o) {
        return new Box3().setFromObject(o);
    }

    //  Whether oneself or the camera is in a way through, or right up
    //  against it (half a metre round it)
    inside(o) {
        const box = this.boxOf(o).expandByScalar(0.5);
        if (box.containsPoint(this.camera.position)) {
            return true;
        }
        const me = this.me;
        return !!me && box.containsPoint(new Vector3(me.x, (me.y || 0) + 1, me.z));
    }

    //  Whether the way through |o| is looked past by what |e| points: one is
    //  in it. In a headset one steps right up to a door to go through it, so
    //  there only when pointing back into the place
    past(e, o) {
        return this.inside(o) && !(this.vr.on && e.ray && this.vr.outward(e.ray, o));
    }

    //  ── The scene ─────────────────────────────────────────────────────

    //  After each change the map draws: the room again if it changed,
    //  then who and what is in it
    sync() {
        if (this.stopped) {
            return;
        }
        this.showBy();
        const zone = this.map.zone();
        //  the place's own sky, where its builders chose one
        const sky = (zone && zone.sky) || '';
        if (sky !== this.placeSky) {
            this.placeSky = sky;
            this.showBackdrop();
        }
        const key =zone && zone.layout ? JSON.stringify([zone.id, zone.layout, zone.gates, zone.exits, zone.portals, zone.physics, zone.looks, zone.grid, zone.tint], (k, v) => ('mid' === k || 'bytes' === k ? undefined : v)) : '';
        if (key !== this.roomKey) {
            this.roomKey = key;
            if (key !== this.loweredIn) {
                this.loweredIn = key;
                this.lowered.clear();
            }
            this.settleUntil = performance.now() + 5000;
            this.playSound();
            if (this.room) {
                this.scene.remove(this.room);
                this.dispose(this.room);
            }
            this.room = zone && zone.layout ? this.roomMaker.buildRoom(zone) : null;
            if (this.room) {
                this.scene.add(this.room);
            }
            this.people.dropMovers(this.movers, this.scene);
            for (const b of this.boards.values()) {
                this.scene.remove(b.group);
                this.dispose(b.group);
            }
            this.boards.clear();
        }
        if (zone && zone.layout) {
            this.builder.showBuild(true);
            this.builder.syncBuild(zone);
            this.roomMaker.syncBoards(zone);
            this.gateways.syncPortals(zone);
            this.people.syncMovers();
            this.hipDecks.syncDecks(zone);
        }
        this.syncWires(zone);
    }

    //  The room's data connections, as the Wires switch, the Detail and
    //  what's traced say
    syncWires(zone) {
        const links = [...(this.map.state()?.links?.values() || [])];
        const show = this.wiresOn || 'debug' === this.detail;
        if (!zone || !zone.layout) {
            this.wires.clear();
            this.scene.remove(this.wires.group);
            return;
        }
        //  each drawn thing by its id: movers, and boards' objects' screens
        const objects = new Map();
        for (const b of this.boards.values()) {
            b.group.traverse(o => {
                if ('object' === o.userData.kind && o.userData.id) {
                    objects.set(o.userData.id, o);
                }
            });
        }
        //  (a person carrying a deck: their wires end at it)
        const find = id => {
            const m = this.movers.get(id);
            return m ? m.group.getObjectByName('deck') || m.group : objects.get(id) || null;
        };
        //  its ways through, for the wall the node interface goes on
        const ways = waysOf(zone);
        //  what stands or hangs in the room, for a clear place on the wall
        const built = [...this.movers.entries()].filter(([id]) => id.startsWith('built:'));
        const others = built.map(([, m]) => m.group.position);
        //  their outlines, meshes only (not their name tags), and a board's
        //  room's furniture's, for what a wired thing stands on and what its
        //  wire goes round; measured as their models come
        const outlines = () => {
            const groups = built.map(([, m]) => m.group);
            this.room?.traverse(o => {
                if ('furniture' === o.userData.kind) {
                    groups.push(o);
                }
            });
            return groups.map(meshBox).filter(b => !b.isEmpty());
        };
        const on = this.wires.sync({ zone, links, show, traced: this.traced, detail: this.detail, find, ways, wallHeight: WallHeight, others, outlines });
        if (on && !this.wires.group.parent) {
            this.scene.add(this.wires.group);
        } else if (!on && this.wires.group.parent) {
            this.scene.remove(this.wires.group);
        }
    }

    //  Built things' live screens (space_screens.js): each found on its model
    //  once that's drawn (and again when it's drawn anew), drawn while near
    //  enough to see; none at Debug, where models aren't drawn
    screensTick(now) {
        if (!this.screens) {
            this.screens = new Map();
            this.casts = new Casts(on => this.map.joinScreens(on));
        }
        const seen = new Set();
        const shows = [];
        for (const [id, m] of this.movers) {
            if (!m.item || !['rain', 'node', 'cast'].includes(m.item.screen) || 'debug' === this.detail) {
                continue;
            }
            const cast = 'cast' === m.item.screen;
            seen.add(id);
            let s = this.screens.get(id);
            if (!s) {
                s = { screen: cast ? new CastScreen(this.casts) : new RainScreen(), parts: [], mats: [], tried: -Infinity };
                this.screens.set(id, s);
            }
            if (!s.parts.length || !s.parts.every(p => isAncestor(m.group, p))) {
                if (now - s.tried < 1000) {
                    continue;
                }
                s.tried = now;
                s.mats.forEach(x => x.dispose());
                s.parts = screenParts(m.group);
                s.mats = s.parts.length && s.screen.texture ? showOn(s.parts, s.screen) : [];
                if (!s.parts.length) {
                    continue;
                }
                s.height = new Box3().setFromObject(s.parts[0]).getSize(new Vector3()).y;
            }
            if (cast) {
                //  what's played at the terminal that casts to it: another
                //  picture on its parts when one starts or stops
                const terminal = Casts.terminalOf(m.item, this.map.state().entities);
                if (s.screen.step(terminal) && s.screen.texture) {
                    const was = s.mats;
                    s.mats = showOn(s.parts, s.screen);
                    was.forEach(x => x.dispose());
                }
                if (terminal) {
                    shows.push({ terminal, object: s.parts[0], height: s.height });
                }
            } else if (m.group.position.distanceTo(this.camera.position) < ScreenSeen) {
                //  a node's screen: its words, as its room says (rain alone while
                //  no node offers one)
                if ('node' === m.item.screen) {
                    const zone = this.map.state()?.entities?.get(m.item.zone);
                    const sc = zone?.screens?.[0];
                    s.screen.setWords(sc?.words || []);
                    s.screen.setValues(sc?.values || null);
                }
                s.screen.step(now);
            }
        }
        for (const [id, s] of this.screens) {
            if (!seen.has(id)) {
                s.mats.forEach(x => x.dispose());
                s.screen.dispose();
                this.screens.delete(id);
            }
        }
        this.casts.step(now, this.map.zone()?.id.replace(/^zone:/, ''), shows, this.camera, this.canvas.height, this.detail);
    }

    //  Each globe turned to the hub's now (H50), and the stars kept round
    //  the camera; a globe no longer in the scene let go
    globesTick() {
        const ms = this.map.hubNow ? this.map.hubNow() : Date.now();
        for (const g of this.globes) {
            let o = g.group;
            while (o.parent) {
                o = o.parent;
            }
            //  (one made but not yet placed waits; one gone is let go; one in
            //  a place seen through a gate turns there)
            if (o !== this.scene && !this.portals.some(p => p.scene === o)) {
                if (g.shown) {
                    //  (one picked round it no longer on the page's map)
                    const picked = !!(g.satellites && g.satellites.picked);
                    g.dispose();
                    this.globes.delete(g);
                    if (picked && this.map.showSatellite) {
                        this.map.showSatellite(null);
                    }
                }
                continue;
            }
            g.shown = true;
            g.turn(ms);
            //  the satellites' names (the stations', the one picked), hung
            //  once each on its anchor
            for (const a of g.satellites ? g.satellites.anchors : []) {
                if (a.obj.userData.release) {
                    continue;
                }
                const tag = label(a.name, '#' + new Color(a.colour).getHexString(), 0.2, 'thing');
                tag.position.y = 0.12;
                a.obj.add(tag);
                a.obj.userData.release = () => {
                    a.obj.remove(tag);
                    tag.material.map.dispose();
                    tag.material.dispose();
                };
            }
        }
        if (this.starSky) {
            this.starSky.follow(this.camera);
        }
    }

    //  The background: the place's own sky where its builders chose one
    //  (the switch set aside there), else as switched (the stage's light or
    //  dark), else the page's own colour; the button pressed while it's light
    showBackdrop() {
        const chose = (this.map.backdrop && this.map.backdrop()) || '';
        const page = new Color(this.colours.bg);
        //  the real stars (H50): a black sky, the stars drawn in it
        const starry = 'stars' === this.placeSky;
        const own = starry ? new Color(0x000004) : this.placeSky ? new Color(this.placeSky) : null;
        if (starry && !this.starSky) {
            this.starSky = new StarSky(300);
            this.scene.add(this.starSky.group);
        } else if (!starry && this.starSky) {
            this.scene.remove(this.starSky.group);
            this.starSky.dispose();
            this.starSky = null;
        }
        this.scene.background = own ?? ('light' === chose ? new Color(StageColours.light) : 'dark' === chose ? new Color(StageColours.dark) : page);
        const light = own ? own.getHSL({ h: 0, s: 0, l: 0 }).l > 0.5 : 'light' === chose || ('' === chose && page.getHSL({ h: 0, s: 0, l: 0 }).l > 0.5);
        this.backdropButton.setAttribute('aria-pressed', light ? 'true' : 'false');
        this.backdropButton.disabled = !!own;
        this.backdropButton.title = own ? 'This place has its own background, chosen by its builders' : 'A light background behind the place, or a dark one';
    }

    toggleBackdrop() {
        const light = 'true' === this.backdropButton.getAttribute('aria-pressed');
        if (this.map.setBackdrop) {
            this.map.setBackdrop(light ? 'dark' : 'light');
        }
        this.showBackdrop();
    }

    //  The Wires switch, kept on this device by the map page
    toggleWires() {
        this.wiresOn = !this.wiresOn;
        if (this.map.setWires) {
            this.map.setWires(this.wiresOn);
        }
        this.wiresButton.setAttribute('aria-pressed', this.wiresOn ? 'true' : 'false');
        this.syncWires(this.map.zone());
    }

    //  One thing's own connections shown or hidden (the tracer, later); a
    //  node interface's id, all of its room's
    trace(id, on = !this.traced.has(id)) {
        if (on) {
            this.traced.add(id);
        } else {
            this.traced.delete(id);
        }
        this.syncWires(this.map.zone());
        return on;
    }

    //  ── Choosing by Detail (build_asset_levels.md step 5) ─────────────

    //  The version of |look| to end with: its low one at Low, or where the
    //  room is more than this Detail draws and it was lowered; the hub's
    //  compressed copy at Medium; the model as made at High
    version(look) {
        if (!isLook(look)) {
            return look;
        }
        //  (at Debug as lines: a full one's would run together)
        if ('low' === this.detail || 'debug' === this.detail || this.lowered.has(look.sha256)) {
            return look.low || look.mid || look;
        }
        return ('medium' === this.detail && look.mid) || look;
    }

    //  Say |text| over the view for a while
    say(text) {
        this.vr.say(text);
        clearTimeout(this.toldTimer);
        this.told.textContent = text;
        this.told.hidden = false;
        this.toldTimer = setTimeout(() => {
            this.told.hidden = true;
        }, 8000);
    }

    //  ── Building (build_building.md §9) ───────────────────────────────

    //  The map page's bar (above the view), Build button (with the view's
    //  buttons) and panel (below), so they're in full screen too
    adopt(bar, panel) {
        this.stage.insertBefore(bar, this.view);
        this.stage.append(panel);
        //  the camera's buttons for building in the build bar, as they
        //  are for building alone
        const undo = bar.querySelector('#build-undo');
        (undo ? undo.parentNode : bar).insertBefore(this.shapeButton, undo);
        this.shapeButton.parentNode.insertBefore(this.flyButton, this.shapeButton);
        this.builder.showBuild();
    }

    //  ── Each frame ────────────────────────────────────────────────────

    tick(now) {
        if (this.stopped) {
            return;
        }
        //  (the headset asks for its own frames)
        if (!this.vr.on) {
            this.frame = requestAnimationFrame(t => this.tick(t));
        }
        const began = performance.now();
        const dt = Math.min(0.1, Math.max(0, now - this.last) / 1000);
        if (this.vr.on) {
            this.vr.look(now, dt);
        }
        if (this.bench && this.bench.sampling) {
            this.bench.gaps.push(now - this.last);
        }
        this.benching.adapt(now, now - this.last);
        this.wearing.sharpen(now);
        this.wearing.warmScenes(now);
        this.last = now;
        this.thingTags_();

        //  turning and looking up and down: the keys, or a standard
        //  controller's right stick (pushed up, one looks up)
        //  and the map's turn keys (< and > by default; facing.md)
        let turn = (this.turning.right ? 1 : 0) - (this.turning.left ? 1 : 0) + (this.map.keyTurn ? this.map.keyTurn() : 0);
        let look = (this.turning.up ? 1 : 0) - (this.turning.down ? 1 : 0);
        if (document.hasFocus() && navigator.getGamepads) {
            for (const pad of navigator.getGamepads()) {
                if (pad && pad.connected && 'standard' === pad.mapping) {
                    const v = pad.axes[2] || 0;
                    if (Math.abs(v) > 0.2) {
                        turn += v;
                    }
                    const u = pad.axes[3] || 0;
                    if (Math.abs(u) > 0.2) {
                        look -= u;
                    }
                }
            }
        }
        if (this.apart()) {
            //  saying nothing to the hub: one's figure stays as it is
            if (turn) {
                this.setYaw(this.yaw + turn * TurnSpeed * dt, true);
            }
        } else if (turn) {
            this.yawTarget = null;
            this.turnedAt = now;
            //  (come into another place meanwhile: the way one turns holds)
            this.placeSeen = (this.map.standing() || {}).place || null;
            this.setYaw(this.yaw + turn * TurnSpeed * dt);
        } else if ((this.turningByHand && this.turningByHand()) || now - (this.turnedAt || 0) < OwnTurnMs) {
            //  turning oneself (keys, or dragging just now): the hub's word
            //  of one's facing lags behind it, so isn't followed back
            const mine = this.map.standing();
            if (!this.newPlace(mine) && mine && 'number' === typeof mine.facing) {
                this.facingSeen = mine.facing;
            }
        } else {
            this.followFacing();
            this.turnToTarget(dt);
        }
        if (look) {
            this.lookUp(this.lookedUp() + look * PitchSpeed * dt);
        }

        const zone = this.map.zone();
        let me = null;
        this.grab.along();
        if (zone && zone.layout) {
            for (const [id, m] of this.movers) {
                if ('built' === m.item.type && this.rides.take(id, m)) {
                    continue;
                }
                let p = (m.item.heldBy && this.people.inHand(m.item, zone, m)) || this.map.posAt(m.item, zone);
                const held = this.builder.heldAt(id, p);
                if (held) {
                    p = held;
                    //  (its own way, if not turned: one drawn anew has none yet)
                    const faces = held.facing ?? m.item.facing;
                    if ('number' === typeof faces) {
                        m.group.rotation.y = turnOf(faces);
                    }
                    if (held.tilt) {
                        this.builder.drawLean(id, held.tilt);
                        m.leaned = true;
                    }
                } else {
                    this.face(m, p, dt, id === this.map.you() && !this.apart());
                }
                if (m.leaned && !(held && held.tilt)) {
                    //  (it leaned along with what it's under)
                    this.builder.drawLean(id, m.item.tilt);
                    m.leaned = false;
                }
                if (m.item.seat && !held) {
                    p = this.people.seatedAt(m, p);
                }
                const above = p.y || 0;
                this.moveLook(m, p);
                //  on top of a thing's own ground (a slab, a house's floor):
                //  who walks, and what was dropped there
                const stands = !held && !m.item.seat && !m.item.heldBy && (m.item.carry || 'built' !== m.group.userData.kind);
                const tumbled = !held && !m.item.heldBy && m.item.turned;
                if (stands && !p.turning && 'weightless' !== this.map.physicsOf(zone).mode) {
                    p = this.grounds.raised(m, p, dt);
                } else {
                    m.lift = undefined;
                }
                m.group.position.set(p.x, p.y || 0, p.z);
                if (tumbled || m.tumbled) {
                    this.tumble(m, p, tumbled);
                }
                m.group.position.y += this.grab.raise(id);
                //  (none where there's no floor: a weightless sphere's)
                m.shadow.visible = above > 0.05 && (this.low || 0) >= 0;
                m.shadow.position.set(p.x, (m.lift || 0) + 0.02, p.z);
                if (id === this.map.you()) {
                    me = p;
                }
            }
            this.rides.draw();
            if (!me && this.firstPerson) {
                const mine = this.map.standing();
                if (mine && mine.place === zone.id && mine.at) {
                    me = this.map.posAt(mine, zone);
                }
            }
        }
        this.me = me;
        this.builder.placeHandles();
        this.roomMaker.doorsAt(zone);
        for (const mixer of this.mixers) {
            mixer.update(dt);
        }
        for (const f of this.fills) {
            if (f.mesh.userData.gone) {
                this.fills.delete(f);
            } else if (!this.still) {
                f.tick(performance.now() / 1000);
            }
        }
        if (this.flipbooks.size) {
            const seconds = performance.now() / 1000;
            for (const book of this.flipbooks) {
                flipFrame(book, seconds);
            }
        }
        //  mouths, faces and blinks, before each VRM's update takes up its
        //  expressions
        this.people.moveMouths();
        this.people.showFaces(now);
        for (const vrm of this.vrms) {
            //  on what the shared clips just set (wear)
            if (vrm.hubArms) {
                fitArms(vrm, vrm.hubArms, vrm.hubMixer, vrm.hubClips);
            }
            //  or hanging limp (figure_pose.js)
            if (vrm.hubLimp) {
                vrm.hubLimp.tick(dt);
            }
            vrm.update(dt);
        }
        this.wires.tick(now / 1000);
        this.globesTick();
        this.gateways.portalMovers(dt);
        this.screensTick(now);
        this.chessPlay.chessTick();
        this.chessPlay.chessMoves(now);
        this.hipDecks.bobDecks(now / 1000);
        this.devTools.tick(now / 1000);
        this.taken.tick(performance.now() / 1000);
        this.cables.tick('debug' === this.detail ? null : zone, now / 1000);
        this.people.showSpeakers(now / 1000);
        this.placeCamera(zone, me, dt);
        //  what's drawn, by pass: High draws the room more than once, then
        //  its labels, and the renderer remembers the last alone
        this.drawnNow = { calls: 0, triangles: 0, most: 0 };
        this.scene.onAfterRender = renderer => {
            const { calls, triangles } = renderer.info.render;
            this.drawnNow.calls += calls;
            this.drawnNow.triangles += triangles;
            if (triangles >= this.drawnNow.most) {
                this.drawnNow.most = triangles;
                this.roomDrawn = { calls, triangles };
            }
        };
        this.gateways.drawPortals();
        this.drawFrame();
        if (!this.vr.on) {
            this.panels.draw();
        }
        if (this.bench && this.bench.sampling) {
            this.bench.calls += this.drawnNow.calls;
            this.bench.triangles += this.drawnNow.triangles;
            this.bench.work += performance.now() - began;
            this.bench.n++;
        }

        this.frames++;
        if (now - this.fpsAt >= 1000) {
            this.fps.textContent = `${Math.round((this.frames * 1000) / (now - this.fpsAt))} fps`;
            this.frames = 0;
            this.fpsAt = now;
        }
    }

    //  A worn look walking or running while its wearer moves, idle when they
    //  stand (build_looks_content.md step b), blended over a fifth of a second
    moveLook(m, p) {
        const moves = m.group.userData.moves;
        if (!moves) {
            return;
        }
        const speed = (m.item && m.item.speed) || 0;
        const seated = !!(m.item && m.item.seat);
        const now = performance.now();
        const id = m.group.userData.id;
        const talking = !!(this.map.speaking && (this.map.speaking() || {})[id]);
        const shown = this.map.expressions && this.map.expressions();
        const said = shown && shown.get(id);
        const showing = said && Date.now() < said.until ? said.emoji : null;
        //  in the air: rising or falling faster than stairs or a ramp take
        //  one (a jump, a fall), from how its height changes frame to frame
        const y = p.y || 0;
        const vy = undefined === moves.lastY ? 0 : (y - moves.lastY) / Math.max(0.001, (now - moves.lastAt) / 1000);
        moves.lastY = y;
        moves.lastAt = now;
        const airborne = !seated && Math.abs(vy) > 1.2 && y > 0.05;
        const ends = a => now + a.getClip().duration * 1000;
        let want;
        if (seated && moves.sit) {
            //  sitting (H43 step c): down first, once, then sat (talking,
            //  while they speak)
            if (!moves.seated) {
                moves.seated = true;
                moves.until = moves.sitDown ? ends(moves.sitDown) : 0;
            }
            want = moves.sitDown && now < moves.until ? moves.sitDown : talking && moves.sitTalk ? moves.sitTalk : moves.sit;
        } else if (airborne && moves.jump) {
            //  off the ground: off once, then in the air
            if (!moves.inAir) {
                moves.inAir = true;
                moves.until = moves.jumpStart && vy > 0 ? now + Math.min(400, moves.jumpStart.getClip().duration * 1000) : 0;
            }
            want = moves.jumpStart && now < moves.until ? moves.jumpStart : moves.jump;
        } else {
            //  down again: landing, once, unless walking straight off
            if (moves.inAir) {
                moves.inAir = false;
                moves.until = moves.jumpLand && !p.moving ? now + Math.min(600, moves.jumpLand.getClip().duration * 1000) : 0;
                moves.landing = true;
            }
            //  up again: standing up, once, unless walking straight off
            if (moves.seated) {
                moves.seated = false;
                moves.until = moves.standUp && !p.moving ? ends(moves.standUp) : 0;
                moves.landing = false;
            }
            //  a wave, once, as 👋 is shown; a dance while 🎉 is
            if ('👋' === showing && moves.wave && said.at !== moves.waved) {
                moves.waved = said.at;
                moves.until = ends(moves.wave);
                moves.landing = false;
                moves.waving = true;
            }
            const busy = now < moves.until;
            if (!busy) {
                moves.waving = false;
            }
            if (p.moving) {
                want = speed > 2.5 && moves.run ? moves.run : moves.walk;
            } else if (busy) {
                want = moves.waving ? moves.wave : moves.landing ? moves.jumpLand : moves.standUp;
            } else if ('🎉' === showing && moves.dance) {
                want = moves.dance;
            } else {
                want = talking && moves.talk ? moves.talk : moves.idle;
            }
            want = want || moves.idle;
        }
        if (want === moves.now) {
            return;
        }
        want.reset().play();
        moves.now.crossFadeTo(want, 0.2, false);
        moves.now = want;
    }

    //  A figure turns, not at once, to the way it faces (facing.md): one's
    //  own, the way one looks; others' as the hub says (degrees clockwise
    //  from north); something the hub gives no facing, the way it walks,
    //  keeping the way it last faced when it stands. Looks face +z.
    face(m, p, dt, mine) {
        //  (one sent home faces its own way at once, as what's on it does)
        const was = m.away && !m.item.away ? null : m.was;
        m.away = m.item.away;
        m.was = { x: p.x, z: p.z };
        const r = m.group.rotation;
        if (undefined !== p.turn) {
            //  in someone's hand: as they face, at once
            r.y = p.turn;
            return;
        }
        let want = null;
        if (mine) {
            want = Math.PI - this.yaw;
        } else if ('number' === typeof (p.facing ?? m.item.facing)) {
            //  (|p|'s own: one carried, turned by who carries it)
            want = Math.PI - ((p.facing ?? m.item.facing) * Math.PI) / 180;
        } else if (was) {
            const dx = p.x - was.x;
            const dz = p.z - was.z;
            //  slower than 20 cm a second is standing (and a jump on the
            //  spot doesn't turn one); more than a metre at once is being
            //  put somewhere, not walking
            const d2 = dx * dx + dz * dz;
            if (dt && d2 >= 0.04 * dt * dt && d2 <= 1) {
                want = Math.atan2(dx, dz);
            }
        }
        if (null === want) {
            return;
        }
        //  the short way round
        const by = Math.atan2(Math.sin(want - r.y), Math.cos(want - r.y));
        //  (one just drawn, or drawn anew, faces its way from the start)
        if (this.still || !was) {
            r.y = want;
            return;
        }
        r.y += by * Math.min(1, dt * FaceSpeed);
    }

    //  Mover |m| at |p| turned as it tumbles, or lies as it fell (|how|: a
    //  thing's turned, 1.61), about its own middle; upright again without
    tumble(m, p, how) {
        const { group } = m;
        m.tumbled = !!how;
        if (!how) {
            group.rotation.set(0, 'number' === typeof m.item.facing ? turnOf(m.item.facing) : group.rotation.y, 0);
        } else {
            const q = group.quaternion;
            if (p.turning) {
                q.fromArray(p.turning.from).slerp(new Quaternion().fromArray(p.turning.to), p.turning.part);
            } else if (how.turn) {
                q.fromArray(how.turn);
            }
            q.normalize();
            const up = new Vector3(0, how.half, 0).applyQuaternion(q);
            group.position.set(p.x - up.x, (p.y || 0) + how.mid - up.y, p.z - up.z);
        }
        //  its name still over it
        const tag = this.thingTags.get(m.item.id);
        if (tag && tag.parent === group) {
            tag.userData.over ??= tag.position.y;
            tag.position.set(0, tag.userData.over, 0);
            if (how) {
                const over = new Vector3(0, tag.userData.over - how.half, 0).applyQuaternion(group.quaternion.clone().invert());
                tag.position.set(over.x, over.y + how.half, over.z);
            }
        }
    }

    //  How far along |v| from |me| is clear of |zone|'s own buildings, and of
    //  the tall things built in it that are solid (a house; not a pole, whose
    //  coming between would make the camera jump), looked up twice a second
    clearFor(zone, me, v) {
        const now = performance.now();
        if (this.solidsOf !== zone.id || now - this.solidsAt > 500) {
            this.solidsOf = zone.id;
            this.solidsAt = now;
            this.tall = solidBlocks(
                (zone.solids || []).filter(s => undefined === s.height || s.height >= LookOver),
                CameraClear,
            );
            for (const f of this.gateFrames.values()) {
                this.tall.push(...thingBlocks(f, f.size, CameraClear));
            }
            for (const e of this.map.state()?.entities?.values() ?? []) {
                if ('built' === e.type && e.solid && e.zone === zone.id && 'partition' !== e.kind && e.size && e.size.y >= LookOver) {
                    this.tall.push(...thingBlocks(e, e.size, CameraClear).filter(b => Math.max(b.half, b.thick) - CameraClear >= WideEnough));
                }
            }
        }
        return blockHit(this.tall, me, v);
    }

    placeCamera(zone, me, dt) {
        if (this.vr.on) {
            this.vr.follow(zone, me, dt);
            return;
        }
        if (!this.build.on && this.overBoard && this.chessPlay.overBoardCamera(me)) {
            return;
        }
        if (this.fly.place(zone, dt)) {
            return;
        }
        //  a place with much to see up high is come into looking up, as far
        //  as it says (start.up); left again, level as before
        if (me && zone && this.pitchIn !== zone.id) {
            const up = (((zone.start && zone.start.up) || 0) * Math.PI) / 180;
            if (up !== (this.restPitch || 0)) {
                this.setPitch(up);
            }
            this.restPitch = up;
            this.pitchIn = zone.id;
        }
        //  the free look (the middle button held): the camera's way, over
        //  the way one faces; let go, it stays there till one moves, then
        //  eases back the short way round
        const look = this.look;
        if (look.kept && (!me || Math.hypot(me.x - look.kept.x, (me.y || 0) - look.kept.y, me.z - look.kept.z) > 0.05)) {
            look.kept = null;
        }
        if (!look.held && !look.kept && (look.yaw || look.pitch)) {
            look.yaw = Math.atan2(Math.sin(look.yaw), Math.cos(look.yaw));
            const k = this.still ? 0 : Math.exp(-dt * 8);
            look.yaw = Math.abs(look.yaw * k) < 0.002 ? 0 : look.yaw * k;
            look.pitch = Math.abs(look.pitch * k) < 0.002 ? 0 : look.pitch * k;
        }
        const yaw = this.yaw + look.yaw;
        const pitch = Math.min(MaxPitch, Math.max(-MaxPitch, this.pitch + look.pitch));
        const forward = new Vector3(Math.sin(yaw), 0, -Math.cos(yaw));
        if (me) {
            const y = me.y || 0;
            if (this.firstPerson) {
                //  from the eyes, the way one looks, up or down too
                //  ahead of them as far as a pinch took it, inside the walls
                const level = Math.cos(pitch);
                let a = this.ahead || 0;
                const o = outlineOf(zone.layout.size);
                while (a > 0 && !o.contains({ x: me.x + forward.x * level * a, z: me.z + forward.z * level * a }, 0.3)) {
                    a = Math.max(0, a - 0.25);
                }
                a = furthest(a, Math.min(this.ahead || 0, a + 0.25), n => o.contains({ x: me.x + forward.x * level * n, z: me.z + forward.z * level * n }, 0.3));
                a = Math.min(a, this.clearFor(zone, me, { x: forward.x * level, z: forward.z * level }));
                const eye = new Vector3(me.x + forward.x * level * a, y + EyeHeight + Math.sin(pitch) * a, me.z + forward.z * level * a);
                const top = this.ceiling > 0 ? this.ceiling - 0.2 : Infinity;
                eye.y = Math.min(top, Math.max((this.low || 0) + 0.2, eye.y));
                this.roomMaker.inBall(eye, 0.3);
                this.camera.position.copy(eye);
                this.camera.lookAt(eye.x + forward.x * level, eye.y + Math.sin(pitch), eye.z + forward.z * level);
            } else {
                //  behind and above, lower when looking up, higher when
                //  looking down; inside the walls, nearer where there
                //  isn't room, and between the floor and the top
                const over = Math.min(1.4, Math.max(-0.15, Over - pitch));
                const back = Math.cos(over);
                const o = outlineOf(zone.layout.size);
                let d = this.behind;
                while (d > NearBehind && !o.contains({ x: me.x - forward.x * d * back, z: me.z - forward.z * d * back }, 0.4)) {
                    d -= 0.25;
                }
                d = furthest(d, Math.min(this.behind, d + 0.25), n => o.contains({ x: me.x - forward.x * n * back, z: me.z - forward.z * n * back }, 0.4));
                //  and out of the place's own buildings
                d = Math.min(d, Math.max(NearestBehind, this.clearFor(zone, me, { x: -forward.x * back, z: -forward.z * back })));
                //  one standing right by a wall: turning along it, the room
                //  behind them comes and goes all at once: the camera eases
                //  there
                if (this.still || undefined === this.backed || this.backedIn !== zone.id) {
                    this.backed = d;
                }
                this.backedIn = zone.id;
                this.backed += (d - this.backed) * (1 - Math.exp(-dt * 8));
                d = this.backed;
                const top = this.ceiling > 0 ? this.ceiling - 0.2 : Infinity;
                const cy = Math.min(top, Math.max((this.low || 0) + 0.2, y + 1.2 + Math.sin(over) * d));
                this.camera.position.set(me.x - forward.x * d * back, cy, me.z - forward.z * d * back);
                this.roomMaker.inBall(this.camera.position, 0.4);
                //  looking up past level, the camera looks over one's head
                const ahead = Math.max(0, pitch - Over) * 4;
                this.camera.lookAt(me.x + forward.x * ahead, y + 1.2 + ahead * 0.5, me.z + forward.z * ahead);
            }
            return;
        }
        this.me = null;
        //  not in the world: round the place, slowly (still, for those who
        //  ask for less motion)
        const size = zone && zone.layout ? Math.max(zone.layout.size.x, zone.layout.size.z) : 20;
        if (!this.still) {
            this.orbit += dt * 0.08;
        }
        const a = this.orbit + this.yaw;
        this.camera.position.set(Math.sin(a) * size * 0.8, size * 0.5, Math.cos(a) * size * 0.8);
        this.camera.lookAt(0, 0, 0);
    }

    //  ── Detail (build_looks_content.md decision 7) ─────────────────────

    //  What this Detail draws with
    draws() {
        return drawsAt(this.detail);
    }

    //  Whether the sun casts shadows
    shadows() {
        return this.draws().lit;
    }

    //  A surface's material: plain light at Debug and Light, a physically
    //  based one (lit by the room's soft light) at Standard and Full
    stuff(opts) {
        return this.shadows() ? new MeshStandardMaterial({ roughness: 0.8, metalness: 0, ...opts }) : new MeshLambertMaterial(opts);
    }

    //  The renderer, the lights and the environment as the detail says;
    //  |rebuild|, everything drawn again in its new materials
    applyDetail(rebuild = true) {
        const r = this.renderer;
        //  frames redrawn and looks read again: not judged for a while
        this.settleUntil = performance.now() + 5000;
        const draws = this.draws();
        const lit = draws.lit;
        this.dots();
        //  true colours: tone mapped, but for the debug view's plain look
        r.toneMapping = 'debug' === this.detail ? NoToneMapping : NeutralToneMapping;
        r.toneMappingExposure = 1;
        r.shadowMap.enabled = lit;
        r.shadowMap.type = PCFShadowMap;
        if (lit && !this.environment) {
            const pmrem = new PMREMGenerator(r);
            this.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
            pmrem.dispose();
        }
        this.scene.environment = lit ? this.roomMaker.environmentHere() : null;
        this.hemi.intensity = this.roomMaker.skyLight();
        this.scene.environmentIntensity = this.roomMaker.reflections();
        if (lit && !this.sun) {
            this.sun = new DirectionalLight(0xffffff, OutdoorSun);
            this.sun.castShadow = true;
            this.sun.shadow.bias = -0.0005;
            this.sun.shadow.normalBias = 0.02;
            this.scene.add(this.sun, this.sun.target);
        }
        //  High's effects, read the first time they're wanted; made again
        //  for a Detail with others
        if (this.fx && this.fxFor !== draws) {
            this.effects(false);
        }
        this.effects(draws.effects);
        if (this.sun) {
            this.sun.visible = lit && !this.light.on;
            this.sun.intensity = this.indoors ? IndoorSun : OutdoorSun;
            const size = draws.sun || 1024;
            if (this.sun.shadow.mapSize.x !== size) {
                this.sun.shadow.mapSize.set(size, size);
                this.sun.shadow.map?.dispose();
                this.sun.shadow.map = null;
            }
            this.sun.shadow.radius = draws.soft || 4;
        }
        if (rebuild) {
            this.people.dropMovers(this.movers, this.scene);
            this.builder.redrawRoom();
        }
    }

    //  High's effects (space_fx.js: selective glow, soft shadows in
    //  corners) made or let go
    //  (wanted here; made at the next frame, once the view is ready, and
    //  drawn without them if they can't be: drawFrame)
    effects(on) {
        this.fxWanted = on && !this.stopped;
        if (!this.fxWanted) {
            this.fx?.dispose();
            this.fx = null;
        }
    }

    //  Each label shown as the label mode says (All, Nearby, People only,
    //  Off; build mode's own always), and kept between
    //  its size's least and most height on the screen (those gone from the
    //  scene let go)
    capTags() {
        //  (in a headset, as large to the eye as on a page 900 high)
        const k = this.vr.on ? 706 : this.h / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
        const mode = this.map.labels ? this.map.labels() : 'all';
        const size = LabelSizes[this.map.labelSize ? this.map.labelSize() : 'm'] || LabelSizes.m;
        this.camera.getWorldPosition(tagEye);
        for (const s of Tags) {
            if (!s.parent) {
                continue;
            }
            const base = s.userData.tag;
            s.getWorldPosition(tagAt);
            s.parent.getWorldScale(tagScale);
            const d = Math.max(0.01, tagAt.distanceTo(tagEye));
            const kind = s.userData.kind || 'thing';
            let show = false !== s.userData.own;
            if (show && 'build' !== kind) {
                show = 'all' === mode || ('people' === mode && 'person' === kind) || ('near' === mode && d <= NearLabelMetres);
            }
            //  one's own name: only with all labels on (one knows who one is)
            if (s.userData.mine && 'all' !== mode) {
                show = false;
            }
            s.visible = show;
            if (!show) {
                continue;
            }
            const px = (base.h * tagScale.y * k) / d;
            const shrink = 'person' === kind ? PersonLabelScale : 1;
            const most = size.max * shrink;
            const least = size.min * shrink;
            const f = px > most ? most / px : px < least ? least / px : 1;
            s.scale.set(base.w * f, base.h * f, 1);
        }
    }

    //  A frame, at High with its effects (space_fx.js), else drawn plainly
    drawFrame() {
        this.capTags();
        this.vr.aside(() => this.light.tick(performance.now()));
        if (this.vr.on) {
            this.renderer.render(this.scene, this.camera);
            return;
        }
        if (this.fxWanted && !this.fx && !this.fxFailed) {
            try {
                this.fxFor = this.draws();
                this.fx = new Effects(this.renderer, this.scene, this.camera, this.fxFor);
                this.fx.setSize(this.w || 600, this.h || 400);
            } catch (e) {
                this.fxFailed = true;
                console.warn(`3D view: High's effects couldn't be made, so it's drawn without them: ${e.message}`);
            }
        }
        if (this.fx) {
            //  the frame with its effects, without the labels; then the
            //  labels alone over it, as drawn
            this.camera.layers.disable(LabelLayer);
            this.fx.render();
            this.camera.layers.set(LabelLayer);
            const clear = this.renderer.autoClear, background = this.scene.background, shadows = this.renderer.shadowMap.autoUpdate;
            this.renderer.autoClear = false;
            this.renderer.shadowMap.autoUpdate = false;
            this.scene.background = null;
            this.renderer.render(this.scene, this.camera);
            this.scene.background = background;
            this.renderer.shadowMap.autoUpdate = shadows;
            this.renderer.autoClear = clear;
            this.camera.layers.enable(0);
        } else {
            this.renderer.render(this.scene, this.camera);
        }
        //  being taken somewhere: over all of it
        this.taken.draw(this.renderer, performance.now() / 1000);
    }

    //  Those this device may draw
    details() {
        return Details.filter(d => 'ultra' !== d || this.ultra);
    }

    //  The next detail, kept in this browser
    cycleDetail() {
        const all = this.details();
        this.toDetail(all[(all.indexOf(this.detail) + 1) % all.length]);
    }

    //  What |id| comes to as drawn now: its triangles, its pieces, and its
    //  largest picture's longer side, in pixels; null where it isn't drawn
    modelOf(id) {
        const m = this.movers.get(id);
        if (!m) {
            return null;
        }
        const out = { triangles: 0, draws: 0, picture: 0 };
        m.group.traverse(o => {
            if (!o.isMesh || !o.geometry) {
                return;
            }
            const g = o.geometry;
            const n = g.index ? g.index.count : (g.attributes.position?.count ?? 0);
            out.triangles += Math.round(n / 3) * (o.isInstancedMesh ? o.count : 1);
            out.draws++;
            for (const mat of [o.material].flat()) {
                for (const v of Object.values(mat ?? {})) {
                    if (v?.isTexture && v.image) {
                        out.picture = Math.max(out.picture, v.image.width || 0, v.image.height || 0);
                    }
                }
            }
        });
        return out;
    }

    //  |detail|, as the person chose; null for none, where it finds its own
    //  again, from Medium
    toDetail(detail) {
        this.detailChosen = this.details().includes(detail);
        this.detail = this.detailChosen ? detail : 'medium';
        //  kept by the map page, as its other settings are
        if (this.map.setDetail) {
            this.map.setDetail(this.detailChosen ? this.detail : null);
        }
        this.detailButton.textContent = 'Detail: ' + DetailNames[this.detail];
        this.benchButton.hidden = this.longBenchButton.hidden = 'debug' !== this.detail;
        this.applyDetail();
    }

    //  Debug: a thrown thing's path as a line, from its pieces
    flightPath(t, group) {
        const zone = this.map.zone();
        if (!zone) {
            return;
        }
        const pts = [];
        const last = t.flight[t.flight.length - 1].t;
        const since = Date.parse(t.since || '') || 0;
        for (let ms = 0; ms <= last; ms += 50) {
            const p = this.map.posAt(t, zone, since + ms);
            pts.push(p.x, p.y || 0, p.z);
        }
        const line = new Line(new BufferGeometry().setAttribute('position', new Float32BufferAttribute(pts, 3)), new LineBasicMaterial({ color: this.colours.warn }));
        line.raycast = () => {};
        //  in the room's frame, not the thing's: added beside it
        line.userData.path = true;
        this.scene.add(line);
        group.userData.path = line;
    }

    dispose(group) {
        if (group.userData && group.userData.path) {
            this.scene.remove(group.userData.path);
            group.userData.path.geometry.dispose();
            group.userData.path.material.dispose();
            group.userData.path = null;
        }
        const own = new Set();
        group.traverse(o => {
            //  a look being read for it is not put on when it comes
            o.userData.gone = true;
            if (o.userData.mixer) {
                this.mixers.delete(o.userData.mixer);
            }
            //  an avatar's materials are its own, and go with it (its
            //  pictures and shapes are the read one's, kept for others)
            //  (what it wears is a look like any other)
            if (o.userData.vrm) {
                this.vrms.delete(o.userData.vrm);
                this.wearing.dropFlipbooks(o);
                o.traverse(x => own.add(x));
            }
            //  each copy has its own bones
            o.skeleton?.dispose();
            //  a deck's live screen, drawn for it alone
            if (o.userData.liveScreen) {
                o.userData.liveScreen.dispose();
            }
            //  a look's model: the read model's own, kept for others (but
            //  for a copy of its material made for this alone: a deck's lights)
            if (o.userData.shared) {
                if (o.userData.ownMaterial) {
                    [o.material].flat().forEach(m => m.dispose());
                }
                return;
            }
            if (!isShared(o.geometry)) {
                o.geometry?.dispose?.();
            }
            //  (an avatar's part drawn with an outline has two materials)
            for (const m of o.material ? [o.material].flat() : []) {
                if (own.has(o)) {
                    freeMaterial(m, true);
                    continue;
                }
                //  pictures are kept for the next time someone is drawn
                if (m.map && ![...faces.values()].includes(m.map)) {
                    m.map.dispose();
                }
                m.dispose();
            }
        });
    }

    //  Nothing drawn, and nothing cast fetched, while something else fills
    //  the screen; then on from where it was
    rest(on) {
        cancelAnimationFrame(this.frame);
        if (on) {
            this.casts?.leave();
        } else if (!this.stopped) {
            this.last = performance.now();
            this.frame = requestAnimationFrame(t => this.tick(t));
        }
    }

    stop() {
        this.stopped = true;
        this.fly.stop();
        this.painting.stop();
        this.laying.stop();
        this.vr.stop();
        this.devTools.stop();
        this.panels.stop();
        this.casts?.stop();
        cancelAnimationFrame(this.frame);
        this.starSky?.dispose();
        this.lines.dispose();
        for (const g of this.globes) {
            g.dispose();
        }
        this.globes.clear();
        this.gateways.dropPortals();
        this.gateways.dropPockets();
        clearTimeout(this.toldTimer);
        this.effects(false);
        this.light.stop();
        if (this.audio) {
            this.audio.pause();
            this.audio.removeAttribute('src');
            this.audio = null;
        }
        if (document.fullscreenElement === this.stage) {
            document.exitFullscreen?.();
        }
        //  out of the page's build bar and menu
        this.flyButton?.remove();
        this.shapeButton?.remove();
        this.tools?.remove();
        this.help?.remove();
        this.resizer?.disconnect();
        for (const [target, type, fn, options] of this.listeners) {
            target.removeEventListener(type, fn, options);
        }
        if (this.scene) {
            for (const child of [...this.scene.children]) {
                this.dispose(child);
            }
        }
        //  the looks' models, read once and shared
        this.mixers.clear();
        this.flipbooks.clear();
        this.vrms.clear();
        for (const p of this.models.values()) {
            p.then(gltf => gltf && gltf.scene && freeModel(gltf.scene));
        }
        this.models.clear();
        this.idle.clear();
        this.warmTarget?.dispose();
        this.renderer?.dispose();
        this.box.textContent = '';
    }
}
