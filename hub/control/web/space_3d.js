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
    AnimationMixer,
    LoopOnce,
    Box3,
    BackSide,
    BoxGeometry,
    BufferGeometry,
    CanvasTexture,
    Color,
    CylinderGeometry,
    DoubleSide,
    EquirectangularReflectionMapping,
    FrontSide,
    EdgesGeometry,
    Float32BufferAttribute,
    Group,
    HemisphereLight,
    LineBasicMaterial,
    Line,
    LineLoop,
    LineSegments,
    Mesh,
    MeshBasicMaterial,
    MeshLambertMaterial,
    MeshStandardMaterial,
    DirectionalLight,
    NeutralToneMapping,
    NoToneMapping,
    PCFShadowMap,
    PMREMGenerator,
    ShadowMaterial,
    Shape,
    ShapeGeometry,
    CircleGeometry,
    ConeGeometry,
    OctahedronGeometry,
    Plane,
    RingGeometry,
    PerspectiveCamera,
    PlaneGeometry,
    PointLight,
    ShaderMaterial,
    WebGLRenderTarget,
    Matrix4,
    Frustum,
    Raycaster,
    RepeatWrapping,
    Scene,
    SphereGeometry,
    Sprite,
    SpriteMaterial,
    SRGBColorSpace,
    TextureLoader,
    Vector2,
    Vector3,
    WebGLRenderer,
} from '../vendor/three/build/three.module.js';
import { clone as cloneModel } from '../vendor/three/examples/jsm/utils/SkeletonUtils.js';
import { RoomEnvironment } from '../vendor/three/examples/jsm/environments/RoomEnvironment.js';
import { HDRLoader } from '../vendor/three/examples/jsm/loaders/HDRLoader.js';
import { avatarClips, fetchGlb, fitArms, freeMaterial, freeModel, restingPose, sharedArmFit, useRenderer } from './model_load.js';
import { firstDetail, lightFirst, Meter, seenSize, tooSlow, WorthSeeing } from './detail_guess.js';
import { Effects } from './space_fx.js';
import { meshBox, nodeColour, Wires } from './space_wires.js';
import { gateFrame, waysOf } from './wire_plan.js';
import { isSphere, lowOf, outlineOf, turnOf as wallTurn } from './room_shape.js';
import { piecesOf } from './partition.js';
import { fitFrame, GateFill, openingOf, openingShape, PaneAt } from './space_gates.js';
import { Globe, PickPixels, StarSky } from './space_globe.js';
//  how near a dot over the globe's face must be to be picked, pixels
const FacePickPixels = 4;
import { DeckScreen, isScreenPart, RainScreen, screenParts, showOn } from './space_screens.js';
import { ChessSet, setParts, squareAt, squareMiddle, squareWords } from './space_chess.js';
import { movesFrom } from './chess_moves.js';
import { StageColours } from './model_stage.js';
import { applyOptions, readOptions } from './look_options.js';
import { applyMouth, mouthMeshes } from './mouth_shapes.js';
import { Waker, WakeNear } from './model_wake.js';

//  Looks (looks.ts, build_board_manifest.md decision 12): what the hub
//  says to draw for a slot, in place of the shape built in here. A model is
//  fitted into its slot's box (width, height, depth in metres), keeping its
//  proportions, standing on the floor; a room's is drawn at its own size
const SlotBoxes = {
    door: [1.4, 2.3, 0.4],
    portal: [1.2, 3, 1.2],
    board: [2.4, 1.6, 0.4],
    person: [0.8, 1.8, 0.8],
    mob: [1, 1.8, 1],
    object: [0.6, 1.2, 0.6],
};
//  only the hub's own files, by hash
const isLook = look => !!look && 'string' === typeof look.url && /^\/assets\/[0-9a-f]{64}$/.test(look.url);
const lookUrl = look => (isLook(look) ? look.url : null);

//  What a room may draw at each Detail before its heaviest looks are drawn
//  as their low versions (build_asset_levels.md §7): about three quarters
//  of what a recent phone held at 60 fps on the bench (1,700 to 1,800 draw
//  calls, 1.3 million triangles). Provisional, until more devices are tried
const RoomLimits = {
    low: { calls: 600, triangles: 300_000 },
    medium: { calls: 1000, triangles: 700_000 },
    high: { calls: 1400, triangles: 1_000_000 },
};

//  The triangles a model draws
function triangles(model) {
    let n = 0;
    model.traverse(o => {
        if (o.isMesh && o.geometry) {
            const g = o.geometry;
            n += Math.floor((g.index ? g.index.count : g.attributes.position ? g.attributes.position.count : 0) / 3);
        }
    });
    return n;
}

//  A model's flipbook screens (hub plan H45): a material whose glTF extras
//  say hubFlipbook { columns, rows, frames, fps } has its picture (and its
//  glow) as a grid of frames, shown one at a time, in order, round and
//  round. Each such material taken once (copies of a model share it), its
//  pictures set to show one cell; returned for flipFrame to step
const MaxFlipbookCells = 1024;
//  how long a look that couldn't be read is left before it's tried again
const ReadAgainMs = 15_000;
function flipbooksOf(model) {
    const out = [];
    model.traverse(o => {
        if (!o.isMesh) {
            return;
        }
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
            const f = m && m.userData && m.userData.hubFlipbook;
            if (!f || m.userData.hubFlipping) {
                continue;
            }
            const columns = Math.floor(Number(f.columns));
            const rows = Math.floor(Number(f.rows));
            const frames = Math.floor(Number(f.frames));
            const fps = Number(f.fps);
            const maps = [...new Set([m.map, m.emissiveMap].filter(Boolean))];
            if (!maps.length || !(columns >= 1 && rows >= 1 && columns * rows <= MaxFlipbookCells && frames >= 1 && frames <= columns * rows && fps > 0 && fps <= 60)) {
                continue;
            }
            m.userData.hubFlipping = true;
            for (const map of maps) {
                map.repeat.set(1 / columns, 1 / rows);
            }
            const book = { maps, columns, rows, frames, fps, shown: -1 };
            flipFrame(book, 0);
            out.push(book);
        }
    });
    return out;
}

//  |book| showing its frame for |seconds| (a glTF picture's first row at
//  the top: the frames read left to right, top to bottom)
function flipFrame(book, seconds) {
    const i = Math.floor(seconds * book.fps) % book.frames;
    if (i === book.shown) {
        return;
    }
    book.shown = i;
    for (const map of book.maps) {
        map.offset.set((i % book.columns) / book.columns, Math.floor(i / book.columns) / book.rows);
    }
}

//  |model| scaled to fit in a box of |w| by |h| by |d|, on the floor, in
//  the middle
function fit(model, [w, h, d]) {
    const box = new Box3().setFromObject(model);
    const size = box.getSize(new Vector3());
    const scale = Math.min(w / (size.x || 1), h / (size.y || 1), d / (size.z || 1));
    model.scale.multiplyScalar(scale);
    const fitted = new Box3().setFromObject(model);
    const middle = fitted.getCenter(new Vector3());
    model.position.x -= middle.x;
    model.position.z -= middle.z;
    model.position.y -= fitted.min.y;
}

//  A model as made, in metres (an object's own: world.object#model), stood
//  on the floor in the middle; fitted to |box| instead where its height
//  can't be metres
function fitAsMade(model, box) {
    const size = new Box3().setFromObject(model).getSize(new Vector3());
    if (size.y < 0.05 || size.y > 5) {
        return fit(model, box);
    }
    const fitted = new Box3().setFromObject(model);
    const middle = fitted.getCenter(new Vector3());
    model.position.x -= middle.x;
    model.position.z -= middle.z;
    model.position.y -= fitted.min.y;
}

//  |model|, already stood on the floor in the middle, made |metres| tall
//  (its whole height, as one sees it), still on the floor in the middle
function heightTo(model, metres) {
    const tall = new Box3().setFromObject(model).getSize(new Vector3()).y;
    if (!(tall > 0) || !(metres > 0)) {
        return;
    }
    model.scale.multiplyScalar(metres / tall);
    const fitted = new Box3().setFromObject(model);
    const middle = fitted.getCenter(new Vector3());
    model.position.x -= middle.x;
    model.position.z -= middle.z;
    model.position.y -= fitted.min.y;
}
//  a plain figure worn by someone, where they set no height of their own:
//  as tall as this, whatever its width (two thirds of a tall avatar: a door
//  is 2.3 m)
const FigureMetres = 1.35;
//  the heights a wearer may set (profiles.ts), in centimetres
const LookHeights = [30, 250];
//  and a mob's or object's model, as its library variant or record says
//  (H46): a small pet to a giant, in centimetres
const ModelHeights = [10, 1000];

//  A VRM avatar (H43) at its own size: made in metres, as tall as its
//  maker meant (its arms and anything it carries left out of it), unless
//  that's not a person's height, when it's made one; stood on the floor
function fitAvatar(vrm, model) {
    const head = vrm.humanoid && vrm.humanoid.getRawBoneNode('head');
    const box = new Box3().setFromObject(model);
    model.updateWorldMatrix(true, true);
    const top = head ? head.getWorldPosition(new Vector3()).y + 0.15 : box.max.y;
    const tall = top - box.min.y;
    if (tall < AvatarMetres[0] || tall > AvatarMetres[1]) {
        model.scale.multiplyScalar(1.7 / (tall || 1));
    }
    const fitted = new Box3().setFromObject(model);
    model.position.y -= fitted.min.y;
}
//  the heights an avatar is drawn at as made
const AvatarMetres = [0.3, 2.5];

//  Someone's look turned about the ground between its feet (the owner's,
//  2026-12-21), not its model's origin or its box's middle, which a tail
//  or a shield pulls aside, so it turns on the spot: its avatar's feet,
//  else its hips (a figure's by name); as it was where it names neither
function centreOnFeet(model, vrm) {
    model.updateWorldMatrix(true, true);
    const bone = n => (vrm && vrm.humanoid && vrm.humanoid.getRawBoneNode(n)) || null;
    let marks = ['leftFoot', 'rightFoot'].map(bone).filter(Boolean);
    if (!marks.length) {
        const hips = bone('hips') || model.getObjectByProperty('name', 'hips');
        let found = hips;
        if (!found) {
            model.traverse(o => {
                if (!found && !o.isMesh && /(^|[:_.\s-])(hips|pelvis)$/i.test(String(o.name || ''))) {
                    found = o;
                }
            });
        }
        marks = found ? [found] : [];
    }
    if (!marks.length) {
        return;
    }
    const at = new Vector3();
    for (const m of marks) {
        at.add(m.getWorldPosition(new Vector3()));
    }
    at.divideScalar(marks.length);
    //  into the frame the model's position is in
    if (model.parent) {
        model.parent.worldToLocal(at);
    }
    model.position.x -= at.x;
    model.position.z -= at.z;
}

//  how far the camera sits behind someone, in metres: from the start, and
//  as near or as far as the wheel and - + take it
const Behind = 3.5;
const NearBehind = 1.5;
//  how high a chessboard's table stands (H49)
//  what E and F may be used on under the pointer, and how far (metres)
const AimKinds = new Set(['built', 'object', 'chess', 'person', 'board', 'door', 'gate', 'portal', 'furniture', 'deck']);
const AimReach = 2.5;
const TableHeight = 0.74;
//  looking at a chessboard as a player sitting at it does: eyes about
//  40 cm above the board and 50 cm back from its middle, so (in board
//  widths, the same for a giant board, the whole of it in view) about
//  1.4 widths away, 38 degrees down
const SeatedDist = 1.4;
const SeatedPitch = 0.67;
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
//  how near a live screen must be to be drawn on, in metres
const ScreenSeen = 20;
//  a deck's size, a little ball, in metres
const DeckSize = 0.18;
//  a deck's colour, drawn as a block, for someone whose node offers nothing
//  here: the people's colour
const PersonDeckColour = 0xd600ff;
//  a deck worn at the hip: as wide, tall and deep as it may be drawn
const HipDeckSize = [0.14, 0.22, 0.04];
//  straight down, which a hip deck hangs along until laid on a thigh
const Down = new Vector3(0, -1, 0);
//  a figure's right upper leg, by the names figures give it
const RightLegName = /^(?:.*[:_.\s-])?(?:upper_?leg[._\s-]?r|upleg[._\s-]?r|thigh[._\s-]?r|leg[._\s-]?right|right_?up(?:per)?_?leg|right_?thigh)$/i;
//  what a block deck brightens toward as it works
const White = new Color(0xffffff);
//  How bright a deck's lights are at a moment (resource_node.md §1.2), 1 as
//  its model made them: they blink while its wires carry something, faster
//  the busier (|busy| 0 to 4), and flash with each step a program takes on
//  its node (|compute| 0 to 4, at |rate| steps a minute), as its wire
//  pulses; steady at rest, and for those who'd rather nothing moved, a
//  little brighter as they work. |seed| keeps one deck's blinking its own
export function deckGlow(seconds, { busy = 0, compute = 0, rate = 0 } = {}, seed = 0, still = false) {
    let f = 1;
    if (busy > 0) {
        if (still) {
            f *= 1 + busy * 0.15;
        } else {
            const step = Math.floor(seconds * (1.5 + busy * 1.5));
            const r = Math.sin(step * 12.9898 + seed * 78.233) * 43758.5453;
            f *= r - Math.floor(r) > 0.35 ? 1.7 : 0.3;
        }
    }
    if (compute > 0) {
        const period = rate > 0 ? Math.max(0.5, 60 / rate) : 10;
        const k = still ? 0.6 : Math.exp(-((seconds % period) / period) * 5);
        f *= 1 + k * compute * 0.4;
    }
    return f;
}
//  in first person, how far ahead of one's eyes the view may go (a pinch,
//  the wheel, - +), never behind them
const FarAhead = 8;
//  the camera's angle above one, behind, when looking level (radians)
const Over = 0.38;
const EyeHeight = 1.6;
//  the light out of doors, and in a room with its own shell, dimmer, its
//  own lamps and glow lighting it more (build_looks_content.md §15, §16):
//  the sun, the sky's light and the reflections' strength
//  the sky picture that lights outdoor places (served by the hub: model_files.ts)
const SkyUrl = '/web/sky/sky.hdr';
const OutdoorSun = 1.6;
const IndoorSun = 0.25;
const OutdoorSky = 0.9;
const IndoorSky = 0.3;
//  At the simpler details, with no sun nor reflections: the one light there
//  is, and that of a place drawn as out of doors by day
const PlainLight = 2.2;
const PlainDaylight = 4.6;
const IndoorReflections = 0.4;
//  a room's lamps (lampsIn): the parts of its models that glow and are no
//  bigger than this a side, as lights, the biggest few
const LampMost = 3;
const MaxLamps = 6;
const LampPower = 7;
//  how near someone comes for a door that opens "near" to open (doorsAt)
const DoorNear = 2.2;
//  what of a gate's frame is behind its wall, drawn again through the
//  gate's opening by a camera that sees this layer alone (drawPortals); and
//  what's behind that
const BehindLayer = 3;
const BehindWall = new Color(0x04040a);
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
const WallHeight = 3;
//  How much the view draws (build_looks_content.md decision 7): debug, the
//  plain look with what's underneath shown (each thing's box, its id, its
//  path), no one's models; light, the plain light with true colours (a
//  phone's start); standard, materials, a room's soft light and a sun's
//  soft shadows; full, sharper shadows. The map page keeps the choice
const Details = ['debug', 'low', 'medium', 'high'];
const DetailNames = { debug: 'Debug', low: 'Low', medium: 'Medium', high: 'High' };
//  what a browser kept from before they were renamed (2026-12-12)
const OldDetails = { light: 'low', standard: 'medium', full: 'high' };
//  Building (build_building.md §9): the builder's camera, round the room,
//  at this angle above it to start with, and as low and high as it goes
//  (radians); the grid things snap to, and their turning steps
//  how far in front a grabber holds a thing out (building.ts GrabAhead)
const GrabAhead3d = 2;
//  how far a seat is above one's feet, for a look without hips (H43 step c)
//  whether |a| holds |b|, however deep
const isAncestor = (a, b) => {
    for (let o = b.parent; o; o = o.parent) {
        if (o === a) {
            return true;
        }
    }
    return false;
};
//  how far a look with no joints (so no sitting pose) sinks into a seat,
//  as a share of its height: about its legs, hidden in the seat
const PerchSink = 0.4;
const BuildPitch = 0.8;
const BuildPitchLow = 0.12;
const BuildPitchHigh = 1.45;
const Grid = 0.25;
const TurnStep = 15;
const snapTo = (v, fine) => (fine ? Math.round(v * 100) / 100 : Math.round(v / Grid) * Grid);
//  facing as the hub has it (degrees clockwise from north, north -z) from
//  a way across the floor, and a figure's turn for it (looks face +z)
const facingTo = (dx, dz) => ((((Math.atan2(dx, -dz) * 180) / Math.PI) % 360) + 360) % 360;
const turnOf = facing => Math.PI - (facing * Math.PI) / 180;
const rad = deg => (deg * Math.PI) / 180;
//  a handle's stuff, drawn over the thing it's on (seen through it)
const onTop = (color, opacity = 1) => new MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false });
//  what a press takes before the thing itself or the floor: its handles
const HandleKinds = /^(turn|lift|corner|anchor|front|leanF|leanS|sizeX|sizeY|sizeZ)$/;

const WalkHelp =
    'Drag, or ← → and Page Up / Page Down, to look around; hold the middle button and drag to look round yourself without turning (it stays there till you move); the wheel, - + or two fingers to come nearer (in first person, to look further ahead); P first person; V full screen; < > or the arrows to turn; click or tap to turn and walk to a spot, someone or something; hold, right-click or E to use it (open it, go through, face someone).';
const BuildHelp =
    'Building: drag empty space, or < > and Page Up / Page Down, to go round the room; the wheel, - + or two fingers to come nearer; right-drag, Shift-drag or two fingers to slide; C circles yourself or the room. Click a thing to choose it, drag it to move it, its ring to turn it, its arrow to raise it (Alt: finer). Hold or right-click the floor to walk there; keys walk too.';
const BuildHelpTouch =
    'Building: drag empty space to go round the room, two fingers to come nearer and slide. Tap a thing to choose it; drag it, its ring or its arrow to move, turn or raise it. Hold the floor to walk there.';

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
        showBuild: () => view.showBuild(),
        focus: () => view.canvas?.focus(),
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

//  Labels drawn, each kept between its size's least and most height on the
//  screen (a name tag up close otherwise fills the view, on a phone above
//  all; far off it shrinks past reading): Small, Medium or Large, the
//  person's choice (the map page keeps it)
const Tags = new Set();
const LabelSizes = { s: { min: 13, max: 22 }, m: { min: 17, max: 30 }, l: { min: 22, max: 42 } };
//  how near a label must be to show in the Nearby mode, in metres
const NearLabelMetres = 10;
//  people's names a little smaller than other labels (the owner's,
//  2026-12-22): their least and most height on the screen scaled by this
const PersonLabelScale = 0.8;
//  the plate every label sits on, and its text kept readable on it
//  whatever the page's theme and whatever is behind: measured against the
//  plate at its lightest (over white, as it's a little see-through), at
//  least 7 to 1; white, at worst
const LabelPlate = '#0b0e14';
const LabelPlateAlpha = 0.88;
const LabelPlateLightest = '#2a2c31';
//  labels on a layer of their own: drawn over the frame after High's
//  effects, not through them (their tone mapping and corner shadows would
//  grey the plate and the text)
const LabelLayer = 1;

function luminanceOf(hex) {
    const ch = at => {
        const v = parseInt(hex.slice(at, at + 2), 16) / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * ch(1) + 0.7152 * ch(3) + 0.0722 * ch(5);
}

function contrastOf(a, b) {
    const [x, y] = [luminanceOf(a), luminanceOf(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
}

//  |colour| moved towards white until it reads on the plate
export function readableOnPlate(colour) {
    const hex = /^#[0-9a-f]{6}$/i.test(String(colour).trim()) ? String(colour).trim() : '#ffffff';
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
    for (let k = 0; k <= 10; k++) {
        const mix = [r, g, b].map(v => Math.round(v + ((255 - v) * k) / 10).toString(16).padStart(2, '0'));
        const out = '#' + mix.join('');
        if (contrastOf(out, LabelPlateLightest) >= 7) {
            return out;
        }
    }
    return '#ffffff';
}
const tagAt = new Vector3();
const tagScale = new Vector3();
const tagEye = new Vector3();

//  A label: text on a canvas, as a sprite |height| metres tall (kept to its
//  size on the screen: capTags). |kind|: 'person', 'place' (a door, gate,
//  portal or board), 'thing', or 'build' (build mode's own), for the
//  label modes (All, Nearby, People only, Off). Bold, outlined, on a plate
//  nearly opaque, in a colour that reads on it, so it reads over anything
function label(text, colour, height = 0.35, kind = 'thing') {
    const pad = 10;
    const size = 48;
    const font = `bold ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    const c = document.createElement('canvas');
    const g = c.getContext('2d');
    g.font = font;
    const w = Math.min(1024, Math.ceil(g.measureText(text).width) + pad * 2);
    c.width = w;
    c.height = size + pad * 2;
    g.font = font;
    g.fillStyle = `rgba(11, 14, 20, ${LabelPlateAlpha})`;
    g.beginPath();
    if (g.roundRect) { g.roundRect(0, 0, c.width, c.height, 12); } else { g.rect(0, 0, c.width, c.height); }
    g.fill();
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = 6;
    g.strokeStyle = LabelPlate;
    g.strokeText(text, pad, c.height / 2);
    g.fillStyle = readableOnPlate(colour);
    g.fillText(text, pad, c.height / 2);
    const texture = new CanvasTexture(c);
    texture.colorSpace = SRGBColorSpace;
    //  drawn over everything, so a name stays readable behind a board
    //  as drawn on the canvas: not toned or fogged as the scene is, so the
    //  plate stays dark and the text keeps its contrast
    const sprite = new Sprite(new SpriteMaterial({ map: texture, depthWrite: false, depthTest: false, toneMapped: false, fog: false }));
    sprite.scale.set((height * c.width) / c.height, height, 1);
    sprite.renderOrder = 10;
    sprite.layers.set(LabelLayer);
    sprite.userData.tag = { w: (height * c.width) / c.height, h: height };
    sprite.userData.kind = kind;
    Tags.add(sprite);
    sprite.material.addEventListener('dispose', () => Tags.delete(sprite));
    return sprite;
}

//  The faces a look may show (VRM's emotions), and each one's emoji for
//  looks without it
const FaceNames = ['happy', 'sad', 'angry', 'surprised', 'relaxed'];
const FaceEmoji = { happy: '😊', sad: '😢', angry: '😠', surprised: '😮', relaxed: '😌' };
//  An emoji in a round bubble, drawn once each
const Bubbles = new Map();
function bubbleTexture(emoji) {
    if (Bubbles.has(emoji)) {
        return Bubbles.get(emoji);
    }
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(255, 255, 255, 0.92)';
    g.beginPath();
    g.arc(64, 58, 52, 0, Math.PI * 2);
    g.moveTo(52, 104);
    g.lineTo(64, 124);
    g.lineTo(76, 104);
    g.fill();
    g.font = '64px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(emoji, 64, 62);
    const texture = new CanvasTexture(c);
    texture.colorSpace = SRGBColorSpace;
    Bubbles.set(emoji, texture);
    return texture;
}

//  a point's x and z
const xzOf = p => [p.x, p.z];
//  A square's index from its name, e1 (rank 8 first, a to h)
const squareIndex = name => (8 - Number(name[1])) * 8 + 'abcdefgh'.indexOf(name[0]);

//  A chessboard's state in words, for its screen
function chessSaid(grid) {
    const side = 'black' === grid.turn ? 'Black' : 'White';
    return (
        { waiting: 'Waiting for players', playing: side + ' to move', check: side + ' to move, check', checkmate: 'Checkmate', stalemate: 'Stalemate', draw: 'Drawn', resigned: 'Resigned', timeout: 'Out of time' }[grid.state] ||
        side + ' to move'
    );
}

//  A screen: a few lines of text on a canvas, on a plane
function screenTexture(lines, colours_) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 144;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(0, 0, 0, 0.85)';
    g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = colours_.accent;
    g.lineWidth = 4;
    g.strokeRect(2, 2, c.width - 4, c.height - 4);
    g.fillStyle = colours_.fg;
    g.font = '22px sans-serif';
    g.textBaseline = 'top';
    lines.slice(0, 5).forEach((line, i) => g.fillText(String(line).slice(0, 22), 10, 10 + i * 26));
    const texture = new CanvasTexture(c);
    texture.colorSpace = SRGBColorSpace;
    return texture;
}

//  Grid lines: |segments| a flat list of [x1, y1, z1, x2, y2, z2]
//  A place's floor (room_shape.js): a plane for a rectangle, else its
//  outline filled; its pictures' coordinates 0 to 1 across its size either
//  way, as a plane's are. Laid flat as a plane is, by turning it x -90°
function floorGeometry(o) {
    if ('rectangle' === o.shape) {
        return new PlaneGeometry(o.x, o.z);
    }
    const g = new ShapeGeometry(new Shape(o.points.map(p => new Vector2(p.x, -p.z))));
    const pos = g.attributes.position;
    const uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
        uv.setXY(i, (pos.getX(i) + o.hx) / o.x, (pos.getY(i) + o.hz) / o.z);
    }
    return g;
}

//  A shape's walls as one strip, |high|, facing in: its pictures run once
//  round the whole outline (|across| = its length), 0 to 1 up
function wallStrip(o, high) {
    const pos = [];
    const uv = [];
    const total = o.edges.reduce((s, e) => s + e.len, 0);
    let s = 0;
    for (const e of o.edges) {
        const u0 = s / total;
        const u1 = (s + e.len) / total;
        //  a0 b0 b1, a0 b1 a1: wound to face into the room
        pos.push(e.a.x, 0, e.a.z, e.b.x, 0, e.b.z, e.b.x, high, e.b.z, e.a.x, 0, e.a.z, e.b.x, high, e.b.z, e.a.x, high, e.a.z);
        uv.push(u0, 0, u1, 0, u1, 1, u0, 0, u1, 1, u0, 1);
        s += e.len;
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    return { geometry: g, across: total };
}

//  Lines across a shape's floor at |y|, every |step| metres both ways,
//  clipped to its walls
function gridIn(o, y, step) {
    const out = [];
    for (let x = -o.hx; x <= o.hx + 1e-6; x += step) {
        const c = o.chord({ x, z: -o.hz - 1 }, { x, z: o.hz + 1 });
        if (c) {
            out.push(c[0].x, y, c[0].z, c[1].x, y, c[1].z);
        }
    }
    for (let z = -o.hz; z <= o.hz + 1e-6; z += step) {
        const c = o.chord({ x: -o.hx - 1, z }, { x: o.hx + 1, z });
        if (c) {
            out.push(c[0].x, y, c[0].z, c[1].x, y, c[1].z);
        }
    }
    return out;
}

//  A see-through gate's pane (the owner's, 2026-12-22): the far place, as
//  drawn into a picture the size of the view by a camera carried through
//  the gate, shown where the opening is on the screen; until then, or
//  where the far place is shut to one, frosted in |frost|
const PortalVertex = `
void main() {
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const PortalFragment = `
uniform sampler2D map;
uniform vec2 size;
uniform vec3 frost;
uniform float shown;
uniform float frostAlpha;
void main() {
    if (shown > 0.5) {
        gl_FragColor = vec4(texture2D(map, gl_FragCoord.xy / size).rgb, 1.0);
        #include <tonemapping_fragment>
    } else {
        gl_FragColor = vec4(frost, frostAlpha);
    }
    #include <colorspace_fragment>
}`;
//  The matrix carrying a point in |zone| through its gate |g| into |far|,
//  out of the gate |fg| it's joined to, as the hub carries one through
//  (world.ts throughGate): along the wall turned back, out of it turned in
function gateMatrix(zone, g, far, fg) {
    const a = outlineOf(zone.layout.size).spot(g.wall, g.at);
    const b = outlineOf(far.layout.size).spot(fg.wall, fg.at);
    const l00 = -(b.t.x * a.t.x + b.n.x * a.n.x);
    const l01 = -(b.t.x * a.t.z + b.n.x * a.n.z);
    const l10 = -(b.t.z * a.t.x + b.n.z * a.n.x);
    const l11 = -(b.t.z * a.t.z + b.n.z * a.n.z);
    return new Matrix4().set(l00, 0, l01, b.x - (l00 * a.x + l01 * a.z), 0, 1, 0, 0, l10, 0, l11, b.z - (l10 * a.x + l11 * a.z), 0, 0, 0, 1);
}

function portalMaterial(frost) {
    return new ShaderMaterial({
        uniforms: { map: { value: null }, size: { value: new Vector2(1, 1) }, frost: { value: frost }, shown: { value: 0 }, frostAlpha: { value: 0.55 } },
        vertexShader: PortalVertex,
        fragmentShader: PortalFragment,
        transparent: true,
        side: DoubleSide,
    });
}

function lines(segments, colour, opacity) {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(segments, 3));
    return new LineSegments(geometry, new LineBasicMaterial({ color: colour, transparent: true, opacity }));
}

//  A round picture, or a dot, as a texture
const faces = new Map();
const pictures = new TextureLoader();
function faceTexture(url, colour, onReady) {
    const key = url || `dot:${colour}`;
    if (faces.has(key)) {
        return faces.get(key);
    }
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const g = c.getContext('2d');
    const texture = new CanvasTexture(c);
    texture.colorSpace = SRGBColorSpace;
    const ring = () => {
        g.lineWidth = 8;
        g.strokeStyle = colour;
        g.beginPath();
        g.arc(64, 64, 59, 0, Math.PI * 2);
        g.stroke();
    };
    const dot = () => {
        g.clearRect(0, 0, 128, 128);
        g.fillStyle = colour;
        g.beginPath();
        g.arc(64, 64, 40, 0, Math.PI * 2);
        g.fill();
        texture.needsUpdate = true;
    };
    dot();
    if (url) {
        //  through three.js's loader, as everything the view shows
        pictures.load(url, loaded => {
            const img = loaded.image;
            g.clearRect(0, 0, 128, 128);
            g.save();
            g.beginPath();
            g.arc(64, 64, 60, 0, Math.PI * 2);
            g.clip();
            const s = Math.max(128 / img.width, 128 / img.height);
            g.drawImage(img, 64 - (img.width * s) / 2, 64 - (img.height * s) / 2, img.width * s, img.height * s);
            g.restore();
            ring();
            texture.needsUpdate = true;
            loaded.dispose();
            onReady?.();
        });
    }
    faces.set(key, texture);
    return texture;
}

class View3D {
    constructor(box, map) {
        this.box = box;
        this.map = map;
        //  E by a chessboard: looked at, or back (H49)
        if (map.onUse) {
            map.onUse(id => this.useNear(id));
            //  E and F on what the pointer is over, within reach
            if (map.onAim) {
                map.onAim(how => this.aimUse(how));
            }
        }
        this.colours = colours();
        //  build mode's colour, the map's (set on the view's box)
        this.colours.build = getComputedStyle(box).getPropertyValue('--build').trim() || this.colours.build;
        this.still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
        this.yaw = 0;
        this.pitch = 0;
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
        this.build = { on: false, focus: 'room', pitch: BuildPitch, dist: 14, pan: new Vector3() };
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
        this.boardButton = button('Board', 'Look at the chessboard you stand by, from your side; drag to look from any angle (E)', () => this.toggleBoard());
        this.boardButton.hidden = true;
        //  build mode: what the camera circles (C)
        this.backButton = button('Back to me', 'Circle round yourself (C)', () => this.toggleFocus());
        this.backButton.hidden = true;
        this.shapeButton = button('Shape', 'Set its size, its front, how it leans, its seats and hand holds', () => this.toggleShape());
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
        this.detailButton = button('Detail: ' + DetailNames[this.detail], 'How much the view draws: Debug, Low, Medium, High', () => this.cycleDetail());
        //  data connections (resource_node.md §1.2): all of the room's
        //  when switched on (always at Debug), else those of the things
        //  traced alone
        this.wires = new Wires();
        this.traced = new Set();
        this.wiresOn = !!(map.wires && map.wires());
        this.wiresButton = button('Wires', "Show the room's data connections: each thing a node drives wired to the room's node interface, in its node's colour (always shown at Debug)", () => this.toggleWires());
        this.wiresButton.setAttribute('aria-pressed', this.wiresOn ? 'true' : 'false');
        //  the bench (build_asset_levels.md §7), from the debug view
        this.bench = null;
        this.benchButton = button('Bench', 'Measure how this device draws this room at each Detail, and the largest crowd each holds (about two minutes)', () => this.runBench());
        this.longBenchButton = button('Long bench', 'High with a crowd for three minutes, to see the device slow as it warms', () => this.runBench(true));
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
        this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
        //  for the KTX2 textures of the hub's lighter copies
        useRenderer(this.renderer);
        this.scene = new Scene();
        this.scene.background = new Color(this.colours.bg);
        this.showBackdrop();
        this.hemi = new HemisphereLight(0xffffff, 0x404060, PlainLight);
        this.scene.add(this.hemi);
        this.firstGuess();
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
        //  (C, which goes down where one flies, circles in build mode)
        //  (over a chessboard, its keys are the board's: chessKey)
        map.keysOn(this.canvas, code => code in looks || (this.build.on && 'KeyC' === code) || this.chessKey({ code }, false));
        this.on(this.canvas, 'keydown', e => {
            if (e.ctrlKey || e.metaKey || e.altKey) {
                return;
            }
            if (this.chessKey(e, !e.repeat || /^Arrow/.test(e.code))) {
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
            } else if ('KeyC' === e.code && this.build.on) {
                this.toggleFocus();
            } else if (map.bound('firstPerson', e.code) && !this.build.on) {
                this.toggleFirstPerson(this.fpButton);
            } else if (map.bound('fullscreen', e.code)) {
                this.toggleFull();
            } else if ('Home' === e.code) {
                e.preventDefault();
                this.pitch = 0;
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
        this.renderer.setSize(w, h, false);
        this.fx?.setSize(w, h);
        this.canvas.style.height = `${h}px`;
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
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
        this.syncMovers();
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
        if (this.build.on) {
            this.build.dist = Math.min(80, Math.max(2, this.build.dist * (way > 0 ? 1.15 : 1 / 1.15)));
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

    //  Drag to look round; a click or tap that didn't drag goes to what it
    //  hits, and one held (the map's holdMs) or a right-click uses it
    //  (facing.md, after Minecraft's go and use)
    pointer() {
        let down = null;
        this.on(this.canvas, 'pointerdown', e => {
            this.canvas.focus();
            if (this.build.on) {
                down = null;
                this.buildDown(e);
                return;
            }
            //  the middle button held (the owner's, 2026-12-21): a free look,
            //  the camera round one without turning one, back when let go
            if ('mouse' === e.pointerType && 1 === e.button) {
                e.preventDefault();
                down = { x: e.clientX, y: e.clientY, free: { yaw: this.look.yaw, pitch: this.look.pitch }, moved: true, at: performance.now() };
                this.look.held = true;
                this.capture(e.pointerId);
                return;
            }
            //  the main button, a finger or a pen: a right-click is the
            //  menu's (use), not a drag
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
                }
                this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
                if (this.fingers.size >= 2) {
                    down = null;
                    const [a, b] = [...this.fingers.values()];
                    this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, behind: this.behind, ahead: this.ahead || 0 };
                    this.capture(e.pointerId);
                    return;
                }
            }
            down = { x: e.clientX, y: e.clientY, yaw: this.yaw, pitch: this.pitch, moved: false, at: performance.now() };
            this.capture(e.pointerId);
        });
        //  (the middle button's scrolling, the browser's, kept away)
        this.on(this.canvas, 'mousedown', e => {
            if (1 === e.button) {
                e.preventDefault();
            }
        });
        this.on(this.canvas, 'pointerleave', () => {
            this.hovered = null;
            this.pointerAt = null;
        });
        this.on(this.canvas, 'pointermove', e => {
            //  where the pointer is, for E and F (aimUse)
            this.pointerAt = { clientX: e.clientX, clientY: e.clientY };
            if (this.build.on) {
                this.buildMove(e);
                return;
            }
            if (this.fingers.has(e.pointerId)) {
                this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
            }
            if (this.pinch && this.fingers.size >= 2) {
                const [a, b] = [...this.fingers.values()];
                const k = (Math.hypot(a.x - b.x, a.y - b.y) || 1) / this.pinch.d;
                if (this.firstPerson) {
                    //  spread: forward, three metres for each time as far apart;
                    //  pinched in: back, to the eyes at most
                    this.ahead = Math.min(FarAhead, Math.max(0, this.pinch.ahead + 3 * Math.log(k)));
                } else {
                    this.behind = Math.min(FarBehind, Math.max(NearBehind, this.pinch.behind / k));
                }
                return;
            }
            if (!down) {
                this.hover(e);
                return;
            }
            const dx = e.clientX - down.x;
            const dy = e.clientY - down.y;
            if (down.free) {
                this.look.yaw = down.free.yaw + dx * 0.008;
                this.look.pitch = Math.min(1.2, Math.max(-1.2, down.free.pitch - dy * 0.005));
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
        this.turningByHand = () => !!(down && down.moved && !down.free);
        const hold = this.map.holdMs || 450;
        this.on(this.canvas, 'pointerup', e => {
            if (this.build.on) {
                this.buildUp(e);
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
                this.look.held = false;
                this.look.kept = this.me ? { x: this.me.x, y: this.me.y || 0, z: this.me.z } : null;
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
            if (this.build.on) {
                return;
            }
            if ('mouse' === e.pointerType || !e.pointerType) {
                this.click(e, 'configure');
            }
        });
        this.on(this.canvas, 'pointercancel', e => {
            if (this.build.on) {
                this.buildCancel(e);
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
        //  (the camera goes round freely while building)
        const seat = this.build && this.build.on ? null : this.seatFacing();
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

    //  One's facing is where one looks (facing.md). When the hub turns one
    //  (walking up to someone, a door), the camera turns with it, as fast
    //  as the hub turns one, saying nothing back meanwhile
    followFacing() {
        const mine = this.map.standing();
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

    //  What a click at |e| is on, and |how|: 'go' (turn and walk there, or
    //  through a door) or 'use' (open it, enter it, or face someone)
    click(e, how) {
        const playing = this.overBoard && this.overBoard.key;
        //  a satellite round a globe (H50 step 3): what it is, its orbit
        if (!playing && 'configure' !== how && this.satClick(e)) {
            return;
        }
        const r = this.canvas.getBoundingClientRect();
        const at = new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
        this.raycaster.setFromCamera(at, this.camera);
        const hits = this.raycaster.intersectObjects(this.scene.children, true);
        const here = this.map.here();
        const go = 'go' === how;
        //  a right-click (the secondary use, F's): a thing's status and
        //  settings, in its panel; on anything else, as a held click
        if ('configure' === how) {
            for (const hit of hits) {
                let o = hit.object;
                while (o && !o.userData.kind) {
                    o = o.parent;
                }
                const d = o && o.userData;
                if (!d || ('person' === d.kind && d.id === this.map.you())) {
                    continue;
                }
                if ('object' === d.kind || 'built' === d.kind || 'chess' === d.kind) {
                    this.map.openObject(d.id, 'configure');
                    this.tell(d.id);
                    return;
                }
                break;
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
                        this.chessClick(playing, hit);
                        return;
                    }
                }
            }
            this.overBoard.set.pick(-1);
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
            //  a chessboard's set: a piece picked, or where it goes
            if ('chess' === d.kind) {
                this.chessClick(d.key, hit);
                return;
            }
            //  a way through that one is in, or the camera is (the door
            //  one just came through, the camera against the wall behind),
            //  isn't what one clicks at until one is out of it: look past
            //  it, and past oneself
            if (('door' === d.kind || 'gate' === d.kind || 'portal' === d.kind) && this.inside(o)) {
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
            if ('floor' === d.kind) {
                //  a throw being aimed (10b): there
                if (here && this.map.throwAim && this.map.throwAim()) {
                    this.map.throwAt({ x: Math.round(hit.point.x * 10) / 10, z: Math.round(hit.point.z * 10) / 10 });
                    return;
                }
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
                this.map.useOn(d.id);
                return;
            }
            //  a seat that stays where it is (H43 step c): held or
            //  right-clicked, sat on, on the seat nearest where it was
            //  pressed; one that may be carried, its panel, to choose
            if ('built' === d.kind && here && !go && this.map.sitOn) {
                const m = this.movers.get(d.id);
                const t = m && m.item;
                if (t && (t.seats || []).length && !t.carry && !t.heldBy) {
                    this.map.sitOn(d.id, this.seatAimed(d.id, t, hit.point));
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
        if (this.chessHover(e)) {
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

    //  Whether oneself or the camera is in a way through, or right up
    //  against it (half a metre round it)
    inside(o) {
        const box = new Box3().setFromObject(o).expandByScalar(0.5);
        if (box.containsPoint(this.camera.position)) {
            return true;
        }
        const me = this.me;
        return !!me && box.containsPoint(new Vector3(me.x, (me.y || 0) + 1, me.z));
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
            this.lowered.clear();
            this.settleUntil = performance.now() + 5000;
            this.playSound();
            if (this.room) {
                this.scene.remove(this.room);
                this.dispose(this.room);
            }
            this.room = zone && zone.layout ? this.buildRoom(zone) : null;
            if (this.room) {
                this.scene.add(this.room);
            }
            this.dropMovers(this.movers, this.scene);
            for (const b of this.boards.values()) {
                this.scene.remove(b.group);
                this.dispose(b.group);
            }
            this.boards.clear();
        }
        if (zone && zone.layout) {
            this.showBuild(true);
            this.syncBuild(zone);
            this.syncBoards(zone);
            this.syncPortals(zone);
            this.syncMovers();
            this.syncDecks(zone);
        }
        this.syncWires(zone);
    }

    //  People's decks (resource_node.md §1.2): everyone carries one, the
    //  device that works the electronics around them. A person whose node
    //  offers something here "with me" (a station, a screen, as the room
    //  says) carries it in theirs: their node's wires end at it. Nobody
    //  else's node is shown
    syncDecks(zone) {
        const offers = [...(zone.stations || []), ...(zone.screens || [])].filter(s => s.with);
        for (const [id, m] of this.movers) {
            if (!id.startsWith('person:')) {
                continue;
            }
            //  everyone carries one: the device that works the electronics
            //  around them; with what their node offers here, their node
            const mine = offers.find(s => s.with === id);
            let deck = m.group.getObjectByName('deck');
            //  the one they chose (null: none, so none drawn), or the room's
            const chose = this.map.state()?.entities?.get(id)?.deck;
            if (null === chose) {
                if (deck) {
                    m.group.remove(deck);
                    this.dispose(deck);
                }
                continue;
            }
            //  its look: worn at the right hip where they have hips (an
            //  avatar's hips bone, a figure's own) and the deck is one for
            //  the hip (the library's first "hip worn", if they chose none);
            //  else hovering, the library's first "hovering"; else a small
            //  block in their node's colour
            const hips = this.hipBones(m);
            const hipLook = chose
                ? chose.hip && hips.length ? chose : null
                : hips.length && zone.looks && zone.looks.hipDeck ? zone.looks.hipDeck : null;
            const look = hipLook || chose || (zone.looks && zone.looks.deck);
            const lookKey = (look ? look.url : 'block') + (hipLook ? '@hip' : '');
            if (deck && deck.userData.lookKey !== lookKey) {
                m.group.remove(deck);
                this.dispose(deck);
                deck = null;
            }
            if (!deck) {
                deck = new Group();
                deck.name = 'deck';
                deck.userData = { kind: 'deck', id, lookKey };
                if (hipLook) {
                    //  stood on end, its screen facing out from their side
                    const worn = new Group();
                    worn.rotation.y = -Math.PI / 2;
                    worn.position.y = -HipDeckSize[1] / 2;
                    deck.add(worn);
                    deck.userData.hip = true;
                    this.wear(worn, look, HipDeckSize, [], deck.userData);
                } else if (look) {
                    this.wear(deck, look, [DeckSize, DeckSize, DeckSize], [], deck.userData);
                } else {
                    const block = new Mesh(new BoxGeometry(0.16, 0.035, 0.22), new MeshBasicMaterial({ color: mine ? nodeColour(mine.node, mine.of) : PersonDeckColour }));
                    block.rotation.set(0, 0, Math.PI / 2);
                    deck.add(block);
                }
                m.group.add(deck);
            }
            //  their size is taken when what they're drawn as changes, and
            //  now and then as they sit or crouch: measuring everyone each
            //  time anyone moves cost more than all else done here
            let drawnAs = 0;
            m.group.traverse(o => {
                drawnAs += o.isMesh ? o.id : 0;
            });
            const now = performance.now();
            if (deck.userData.drawnAs === drawnAs && now < deck.userData.measureAt) {
                continue;
            }
            deck.userData.drawnAs = drawnAs;
            deck.userData.measureAt = now + 1000 + Math.random() * 500;
            if (deck.userData.hip) {
                //  placed each frame, with their hips (bobDecks), just
                //  outside them: half as wide as they're drawn, in their
                //  own frame (a figure's; an avatar's goes by its legs)
                delete deck.userData.hover;
                m.group.updateWorldMatrix(true, true);
                const inv = m.group.matrixWorld.clone().invert();
                const wide = new Box3();
                m.group.traverse(o => {
                    if (o.isMesh && o.geometry && !isAncestor(deck, o) && o !== deck) {
                        if (!o.geometry.boundingBox) {
                            o.geometry.computeBoundingBox();
                        }
                        wide.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld).applyMatrix4(inv));
                    }
                });
                deck.userData.side = wide.isEmpty() ? 0.2 : Math.max(Math.abs(wide.min.x), Math.abs(wide.max.x));
                continue;
            }
            //  hovering by their right shoulder (the bob in tick), the height
            //  of what they're drawn as, without the deck itself
            const box = new Box3();
            m.group.traverse(o => {
                if (o.isMesh && !isAncestor(deck, o) && o !== deck) {
                    box.expandByObject(o);
                }
            });
            const h = box.isEmpty() ? 1.6 : Math.max(0.6, box.max.y - m.group.position.y);
            deck.userData.hover = h * 0.86;
            deck.position.set(-0.36, deck.userData.hover, 0.05);
        }
    }

    //  Each frame: the mouths of those speaking (build_voice.md step 6), as
    //  voice works them out (the page's mouths(): by DID, five weights): on
    //  a VRM look its mouth expressions, else a model's VRChat mouth keys
    //  (found once a model); closed again when they stop
    moveMouths() {
        const mouths = (this.map.mouths && this.map.mouths()) || null;
        for (const [id, m] of this.movers) {
            if (!id.startsWith('person:did:')) {
                continue;
            }
            const w = mouths && mouths.get(id.slice(7));
            if (!w && !m.mouthOpen) {
                continue;
            }
            const vrm = m.group.userData.vrm || null;
            if (!vrm && m.mouthRoot !== m.group.children.length) {
                m.mouthRoot = m.group.children.length;
                m.mouthMeshes = mouthMeshes(m.group);
            }
            applyMouth(vrm, m.mouthMeshes, w || null);
            m.mouthOpen = !!w;
        }
    }

    //  Each frame: faces and emoji shown (build_avatars.md, faces and the
    //  wheel: the page's expressions(), by person id, { face | emoji, at,
    //  until } in ms), faded in and out; a face on a VRM look that has it,
    //  else as an emoji bubble over the name, as an emoji is. And every VRM
    //  blinks now and then, by itself
    showFaces(now) {
        const shown = (this.map.expressions && this.map.expressions()) || null;
        const t = Date.now();
        for (const [id, m] of this.movers) {
            if (!id.startsWith('person:')) {
                continue;
            }
            const vrm = m.group.userData.vrm || null;
            const em = vrm && vrm.expressionManager;
            //  a blink every 2 to 6 seconds, 150 ms long
            if (em && em.getExpression('blink')) {
                if (!m.blinkAt || now > m.blinkAt + 150) {
                    m.blinkAt = (m.blinkAt && now <= m.blinkAt + 1000 ? m.blinkAt : now) + 2000 + Math.random() * 4000;
                }
                const into = (now - m.blinkAt) / 150;
                em.setValue('blink', into >= 0 && into <= 1 ? 1 - Math.abs(2 * into - 1) : 0);
            }
            const e = shown && shown.get(id);
            const k = e && t < e.until ? Math.min(1, (t - e.at) / 250, (e.until - t) / 600) : 0;
            let emoji = null;
            if (e && k > 0 && e.face) {
                if (em && em.getExpression(e.face)) {
                    for (const f of FaceNames) {
                        em.setValue(f, f === e.face ? k : 0);
                    }
                    m.faceShown = true;
                } else {
                    emoji = FaceEmoji[e.face] || null;
                }
            } else if (e && k > 0 && e.emoji) {
                emoji = e.emoji;
            }
            if (m.faceShown && !(e && k > 0 && e.face) && em) {
                for (const f of FaceNames) {
                    em.setValue(f, 0);
                }
                m.faceShown = false;
            }
            this.bubble(m, emoji, k);
        }
    }

    //  An emoji in a bubble over |m|'s name, at |k| of full (none: gone)
    bubble(m, emoji, k) {
        let b = m.group.getObjectByName('bubble');
        if (!emoji) {
            if (b) {
                b.visible = false;
            }
            return;
        }
        if (!b || b.userData.emoji !== emoji) {
            if (b) {
                m.group.remove(b);
                b.material.dispose();
            }
            b = new Sprite(new SpriteMaterial({ map: bubbleTexture(emoji), depthWrite: false, depthTest: false, toneMapped: false, fog: false, transparent: true }));
            b.name = 'bubble';
            b.userData.emoji = emoji;
            b.renderOrder = 11;
            b.layers.set(LabelLayer);
            b.raycast = () => {};
            const tag = m.group.getObjectByName('nametag');
            b.position.y = (tag ? tag.position.y : 1.95) + 0.42;
            b.scale.set(0.5, 0.5, 1);
            m.group.add(b);
        }
        b.visible = true;
        b.material.opacity = Math.max(0, Math.min(1, k));
    }

    //  Each frame: a soft ring at the feet of whoever is speaking (voice,
    //  as the map rings them), breathing with their voice's turn; still for
    //  those who'd rather nothing moved
    showSpeakers(seconds) {
        const speaking = (this.map.speaking && this.map.speaking()) || {};
        for (const [id, m] of this.movers) {
            if (!id.startsWith('person:')) {
                continue;
            }
            let ring = m.group.getObjectByName('speaking');
            if (!speaking[id]) {
                if (ring) {
                    ring.visible = false;
                }
                continue;
            }
            if (!ring) {
                ring = new Mesh(
                    new RingGeometry(0.42, 0.5, 40, 1),
                    new MeshBasicMaterial({ color: this.colours.accent, side: DoubleSide, transparent: true, opacity: 0.7, depthWrite: false })
                );
                ring.name = 'speaking';
                ring.rotation.x = -Math.PI / 2;
                ring.position.y = 0.03;
                ring.raycast = () => {};
                m.group.add(ring);
            }
            ring.visible = true;
            const k = this.still ? 1 : 1 + 0.08 * Math.sin(seconds * 6);
            ring.scale.set(k, k, k);
        }
    }

    //  Each frame: decks bob gently as they hover; one worn at the hip goes
    //  with the hips, by the right one, as they walk
    bobDecks(seconds) {
        const v = new Vector3();
        const activity = this.deckActivity();
        for (const [id, m] of this.movers) {
            const deck = m.group.getObjectByName('deck');
            if (deck) {
                this.screenDeck(deck, m, seconds, activity.get(id));
                this.glowDeck(deck, seconds, activity.get(id), m.group.id);
            }
            if (deck && deck.userData.hip) {
                const hips = this.hipBones(m);
                if (!hips.length) {
                    continue;
                }
                const at = new Vector3();
                for (const h of hips) {
                    at.add(m.group.worldToLocal(h.getWorldPosition(v)));
                }
                at.divideScalar(hips.length);
                //  laid on the right thigh (the owner's, 2026-12-21): from the
                //  hip joint toward the knee, tilted with it, out by the
                //  thigh's thickness (a share of its length), so it sits flush
                //  on a small figure, a person or a bird alike
                const leg = this.rightLeg(m);
                const knee = leg && this.kneeOf(m, leg);
                if (knee) {
                    const top = m.group.worldToLocal(leg.getWorldPosition(new Vector3()));
                    const along = m.group.worldToLocal(knee.getWorldPosition(new Vector3())).sub(top);
                    const len = along.length();
                    if (len > 0.03) {
                        const side = Math.sign(top.x - at.x) || -1;
                        //  how far out the leg's own surface is, measured once
                        //  for this look (its parts at the thigh's height)
                        if (undefined === deck.userData.thigh) {
                            deck.userData.thigh = this.thighReach(m, deck, top, top.clone().add(along), side);
                        }
                        along.divideScalar(len);
                        //  no longer than the thigh, a small figure's a small deck
                        const s = Math.min(1, Math.max(0.4, (len * 1.3) / HipDeckSize[1]));
                        deck.scale.setScalar(s);
                        const out = Math.min(0.25, Math.max(0.03, deck.userData.thigh ?? len * 0.2)) + (HipDeckSize[2] * s) / 2 + 0.005;
                        //  its top a little below the joint, its middle half its
                        //  length on down the thigh
                        deck.position.copy(top).addScaledVector(along, len * 0.05 + (HipDeckSize[1] * s) / 2);
                        deck.position.x += side * out;
                        deck.position.y = Math.max(deck.position.y, (HipDeckSize[1] * s) / 2 + 0.02);
                        deck.quaternion.setFromUnitVectors(Down, along);
                        continue;
                    }
                }
                deck.quaternion.identity();
                deck.scale.setScalar(1);
                //  else out past the right hip: as wide as the legs are set apart
                const out = leg
                    ? Math.min(0.32, Math.max(0.12, Math.abs(m.group.worldToLocal(leg.getWorldPosition(v)).x - at.x) * 2 + 0.04))
                    : Math.min(0.6, (deck.userData.side || 0.2) * 0.85 + 0.03);
                //  hung from the hips, never into the floor
                deck.position.set(at.x - out, Math.max(at.y, HipDeckSize[1] / 2 + 0.02), at.z);
            } else if (deck && undefined !== deck.userData.hover) {
                deck.position.y = deck.userData.hover + (this.still ? 0 : Math.sin(seconds * 1.6 + m.group.id) * 0.03);
            }
        }
    }

    //  Someone's hips: their avatar's hips bone, or their figure's own
    //  (hipsOf); none for a look without joints
    hipBones(m) {
        const vrm = m.group.userData.vrm;
        const bone = vrm && this.vrms.has(vrm) && vrm.humanoid && vrm.humanoid.getRawBoneNode('hips');
        return bone ? [bone] : this.hipsOf(m.group);
    }

    //  How far out from the hip joint (|top|, to |knee|, in |m|'s frame)
    //  the look's surface reaches on |side| (-1 or 1) at the thigh's height
    //  and near it front to back: its parts' points as posed at rest, not
    //  the deck's; null where none are there
    thighReach(m, deck, top, knee, side) {
        const lo = Math.min(top.y, knee.y);
        const hi = Math.max(top.y, knee.y);
        const near = Math.max(0.08, (hi - lo) * 0.8);
        //  no farther than a thigh may be thick (not a hand hung beside it)
        const most = Math.max(0.12, (hi - lo) * 0.8);
        const inv = m.group.matrixWorld.clone().invert();
        const p = new Vector3();
        let far = null;
        m.group.updateWorldMatrix(true, true);
        m.group.traverse(o => {
            const pos = o.isMesh && o.geometry && o.geometry.attributes.position;
            if (!pos || isAncestor(deck, o)) {
                return;
            }
            const to = o.matrixWorld.clone().premultiply(inv);
            //  every point on a small part, a sample of a large one
            const step = Math.max(1, Math.floor(pos.count / 20000));
            for (let i = 0; i < pos.count; i += step) {
                p.fromBufferAttribute(pos, i).applyMatrix4(to);
                if (p.y < lo || p.y > hi || Math.abs(p.z - top.z) > near) {
                    continue;
                }
                const d = (p.x - top.x) * side;
                if (d > 0 && d <= most && (null === far || d > far)) {
                    far = d;
                }
            }
        });
        return far;
    }

    //  The knee below |leg|: their avatar's, or a figure's by its name (or
    //  the leg's first joint), none for a leg in one part
    kneeOf(m, leg) {
        const vrm = m.group.userData.vrm;
        if (vrm && this.vrms.has(vrm) && vrm.humanoid) {
            return vrm.humanoid.getRawBoneNode('rightLowerLeg') || null;
        }
        let knee = null;
        let first = null;
        leg.traverse(o => {
            if (o === leg || o.isMesh) {
                return;
            }
            if (!knee && /lower_?leg|shin|calf|knee|leg_?low/i.test(String(o.name || ''))) {
                knee = o;
            }
            if (!first && o.isBone && o.parent === leg) {
                first = o;
            }
        });
        return knee || first;
    }

    //  Their right upper leg: their avatar's, or a figure's by its name
    //  (upperleg.r, leg-right, RightUpLeg, thigh_R...), kept with its hips
    rightLeg(m) {
        const vrm = m.group.userData.vrm;
        if (vrm && this.vrms.has(vrm) && vrm.humanoid) {
            return vrm.humanoid.getRawBoneNode('rightUpperLeg') || null;
        }
        const key = m.group.children.map(o => o.uuid).join();
        const kept = m.group.userData.rightLeg;
        if (kept && kept.key === key) {
            return kept.node;
        }
        //  a joint first; else another node, else a part named so (a figure
        //  made of parts)
        let bone = null;
        let node = null;
        let part = null;
        m.group.traverse(o => {
            if (RightLegName.test(String(o.name || ''))) {
                if (o.isBone) {
                    bone ??= o;
                } else if (!o.isMesh) {
                    node ??= o;
                } else {
                    part ??= o;
                }
            }
        });
        node = bone ?? node ?? part;
        m.group.userData.rightLeg = { key, node };
        return node;
    }

    //  What each person's deck carries now, from the wires that end at it:
    //  the busiest, and the hardest a program works for them
    deckActivity() {
        const out = new Map();
        for (const l of this.map.state()?.links?.values() || []) {
            if (!l.to || !l.to.startsWith('person:')) {
                continue;
            }
            const a = out.get(l.to) || { busy: 0, compute: 0, rate: 0 };
            a.busy = Math.max(a.busy, l.busy || 0);
            if ((l.compute || 0) > a.compute) {
                a.compute = l.compute;
                a.rate = l.rate || 0;
            }
            out.set(l.to, a);
        }
        return out;
    }

    //  A deck's live screen (space_screens.js DeckScreen), where its model
    //  has a part named as one: found once the model has come, drawn while
    //  near enough to see, never at Debug, where models aren't drawn
    screenDeck(deck, m, seconds, activity) {
        let screen = deck.userData.screen;
        if (!screen) {
            if (seconds - (deck.userData.screenAt || 0) < 1) {
                return;
            }
            deck.userData.screenAt = seconds;
            const parts = screenParts(deck);
            if (!parts.length) {
                return;
            }
            screen = deck.userData.screen = new DeckScreen(240, 440, this.still);
            showOn(parts, screen);
            for (const p of parts) {
                p.userData.ownMaterial = true;
                p.userData.liveScreen = screen;
            }
        }
        if ('debug' === this.detail || m.group.position.distanceTo(this.camera.position) > ScreenSeen) {
            return;
        }
        screen.step(seconds * 1000, this.deckFacts(deck.userData.id, activity));
    }

    //  What a deck's screen shows of its owner: who, where, how busy their
    //  wires are and how many end at them, how hard a program works for
    //  them, and the station they carry here
    deckFacts(id, activity) {
        const state = this.map.state();
        const zone = this.map.zone();
        let wires = 0;
        for (const l of state?.links?.values() || []) {
            if (l.to === id) {
                wires++;
            }
        }
        const station = (zone?.stations || []).find(s => s.with === id);
        return {
            name: state?.entities?.get(id)?.label || '',
            place: zone?.title || zone?.name || '',
            busy: activity?.busy || 0,
            compute: activity?.compute || 0,
            rate: activity?.rate || 0,
            wires,
            station: station ? station.name : null,
        };
    }

    //  A deck's lights, as busy as its wires (deckGlow): what glows on its
    //  model (its materials' own light), each its own copy, as the model's
    //  are shared; a block, its colour. Found once its model has come
    glowDeck(deck, seconds, activity, seed) {
        let lights = deck.userData.lights;
        if (!lights || (!lights.length && seconds - (deck.userData.lightsAt || 0) > 1)) {
            deck.userData.lightsAt = seconds;
            lights = deck.userData.lights = [];
            deck.traverse(o => {
                //  (its screen is drawn, not lit: screenDeck)
                if (!o.isMesh || !o.material || Array.isArray(o.material) || isScreenPart(o)) {
                    return;
                }
                const mat = o.material;
                if (mat.isMeshBasicMaterial) {
                    lights.push({ mat, colour: mat.color.clone() });
                } else if (mat.emissive && (mat.emissiveMap || Math.max(mat.emissive.r, mat.emissive.g, mat.emissive.b) > 0.1)) {
                    const own = mat.clone();
                    o.material = own;
                    o.userData.ownMaterial = true;
                    lights.push({ mat: own, base: own.emissiveIntensity });
                }
            });
        }
        if (!lights.length) {
            return;
        }
        const f = deckGlow(seconds, activity, seed, this.still);
        if (f === deck.userData.glow) {
            return;
        }
        deck.userData.glow = f;
        for (const l of lights) {
            if (l.colour) {
                l.mat.color.copy(l.colour).multiplyScalar(Math.min(f, 1)).lerp(White, Math.max(0, Math.min(0.85, (f - 1) * 0.4)));
            } else {
                l.mat.emissiveIntensity = l.base * f;
            }
        }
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
        }
        const seen = new Set();
        for (const [id, m] of this.movers) {
            if (!m.item || !['rain', 'node'].includes(m.item.screen) || 'debug' === this.detail) {
                continue;
            }
            seen.add(id);
            let s = this.screens.get(id);
            if (!s) {
                s = { screen: new RainScreen(), parts: [], mats: [], tried: -Infinity };
                this.screens.set(id, s);
            }
            if (!s.parts.length || !s.parts.every(p => isAncestor(m.group, p))) {
                if (now - s.tried < 1000) {
                    continue;
                }
                s.tried = now;
                s.mats.forEach(x => x.dispose());
                s.parts = screenParts(m.group);
                s.mats = s.parts.length ? showOn(s.parts, s.screen) : [];
                if (!s.parts.length) {
                    continue;
                }
            }
            if (m.group.position.distanceTo(this.camera.position) < ScreenSeen) {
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

    //  ── Looks ─────────────────────────────────────────────────────────

    //  A look's model, read once however many wear it
    loadModel(url, first = true) {
        let p = this.models.get(url);
        if (!p) {
            let open = true;
            const came = (bytes = 0, at = null) => {
                if (open) {
                    open = false;
                    //  one from the browser's own cache says nothing of the
                    //  connection
                    const t = at && performance.getEntriesByName(at, 'resource').at(-1);
                    this.meter.end(performance.now(), t && 0 === t.transferSize && t.encodedBodySize > 0 ? 0 : bytes);
                }
            };
            this.meter.begin(performance.now());
            this.firsts += first ? 1 : 0;
            p = fetchGlb(url, undefined, undefined, came).then(
                r => {
                    this.ready.add(url);
                    //  its pictures kept sharp when seen at a slant (a floor
                    //  into the distance), once for every copy that shares them
                    const most = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
                    r.gltf.scene?.traverse(o => {
                        for (const m of [].concat(o.material || [])) {
                            for (const v of Object.values(m)) {
                                if (v && v.isTexture && v.anisotropy < most) {
                                    v.anisotropy = most;
                                    v.needsUpdate = true;
                                }
                            }
                        }
                    });
                    //  (an avatar's own copies are warmed as they're read)
                    return (r.gltf.userData && r.gltf.userData.vrm ? Promise.resolve() : this.warm(r.gltf.scene)).then(() => r.gltf);
                },
                e => {
                    console.warn(`3D view: the look ${url} couldn't be shown: ${e.message}`);
                    //  the line may have dropped: read again when next wanted
                    setTimeout(() => this.models.get(url) === p && this.models.delete(url), ReadAgainMs);
                    return null;
                }
            ).finally(() => {
                came();
                this.firsts -= first ? 1 : 0;
                this.cameAt = performance.now();
            });
            this.models.set(url, p);
        }
        return p;
    }

    //  |model|'s pictures and shaders given to the graphics card before it is
    //  shown, a little each frame. Left to itself three.js does that the
    //  moment a thing first comes into view, all at once, so turning round
    //  stopped at each new thing (2026-12-24)
    //  (|scene|: the one it's in or is for: the view's, or a far place's)
    warm(model, scene = this.scene) {
        const next = (this.warming || Promise.resolve())
            .then(() => this.warmNow(model, scene))
            .catch(e => {
                console.warn(`3D view: not made ready ahead: ${e.message}`);
                return [];
            });
        this.warming = next;
        //  the browser makes several things' shaders at once: only this one
        //  waits for its own, not the next in line
        return next.then(ready => Promise.race([Promise.all(ready), new Promise(go => setTimeout(go, 1500))]));
    }

    //  Twice a second: whatever has come into the view's scene, or into one
    //  seen through a gate, by some other way than a model's reading
    warmScenes(now) {
        if (now - (this.warmedAt || 0) < 500 || this.warmingScenes || this.bench) {
            return;
        }
        this.warmedAt = now;
        this.warmingScenes = true;
        const far = (this.portals || []).filter(p => p.far && p.scene && 'low' !== this.detail);
        for (const p of far) {
            p.scene.environment = this.scene.environment;
        }
        Promise.all([this.scene, ...far.map(p => p.scene)].map(s => this.warm(s, s))).finally(() => {
            this.warmingScenes = false;
        });
    }

    async warmNow(model, scene) {
        //  pictures once each; a material once for each scene it's drawn in
        //  and each set of lights there, as each has a shader of its own
        const done = (this.warmed ||= new WeakMap());
        const lit = (this.warmedIn ||= new WeakMap());
        if (model === scene || !lit.has(scene)) {
            const lights = {};
            scene.traverseVisible(o => {
                if (o.isLight) {
                    const kind = o.type + (o.castShadow ? '+' : '');
                    lights[kind] = (lights[kind] || 0) + 1;
                }
            });
            const as = JSON.stringify([lights, !!this.fx, !!scene.environment, !!scene.fog]);
            if (lit.get(scene)?.as !== as) {
                lit.set(scene, { as, done: new WeakMap() });
            }
        }
        const made = lit.get(scene).done;
        const pictures = new Set();
        const meshes = [];
        const see = v => {
            if (v && v.isTexture && !v.isRenderTargetTexture && v.image && v.version && done.get(v) !== v.version) {
                pictures.add(v);
            }
        };
        const materials = new Set();
        model.traverse(o => {
            for (const m of o.material ? [o.material].flat() : []) {
                if (materials.has(m)) {
                    continue;
                }
                materials.add(m);
                Object.values(m).forEach(see);
                Object.values(m.uniforms || {}).forEach(u => see(u && u.value));
                if (made.get(m) !== m.version) {
                    made.set(m, m.version);
                    meshes.push(o);
                }
            }
        });
        if (model === scene) {
            see(scene.background);
        }
        //  (a tab not looked at has no frames)
        const frame = () => new Promise(go => {
            const t = setTimeout(go, 100);
            requestAnimationFrame(() => {
                clearTimeout(t);
                go();
            });
        });
        let began = performance.now();
        let pixels = 0;
        for (const t of pictures) {
            const image = t.image;
            const size = (image.width || 0) * (image.height || 0);
            //  more at once while the first light models come: there's
            //  little to see yet
            const loading = this.firsts > 0;
            if (pixels && (pixels + size > (loading ? 8 : 2) * 1024 * 1024 || performance.now() - began > (loading ? 12 : 4))) {
                await frame();
                began = performance.now();
                pixels = 0;
            }
            if (image.decode && size > 512 * 512) {
                //  unpacked off to the side, not as it's handed over
                await image.decode().catch(() => {
                    //  handed over as it is, then
                });
            }
            if (this.stopped) {
                return [];
            }
            this.renderer.initTexture(t);
            done.set(t, t.version);
            pixels += size;
        }
        //  the shaders: a few things a frame, made by the browser meanwhile
        const ready = [];
        for (let i = 0; i < meshes.length; i += 12) {
            await frame();
            if (this.stopped) {
                return [];
            }
            const some = meshes.slice(i, i + 12);
            //  what compile asks of a model, for these alone
            const few = { traverse: fn => some.forEach(fn), traverseVisible: fn => some.forEach(fn) };
            const was = this.renderer.getRenderTarget();
            //  drawn into a picture, as far places and High's effects are,
            //  a shader is another one than drawn on the page
            if (scene !== this.scene || this.fx) {
                this.renderer.setRenderTarget((this.warmTarget ||= new WebGLRenderTarget(1, 1)));
            }
            try {
                ready.push(this.renderer.compileAsync(few, this.camera, scene));
            } finally {
                this.renderer.setRenderTarget(was);
            }
        }
        //  (in a list, so that waiting for this doesn't wait for them)
        return ready;
    }

    //  |look|'s model put in |group| once read, fitted into |size| (or at
    //  its own size, without), clicked as |clickAs|; the built-in parts
    //  |hide| hidden then. Until it comes, or if it can't, they stay. Its
    //  idle animation plays unless the viewer asked for less motion, or it
    //  is |frozen| (an object not run here: decision 9)
    //  (|shell|: a room's own model, which takes shadows but casts none, so
    //  the light from above still reaches inside)
    //  (|lampsInto|: a room whose lamps this model's glowing parts may be)
    wear(group, look, size, hide = [], clickAs = null, frozen = false, shell = false, lampsInto = null) {
        if ('debug' === this.detail) {
            return;
        }
        const apart = 'person' === group.userData.kind || !!(clickAs && 'deck' === clickAs.kind);
        let want = this.version(look);
        //  someone's look and a deck aren't changed once on: the light one
        //  alone, while staying with those
        if (apart && this.staysLight() && isLook(look) && isLook(look.low)) {
            want = look.low;
        }
        const url = lookUrl(want);
        if (!url) {
            return;
        }
        const worn = { group, look, size, hide, clickAs, frozen, shell, lampsInto };
        const light = !apart && !this.bench && !this.ready.has(url) && isLook(look.low) && lightFirst(look, want) ? look.low.url : null;
        this.putOn(light || url, worn).then(model => {
            if (light && model) {
                this.better.add({ worn, model, url, light, bytes: want.bytes || 0, radius: 0 });
            } else if (light && !this.stopped && !group.userData.gone) {
                //  the light one couldn't be read
                this.putOn(url, worn);
            }
        });
    }

    //  The model at |url| put on as wear() was asked (|worn|), in place of
    //  |old| where it wears that; the model, or null if it wasn't put on
    async putOn(url, worn, old = null) {
        const { group, look, size, hide, clickAs, frozen, shell, lampsInto } = worn;
        const read = await this.loadModel(url, !old);
        if (!read || !read.scene || this.stopped || group.userData.gone) {
            return null;
        }
        //  a VRM avatar (H43): one of its own for each who wears it, as
        //  its spring bones and expressions are the copy's own (read
        //  again: the browser has the file); not shared
        let gltf = read;
        let vrm = null;
        if (read.userData && read.userData.vrm) {
            try {
                gltf = (await fetchGlb(url)).gltf;
            } catch {
                return null;
            }
            vrm = gltf.userData.vrm;
            await this.warm(gltf.scene);
            if (this.stopped || group.userData.gone) {
                freeModel(gltf.scene);
                return null;
            }
        }
        //  what its maker set on the model (glTF extras): a door's
        //  "opens", "near" or "use"
        const extras = (gltf.scene && gltf.scene.userData) || {};
        const model = vrm ? gltf.scene : cloneModel(gltf.scene);
        //  in place of its light version: that taken off first
        if (old) {
            this.takeOff(group, old);
        }
        //  its geometry and materials are the read model's, shared:
        //  given back when the view stops, not when this is taken away
        if (!vrm) {
            model.traverse(o => {
                o.userData.shared = true;
            });
        }
        //  an avatar with no clips of its own lowers its arms first, so
        //  its size is its standing one
        if (vrm && !(gltf.animations || []).length) {
            restingPose(vrm);
        }
        let frame = null;
        if (vrm) {
            fitAvatar(vrm, model);
        } else if (look && look.gate) {
            frame = fitFrame(model, look.gate, extras);
        } else if (size && look && look.asMade) {
            fitAsMade(model, size);
        } else if (size) {
            fit(model, size);
        }
        //  someone's look: as tall as they set it, else a plain figure
        //  at a figure's height (build_looks_content.md: scale)
        const cm = look && Number(look.heightCm);
        if ('person' === group.userData.kind && cm >= LookHeights[0] && cm <= LookHeights[1]) {
            heightTo(model, cm / 100);
        } else if ('person' === group.userData.kind && !vrm) {
            heightTo(model, FigureMetres);
        }
        if ('person' === group.userData.kind) {
            centreOnFeet(model, vrm);
        } else if ('object' === group.userData.kind && cm >= ModelHeights[0] && cm <= ModelHeights[1]) {
            //  a mob or an object as tall as it's said to be, whatever
            //  its file (things keep the size their builders gave them)
            heightTo(model, cm / 100);
            if (group.userData.tag) {
                group.userData.tag.position.y = Math.max(group.userData.tag.position.y, cm / 100 + 0.25);
            }
        }
        //  a look's options (H43, space 1.28) as its maker set them, or
        //  for someone's look, as they chose: on this copy alone (a
        //  copied mesh has its own shape weights and shows or hides by
        //  itself; only its geometry is shared)
        applyOptions(model, readOptions(gltf.userData), 'person' === group.userData.kind && look ? look.options : null);
        if (clickAs) {
            model.userData = { ...clickAs, shared: !vrm };
        }
        //  for the room's total (roomCheck): whose look, how heavy
        model.userData.wornLook = look;
        model.userData.wornUrl = url;
        model.userData.wornTriangles = triangles(model);
        group.add(model);
        if (vrm) {
            model.userData.vrm = vrm;
            //  and on what wears it, for its hand (inHand)
            group.userData.vrm = vrm;
            this.vrms.add(vrm);
            //  its springs start from where it now stands
            if (vrm.springBoneManager) {
                model.updateWorldMatrix(true, true);
                vrm.springBoneManager.reset();
            }
        }
        for (const h of hide) {
            h.visible = false;
        }
        if (frame) {
            this.framed(group, model, look.gate, frame, openingOf(extras));
        }
        //  someone's look come: their deck again, at the hip now it has
        //  hips (it hovered while the look was on its way)
        if ('person' === group.userData.kind && !this.stopped) {
            const z = this.map.zone();
            if (z && z.layout) {
                this.syncDecks(z);
            }
        }
        for (const book of flipbooksOf(model)) {
            this.flipbooks.add(book);
        }
        if (lampsInto) {
            //  a place's own model that says it's out of doors (its ground
            //  and sky, not a room): lit by the sun and the sky
            if (shell && true === extras.outdoors) {
                this.lightAs(false, true);
            }
            this.lampsIn(model, lampsInto);
        }
        //  casting the sun's shadows, at Standard and Full; a room's
        //  shell taking them instead (its ceiling would shade all inside)
        if (this.shadows()) {
            model.traverse(o => {
                if (o.isMesh) {
                    o.castShadow = !shell;
                    o.receiveShadow = shell;
                }
            });
        }
        let clips = gltf.animations || [];
        //  an avatar: its own clips made to play through its normalized
        //  bones, and the hub's shared ones (H43 step e) for each it
        //  hasn't, made for its bones (2026-12-18: an avatar with a walk
        //  of its own sits as the hub's do)
        if (vrm && !this.still && !frozen) {
            const own = clips.length;
            const made = await avatarClips(vrm, clips);
            clips = made.clips;
            //  its arms fitted to its shape (each frame, in tick), on the
            //  hub's clips: turned out from the clips' as far as it
            //  needs, its hands on its thighs as it sits
            vrm.hubArms = sharedArmFit(vrm, made.shared, clips);
            if (!own) {
                restingPose(vrm);
            }
            if (this.stopped || group.userData.gone) {
                return model;
            }
        }
        //  a door's or gate's look that opens: shut until someone comes
        //  (doorsAt), its "open" played then, its "close" after
        const openClip = clips.find(c => 'open' === c.name);
        const closeClip = clips.find(c => 'close' === c.name);
        if (openClip && closeClip && ('door' === group.userData.kind || 'gate' === group.userData.kind) && !frozen) {
            const mixer = new AnimationMixer(model);
            const once = c => {
                const a = mixer.clipAction(c);
                a.setLoop(LoopOnce, 1);
                a.clampWhenFinished = true;
                return a;
            };
            const opening = { mixer, open: once(openClip), close: once(closeClip), isOpen: false, opens: 'use' === extras.opens ? 'use' : 'near', name: group.userData.name };
            //  shut: the close at its end
            opening.close.play();
            opening.close.time = closeClip.duration;
            mixer.update(0);
            model.userData.mixer = mixer;
            group.userData.opening = opening;
            this.mixers.add(mixer);
            this.doors.add(group);
            return model;
        }
        //  a thing that wakes as someone comes (model_wake.js), near
        //  enough as they step onto it or come within WakeNear of it;
        //  or, a built thing whose builder said so, while anyone is in
        //  the room
        const waker = !vrm && !this.still && !frozen ? Waker.of(model, clips) : null;
        if (waker) {
            const size = new Box3().setFromObject(model).getSize(new Vector3());
            waker.reach = Math.max(size.x, size.z) / 2 + WakeNear;
            waker.opens = clickAs && 'room' === clickAs.wakes ? 'room' : 'near';
            group.userData.opening = waker;
            model.userData.mixer = waker.mixer;
            this.mixers.add(waker.mixer);
            this.doors.add(group);
            return model;
        }
        if (clips.length && !this.still && !frozen) {
            const mixer = new AnimationMixer(model);
            const idle = clips.find(c => 'idle' === c.name) || clips[0];
            const playing = mixer.clipAction(idle);
            playing.play();
            model.userData.mixer = mixer;
            if (vrm) {
                vrm.hubMixer = mixer;
                vrm.hubClips = clips;
            }
            //  its walk and run, where it has them: played as it moves (tick)
            const walk = clips.find(c => 'walk' === c.name);
            const run = clips.find(c => 'run' === c.name);
            //  and sitting down, sat, and standing up (H43 step c), where
            //  it has them: the first and last once each
            const once = name => {
                const c = clips.find(x => name === x.name);
                if (!c) {
                    return null;
                }
                const a = mixer.clipAction(c);
                a.setLoop(LoopOnce, 1);
                a.clampWhenFinished = true;
                return a;
            };
            const sit = clips.find(c => 'sit' === c.name);
            //  and the rest where it has them (2026-12-21): a jump (off,
            //  in the air, landing), talking while one speaks (standing
            //  or sitting), a wave and a dance (👋 and 🎉 on the wheel)
            const loop = name => {
                const c = clips.find(x => name === x.name);
                return c ? mixer.clipAction(c) : null;
            };
            if (walk) {
                group.userData.moves = {
                    mixer,
                    idle: playing,
                    walk: mixer.clipAction(walk),
                    run: run ? mixer.clipAction(run) : null,
                    sit: sit ? mixer.clipAction(sit) : null,
                    sitDown: sit ? once('sit_down') : null,
                    standUp: sit ? once('stand_up') : null,
                    jumpStart: once('jump_start'),
                    jump: loop('jump'),
                    jumpLand: once('jump_land'),
                    talk: loop('talk'),
                    sitTalk: loop('sit_talk'),
                    wave: once('wave'),
                    dance: loop('dance'),
                    now: playing,
                };
            }
            this.mixers.add(mixer);
        }
        return model;
    }

    //  |group|'s model |old| taken off, and what moved, lit or opened as it
    takeOff(group, old) {
        group.remove(old);
        const opening = group.userData.opening;
        if (opening) {
            this.mixers.delete(opening.mixer);
            this.doors.delete(group);
            delete group.userData.opening;
        }
        if (old.userData.mixer) {
            this.mixers.delete(old.userData.mixer);
        }
        delete group.userData.moves;
        old.traverse(o => {
            if (o.userData.ownMaterial) {
                o.material.dispose();
            }
        });
        this.lampsWanted = (this.lampsWanted || []).filter(w => w.model !== old);
    }

    //  Whether to stay with the light models: not where the person chose
    //  the Detail
    staysLight() {
        return !!this.lightBy && !this.detailChosen && !this.bench;
    }

    //  Where to start, from what the browser says and what was found on this
    //  device before, if the person hasn't chosen (detail_guess.js)
    firstGuess() {
        if (this.detailChosen) {
            return;
        }
        const line = navigator.connection || {};
        const first = firstDetail({
            maxTexture: this.renderer.capabilities.maxTextureSize,
            saveData: line.saveData,
            effectiveType: line.effectiveType,
            deviceMemory: navigator.deviceMemory,
            found: this.map.detailFound ? this.map.detailFound() : null,
        });
        this.detail = first.detail;
        this.lightBy = first.light ? 'asked' : null;
        this.detailButton.textContent = 'Detail: ' + DetailNames[this.detail];
    }

    //  Twice a second, once the light models are all here: the better ones
    //  fetched for what looks large enough from here, the largest first, two
    //  at a time; or not, where they'd take too long to come (tooSlow)
    sharpen(now) {
        if (now - this.sharpenAt < 500 || this.bench || this.firsts > 0) {
            return;
        }
        this.sharpenAt = now;
        this.letGoSpare();
        const worth = WorthSeeing[this.detail];
        const at = new Vector3();
        const due = [];
        for (const b of this.better) {
            const { group, look, shell } = b.worn;
            if (group.userData.gone) {
                this.better.delete(b);
                this.spare.add(b.light);
                continue;
            }
            let root = group;
            while (root.parent) {
                root = root.parent;
            }
            //  (one seen through a gate stays light, and so does one the
            //  room's total lowered; a door is left while it stands open)
            if (!worth || b.coming || root !== this.scene || this.lowered.has(look.sha256) || group.userData.opening?.isOpen) {
                continue;
            }
            b.radius ||= new Box3().setFromObject(b.model).getSize(new Vector3()).length() / 2;
            const seen = shell ? Infinity : seenSize(b.radius, group.getWorldPosition(at).distanceTo(this.camera.position));
            if (seen >= worth) {
                due.push({ b, seen });
            }
        }
        if (!due.length) {
            return;
        }
        if (!this.detailChosen && 'asked' !== this.lightBy) {
            const toCome = new Map(due.filter(d => !this.ready.has(d.b.url)).map(d => [d.b.url, d.b.bytes]));
            const slow = tooSlow(this.meter.rate(), [...toCome.values()].reduce((n, v) => n + v, 0), 'slow' === this.lightBy);
            if (slow && !this.saidSlow) {
                this.saidSlow = true;
                this.say('Files are coming slowly here, so things stay in their lighter versions. Pick a Detail to have the full ones anyway.');
            }
            this.lightBy = slow ? 'slow' : null;
        }
        due.sort((x, y) => y.seen - x.seen);
        for (const { b } of due) {
            if (this.bettering >= 2) {
                break;
            }
            if (this.staysLight() && !this.ready.has(b.url)) {
                continue;
            }
            b.coming = true;
            this.bettering++;
            this.putOn(b.url, b.worn, b.model).catch(e => console.warn(`3D view: ${b.url}: ${e.message}`)).finally(() => {
                this.bettering--;
                this.better.delete(b);
                this.spare.add(b.light);
            });
        }
    }

    //  Light models nothing wears any more, given back
    letGoSpare() {
        if (!this.spare.size) {
            return;
        }
        for (const scene of [this.scene, ...this.portals.map(p => p.scene)]) {
            scene?.traverse(o => {
                if (o.userData.wornUrl) {
                    this.spare.delete(o.userData.wornUrl);
                }
            });
        }
        for (const url of this.spare) {
            const p = this.models.get(url);
            this.models.delete(url);
            this.ready.delete(url);
            p?.then(gltf => gltf && gltf.scene && this.freeLook(gltf.scene));
        }
        this.spare.clear();
    }

    //  A model read, handed back, and its flipbooks no longer turned
    freeLook(model) {
        this.dropFlipbooks(model);
        freeModel(model);
    }

    dropFlipbooks(model) {
        const maps = new Set();
        model.traverse(o => [o.material].flat().forEach(m => m && maps.add(m.map).add(m.emissiveMap)));
        for (const book of this.flipbooks) {
            if (book.maps.some(map => maps.has(map))) {
                this.flipbooks.delete(book);
            }
        }
    }

    //  |look|'s picture tiled over |mesh|, |across| by |up| tiles (a metre
    //  a tile)
    //  ── See-through gates (the owner's, 2026-12-22) ──────────────────
    //  Each gate seen through shows the place it's joined to: that place's
    //  room, people and things built into a scene of its own, in its own
    //  coordinates, and drawn each frame (while the opening is in view) by
    //  a camera carried through the gate pair, into a picture its pane
    //  shows. One level deep: the far place's own openings show nothing.
    //  A place shut to one shows a frosted pane; at Low, a haze

    //  The far places wanted for |zone|'s see-through gates, built again
    //  when they or the far places change
    syncPortals(zone) {
        const state = this.map.state();
        const gates = (zone.gates || []).filter(g => g.see);
        const key = JSON.stringify([
            zone.id,
            this.detail,
            gates.map(g => {
                const f = state.entities.get(g.to);
                return [g.name, g.wall, g.at, g.to, g.toGate, f && f.layout ? [f.layout, f.gates, f.exits, f.portals, f.physics, f.looks, f.furniture, f.sky, f.grid, f.tint] : null];
            }),
        ]);
        if (key === this.portalKey) {
            return;
        }
        this.portalKey = key;
        this.dropPortals();
        for (const g of gates) {
            const far = state.entities.get(g.to);
            const farGate = far && far.layout ? (far.gates || []).find(x => x.name === g.toGate) : null;
            if (!farGate) {
                this.portals.push({ gate: g, far: null, movers: new Map() });
                continue;
            }
            const scene = new Scene();
            scene.add(new HemisphereLight(0xffffff, 0x404060, 2.2));
            const sun = new DirectionalLight(0xffffff, 1.4);
            sun.position.set(6, 12, 4);
            scene.add(sun);
            const room = this.buildRoom(far, g.toGate);
            scene.add(room);
            //  its own sky: the real stars, or its builders' colour (else
            //  the view's own background, as here)
            const stars = 'stars' === far.sky ? new StarSky(300) : null;
            if (stars) {
                scene.add(stars.group);
            }
            const sky = stars ? new Color(0x000004) : far.sky ? new Color(far.sky) : null;
            const camera = new PerspectiveCamera();
            camera.matrixAutoUpdate = false;
            camera.matrixWorldAutoUpdate = false;
            this.portals.push({ gate: g, far, scene, room, camera, stars, sky, movers: new Map(), map: gateMatrix(zone, g, far, farGate), target: null });
        }
    }

    dropPortals() {
        for (const p of this.portals || []) {
            p.target?.dispose();
            p.stars?.dispose();
            if (p.room) {
                this.dispose(p.room);
            }
            this.dropMovers(p.movers, p.scene);
        }
        this.portals = [];
    }

    //  Each frame: the far places' people and things where they are now
    portalMovers(dt) {
        for (const p of this.portals) {
            if (!p.far) {
                continue;
            }
            for (const [, m] of p.movers) {
                let at = this.map.posAt(m.item, p.far);
                this.face(m, at, dt, false);
                if (m.item.seat) {
                    at = this.seatedAt(m, at);
                }
                m.group.position.set(at.x, at.y || 0, at.z);
                this.moveLook(m, at);
                m.shadow.visible = (at.y || 0) > 0.05 && lowOf(p.far.layout.size, this.map.physicsOf(p.far).mode) >= 0;
                m.shadow.position.set(at.x, 0.02, at.z);
            }
        }
    }

    //  A gate's frame on it (wear): its opening cut to the model's, its
    //  name over it, and where it reaches behind the wall, a hole there
    framed(group, model, g, frame, opening) {
        const { tag, fill, far } = group.userData;
        if (tag) {
            tag.position.y = Math.max(g.height, frame.top) + 0.3;
        }
        const round = undefined === g.round ? !!(opening && opening.round) : g.round;
        const cut = mesh => {
            mesh.geometry.dispose();
            mesh.geometry = openingShape(frame.hole, round);
            mesh.position.y = frame.hole.y;
        };
        cut(fill.mesh);
        let pane = far ? null : this.portalPanes.get(g.name);
        if (pane) {
            cut(pane);
        }
        //  (one that stands whole, out of doors, has no wall to be behind)
        if (far || frame.behind < 0.02 || (opening && opening.whole)) {
            return;
        }
        fill.overHole();
        if (!pane) {
            pane = this.gatePane(group, g, round);
            cut(pane);
        }
        //  in the room, only what stands out of the wall; the rest through
        //  the opening alone
        const out = new Vector3(Math.sin(group.rotation.y), 0, Math.cos(group.rotation.y));
        const plane = new Plane().setFromNormalAndCoplanarPoint(out, group.position);
        const made = new Map();
        model.traverse(o => {
            o.layers.enable(BehindLayer);
            if (o.isMesh) {
                const own = m => {
                    if (!made.has(m)) {
                        const c = m.clone();
                        c.clippingPlanes = [plane];
                        made.set(m, c);
                    }
                    return made.get(m);
                };
                o.material = Array.isArray(o.material) ? o.material.map(own) : own(o.material);
                o.userData.ownMaterial = !Array.isArray(o.material);
            }
        });
        this.scene.traverse(o => {
            if (o.isLight) {
                o.layers.enable(BehindLayer);
            }
        });
        this.pockets.get(g.name)?.target?.dispose();
        this.pockets.set(g.name, { model, plane, target: null });
    }

    //  The pane a gate's opening shows a picture in: the far place, or what
    //  of its frame is behind the wall
    gatePane(group, g, round) {
        const pane = new Mesh(openingShape(g, round), portalMaterial(new Color(this.colours.bg)));
        pane.position.set(0, g.height / 2, PaneAt);
        pane.userData = { kind: 'gate', name: g.name };
        group.add(pane);
        this.portalPanes.set(g.name, pane);
        return pane;
    }

    dropPockets() {
        for (const p of this.pockets.values()) {
            p.target?.dispose();
        }
        this.pockets.clear();
    }

    //  What of |pocket|'s frame is behind its wall, into the target set:
    //  over the far place drawn there (|over|), else over the dark
    drawBehind(pocket, over) {
        const c = (this.behindCamera ||= new PerspectiveCamera());
        c.matrixAutoUpdate = false;
        c.matrixWorldAutoUpdate = false;
        c.layers.set(BehindLayer);
        c.projectionMatrix.copy(this.camera.projectionMatrix);
        c.projectionMatrixInverse.copy(this.camera.projectionMatrixInverse);
        c.matrixWorld.copy(this.camera.matrixWorld);
        c.matrixWorldInverse.copy(this.camera.matrixWorldInverse);
        const { background } = this.scene;
        const { autoClear } = this.renderer;
        const shadows = this.renderer.shadowMap.autoUpdate;
        const others = [...this.pockets.values()].filter(x => x !== pocket && x.model.visible);
        const wall = pocket.plane.constant;
        this.scene.background = over ? null : BehindWall;
        this.renderer.autoClear = !over;
        this.renderer.shadowMap.autoUpdate = false;
        others.forEach(x => (x.model.visible = false));
        //  the wall out of the way (the plane past everything)
        pocket.plane.constant = 1e6;
        try {
            //  in front of all of the far place, not among its things
            if (over) {
                this.renderer.clearDepth();
            }
            this.renderer.render(this.scene, c);
        } finally {
            pocket.plane.constant = wall;
            others.forEach(x => (x.model.visible = true));
            this.renderer.shadowMap.autoUpdate = shadows;
            this.renderer.autoClear = autoClear;
            this.scene.background = background;
        }
    }

    //  Each frame, before the view itself: each opening in view drawn
    drawPortals() {
        if (!this.portalPanes || !this.portalPanes.size) {
            return;
        }
        const size = this.renderer.getDrawingBufferSize(new Vector2());
        const scale = 'high' === this.detail ? 1 : 0.5;
        this.camera.updateMatrixWorld();
        const frustum = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
        for (const [name, pane] of this.portalPanes) {
            const p = this.portals.find(x => x.gate.name === name) || null;
            const pocket = (!p || p.far) && this.pockets.get(name);
            if (!p && !pocket) {
                continue;
            }
            const u = pane.material.uniforms;
            //  shut to one: frosted; at Low: a haze, the far place not
            //  drawn (a hole in the wall, dark)
            if ((p && !p.far) || 'low' === this.detail) {
                u.shown.value = 0;
                u.frost.value = p ? new Color(p.far ? this.colours.accent : this.colours.dim) : BehindWall;
                u.frostAlpha.value = !p ? 0.9 : p.far ? 0.25 : 0.6;
                continue;
            }
            if (!frustum.intersectsObject(pane)) {
                continue;
            }
            const w = Math.max(1, Math.floor(size.x * scale));
            const h = Math.max(1, Math.floor(size.y * scale));
            const own = p || pocket;
            if (!own.target || own.target.width !== w || own.target.height !== h) {
                own.target?.dispose();
                own.target = new WebGLRenderTarget(w, h);
            }
            u.map.value = own.target.texture;
            u.size.value.set(size.x, size.y);
            u.shown.value = 1;
            const was = this.renderer.getRenderTarget();
            this.renderer.setRenderTarget(own.target);
            if (!p) {
                this.drawBehind(pocket, false);
                this.renderer.setRenderTarget(was);
                continue;
            }
            p.camera.projectionMatrix.copy(this.camera.projectionMatrix);
            p.camera.projectionMatrixInverse.copy(this.camera.projectionMatrixInverse);
            p.camera.matrixWorld.multiplyMatrices(p.map, this.camera.matrixWorld);
            p.camera.matrixWorldInverse.copy(p.camera.matrixWorld).invert();
            p.scene.background = p.sky ?? this.scene.background;
            p.scene.environment = this.scene.environment;
            p.stars?.follow(p.camera);
            this.renderer.render(p.scene, p.camera);
            if (pocket) {
                this.drawBehind(pocket, true);
            }
            this.renderer.setRenderTarget(was);
        }
    }

    //  In a sphere, |v| (a Vector3) kept |margin| inside its ball
    inBall(v, margin) {
        if (!this.ball) {
            return;
        }
        const room = Math.max(0, this.ball - margin);
        const d = v.length();
        if (d > room) {
            v.multiplyScalar(room / d);
        }
    }

    tile(mesh, look, across, up, side = DoubleSide) {
        const url = 'debug' === this.detail ? null : lookUrl(look);
        if (!url) {
            return;
        }
        //  lit as the room is (Standard and Full: shaded, its shadows on
        //  it), plain in the 3D Light view as before
        const material = 'low' === this.detail ? new MeshBasicMaterial({ side }) : this.stuff({ side, roughness: 0.9 });
        //  a library picture says how many metres one copy covers
        const metres = (look && look.metres) || 1;
        this.textures.load(url, t => {
            if (mesh.userData.gone) {
                t.dispose();
                return;
            }
            t.colorSpace = SRGBColorSpace;
            t.wrapS = RepeatWrapping;
            t.wrapT = RepeatWrapping;
            t.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
            t.repeat.set(across / metres, up / metres);
            material.map = t;
            material.needsUpdate = true;
            mesh.material.dispose();
            mesh.material = material;
        });
    }

    //  |far|: a place seen through a see-through gate, built for its own
    //  scene (|far| the name of its gate one looks out of): none of the view's own settings (the ceiling, the light, the
    //  lamps) taken from it
    buildRoom(zone, far = false) {
        const c = this.colours;
        if (!far) {
            this.portalPanes = new Map();
            this.dropPockets();
        }
        const looks = zone.looks || {};
        //  the built-in floor and walls: hidden under a room's own model
        const shell = [];
        const room = new Group();
        const { x: sx, z: sz } = zone.layout.size;
        const hx = sx / 2;
        const hz = sz / 2;
        //  its shape (room_shape.js): a rectangle drawn as ever, an octagon
        //  or a round place by its outline
        const outline = outlineOf(zone.layout.size);
        const square = 'rectangle' === outline.shape;
        const ph = this.map.physicsOf(zone);
        //  a sphere (room_shape.js): a ball round its middle on the floor's
        //  level; weightless, no floor (one sees the sky below too), under
        //  gravity a glass one
        const sphere = isSphere(outline.shape);
        const r = hx;
        const low = lowOf(zone.layout.size, ph.mode);
        const glass = sphere && low >= 0;
        const tall = sphere ? r : Math.max(WallHeight, ph.height || 10);
        if (!far) {
            this.ball = sphere ? r : 0;
            this.low = low;
            this.ceiling = tall;
        }
        const wall = Math.min(WallHeight, tall);
        //  its builders' grid off (/grid off): none of its lines drawn
        const lined = false !== zone.grid;
        //  its builders' tint off (/tint off): the walls' panes clear, and a
        //  sphere's glass floor
        const tinted = false !== zone.tint;

        //  the floor: dark, with the grid on it, a metre a square; still
        //  there to click on where nothing is drawn
        const floorMaterial = sphere
            ? new MeshBasicMaterial({ color: c.accent, transparent: true, opacity: glass && tinted ? 0.08 : 0, side: DoubleSide, depthWrite: false })
            : new MeshBasicMaterial({ color: new Color(c.bg).multiplyScalar(0.6) });
        const floor = new Mesh(floorGeometry(outline), floorMaterial);
        floor.rotation.x = -Math.PI / 2;
        floor.userData.kind = 'floor';
        room.add(floor);
        shell.push(floor);
        this.tile(floor, looks.floor, sx, sz);
        const grid = square ? [] : gridIn(outline, 0.01, 1);
        for (let x = -hx; square && x <= hx + 1e-6; x += 1) {
            grid.push(x, 0.01, -hz, x, 0.01, hz);
        }
        for (let z = -hz; square && z <= hz + 1e-6; z += 1) {
            grid.push(-hx, 0.01, z, hx, 0.01, z);
        }
        const gridLines = lines(grid, c.accent, glass ? 0.2 : 0.35);
        //  a floor of its own has no grid drawn over it, nor a sphere with none
        gridLines.visible = lined && !isLook(looks.floor) && (!sphere || glass);
        room.add(gridLines);
        shell.push(gridLines);

        //  shadows on the floor, at Standard and Full: a catcher just above
        //  it, so a floor of any look shows them (a sphere's glass one too: what
        //  stands on it would seem to float)
        if (this.shadows() && (!sphere || glass) && !far) {
            const catcher = new Mesh(floorGeometry(outline), new ShadowMaterial({ opacity: 'high' === this.detail ? 0.35 : 0.25 }));
            catcher.rotation.x = -Math.PI / 2;
            catcher.position.y = 0.004;
            catcher.receiveShadow = true;
            catcher.raycast = () => {};
            room.add(catcher);
        }
        if (!far) {
            this.placeSun(sx, sz, tall);
        }
        //  the walls: low panes one can see through, with the grid's lines
        const pane = new MeshBasicMaterial({ color: c.accent, transparent: true, opacity: tinted ? 0.06 : 0, side: DoubleSide, depthWrite: false });
        const walls = square
            ? [
                  [sx, 0, -hz, 0],
                  [sx, 0, hz, Math.PI],
                  [sz, hx, 0, -Math.PI / 2],
                  [sz, -hx, 0, Math.PI / 2],
              ]
            : [];
        const edges = [];
        if (sphere) {
            //  a see-through ball, seen from inside, with lines of latitude
            //  every 15 degrees and of longitude every 30
            const m = new Mesh(new SphereGeometry(r, 64, 32), isLook(looks.wall) ? pane.clone() : pane);
            room.add(m);
            shell.push(m);
            this.tile(m, looks.wall, 2 * Math.PI * r, Math.PI * r, BackSide);
            const ring = (y, rr) => {
                for (let i = 0; i < 96; i++) {
                    const a = (i / 96) * Math.PI * 2;
                    const b = ((i + 1) / 96) * Math.PI * 2;
                    edges.push(rr * Math.cos(a), y, rr * Math.sin(a), rr * Math.cos(b), y, rr * Math.sin(b));
                }
            };
            for (let lat = -75; lat <= 75; lat += 15) {
                const f = (lat * Math.PI) / 180;
                ring(r * Math.sin(f), r * Math.cos(f));
            }
            for (let lon = 0; lon < 360; lon += 30) {
                const f = (lon * Math.PI) / 180;
                for (let i = 0; i < 48; i++) {
                    const a = -Math.PI / 2 + (i / 48) * Math.PI;
                    const b = -Math.PI / 2 + ((i + 1) / 48) * Math.PI;
                    edges.push(r * Math.cos(a) * Math.cos(f), r * Math.sin(a), r * Math.cos(a) * Math.sin(f), r * Math.cos(b) * Math.cos(f), r * Math.sin(b), r * Math.cos(b) * Math.sin(f));
                }
            }
        } else if (!square) {
            //  one strip round the outline, its picture running round it
            const strip = wallStrip(outline, wall);
            const m = new Mesh(strip.geometry, isLook(looks.wall) ? pane.clone() : pane);
            room.add(m);
            shell.push(m);
            this.tile(m, looks.wall, strip.across, wall, FrontSide);
            //  its top, the joins between walls, and a line up every 2 m
            const pts = outline.points;
            pts.forEach((p, i) => {
                const q = pts[(i + 1) % pts.length];
                edges.push(p.x, wall, p.z, q.x, wall, q.z);
            });
            for (const j of outline.joins()) {
                edges.push(j.x, 0, j.z, j.x, wall, j.z);
            }
            let s = 0;
            for (const e of outline.edges) {
                for (let k = Math.ceil(s / 2) * 2 - s; k < e.len - 1e-6; k += 2) {
                    const f = k / e.len;
                    const x = e.a.x + (e.b.x - e.a.x) * f;
                    const z = e.a.z + (e.b.z - e.a.z) * f;
                    edges.push(x, 0, z, x, wall, z);
                }
                s += e.len;
            }
        }
        for (const [w, x, z, turn] of walls) {
            const m = new Mesh(new PlaneGeometry(w, wall), isLook(looks.wall) ? pane.clone() : pane);
            m.position.set(x, wall / 2, z);
            m.rotation.y = turn;
            room.add(m);
            shell.push(m);
            //  a wall of its own is seen from inside only: from outside (the
            //  camera behind someone by a wall, or building from above) one
            //  sees through it into the room
            this.tile(m, looks.wall, w, wall, FrontSide);
        }
        for (const y of square ? [wall] : []) {
            edges.push(-hx, y, -hz, hx, y, -hz, hx, y, -hz, hx, y, hz, hx, y, hz, -hx, y, hz, -hx, y, hz, -hx, y, -hz);
        }
        for (let x = -hx; square && x <= hx + 1e-6; x += 2) {
            edges.push(x, 0, -hz, x, wall, -hz, x, 0, hz, x, wall, hz);
        }
        for (let z = -hz; square && z <= hz + 1e-6; z += 2) {
            edges.push(-hx, 0, z, -hx, wall, z, hx, 0, z, hx, wall, z);
        }
        const edgeLines = lines(edges, c.accent, 0.5);
        edgeLines.visible = lined;
        room.add(edgeLines);
        shell.push(edgeLines);
        //  a room's own shell, at its own size, in place of all of that
        //  (the floor, hidden, is still where one clicks to walk)
        //  (a room with its own shell is indoors: the sun from above lit less)
        if (!far) {
            this.lightAs(!!looks.room);
            //  its lamps, found again as its models come
            this.lampsWanted = [];
            this.lampLights = [];
        }
        this.wear(room, looks.room, null, shell, null, false, true, far ? null : room);

        //  where one may fly, the top of the place, faintly (a sphere's is
        //  its ball)
        if (('weightless' === ph.mode || ph.fly) && !sphere && lined) {
            const top = gridIn(outline, tall, 2);
            room.add(lines(top, c.dim, 0.18));
            const corners = [];
            for (const j of outline.joins()) {
                corners.push(j.x, wall, j.z, j.x, tall, j.z);
            }
            room.add(lines(corners, c.dim, 0.25));
        }

        const spots = zone.layout.spots || {};
        const state = this.map.state();
        const nameOfId = id => {
            const e = state.entities.get(id);
            return e ? this.map.nameOf(e) : '';
        };

        //  doors: a lit frame on the nearest wall, at the door's spot
        for (const exit of zone.exits || []) {
            const s = spots[`exit:${exit.name}`];
            if (!s) {
                continue;
            }
            const onX = Math.abs(s.x) / hx > Math.abs(s.z) / hz;
            const door = new Group();
            if (square) {
                const x = onX ? Math.sign(s.x) * hx : s.x;
                const z = onX ? s.z : Math.sign(s.z) * hz;
                door.position.set(x, 0, z);
                door.rotation.y = onX ? (s.x > 0 ? -Math.PI / 2 : Math.PI / 2) : s.z > 0 ? Math.PI : 0;
            } else {
                //  on the nearest wall, facing in from it
                const near = outline.nearest(s);
                const w = outline.spot(near.wall, near.at);
                door.position.set(w.x, 0, w.z);
                door.rotation.y = wallTurn(w.n);
            }
            const frame = lines([-0.7, 0, 0, -0.7, 2.3, 0, -0.7, 2.3, 0, 0.7, 2.3, 0, 0.7, 2.3, 0, 0.7, 0, 0], c.accent, 1);
            door.add(frame);
            const fill = new Mesh(new PlaneGeometry(1.4, 2.3), new MeshBasicMaterial({ color: c.accent, transparent: true, opacity: 0.18, side: DoubleSide, depthWrite: false }));
            fill.position.y = 1.15;
            door.add(fill);
            const to = nameOfId(exit.to);
            const tag = label(`${exit.name}${to ? ` to ${to}` : ''}`, c.fg, 0.3, 'place');
            tag.position.set(0, 2.65, 0.05);
            door.add(tag);
            door.userData = { kind: 'door', name: exit.name };
            room.add(door);
            //  a board's own door where it leads into its rooms, else the place's
            this.wear(door, exit.model || looks.door, SlotBoxes.door, [frame, fill], door.userData);
        }

        //  a board's room's furniture: each piece in its own model, where
        //  it stands, as made (nothing in its place till it comes)
        for (const f of zone.furniture || []) {
            const piece = new Group();
            piece.position.set(f.at.x, f.up || 0, f.at.z);
            piece.rotation.y = ((f.turn || 0) * Math.PI) / 180;
            piece.userData = { kind: 'furniture', name: f.name, seats: (f.seats || []).length };
            room.add(piece);
            this.wear(piece, f.model, SlotBoxes.object, [], piece.userData, false, false, far ? null : room);
        }

        //  gates: a glowing ring, as wide and as high as the opening
        for (const g of zone.gates || []) {
            const f = gateFrame(zone, g);
            const gate = new Group();
            gate.position.set(f.x, 0, f.z);
            gate.rotation.y = f.turn;
            const ring = [];
            const n = 48;
            for (let i = 0; i < n; i++) {
                const a = (i / n) * Math.PI * 2;
                ring.push((Math.cos(a) * g.width) / 2, g.height / 2 + (Math.sin(a) * g.height) / 2, 0.02);
            }
            const geometry = new BufferGeometry();
            geometry.setAttribute('position', new Float32BufferAttribute(ring, 3));
            const loop = new LineLoop(geometry, new LineBasicMaterial({ color: c.accent }));
            gate.add(loop);
            //  its own frame and what fills it (space_gates.js); none on
            //  the one looked out of, so one sees straight in
            const looking = far === g.name;
            const framed = !looking && 'debug' !== this.detail && !!lookUrl(g.model);
            const round = undefined === g.round ? !framed && !g.see : g.round;
            const picture = !looking && 'debug' !== this.detail && g.fill && lookUrl(g.fill.image);
            const fill = new GateFill(looking ? { ...g, see: true, fill: { opacity: 0 } } : g, {
                usual: c.accent,
                round,
                url: picture || null,
                load: (url, then) =>
                    this.textures.load(url, t => {
                        t.colorSpace = SRGBColorSpace;
                        t.wrapS = RepeatWrapping;
                        t.wrapT = RepeatWrapping;
                        then(t);
                    }),
            });
            if (!looking) {
                this.fills.add(fill);
            }
            if (g.see && !far) {
                //  seen through (the owner's, 2026-12-22): the opening shows
                //  the far place, drawn by drawPortals into its pane
                this.gatePane(gate, g, round);
            }
            gate.add(fill.mesh);
            const to = g.to !== zone.id ? nameOfId(g.to) : '';
            const tag = label(`${g.title}${to ? ` to ${to}` : ''}`, c.fg, 0.3, 'place');
            tag.position.set(0, g.height + 0.55, 0.05);
            gate.add(tag);
            gate.userData = { kind: 'gate', name: g.name };
            room.add(gate);
            const click = { ...gate.userData };
            //  whoever comes near on either side opens it (doorsAt)
            Object.assign(gate.userData, {
                tag,
                fill,
                far: !!far,
                sides: [
                    [zone.id, g.name],
                    [g.to, g.toGate],
                ],
            });
            if (framed) {
                this.wear(gate, { ...g.model, gate: g }, null, [loop], click);
            } else if (!looking) {
                this.wear(gate, looks.gate, [g.width, g.height, 0.4], g.fill ? [loop] : [loop, fill.mesh], click);
            }
        }

        //  portals: a pillar of light, its title above
        for (const p of zone.portals || []) {
            const s = spots[`portal:${p.name}`];
            if (!s) {
                continue;
            }
            const portal = new Group();
            portal.position.set(s.x, 0, s.z);
            const pillar = new Mesh(
                new CylinderGeometry(0.6, 0.6, 3, 24, 1, true),
                new MeshBasicMaterial({ color: p.terminal ? c.accent : c.dim, transparent: true, opacity: 0.25, side: DoubleSide, depthWrite: false })
            );
            pillar.position.y = 1.5;
            portal.add(pillar);
            const tag = label(p.title, c.fg, 0.32, 'place');
            tag.position.y = 3.4;
            portal.add(tag);
            portal.userData = { kind: 'portal', name: p.name };
            room.add(portal);
            this.wear(portal, p.model || looks.portal, SlotBoxes.portal, [pillar], portal.userData);
        }
        return room;
    }

    //  Boards: a box where the map draws one, its emblem on the front, its
    //  name above, its people in a row before it, its objects' screens
    //  beside it. Built again only when what it shows changes
    syncBoards(zone) {
        const c = this.colours;
        const spots = zone.layout.spots || {};
        const state = this.map.state();
        const seen = new Set();
        state.entities.forEach(leaf => {
            if ('leaf' !== leaf.type || (leaf.zone && leaf.zone !== zone.id)) {
                return;
            }
            const s = spots[leaf.id];
            if (!s) {
                return;
            }
            seen.add(leaf.id);
            const people = this.map.peopleAt(leaf.id).filter(p => !this.map.walkingHere(p.id));
            const objects = this.map.objectsOf(leaf.id).slice(0, 3);
            const emblem = this.map.emblemOf(leaf);
            const key = JSON.stringify([
                s,
                this.map.nameOf(leaf),
                leaf.online,
                emblem && emblem.url,
                lookUrl(leaf.model),
                people.map(p => [p.id, p.picture && p.picture.url, p.label, lookUrl(p.model)]),
                //  (a chessboard's set and words follow its moves themselves)
                objects.map(o => [this.isChess(o) ? o.title : this.map.describe(o), lookUrl(o.model), this.heldHere(o)]),
            ]);
            const had = this.boards.get(leaf.id);
            if (had && had.key === key) {
                return;
            }
            if (had) {
                this.scene.remove(had.group);
                this.dispose(had.group);
            }
            const group = new Group();
            group.position.set(s.x, 0, s.z);
            //  facing the middle of the place
            group.rotation.y = Math.atan2(-s.x, -s.z);
            const box = new Mesh(
                new BoxGeometry(2.4, 1.4, 0.4),
                this.stuff({ color: new Color(leaf.online ? c.accent : c.dim).multiplyScalar(0.35) })
            );
            box.position.y = 0.9;
            box.userData = { kind: 'board', leaf };
            group.add(box);
            //  its edge, lit
            const edge = lines(
                    [-1.2, 0.2, 0.21, 1.2, 0.2, 0.21, 1.2, 0.2, 0.21, 1.2, 1.6, 0.21, 1.2, 1.6, 0.21, -1.2, 1.6, 0.21, -1.2, 1.6, 0.21, -1.2, 0.2, 0.21],
                    leaf.online ? c.accent : c.dim,
                    1
                );
            group.add(edge);
            //  the board's own stand, else the hub's
            this.wear(group, leaf.model, SlotBoxes.board, [box, edge], { kind: 'board', leaf });
            if (emblem) {
                const w = Math.min(2, (1.0 * emblem.width) / emblem.height);
                const face = new Mesh(new PlaneGeometry(w, 1.0), new MeshBasicMaterial({ transparent: true }));
                this.textures.load(emblem.url, t => {
                    //  the board may be gone by now
                    if (face.userData.gone) {
                        t.dispose();
                        return;
                    }
                    t.colorSpace = SRGBColorSpace;
                    face.material.map = t;
                    face.material.needsUpdate = true;
                });
                face.position.set(0, 0.9, 0.21);
                face.userData = { kind: 'board', leaf };
                group.add(face);
            }
            const tag = label(this.map.nameOf(leaf) + (leaf.online ? '' : ' (offline)'), c.fg, 0.35, 'place');
            tag.position.set(0, 2.5, 0);
            group.add(tag);
            //  its people, in a row in front of it
            people.slice(0, 12).forEach((p, i) => {
                const n = Math.min(people.length, 12);
                const sprite = this.personSprite(p);
                sprite.position.set((i - (n - 1) / 2) * 0.7, 0, 1.1);
                group.add(sprite);
            });
            //  its objects, a screen each on a post beside it (a chessboard
            //  its set on a table before it, H49)
            objects.forEach((o, i) => {
                const post = new Group();
                post.position.set(1.7 + i * 1.0, 0, 0.2);
                const stick = new Mesh(new CylinderGeometry(0.03, 0.03, 1.2, 8), new MeshBasicMaterial({ color: c.dim }));
                stick.position.y = 0.6;
                post.add(stick);
                const screen = new Mesh(
                    new PlaneGeometry(0.9, 0.5),
                    new MeshBasicMaterial({ map: screenTexture([o.title || '', this.map.describe(o)], c), side: DoubleSide })
                );
                screen.position.y = 1.45;
                screen.userData = { kind: 'object', id: o.id };
                post.add(screen);
                if (this.isChess(o) && this.heldHere(o)) {
                    //  a table here holds it (2026-12-21): the set is drawn
                    //  there alone, the post a sign
                } else if (this.isChess(o)) {
                    //  (no sign: whose move in a label, the rest in its
                    //  window, F; the sign again if its look isn't a set)
                    stick.visible = false;
                    screen.visible = false;
                    this.chessTable(post, o, [stick, screen]);
                } else {
                    this.wear(post, o.model, SlotBoxes.object, [stick], { kind: 'object', id: o.id }, !!o.note);
                }
                group.add(post);
            });
            this.scene.add(group);
            this.boards.set(leaf.id, { key, group });
        });
        for (const [id, b] of this.boards) {
            if (!seen.has(id)) {
                this.scene.remove(b.group);
                this.dispose(b.group);
                this.boards.delete(id);
            }
        }
    }

    //  ── Chess in 3D (hub plan H49) ─────────────────────────────────

    //  A chessboard object drawn as a set: where the object's look is one
    //  (the hub's for object:chess, a board's own over it); a model that
    //  isn't is worn as any object's is
    isChess(o) {
        return !!(this.map.gridOf && this.map.gridOf(o.id) && lookUrl(o.model));
    }

    //  Whether a thing built in this room holds game |o| (its "Holds a game")
    heldHere(o) {
        const zone = this.map.zone();
        for (const e of this.map.state()?.entities?.values() || []) {
            if ('built' === e.type && e.game === o.id && zone && e.zone === zone.id) {
                return true;
            }
        }
        return false;
    }

    //  The set for chessboard |id|, made from its look, into |into| once
    //  read: |fit| places it (given the set, before it's shown), |key| the
    //  drawing it is (the object's post, or a thing that holds it), |tagAt|
    //  the height of a label saying whose move and the clocks. |otherwise|
    //  if the look isn't a set
    chessSet(key, id, into, fit, { tagAt = 0, otherwise = null } = {}) {
        const o = this.map.state().entities.get(id);
        if (!o || !lookUrl(o.model)) {
            return;
        }
        this.loadModel(lookUrl(o.model)).then(gltf => {
            if (into.userData.gone) {
                return;
            }
            const parts = gltf && setParts(gltf.scene);
            if (!parts) {
                if (otherwise) {
                    otherwise();
                }
                return;
            }
            const set = new ChessSet(parts, { kind: 'chess', id, key }, this.colours.accent);
            set.group.traverse(m => m.isMesh && (m.userData.shared = true));
            fit(set);
            into.add(set.group);
            this.chess.set(key, { key, id, set, screen: null, tagAt, tag: null, holder: into, title: o.title, said: '' });
            this.chessTick(true);
        });
    }

    //  A chessboard object beside its board: at its real size, on a table
    //  before its post, white toward the room, a label above saying whose
    //  move and the clocks (|sign|: its post and screen, shown again if its
    //  look isn't a set, the screen saying so)
    chessTable(post, o, sign) {
        const c = this.colours;
        const table = new Group();
        table.position.set(0, 0, 0.45);
        const leg = new Mesh(new CylinderGeometry(0.05, 0.12, TableHeight, 12), this.stuff({ color: new Color(c.dim).multiplyScalar(0.6) }));
        leg.position.y = TableHeight / 2;
        table.add(leg);
        //  wide enough for the men taken, beside the board
        const top = new Mesh(new BoxGeometry(0.84, 0.03, 0.7), this.stuff({ color: new Color(c.dim).multiplyScalar(0.45) }));
        top.position.y = TableHeight - 0.015;
        table.add(top);
        post.add(table);
        this.chessSet(
            'post:' + o.id,
            o.id,
            table,
            set => {
                set.group.position.y = TableHeight + set.top;
                set.group.rotation.y = Math.PI;
            },
            {
                tagAt: TableHeight + 0.45,
                otherwise: () => {
                    table.visible = false;
                    sign.forEach(s => (s.visible = true));
                    this.wear(post, o.model, SlotBoxes.object, [sign[0]], { kind: 'object', id: o.id }, !!o.note);
                    this.chess.set('post:' + o.id, { key: 'post:' + o.id, id: o.id, set: null, screen: sign[1], tag: null, holder: post, title: o.title, said: '' });
                    this.chessTick(true);
                },
            }
        );
    }

    //  A thing a builder made that holds a game (its "Holds a game"): the
    //  set on its top, as big as its top takes (the men taken beside the
    //  board too, where there's room): real on a table, giant on a floor
    //  pad; white toward the thing's front. A label above it says whose
    //  move and the clocks
    chessOnThing(into, t, box) {
        this.chessSet(
            't:' + t.id,
            t.game,
            into,
            set => {
                const s = set.side;
                const board = Math.min(box.x, box.z) / (9.6 * s);
                const all = Math.min(box.x / (13.6 * s), box.z / (9.6 * s));
                const scale = all >= board * 0.7 ? all : board;
                set.group.scale.setScalar(scale);
                set.group.position.y = box.y + set.top * scale;
                //  white toward its front (+z here), as one stands before it
                set.group.rotation.y = Math.PI;
            },
            { tagAt: box.y + Math.max(0.5, Math.min(box.x, box.z) * 0.35) }
        );
    }

    //  Each set's position, last move and clocks, as they now stand
    chessTick(now = false) {
        const t = performance.now();
        if (!now && t - (this.chessAt || 0) < 500) {
            return;
        }
        this.chessAt = t;
        if (this.boardButton) {
            this.boardButton.hidden = !this.overBoard && !this.chessNear();
            this.boardButton.setAttribute('aria-pressed', this.overBoard ? 'true' : 'false');
        }
        for (const [key, c] of this.chess) {
            const grid = this.map.gridOf ? this.map.gridOf(c.id) : null;
            if (!grid || c.holder.userData.gone || !c.holder.parent) {
                this.chess.delete(key);
                if (this.overBoard && this.overBoard.key === key) {
                    this.overBoard = null;
                }
                continue;
            }
            if (c.set) {
                c.set.show(grid.squares, grid.last, this.still);
            }
            const lines = [c.title, chessSaid(grid)].concat(grid.clocks ? grid.clocks.split(' · ') : []);
            const said = lines.join('\n');
            if (said === c.said) {
                continue;
            }
            c.said = said;
            if (c.screen) {
                const old = c.screen.material.map;
                c.screen.material.map = screenTexture(lines, this.colours);
                c.screen.material.needsUpdate = true;
                old && old.dispose();
            } else if (c.tagAt) {
                if (c.tag) {
                    c.holder.remove(c.tag);
                    c.tag.material.map && c.tag.material.map.dispose();
                    c.tag.material.dispose();
                }
                c.tag = label(lines.slice(1).join(' · '), this.colours.fg, 0.22);
                c.tag.position.y = c.tagAt;
                c.holder.add(c.tag);
            }
        }
    }

    //  The men moving, each frame
    chessMoves(now) {
        for (const c of this.chess.values()) {
            if (c.set) {
                c.set.update(now);
            }
        }
    }

    //  Come over the board |key|: the camera above it, from the side one
    //  stands on, until one clicks off it or walks away
    comeOver(key) {
        const c = this.chess.get(key);
        if (!c || !c.set || !this.me || !this.map.here()) {
            return false;
        }
        if (this.overBoard && this.overBoard.key === key) {
            return true;
        }
        this.overBoard = { key, id: c.id, set: c.set, yaw: Math.PI * (this.playerSide(c) < 0 ? 1 : 0), pitch: SeatedPitch, dist: SeatedDist, from: { x: this.me.x, z: this.me.z } };
        return true;
    }

    //  The side one looks from (white's -z here, -1; black's +1): one's own
    //  colour where one plays at it, else the side one stands on
    playerSide(c) {
        const grid = this.map.gridOf(c.id);
        const me = this.map.state().entities.get(this.map.you());
        const name = me && me.label;
        if (name && grid && name === grid.white) {
            return -1;
        }
        if (name && grid && name === grid.black) {
            return 1;
        }
        return c.set.group.worldToLocal(new Vector3(this.me.x, 0, this.me.z)).z < 0 ? -1 : 1;
    }

    //  The Board button (or B): over the board one stands by, or back
    toggleBoard() {
        if (this.overBoard) {
            this.leaveBoard();
            return;
        }
        const key = this.chessNear();
        if (key) {
            this.comeOver(key);
        }
    }

    //  A click on a set: comes over the board, and plays its square
    chessClick(key, hit) {
        const c = this.chess.get(key);
        if (!c || !c.set) {
            return;
        }
        this.comeOver(key);
        //  a piece held: the square under him (the click lands on him)
        const under = c.set.picked >= 0 ? this.raycaster.intersectObject(c.set.face, false)[0] : null;
        const i = under ? squareAt(...xzOf(c.set.group.worldToLocal(under.point.clone())), c.set.side) : c.set.squareOf(hit.object, hit.point);
        this.chessSquare(key, i);
    }

    //  Square |i| chosen (by click or keys): a man to pick up (lifted, his
    //  square pink, where he may go worked out for the blue), where the
    //  one held goes (sent as the board's panel sends a move; the hub and
    //  the game check it), or the one held put down again
    chessSquare(key, i) {
        const c = this.chess.get(key);
        const grid = c && c.set && this.map.gridOf ? this.map.gridOf(c.id) : null;
        if (!grid || i < 0) {
            return;
        }
        const white = ch => !!ch && ch !== ch.toLowerCase();
        const p = c.set.picked;
        //  where it may go, unless the viewer asked not to be shown
        const hints = !this.map.moveHints || this.map.moveHints();
        const take = j => c.set.pick(j, hints ? movesFrom(grid.fen, j) : null);
        if (p < 0) {
            if (grid.squares[i]) {
                take(i);
                this.say(`Holding ${squareWords(grid.squares, i)}.`);
            }
        } else if (p === i) {
            c.set.pick(-1);
            this.say('Put down.');
        } else if (grid.squares[i] && white(grid.squares[i]) === white(grid.squares[p])) {
            take(i);
            this.say(`Holding ${squareWords(grid.squares, i)}.`);
        } else {
            c.set.pick(-1);
            this.map.playMove(c.id, p, i);
        }
        if (c.set.picked >= 0 && c.set.cursor >= 0) {
            c.set.hold(squareMiddle(c.set.cursor, c.set.side), c.set.cursor);
        }
    }

    //  The pointer over the board played, a piece held: he hovers under it,
    //  the square below lit blue where he may go, pink where not
    chessHover(e) {
        const b = this.overBoard;
        const set = b && b.set;
        if (!set || set.picked < 0) {
            return false;
        }
        const r = this.canvas.getBoundingClientRect();
        this.raycaster.setFromCamera(new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
        const hit = this.raycaster.intersectObject(set.face, false)[0];
        if (!hit) {
            set.hold(null, -1);
            return true;
        }
        const p = set.group.worldToLocal(hit.point.clone());
        set.hold({ x: p.x, z: p.z }, squareAt(p.x, p.z, set.side));
        return true;
    }

    //  Keys over the board: the arrows move a square about (up away from
    //  one's side), Enter or Space picks up and puts down as a click does,
    //  N turns the board (one's view from the other side), Escape leaves.
    //  Whether the key is the board's (so not the map's)
    chessKey(e, act) {
        const code = e.code;
        if (!this.overBoard) {
            return false;
        }
        const ways = { ArrowUp: [1, 0], ArrowDown: [-1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
        if (!(code in ways) && 'Enter' !== code && 'NumpadEnter' !== code && 'Space' !== code && 'Escape' !== code && 'KeyN' !== code) {
            return false;
        }
        if (!act) {
            return true;
        }
        e.preventDefault();
        const b = this.overBoard;
        const set = b.set;
        const grid = this.map.gridOf(b.id);
        if (!grid) {
            return true;
        }
        if ('KeyN' === code) {
            //  the board turned: one's view from the other side
            b.yaw += Math.PI;
            this.say(`From ${Math.cos(b.yaw) < 0 ? "white's" : "black's"} side.`);
            return true;
        }
        if ('Escape' === code) {
            set.pick(-1);
            set.point(-1);
            this.leaveBoard();
            this.say('Back from the board.');
            return true;
        }
        if (set.cursor < 0) {
            set.point(squareIndex('e1'));
        }
        if (code in ways) {
            //  from white's side (-z here), up is toward rank 8 and right
            //  toward h; from black's, the other way (the camera's side, as
            //  turned round the board)
            const [up, right] = ways[code].map(n => (Math.cos(b.yaw) < 0 ? n : -n));
            const r = Math.min(7, Math.max(0, Math.floor(set.cursor / 8) - up));
            const f = Math.min(7, Math.max(0, (set.cursor % 8) + right));
            set.point(r * 8 + f);
            if (set.picked >= 0) {
                set.hold(squareMiddle(set.cursor, set.side), set.cursor);
                const ok = set.may && set.may.includes(set.cursor);
                const where = set.cursor === set.picked || !set.may ? '' : ok ? ', may go' : ', may not go';
                this.say(`${squareWords(grid.squares, set.cursor)}${where}.`);
            } else {
                this.say(`${squareWords(grid.squares, set.cursor)}.`);
            }
            return true;
        }
        this.chessSquare(b.key, set.cursor);
        return true;
    }

    //  E (use) by |id|: a chessboard's set looked at, or left; whether it
    //  was one
    //  E (|how| 'use') or F ('configure') on what's under the pointer, or the
    //  middle of the view in first person, if it's within reach: as a held
    //  click or a right-click on it. False where there's nothing there to
    //  use, or it's out of reach, so the keys go by what one stands by
    aimUse(how) {
        if (this.overBoard || this.build.on) {
            return false;
        }
        const r = this.canvas.getBoundingClientRect();
        const at = this.firstPerson ? { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 } : this.pointerAt;
        const mine = this.map.standing();
        const zone = this.map.zone();
        if (!at || !mine || !zone || !r.width) {
            return false;
        }
        this.raycaster.setFromCamera(new Vector2(((at.clientX - r.left) / r.width) * 2 - 1, -((at.clientY - r.top) / r.height) * 2 + 1), this.camera);
        const me = this.map.posAt(mine, zone);
        for (const hit of this.raycaster.intersectObjects(this.scene.children, true)) {
            let o = hit.object;
            while (o && !o.userData.kind) {
                o = o.parent;
            }
            const d = o && o.userData;
            if (!d || ('person' === d.kind && d.id === this.map.you())) {
                continue;
            }
            if (!AimKinds.has(d.kind) || Math.hypot(hit.point.x - me.x, hit.point.z - me.z) > AimReach) {
                return false;
            }
            //  a chessboard (or what holds one): E looks at the board, as by it
            const thing = 'built' === d.kind ? this.map.state().entities.get(d.id) : null;
            const board = 'chess' === d.kind ? d.key : thing && thing.game ? 't:' + d.id : null;
            if ('use' === how && board && this.chess.has(board)) {
                return this.useBoard(board);
            }
            this.click(at, 'configure' === how ? 'configure' : 'use');
            return true;
        }
        return false;
    }

    useNear(id) {
        if (this.overBoard) {
            this.leaveBoard();
            return true;
        }
        const key = this.chessNear();
        if (!key || this.build.on) {
            return false;
        }
        return this.useBoard(key);
    }

    //  Over the chessboard |key| (E, by it or pointing at it)
    useBoard(key) {
        if (this.comeOver(key)) {
            const c = this.chess.get(key);
            const grid = this.map.gridOf(c.id);
            const start = squareIndex(this.playerSide(c) > 0 ? 'e8' : 'e1');
            c.set.point(start);
            this.say(`Over ${c.title}. Click a piece, or the arrows and Enter; N turns the board; E or Escape leaves. ${squareWords(grid.squares, start)}.`);
        }
        return true;
    }

    //  The set one stands by: a chessboard beside a board, or a thing that
    //  holds one
    chessNear() {
        const mine = this.map.standing();
        const near = mine && mine.near;
        if (!near) {
            return null;
        }
        for (const [key, c] of this.chess) {
            if (c.set && ('post:' + near === key || 't:' + near === key)) {
                return key;
            }
        }
        return null;
    }

    leaveBoard() {
        this.overBoard = null;
        this.boardHides(null);
    }

    //  People standing on |set|'s squares hidden (null: all shown again)
    boardHides(set) {
        this.boardHidden ??= new Set();
        let middle = null;
        let reach = 0;
        if (set) {
            middle = set.group.getWorldPosition(new Vector3());
            reach = (set.width / 2) * set.group.getWorldScale(new Vector3()).x + 0.3;
        }
        for (const [id, m] of this.movers) {
            if (!m.group || 'person' !== m.group.userData.kind) {
                continue;
            }
            const p = m.group.position;
            const on = !!middle && Math.abs(p.x - middle.x) < reach && Math.abs(p.z - middle.z) < reach;
            if (on) {
                m.group.visible = false;
                this.boardHidden.add(id);
            } else if (this.boardHidden.has(id)) {
                m.group.visible = true;
                this.boardHidden.delete(id);
            }
        }
    }

    //  The camera over the board played: above it, from one's side.
    //  Whoever stands on the board (a giant one's players) is hidden from
    //  this view while one plays, so as not to stand in the way
    overBoardCamera(me) {
        const b = this.overBoard;
        if (!b || !b.set.group.parent || (me && Math.hypot(me.x - b.from.x, me.z - b.from.z) > 0.6)) {
            this.overBoard = null;
            this.boardHides(null);
            return false;
        }
        this.boardHides(b.set);
        const d = b.set.width * b.dist;
        const level = Math.cos(b.pitch) * d;
        this.camera.position.copy(b.set.group.localToWorld(new Vector3(Math.sin(b.yaw) * level, Math.sin(b.pitch) * d, Math.cos(b.yaw) * level)));
        this.camera.lookAt(b.set.group.localToWorld(new Vector3(0, 0, 0)));
        return true;
    }

    //  Whether anyone, or a creature, is at gate |name| of place |id|:
    //  going through it, or (|near|) within DoorNear of it
    someoneAt(id, name, near) {
        const state = this.map.state();
        const zone = state.entities.get(id);
        const g = zone && zone.layout && (zone.gates || []).find(x => x.name === name);
        if (!g) {
            return false;
        }
        const f = gateFrame(zone, g);
        const here = item => {
            if (!item.at) {
                return false;
            }
            if (item.near === 'gate:' + name) {
                return true;
            }
            const p = near ? this.map.posAt(item, zone) : null;
            return !!p && Math.hypot(p.x - f.x, p.z - f.z) < DoorNear;
        };
        return [...state.presence.values()].some(p => 'world' === p.source && p.place === id && here(p)) || this.map.mobsAt(id).some(here);
    }

    //  Doors and gates that open (wear): open while someone is going
    //  through (their spot "exit:NAME", walking up to it or come through
    //  it) or, for a door that opens "near" (the default), stands within
    //  DoorNear metres; shut again once no one is. Everyone's view works it
    //  out from the same people, so all see it alike. Things that wake
    //  (model_wake.js) are among them, near by their own reach, or awake
    //  while anyone is in the room
    doorsAt(zone) {
        if (!this.doors.size) {
            return;
        }
        const at = new Vector3();
        const there = new Vector3();
        for (const g of this.doors) {
            if (g.userData.gone || !g.parent) {
                this.doors.delete(g);
                continue;
            }
            const d = g.userData.opening;
            let wanted = false;
            if (zone && g.userData.sides && !(d instanceof Waker)) {
                wanted = g.userData.sides.some(([id, name]) => this.someoneAt(id, name, 'near' === d.opens));
            } else if (zone) {
                g.getWorldPosition(at);
                for (const [, m] of this.movers) {
                    //  people and creatures, not things: a thing standing
                    //  by it (or a thing that wakes, by itself) would keep
                    //  it open
                    if (!m.item.person && !m.item.mob) {
                        continue;
                    }
                    //  awake while anyone is in the room: people, you
                    //  among them, not creatures wandering it
                    if ('room' === d.opens) {
                        if (m.item.person) {
                            wanted = true;
                            break;
                        }
                        continue;
                    }
                    if (m.item.near === 'exit:' + d.name) {
                        wanted = true;
                        break;
                    }
                    if ('near' === d.opens) {
                        m.group.getWorldPosition(there);
                        if (Math.hypot(there.x - at.x, there.z - at.z) < (d.reach || DoorNear)) {
                            wanted = true;
                            break;
                        }
                    }
                }
            }
            if (wanted !== d.isOpen) {
                if (d instanceof Waker) {
                    d.set(wanted);
                } else {
                    this.swing(d, wanted);
                }
            }
        }
    }

    //  |d| opening or shutting from where it is: part way through one, the
    //  other starts as far along (the close the open played back); at
    //  once where motion is reduced
    swing(d, open) {
        d.isOpen = open;
        const [on, off] = open ? [d.open, d.close] : [d.close, d.open];
        const offLength = off.getClip().duration;
        const done = off.isRunning() ? off.time / offLength : 1;
        off.stop();
        on.reset();
        on.play();
        on.time = this.still ? on.getClip().duration : (1 - done) * on.getClip().duration;
        if (this.still) {
            d.mixer.update(0);
        }
    }

    //  A room's lamps (Standard and Full): each part of |model| that glows
    //  (an emissive material) and is lamp-sized, not a whole wall, as a
    //  light where it is, coloured as its glow's lit pixels are; the room's
    //  MaxLamps biggest kept, placed again as each model comes
    lampsIn(model, room) {
        if (!this.shadows() || room.userData.gone) {
            return;
        }
        model.updateWorldMatrix(true, true);
        const box = new Box3();
        const size = new Vector3();
        model.traverse(o => {
            const m = o.isMesh && (Array.isArray(o.material) ? o.material[0] : o.material);
            if (!m || !m.emissive || m.emissive.r + m.emissive.g + m.emissive.b < 0.01) {
                return;
            }
            box.setFromObject(o);
            box.getSize(size);
            if (Math.max(size.x, size.y, size.z) > LampMost) {
                return;
            }
            const at = room.worldToLocal(box.getCenter(new Vector3()));
            this.lampsWanted.push({ model, at, colour: this.glowColour(m), size: size.length() });
        });
        for (const l of this.lampLights) {
            l.parent?.remove(l);
            l.dispose();
        }
        this.lampLights = [...this.lampsWanted]
            .sort((a, b) => b.size - a.size)
            .slice(0, MaxLamps)
            .map(w => {
                const light = new PointLight(w.colour, LampPower, 0, 2);
                //  a little below the lamp, so it lights the room, not itself
                light.position.set(w.at.x, w.at.y - 0.15, w.at.z);
                room.add(light);
                return light;
            });
    }

    //  The colour |m| glows: its glow picture's lit pixels on average (read
    //  once a picture), else its emissive colour; white if the picture
    //  can't be read (a compressed copy's)
    glowColour(m) {
        if (!m.emissiveMap) {
            return m.emissive.clone();
        }
        //  said beside it in the hub's own copy (cutdown.ts)
        const said = m.userData && m.userData.hubGlow;
        if (Array.isArray(said) && 3 === said.length && said.every(v => v >= 0 && v <= 1)) {
            return new Color(...said);
        }
        this.glowColours ??= new WeakMap();
        let c = this.glowColours.get(m.emissiveMap);
        if (!c) {
            c = new Color(1, 1, 1);
            try {
                const canvas = document.createElement('canvas');
                canvas.width = 32;
                canvas.height = 32;
                const g = canvas.getContext('2d');
                g.drawImage(m.emissiveMap.image, 0, 0, 32, 32);
                const d = g.getImageData(0, 0, 32, 32).data;
                let r = 0;
                let gr = 0;
                let b = 0;
                let n = 0;
                for (let i = 0; i < d.length; i += 4) {
                    if (Math.max(d[i], d[i + 1], d[i + 2]) > 60) {
                        r += d[i];
                        gr += d[i + 1];
                        b += d[i + 2];
                        n++;
                    }
                }
                if (n) {
                    c = new Color(r / n / 255, gr / n / 255, b / n / 255);
                }
            } catch {
                //  white
            }
            this.glowColours.set(m.emissiveMap, c);
        }
        return c;
    }

    //  Someone: their picture on a glowing post, their name above, as a
    //  group standing at its origin
    personSprite(person) {
        const c = this.colours;
        const mine = person.id === this.map.you();
        const colour = mine ? c.accent : c.fg;
        const group = new Group();
        const post = new Mesh(new CylinderGeometry(0.05, 0.05, 1.15, 8), new MeshBasicMaterial({ color: colour }));
        post.position.y = 0.58;
        group.add(post);
        const url = person.picture && /^\/pictures\/[0-9a-f]{64}$/.test(person.picture.url) ? person.picture.url : null;
        const face = new Sprite(new SpriteMaterial({ map: faceTexture(url, colour), transparent: true }));
        face.scale.set(0.6, 0.6, 1);
        face.position.y = 1.45;
        group.add(face);
        //  which way they face: a small arrow on the floor at their foot,
        //  pointing ahead (a figure faces +z), turned with them
        const ahead = new Mesh(new ConeGeometry(0.1, 0.28, 3), new MeshBasicMaterial({ color: colour }));
        ahead.rotation.x = Math.PI / 2;
        ahead.position.set(0, 0.03, 0.22);
        group.add(ahead);
        const tag = label(person.label, colour, 0.22, 'person');
        tag.name = 'nametag';
        //  one's own name, shown only with all labels on
        tag.userData.mine = mine;
        //  above their head, as tall as they set their look
        const setCm = person.model && Number(person.model.heightCm);
        tag.position.y = setCm >= LookHeights[0] && setCm <= LookHeights[1] ? Math.max(1.95, setCm / 100 + 0.3) : 1.95;
        group.add(tag);
        group.userData = { kind: 'person', id: person.id };
        //  their look, in place of the post, the picture and the arrow; the
        //  name stays
        this.wear(group, person.model, SlotBoxes.person, [post, face, ahead], group.userData);
        return group;
    }

    //  People walking in the place, mobs and things: made or taken away
    //  here; moved each frame (tick)
    syncMovers() {
        const zone = this.map.zone();
        if (!zone || !zone.layout) {
            return;
        }
        this.settleMovers(this.wantedIn(zone), this.movers, this.scene);
        //  and those in the places seen through see-through gates
        for (const p of this.portals) {
            if (p.far && p.far.id !== zone.id) {
                this.settleMovers(this.wantedIn(p.far), p.movers, p.scene);
            }
        }
    }

    //  Who and what is in |zone|, each with how to make it
    wantedIn(zone) {
        const c = this.colours;
        const state = this.map.state();
        const want = new Map();
        state.presence.forEach(p => {
            if ('world' !== p.source || p.place !== zone.id || !p.at) {
                return;
            }
            const person = state.entities.get(p.person);
            if (!person) {
                return;
            }
            const mine = p.person === this.map.you();
            //  first person: oneself isn't drawn
            if (mine && this.firstPerson) {
                return;
            }
            want.set(p.person, {
                item: p,
                key: JSON.stringify(['person', person.label, person.picture && person.picture.url, lookUrl(person.model), person.model && person.model.heightCm, person.model && person.model.options, mine]),
                make: () => this.personSprite(person),
            });
        });
        for (const o of this.map.mobsAt(zone.id)) {
            if (!o.at) {
                continue;
            }
            want.set(o.id, {
                item: o,
                key: JSON.stringify(['mob', o.title, lookUrl(o.model), o.model && o.model.heightCm, o.note || '']),
                make: () => {
                    const group = new Group();
                    const cube = new Mesh(new BoxGeometry(0.6, 0.6, 0.6), this.stuff({ color: c.warn }));
                    cube.position.y = 0.3;
                    group.add(cube);
                    //  one not run here (decision 9): said so, and still
                    const tag = label(o.title + (o.note ? ' (' + ('waiting' === o.runs ? 'waiting' : 'static') + ')' : ''), o.note ? c.dim : c.fg, 0.24);
                    tag.position.y = 0.95;
                    group.add(tag);
                    group.userData = { kind: 'object', id: o.id, tag };
                    this.wear(group, o.model, SlotBoxes.mob, [cube], group.userData, !!o.note);
                    return group;
                },
            });
        }
        //  things builders made (building.ts): a simple shape for each kind,
        //  until looks come (build_building.md step 6), with its title
        state.entities.forEach(t => {
            if ('built' !== t.type || t.zone !== zone.id) {
                return;
            }
            want.set(t.id, {
                item: t,
                key: JSON.stringify(['built', t.kind, t.title, !!t.draft, !!(t.rough && this.build.on), t.size, t.front, t.tilt, t.openings, this.build.on ? [t.seats, t.holds] : 0, t.colour, t.play, t.tool, 'debug' === this.detail ? [t.since, t.heldBy] : 0, t.model && t.model.url, t.shape, t.wakes, t.game, t.globe ? [t.globe, 'low' === this.detail || 'debug' === this.detail, t.orbits ? t.orbits.at : 0, (t.play && t.play.heights) || t.heights || 'true', t.satellites || 0, t.epic ? t.epic.at : 0] : 0]),
                make: () => {
                    const group = new Group();
                    //  its colour, as play changed it (10d)
                    const tint = (t.play && t.play.colour) || t.colour || c.line;
                    //  lit (10e): glowing in its colour; a light lit unless put out
                    const lit = t.play && 'boolean' === typeof t.play.glow ? t.play.glow : 'light' === t.kind;
                    const glows = lit && 'light' !== t.kind;
                    //  in a draft (step 3b): see-through, as it isn't real yet
                    const stuff = this.stuff(t.draft ? { color: tint, transparent: true, opacity: 0.45 } : { color: tint, ...(glows ? { emissive: tint, emissiveIntensity: 0.8 } : {}) });
                    const parts = [];
                    //  a partition (a wall within the place): its pieces at their
                    //  own size, whole but for its doorways and windows, along
                    //  its right (-x here)
                    const partition = 'partition' === t.kind;
                    if (t.globe) {
                        //  a globe (H50): drawn below, in place of a shape or look
                    } else if (partition) {
                        const own = t.size || this.kindSize('partition');
                        for (const p of piecesOf({ size: own, openings: t.openings })) {
                            const piece = new Mesh(new BoxGeometry(p.to - p.from, p.high - p.low, own.z), stuff);
                            piece.position.set(-(p.from + p.to) / 2, (p.low + p.high) / 2, 0);
                            parts.push(piece);
                        }
                    } else if ('seat' === t.kind) {
                        const seat = new Mesh(new BoxGeometry(0.5, 0.45, 0.5), stuff);
                        seat.position.y = 0.225;
                        //  its back away from where it faces: a figure's front is
                        //  +z here (face() turns it), so its back is at -z
                        const back = new Mesh(new BoxGeometry(0.5, 0.5, 0.08), stuff);
                        back.position.set(0, 0.7, -0.21);
                        parts.push(seat, back);
                    } else if ('sign' === t.kind) {
                        const panel = new Mesh(new BoxGeometry(0.8, 0.5, 0.04), stuff);
                        panel.position.set(0, 0, 0.02);
                        parts.push(panel);
                    } else if ('tool' === t.kind) {
                        //  a tool (10d): a body and a barrel, pointing ahead
                        const body = new Mesh(new BoxGeometry(0.12, 0.14, 0.22), stuff);
                        body.position.set(0, 0.07, -0.09);
                        const barrel = new Mesh(new CylinderGeometry(0.03, 0.04, 0.2, 10), this.stuff({ color: 'paint' === t.tool ? c.warn : 'grab' === t.tool ? c.build : c.dim }));
                        barrel.rotation.x = Math.PI / 2;
                        barrel.position.set(0, 0.1, 0.1);
                        parts.push(body, barrel);
                    } else if ('light' === t.kind) {
                        const post = new Mesh(new CylinderGeometry(0.03, 0.05, 1.4, 10), stuff);
                        post.position.y = 0.7;
                        const bulb = new Mesh(new SphereGeometry(0.12, 14, 10), new MeshBasicMaterial({ color: lit ? c.warn : c.dim }));
                        bulb.position.y = 1.45;
                        parts.push(post, bulb);
                    } else if (t.shape && 'cone' !== t.shape) {
                        //  a built-in shape (looks step c), at the kind's box,
                        //  fitted to its own size below
                        const d0 = this.kindSize(t.kind);
                        const geo =
                            'ball' === t.shape
                                ? new SphereGeometry(0.5, 20, 14)
                                : 'box' === t.shape
                                  ? new BoxGeometry(1, 1, 1)
                                  : 'rod' === t.shape
                                    ? new CylinderGeometry(0.5, 0.5, 1, 16).rotateZ(Math.PI / 2)
                                    : 'dart' === t.shape
                                      ? new ConeGeometry(0.5, 1, 3).rotateX(Math.PI / 2)
                                      : new CylinderGeometry(0.5, 0.5, 1, 20);
                        const solid = new Mesh(geo, stuff);
                        solid.scale.set(d0.x, d0.y, d0.z);
                        solid.position.y = d0.y / 2;
                        parts.push(solid);
                    } else {
                        const block = new Mesh(new CylinderGeometry(0.05, 0.3, 0.8, 12), stuff);
                        block.position.y = 0.4;
                        parts.push(block);
                    }
                    //  its facts and lean (5b): the shape fitted to its size box,
                    //  turned to its look's front, the lot leaning about its foot
                    const def = this.kindSize(t.kind);
                    //  as big as play made it (10d)
                    const grown = (t.play && t.play.scale) || 1;
                    const own = t.size || def;
                    const box = { x: own.x * grown, y: own.y * grown, z: own.z * grown };
                    const lean = new Group();
                    lean.userData.lean = true;
                    if (t.tilt) {
                        lean.rotation.x = rad(t.tilt.forward);
                        lean.rotation.z = rad(t.tilt.side);
                    }
                    //  the look turned to its front, then fitted to the box in the
                    //  thing's own frame (its turned footprint measured)
                    const turn = rad(t.front || 0);
                    const cw = Math.abs(Math.cos(turn));
                    const sw = Math.abs(Math.sin(turn));
                    const fit = new Group();
                    if (!partition) {
                        fit.scale.set(box.x / (cw * def.x + sw * def.z), box.y / def.y, box.z / (sw * def.x + cw * def.z));
                    }
                    const body = new Group();
                    body.rotation.y = -turn;
                    for (const p of parts) {
                        body.add(p);
                    }
                    fit.add(body);
                    lean.add(fit);
                    group.add(lean);
                    //  its own look or the hub's for its kind (build_looks_content.md
                    //  decision 3, §8), in place of the shape: kept in its
                    //  proportions, as big as fits its own size box (turned to its
                    //  front, leaning), not stretched to it as the shapes are
                    const worn = new Group();
                    worn.rotation.y = -turn;
                    lean.add(worn);
                    if (t.globe) {
                        //  a globe (H50): as wide as its size box's least side,
                        //  in its middle, turned as the Earth is now
                        //  its satellites' heights as switched in play, else as set
                        const raised = 'raised' === ((t.play && t.play.heights) || t.heights);
                        const globe = new Globe(t.globe, Math.min(box.x, box.y, box.z), this.detail, t.orbits ? t.orbits.at : null, raised, Array.isArray(t.satellites) ? t.satellites : null, t.epic ? t.epic.at : null);
                        globe.group.position.y = box.y / 2;
                        globe.group.userData = { kind: 'built', id: t.id };
                        group.add(globe.group);
                        this.globes.add(globe);
                    } else if (partition) {
                        //  drawn as its pieces, not worn
                        parts.forEach(p => (p.userData = { kind: 'built', id: t.id }));
                    } else {
                        this.wear(worn, t.model, [cw * box.x + sw * box.z, box.y, sw * box.x + cw * box.z], parts, { kind: 'built', id: t.id, ...(t.wakes ? { wakes: t.wakes } : {}) });
                    }
                    //  a game it holds (H49): the set on its top
                    if (t.game) {
                        this.chessOnThing(lean, t, box);
                    }
                    //  where one sits and holds it, in build mode: dragged
                    //  (their right is -x here)
                    if (this.build.on) {
                        const big = this.map.coarse ? 1.5 : 1;
                        (t.seats || []).forEach((a, index) => {
                            const mark = new Mesh(new BoxGeometry(0.3 * big, 0.05, 0.3 * big), onTop(c.build, 0.85));
                            mark.position.set(-a.at.x, a.at.y, a.at.z);
                            mark.rotation.y = -rad(a.facing || 0);
                            mark.userData = { kind: 'anchor', which: 'seats', index, id: t.id };
                            lean.add(mark);
                        });
                        (t.holds || []).forEach((a, index) => {
                            const mark = new Mesh(new SphereGeometry(0.07 * big, 12, 8), onTop(c.warn));
                            mark.position.set(-a.at.x, a.at.y, a.at.z);
                            mark.userData = { kind: 'anchor', which: 'holds', index, id: t.id };
                            lean.add(mark);
                        });
                    }
                    //  placed by rule (decision 12e): marked in build mode until
                    //  someone places it by hand
                    const rough = !!(t.rough && this.build.on);
                    if (rough) {
                        const mark = new Mesh(new RingGeometry(0.5, 0.56, 24, 1), new MeshBasicMaterial({ color: c.warn, transparent: true, opacity: 0.8, side: DoubleSide, depthWrite: false }));
                        mark.rotation.x = -Math.PI / 2;
                        mark.position.y = 0.03;
                        group.add(mark);
                    }
                    //  debug: its size box as a wire frame, its id and kind, its path
                    if ('debug' === this.detail) {
                        const wire = new LineSegments(new EdgesGeometry(new BoxGeometry(box.x, box.y, box.z)), new LineBasicMaterial({ color: c.build }));
                        wire.position.y = box.y / 2;
                        lean.add(wire);
                        if (t.flight && t.flight.length) {
                            this.flightPath(t, group);
                        }
                    }
                    const tag = label(('debug' === this.detail ? `${t.id.replace(/^built:/, '')} ${t.kind}${t.tool ? ':' + t.tool : ''} · ` : '') + t.title + (t.draft ? ' (draft)' : '') + (rough ? ' (placed roughly)' : ''), rough ? c.warn : c.dim, 0.22);
                    tag.position.y = 'sign' === t.kind ? box.y / 2 + 0.2 : box.y + 0.3;
                    //  shown only when it's wanted (thingTags): hovered, in
                    //  build mode, or near one at Debug
                    tag.userData.own = false;
                    tag.visible = false;
                    this.thingTags.set(t.id, tag);
                    group.add(tag);
                    group.userData = { kind: 'built', id: t.id };
                    return group;
                },
            });
        });
        state.entities.forEach(t => {
            if ('thing' !== t.type || t.zone !== zone.id) {
                return;
            }
            want.set(t.id, {
                item: t,
                key: 'thing',
                make: () => {
                    const group = new Group();
                    const ball = new Mesh(new SphereGeometry(0.15, 16, 12), this.stuff({ color: c.warn }));
                    ball.position.y = 0.15;
                    group.add(ball);
                    return group;
                },
            });
        });
        return want;
    }

    //  |movers| (a scene's people and things, by id) made to be |want|,
    //  each made, changed or let go, in |into|
    settleMovers(want, movers, into) {
        //  every shadow is the same disc
        const disc = (this.shadowDisc ||= {
            shape: new CircleGeometry(0.3, 20),
            look: new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }),
        });
        for (const [id, m] of movers) {
            const w = want.get(id);
            if (!w || w.key !== m.key) {
                this.dropMover(id, movers, into);
            }
        }
        for (const [id, w] of want) {
            const had = movers.get(id);
            if (had) {
                had.item = w.item;
                continue;
            }
            const group = w.make();
            //  casting the sun's shadows, at Standard and Full
            if (this.shadows()) {
                group.traverse(o => {
                    if (o.isMesh && o.material && false !== o.material.depthTest && !o.material.transparent) {
                        o.castShadow = true;
                    }
                });
            }
            //  a shadow, for things off the floor
            const shadow = new Mesh(disc.shape, disc.look);
            shadow.rotation.x = -Math.PI / 2;
            shadow.position.y = 0.02;
            into.add(shadow);
            into.add(group);
            movers.set(id, { key: w.key, item: w.item, group, shadow });
        }
    }

    //  One of |movers| let go of, with its shadow, out of |from|. One that
    //  can't be cleared away doesn't keep the rest from changing
    dropMover(id, movers, from) {
        const m = movers.get(id);
        movers.delete(id);
        from.remove(m.group, m.shadow);
        try {
            this.dispose(m.group);
        } catch (e) {
            console.warn(`3D view: ${id} wasn't all cleared away: ${e.message}`);
        }
    }

    dropMovers(movers, from) {
        for (const id of [...movers.keys()]) {
            this.dropMover(id, movers, from);
        }
    }

    //  ── Choosing by Detail (build_asset_levels.md step 5) ─────────────

    //  The version of |look| to end with: its low one at Low, or where the
    //  room is more than this Detail draws and it was lowered; the hub's
    //  compressed copy at Medium; the model as made at High
    version(look) {
        if (!isLook(look)) {
            return look;
        }
        if ('low' === this.detail || this.lowered.has(look.sha256)) {
            return look.low || look.mid || look;
        }
        return ('medium' === this.detail && look.mid) || look;
    }

    //  Say |text| over the view for a while
    say(text) {
        clearTimeout(this.toldTimer);
        this.told.textContent = text;
        this.told.hidden = false;
        this.toldTimer = setTimeout(() => {
            this.told.hidden = true;
        }, 8000);
    }

    //  Each frame's gap, for stepping down when frames slow: where the
    //  person hasn't chosen a Detail, every three seconds, once settled
    //  after a redraw; and every two, the room's total against its
    //  Detail's (RoomLimits)
    adapt(now, gap) {
        if (this.bench || 'debug' === this.detail || now < this.settleUntil) {
            this.gaps.length = 0;
            this.adaptAt = now;
            return;
        }
        this.gaps.push(gap);
        this.cameNow ||= this.firsts > 0 || this.bettering > 0 || now < this.cameAt + 1500;
        if (now - this.adaptAt < 3000) {
            return;
        }
        this.adaptAt = now;
        const gaps = this.gaps.sort((a, b) => a - b);
        this.gaps = [];
        if (gaps.length < 20) {
            return;
        }
        //  the screen's own pace, as the quick frames show it (a phone
        //  saving power may hold every page to 30)
        const quick = gaps[Math.floor(gaps.length * 0.1)];
        this.pace = Math.min(this.pace || Infinity, quick);
        const slow = gaps.slice(Math.floor(gaps.length * 0.95));
        const slowest = slow.reduce((s, g) => s + g, 0) / slow.length;
        //  while models come, reading each and putting it on holds up a few
        //  frames on any device: judged by the middling frame then, as one
        //  that can't keep up is slow in all of them
        const middling = gaps[Math.floor(gaps.length / 2)];
        const isSlow = this.cameNow ? middling > Math.max(30, this.pace * 1.25) : slowest > Math.max(20, this.pace * 1.25);
        this.cameNow = false;
        this.slowWindows = isSlow ? this.slowWindows + 1 : 0;
        if (this.slowWindows >= 2 && !this.detailChosen && 'low' !== this.detail) {
            this.slowWindows = 0;
            if ('medium' === this.detail && this.map.foundSlow) {
                this.map.foundSlow();
            }
            this.detail = 'high' === this.detail ? 'medium' : 'low';
            this.detailButton.textContent = 'Detail: ' + DetailNames[this.detail];
            this.say(`Frames were slow here, so the view now draws less (Detail: ${DetailNames[this.detail]}). Detail changes it.`);
            this.applyDetail();
            return;
        }
        this.roomCheck();
    }

    //  The room against its Detail's total: over it, the heaviest look
    //  with a hand-made low version is drawn as that instead, one at a
    //  time, until the room is within it or none is left (the room as a
    //  whole, build_asset_levels.md §7). Kept until the room changes
    roomCheck() {
        const limit = RoomLimits[this.detail];
        const drawn = this.roomDrawn;
        if (!limit || !drawn || (drawn.calls <= limit.calls && drawn.triangles <= limit.triangles)) {
            return;
        }
        const worn = new Map();
        this.scene.traverse(o => {
            const look = o.userData.wornLook;
            if (look && look.low && !this.lowered.has(look.sha256)) {
                const had = worn.get(look.sha256) || { look, weight: 0 };
                had.weight += o.userData.wornTriangles || 0;
                worn.set(look.sha256, had);
            }
        });
        const heaviest = [...worn.values()].sort((a, b) => b.weight - a.weight)[0];
        if (heaviest) {
            this.lowered.add(heaviest.look.sha256);
            this.applyDetail();
        }
    }

    //  ── The bench (build_asset_levels.md §7) ──────────────────────────

    //  How this device draws this room at each Detail, as the room is and
    //  with a crowd of a dozen figures (copies of someone drawn here):
    //  frame rate, the slowest frames, each frame's own work, draw calls,
    //  triangles, textures; then, as a screen's refresh caps the frame
    //  rate, the largest crowd each Detail holds, to show the headroom.
    //  |long|: instead, High with the crowd for three minutes, for a device
    //  slowing as it warms. Shown here to copy; nothing is sent anywhere
    async runBench(long = false) {
        //  the long run's button stops it, at the end of the half minute
        if (this.bench) {
            this.benchStop = true;
            return;
        }
        const was = this.detail;
        this.benchStop = false;
        for (const b of [this.benchButton, this.longBenchButton, this.detailButton]) {
            b.disabled = true;
        }
        if (long) {
            this.longBenchButton.disabled = false;
            this.longBenchButton.textContent = 'Stop';
        }
        this.bench = { sampling: false };
        const rows = [];
        const limits = [];
        const windows = [];
        try {
            if (long) {
                await this.benchDetail('high');
                const extra = this.benchCrowd(12);
                for (let i = 0; i < 6 && !this.benchStop; i++) {
                    this.fps.textContent = `bench: High, crowded, ${i * 30} of 180 seconds…`;
                    windows.push({ from: i * 30, ...(await this.benchMeasure(30_000)) });
                }
                if (extra) {
                    this.scene.remove(extra);
                }
            } else {
                for (const crowd of [false, true]) {
                    for (const detail of ['low', 'medium', 'high']) {
                        await this.benchDetail(detail, crowd ? 'crowded' : '');
                        const extra = crowd ? this.benchCrowd(12) : null;
                        if (crowd && !extra) {
                            rows.push({ detail, crowd, none: true });
                            continue;
                        }
                        await this.benchWait(500);
                        rows.push({ detail, crowd, ...(await this.benchMeasure(5000)), ...this.textureFigures() });
                        if (extra) {
                            this.scene.remove(extra);
                        }
                    }
                }
                //  the headroom: the crowd doubled until the slowest frames
                //  pass 20 ms (about 50 fps)
                for (const detail of ['low', 'medium', 'high']) {
                    await this.benchDetail(detail, 'finding the limit');
                    let held = null;
                    let slipped = null;
                    for (const n of [12, 24, 48, 96, 192]) {
                        const extra = this.benchCrowd(n);
                        if (!extra) {
                            break;
                        }
                        this.fps.textContent = `bench: ${DetailNames[detail]}, a crowd of ${n}…`;
                        await this.benchWait(1000);
                        const m = await this.benchMeasure(3000);
                        this.scene.remove(extra);
                        if (m.slowest > 20) {
                            slipped = { n, ...m };
                            break;
                        }
                        held = { n, ...m };
                    }
                    limits.push({ detail, held, slipped });
                }
            }
        } finally {
            this.bench = null;
            this.detail = was;
            this.applyDetail();
            for (const b of [this.benchButton, this.longBenchButton, this.detailButton]) {
                b.disabled = false;
            }
            this.longBenchButton.textContent = 'Long bench';
        }
        this.showBench(long ? { windows } : { rows, limits });
    }

    benchWait(ms) {
        return new Promise(done => setTimeout(done, ms));
    }

    //  The view at |detail|, everything drawn again and its looks read
    async benchDetail(detail, how = '') {
        this.detail = detail;
        this.applyDetail();
        this.fps.textContent = `bench: ${DetailNames[detail]}${how ? ', ' + how : ''}…`;
        await this.benchWait(1500);
    }

    //  The frames over |ms|: their rate, the mean of the slowest 5%, each
    //  frame's own work (the scene moved and drawn, on the processor; the
    //  graphics chip's time isn't seen), its draw calls and triangles
    async benchMeasure(ms) {
        this.bench = { sampling: true, gaps: [], work: 0, calls: 0, triangles: 0, n: 0 };
        await this.benchWait(ms);
        const b = this.bench;
        this.bench = { sampling: false };
        const gaps = b.gaps.slice(1).sort((x, y) => x - y);
        const mean = gaps.reduce((s, g) => s + g, 0) / (gaps.length || 1);
        const slow = gaps.slice(Math.floor(gaps.length * 0.95));
        const n = b.n || 1;
        return {
            fps: Math.round(1000 / mean),
            slowest: Math.round(slow.reduce((s, g) => s + g, 0) / (slow.length || 1)),
            work: Math.round((b.work / n) * 10) / 10,
            calls: Math.round(b.calls / n),
            triangles: Math.round(b.triangles / n),
        };
    }

    //  |n| copies of those drawn here, on a grid round the room's middle,
    //  unanimated; null if nobody is drawn (in first person, oneself isn't)
    benchCrowd(n) {
        const people = [...this.movers.values()].filter(m => m.key.startsWith('["person"'));
        if (!people.length) {
            return null;
        }
        const crowd = new Group();
        const across = Math.ceil(Math.sqrt(n));
        for (let i = 0; i < n; i++) {
            const from = people[i % people.length].group;
            //  copied without what the view keeps on each part (a mixer,
            //  a path), which three.js would copy as JSON and can't
            const kept = [];
            from.traverse(o => {
                kept.push([o, o.userData]);
                o.userData = {};
            });
            let copy;
            try {
                copy = cloneModel(from);
            } finally {
                for (const [o, data] of kept) {
                    o.userData = data;
                }
            }
            const gap = across > 6 ? 0.7 : 1.2;
            copy.position.set(((i % across) - (across - 1) / 2) * gap, from.position.y, (Math.floor(i / across) - (across - 1) / 2) * gap);
            crowd.add(copy);
        }
        this.scene.add(crowd);
        return crowd;
    }

    //  The textures drawn now: how many, and their memory on the card,
    //  uncompressed (four bytes a pixel, a third more for mipmaps), with
    //  the sun's shadow map
    textureFigures() {
        const seen = new Map();
        const add = t => {
            if (!t || !t.isTexture || seen.has(t.uuid)) {
                return;
            }
            const img = t.image || {};
            const w = img.width || img.videoWidth || 0;
            const h = img.height || img.videoHeight || 0;
            seen.set(t.uuid, w * h * 4 * (t.generateMipmaps ? 4 / 3 : 1));
        };
        this.scene.traverseVisible(o => {
            for (const m of [].concat(o.material || [])) {
                for (const v of Object.values(m)) {
                    add(v);
                }
            }
        });
        let bytes = [...seen.values()].reduce((s, b) => s + b, 0);
        if (this.sun && this.sun.visible && this.renderer.shadowMap.enabled) {
            bytes += this.sun.shadow.mapSize.x * this.sun.shadow.mapSize.y * 4;
        }
        return { textures: seen.size, textureMB: Math.round(bytes / 1024 / 104.8576) / 10 };
    }

    //  What this device says of itself, for reading the figures: none of it
    //  leaves this page
    deviceFacts() {
        const gl = this.renderer.getContext();
        const info = gl.getExtension('WEBGL_debug_renderer_info');
        const nav = navigator;
        return [
            `graphics: ${(info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || 'not said'}`,
            `largest texture: ${gl.getParameter(gl.MAX_TEXTURE_SIZE)}; WebGL ${this.renderer.capabilities.isWebGL2 ? 2 : 1}`,
            `view: ${this.canvas.width} by ${this.canvas.height} pixels (pixel ratio ${Math.round((window.devicePixelRatio || 1) * 100) / 100})`,
            `touch screen: ${window.matchMedia?.('(pointer: coarse)').matches ? 'yes' : 'no'}; cores: ${nav.hardwareConcurrency || '?'}${nav.deviceMemory ? `; memory: about ${nav.deviceMemory} GB` : ''}`,
        ];
    }

    //  The figures, over the view, with a button to copy them
    showBench({ rows, limits, windows }) {
        const pad = (s, n) => String(s).padStart(n);
        const lines = [
            `Bench, ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC, in ${String((this.map.zone() || {}).id || 'this room').replace(/^zone:/, '')}`,
            ...this.deviceFacts(),
            '',
        ];
        if (windows) {
            lines.push('High, a crowd of 12, three minutes', 'From (s)   fps  slowest 5% (ms)  work (ms)');
            for (const w of windows) {
                lines.push(`${pad(w.from, 8)} ${pad(w.fps, 5)}  ${pad(w.slowest, 15)}  ${pad(w.work, 9)}`);
            }
            if (windows.length < 6) {
                lines.push('(stopped early)');
            }
        } else {
            lines.push('Detail  crowd   fps  slowest 5% (ms)  work (ms)  draw calls  triangles  textures  texture MB');
            for (const r of rows) {
                lines.push(
                    r.none
                        ? `${DetailNames[r.detail].padEnd(7)} yes     nobody drawn here to copy (leave first person)`
                        : `${DetailNames[r.detail].padEnd(7)} ${(r.crowd ? 'yes' : 'no').padEnd(5)} ${pad(r.fps, 5)}  ${pad(r.slowest, 15)}  ${pad(r.work, 9)}  ${pad(r.calls, 10)}  ${pad(r.triangles, 9)}  ${pad(r.textures, 8)}  ${pad(r.textureMB, 10)}`
                );
            }
            lines.push('', 'The largest crowd held (slowest frames 20 ms or less), doubling from 12 to 192');
            lines.push('Detail  held   draw calls  triangles  slipped at');
            for (const l of limits) {
                const h = l.held;
                lines.push(
                    `${DetailNames[l.detail].padEnd(7)} ${pad(h ? (l.slipped ? h.n : h.n + '+') : 'none', 5)}  ${pad(h ? h.calls : '-', 10)}  ${pad(h ? h.triangles : '-', 9)}  ${l.slipped ? `${l.slipped.n} (${l.slipped.slowest} ms)` : '-'}`
                );
            }
        }
        lines.push(
            '',
            "The frame rate stops at the screen's own (often 60), so the slowest frames say more: under 17 ms holds 60 fps, under 33 ms 30. Work is each frame's own on the processor, apart from waiting for the screen."
        );
        const text = lines.join('\n');
        if (!this.benchPanel) {
            this.benchPanel = document.createElement('div');
            this.benchPanel.className = 'bench';
            this.view.append(this.benchPanel);
        }
        const panel = this.benchPanel;
        panel.textContent = '';
        const pre = document.createElement('pre');
        pre.textContent = text;
        const copy = document.createElement('button');
        copy.type = 'button';
        copy.textContent = 'Copy';
        copy.addEventListener('click', () => {
            navigator.clipboard?.writeText(text).then(
                () => (copy.textContent = 'Copied'),
                () => (copy.textContent = 'Select the text to copy it')
            );
        });
        const close = document.createElement('button');
        close.type = 'button';
        close.textContent = 'Close';
        close.addEventListener('click', () => {
            panel.hidden = true;
            this.canvas.focus();
        });
        panel.append(pre, copy, close);
        panel.hidden = false;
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
        this.shapeButton.parentNode.insertBefore(this.backButton, this.shapeButton);
        this.showBuild();
    }

    //  In build mode or not, as the hub says (space.building) and one is in
    //  the place shown: the orange border, the builder's camera; |quiet|
    //  from sync, which draws the rest itself
    showBuild(quiet = false) {
        if (this.stopped) {
            return;
        }
        const b = this.map.building ? this.map.building() : null;
        const zone = this.map.zone();
        const on = !!(b && b.on && zone && zone.layout && this.map.here());
        if (on !== this.build.on) {
            this.build.on = on;
            this.press = null;
            this.drag = null;
            this.pinch = null;
            if (on) {
                //  from where one was looking, the whole room in sight
                const size = Math.max(zone.layout.size.x, zone.layout.size.z);
                this.build.dist = Math.min(80, Math.max(5, size * 0.7 + 2));
                this.build.pitch = BuildPitch;
                this.build.pan.set(0, 0, 0);
                this.build.focus = 'room';
            } else {
                //  one faces where one looks again
                this.setYaw(this.yaw);
            }
            //  the buttons that do nothing here (first person: the camera
            //  goes round the room) or that fingers do (nearer and farther)
            //  put away, so a phone's row of them fits
            this.backButton.hidden = !on;
            this.fpButton.hidden = on;
            for (const b of this.zoomButtons) {
                b.hidden = on && !!this.map.coarse;
            }
            this.stage.classList.toggle('building', on);
            this.help.textContent = on ? (this.map.coarse ? BuildHelpTouch : BuildHelp) : WalkHelp;
            this.showFocus();
            if (!quiet) {
                this.syncMovers();
                const z = this.map.zone();
                if (z && z.layout) {
                    this.syncBuild(z);
                }
            }
        }
        this.canvas.style.cursor = on && this.map.armed() ? 'crosshair' : '';
    }

    toggleFocus() {
        this.build.focus = 'room' === this.build.focus ? 'me' : 'room';
        this.build.pan.set(0, 0, 0);
        this.showFocus();
    }

    showFocus() {
        const me = 'me' === this.build.focus;
        this.backButton.textContent = me ? 'Room’s middle' : 'Back to me';
        this.backButton.title = me ? 'Circle round the middle of the room (C)' : 'Circle round yourself (C)';
        this.backButton.setAttribute('aria-label', this.backButton.title);
    }

    //  The room's parts for building (its named spots, the corner that
    //  sizes it) and the handles on the thing selected: made again when
    //  what they show changes
    syncBuild(zone) {
        const c = this.colours;
        const big = this.map.coarse ? 1.5 : 1;
        const layerKey = this.build.on ? JSON.stringify([zone.id, zone.layout.size, zone.features || {}, big]) : '';
        if (layerKey !== this.buildLayerKey) {
            this.buildLayerKey = layerKey;
            if (this.buildLayer) {
                this.scene.remove(this.buildLayer);
                this.dispose(this.buildLayer);
                this.buildLayer = null;
                this.sizeOutline = null;
            }
            if (layerKey) {
                const layer = new Group();
                const features = zone.features || {};
                for (const name of Object.keys(features)) {
                    const f = features[name];
                    const spot = new Group();
                    spot.position.set(f.x, 0, f.z);
                    const gem = new Mesh(new OctahedronGeometry(0.32 * big), new MeshBasicMaterial({ color: c.build, transparent: true, opacity: 0.85 }));
                    gem.position.y = 0.5;
                    spot.add(gem);
                    spot.add(lines([0, 0.02, 0, 0, 0.3, 0], c.build, 0.8));
                    const tag = label(name, c.build, 0.24, 'build');
                    tag.position.y = 0.95;
                    spot.add(tag);
                    spot.userData = { kind: 'feature', name };
                    layer.add(spot);
                }
                //  the corner: dragged out or in, about the middle
                const hx = zone.layout.size.x / 2;
                const hz = zone.layout.size.z / 2;
                const corner = new Group();
                corner.position.set(hx, 0, hz);
                const post = new Mesh(new CylinderGeometry(0.08 * big, 0.08 * big, 1.2, 10), new MeshBasicMaterial({ color: c.build }));
                post.position.y = 0.6;
                const knob = new Mesh(new SphereGeometry(0.3 * big, 14, 10), new MeshBasicMaterial({ color: c.build }));
                knob.position.y = 1.25;
                corner.add(post, knob);
                corner.userData = { kind: 'corner' };
                layer.add(corner);
                //  the room's new outline while the corner is dragged
                const outline = lines([-1, 0.05, -1, 1, 0.05, -1, 1, 0.05, -1, 1, 0.05, 1, 1, 0.05, 1, -1, 0.05, 1, -1, 0.05, 1, -1, 0.05, -1], c.build, 1);
                outline.visible = false;
                layer.add(outline);
                this.sizeOutline = outline;
                this.buildLayer = layer;
                this.scene.add(layer);
            }
        }
        //  the handles: a ring round the thing's foot to turn it (not a
        //  light), an arrow beside it to raise it, a mark that it's chosen
        const sel = this.build.on ? this.map.selected() : null;
        const t = sel && this.map.state().entities.get(sel);
        this.shapeButton.hidden = !(t && 'built' === t.type);
        const handlesKey = t && 'built' === t.type ? JSON.stringify([t.id, t.kind, big, this.shape, this.shape ? [t.size, t.front, t.tilt] : 0]) : '';
        if (handlesKey !== this.handlesKey) {
            this.handlesKey = handlesKey;
            if (this.handles) {
                this.scene.remove(this.handles);
                this.dispose(this.handles);
                this.handles = null;
                this.turner = null;
                this.shapeParts = null;
            }
            if (handlesKey) {
                const h = new Group();
                h.userData = { id: t.id };
                const chosen = new Mesh(new RingGeometry(0.6, 0.66, 32, 1), new MeshBasicMaterial({ color: c.build, side: DoubleSide, transparent: true, opacity: 0.9, depthWrite: false }));
                chosen.rotation.x = -Math.PI / 2;
                chosen.position.y = 0.025;
                h.add(chosen);
                if (this.shape) {
                    this.makeShape(t, h, big);
                } else if ('light' !== t.kind) {
                    const turner = new Group();
                    const ring = new Mesh(new RingGeometry(0.75, 0.75 + 0.35 * big, 40, 1), new MeshBasicMaterial({ color: c.build, side: DoubleSide, transparent: true, opacity: 0.45, depthWrite: false }));
                    ring.rotation.x = -Math.PI / 2;
                    ring.position.y = 0.03;
                    ring.userData = { kind: 'turn' };
                    turner.add(ring);
                    //  its knob, the way it faces
                    const knob = new Mesh(new SphereGeometry(0.17 * big, 14, 10), new MeshBasicMaterial({ color: c.build }));
                    knob.position.set(0, 0.06, 0.75 + 0.18 * big);
                    knob.userData = { kind: 'turn' };
                    turner.add(knob);
                    h.add(turner);
                    this.turner = turner;
                }
                const lift = new Group();
                lift.visible = !this.shape;
                lift.position.set(1.3 + 0.35 * big, 0, 0);
                const shaft = new Mesh(new CylinderGeometry(0.07 * big, 0.07 * big, 1, 8), new MeshBasicMaterial({ color: c.build }));
                shaft.position.y = 0.5;
                const head = new Mesh(new ConeGeometry(0.2 * big, 0.35, 14), new MeshBasicMaterial({ color: c.build }));
                head.position.y = 1.15;
                lift.add(shaft, head);
                lift.userData = { kind: 'lift' };
                const liftTag = label('height', c.build, 0.18, 'build');
                liftTag.position.y = 1.5;
                lift.add(liftTag);
                h.add(lift);
                this.handles = h;
                this.scene.add(h);
            }
        }
    }

    //  The handles kept with their thing (as it moves, or is dragged)
    placeHandles() {
        const h = this.handles;
        if (!h) {
            return;
        }
        const m = this.movers.get(h.userData.id);
        if (!m) {
            h.visible = false;
            return;
        }
        h.visible = true;
        h.position.copy(m.group.position);
        if (this.turner) {
            this.turner.rotation.y = m.group.rotation.y;
        }
        //  shape mode's frame turns with the thing, and leans with it but
        //  while its lean is being dragged
        const s = this.shapeParts;
        if (s) {
            s.frame.rotation.y = m.group.rotation.y;
            const d = this.drag;
            if (!(d && ('leanF' === d.kind || 'leanS' === d.kind) && d.moved)) {
                const t = this.map.state().entities.get(h.userData.id);
                s.lean.rotation.x = rad((t && t.tilt && t.tilt.forward) || 0);
                s.lean.rotation.z = rad((t && t.tilt && t.tilt.side) || 0);
            }
        }
    }

    //  Where a thing being dragged (or just let go, until the hub's answer
    //  comes) is drawn, in place of where the hub has it
    heldAt(id, p) {
        const d = this.drag;
        if (d && d.id === id && d.moved && d.preview) {
            return d.preview;
        }
        const s = this.settle;
        if (s && s.id === id) {
            const q = s.preview;
            const arrived = Math.abs(p.x - q.x) < 0.02 && Math.abs(p.z - q.z) < 0.02 && Math.abs((p.y || 0) - (q.y || 0)) < 0.02;
            const m = this.movers.get(id);
            const turned = undefined === q.facing || (m && 'number' === typeof m.item.facing && Math.abs(m.item.facing - q.facing) < 0.5);
            if ((arrived && turned) || performance.now() > s.until) {
                this.settle = null;
                return null;
            }
            return q;
        }
        return null;
    }

    //  The ray under a pointer
    rayAt(e) {
        const r = this.canvas.getBoundingClientRect();
        const at = new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
        this.raycaster.setFromCamera(at, this.camera);
        return this.raycaster.ray;
    }

    //  Where the pointer meets the level |y| (the floor, or a thing's height)
    onLevel(e, y = 0) {
        const hit = new Vector3();
        return this.rayAt(e).intersectPlane(new Plane(new Vector3(0, 1, 0), -y), hit) ? hit : null;
    }

    //  What a press in build mode is on: a handle, a thing built, a door,
    //  a named spot, the corner, or the floor (with where)
    pick(e) {
        this.rayAt(e);
        const parts = [this.handles, this.buildLayer, ...[...this.movers.values()].map(m => m.group), this.room].filter(Boolean);
        const hits = this.raycaster.intersectObjects(parts, true);
        //  a handle anywhere under the pointer first, even behind its thing
        for (const hit of hits) {
            let o = hit.object;
            while (o && !o.userData.kind) {
                o = o.parent;
            }
            if (o && HandleKinds.test(o.userData.kind)) {
                return { kind: o.userData.kind, o, point: hit.point };
            }
        }
        for (const hit of hits) {
            let o = hit.object;
            while (o && !o.userData.kind) {
                o = o.parent;
            }
            if (!o) {
                continue;
            }
            const k = o.userData.kind;
            if (/^(turn|lift|corner|feature|door|gate|built|anchor|front|leanF|leanS|sizeX|sizeY|sizeZ)$/.test(k)) {
                //  (a part of a door's or gate's look: the whole of it)
                while (('door' === k || 'gate' === k) && o.parent && o.parent.userData.kind === k) {
                    o = o.parent;
                }
                return { kind: k, o, point: hit.point };
            }
            if ('floor' === k) {
                return { kind: 'floor', point: hit.point };
            }
        }
        return { kind: null, point: this.onLevel(e, 0) };
    }

    buildDown(e) {
        //  the first finger of a new touch (or the mouse): any finger still
        //  counted from before was lifted without a word (over a button,
        //  or the browser took it), so it isn't a pinch
        if (e.isPrimary) {
            this.fingers.clear();
            this.pinch = null;
        }
        this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        this.capture(e.pointerId);
        //  a second finger: zoom and slide, whatever the first was doing
        if (this.fingers.size >= 2) {
            this.cancelDrag();
            this.press = null;
            this.pinch = this.span();
            return;
        }
        const mouse = 'mouse' === e.pointerType;
        //  the right or middle button, or Shift: slide the camera (or, a
        //  right-click not moved, walk there as it's let go)
        if (mouse && (2 === e.button || 1 === e.button || e.shiftKey)) {
            e.preventDefault();
            this.press = { x: e.clientX, y: e.clientY, moved: false, at: performance.now(), slide: true, button: e.button, pan: this.build.pan.clone() };
            return;
        }
        if (mouse && 0 !== e.button) {
            return;
        }
        const hit = this.pick(e);
        this.press = { x: e.clientX, y: e.clientY, moved: false, at: performance.now(), hit, yaw: this.yaw, pitch: this.build.pitch };
        const sel = this.map.selected();
        const t = sel && this.map.state().entities.get(sel);
        const mover = t && this.movers.get(t.id);
        //  dragging what's under it
        const shaped = this.shapeDrag(hit, e, t && 'built' === t.type ? t : null);
        if (shaped) {
            this.drag = shaped;
        } else if ('built' === hit.kind) {
            const id = hit.o.userData.id;
            const m = this.movers.get(id);
            const p = m ? m.group.position.clone() : new Vector3();
            const level = this.onLevel(e, p.y);
            this.drag = { kind: 'thing', id, from: p, grab: level ? level.sub(p) : new Vector3(), moved: false };
        } else if ('turn' === hit.kind && mover) {
            this.drag = { kind: 'turn', id: t.id, from: mover.group.position.clone(), facing: t.facing || 0, moved: false };
        } else if ('lift' === hit.kind && mover) {
            this.drag = { kind: 'lift', id: t.id, from: mover.group.position.clone(), y0: e.clientY, moved: false };
        } else if ('door' === hit.kind || 'gate' === hit.kind || 'feature' === hit.kind || 'corner' === hit.kind) {
            //  held where it was taken, at the height it was taken (the
            //  pointer measured there, not on the floor below)
            const level = hit.point ? hit.point.y : 0;
            const taken = this.onLevel(e, level);
            this.drag = {
                kind: 'corner' === hit.kind ? 'size' : hit.kind,
                name: hit.o.userData.name,
                o: hit.o,
                from: hit.o.position.clone(),
                level,
                grab: taken ? taken.sub(hit.o.position).setY(0) : new Vector3(),
                moved: false,
            };
        } else {
            this.drag = null;
        }
    }

    //  Where a dragged part of the room is to go: the pointer, at the
    //  height it was taken, less where on it it was taken
    grabbed(e, d) {
        const at = this.onLevel(e, d.level || 0);
        return at ? at.sub(d.grab).setY(0) : null;
    }

    //  two fingers: how far apart, and their middle
    span() {
        const [a, b] = [...this.fingers.values()];
        return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, dist: this.build.dist, pan: this.build.pan.clone() };
    }

    //  slid by a pointer's move of |dx|, |dy| pixels, from |pan|
    slide(pan, dx, dy) {
        const k = this.build.dist * 0.0018;
        const right = new Vector3(Math.cos(this.yaw), 0, Math.sin(this.yaw));
        const ahead = new Vector3(Math.sin(this.yaw), 0, -Math.cos(this.yaw));
        this.build.pan.copy(pan).addScaledVector(right, -dx * k).addScaledVector(ahead, dy * k);
    }

    buildMove(e) {
        if (this.fingers.has(e.pointerId)) {
            this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        }
        if (this.pinch && this.fingers.size >= 2) {
            const now = this.span();
            this.build.dist = Math.min(80, Math.max(2, (this.pinch.dist * this.pinch.d) / now.d));
            this.slide(this.pinch.pan, now.x - this.pinch.x, now.y - this.pinch.y);
            return;
        }
        const p = this.press;
        if (!p) {
            return;
        }
        const dx = e.clientX - p.x;
        const dy = e.clientY - p.y;
        if (Math.abs(dx) + Math.abs(dy) > 6) {
            p.moved = true;
        }
        if (!p.moved) {
            return;
        }
        if (p.slide) {
            this.slide(p.pan, dx, dy);
            return;
        }
        const d = this.drag;
        const zone = this.map.zone();
        if (!d || !zone || !zone.layout) {
            //  round the room
            this.setYaw(p.yaw + dx * 0.006, true);
            this.build.pitch = Math.min(BuildPitchHigh, Math.max(BuildPitchLow, p.pitch + dy * 0.005));
            return;
        }
        d.moved = true;
        if (/^(anchor|shape|front|leanF|leanS)$/.test(d.kind)) {
            this.shapeMove(d, e);
            return;
        }
        const fine = e.altKey;
        //  kept within the walls, whatever the place's shape
        const within = (x, z) => outlineOf(zone.layout.size).inside({ x: snapTo(x, fine), z: snapTo(z, fine) });
        if ('thing' === d.kind) {
            const at = this.onLevel(e, d.from.y);
            if (at) {
                at.sub(d.grab);
                const p = within(at.x, at.z);
                d.preview = { x: p.x, y: d.from.y, z: p.z };
            }
        } else if ('turn' === d.kind) {
            const at = this.onLevel(e, d.from.y);
            if (at) {
                const f = facingTo(at.x - d.from.x, at.z - d.from.z);
                d.facing = (((fine ? Math.round(f) : Math.round(f / TurnStep) * TurnStep) % 360) + 360) % 360;
                d.preview = { x: d.from.x, y: d.from.y, z: d.from.z, facing: d.facing };
            }
        } else if ('lift' === d.kind) {
            //  up the screen is up, about as fast as the arrow seems to go
            //  at this distance
            const k = this.camera.position.distanceTo(d.from) / (this.h || 500);
            const y = Math.max(this.low || 0, Math.min(this.ceiling || WallHeight, d.from.y + (d.y0 - e.clientY) * k * 1.2));
            d.preview = { x: d.from.x, y: snapTo(y, fine), z: d.from.z };
        } else if ('gate' === d.kind) {
            //  along any wall
            const at = this.grabbed(e, d);
            const g = (zone.gates || []).find(x => x.name === d.name);
            if (at && g) {
                const o = outlineOf(zone.layout.size);
                const near = o.nearest(at);
                const most = Math.max(0, o.halfOf(near.wall) - g.width / 2);
                const p = o.spot(near.wall, Math.max(-most, Math.min(most, snapTo(near.at, fine))));
                d.o.position.set(p.x, 0, p.z);
                d.o.rotation.y = wallTurn(p.n);
            }
        } else if ('door' === d.kind) {
            //  along its own wall only
            const at = this.grabbed(e, d);
            if (at) {
                const o = outlineOf(zone.layout.size);
                const wall = o.nearest(d.from).wall;
                const most = Math.max(0, o.halfOf(wall) - 0.7);
                const along = Math.max(-most, Math.min(most, snapTo(o.nearest(at, wall).at, fine)));
                const p = o.spot(wall, along);
                d.o.position.x = p.x;
                d.o.position.z = p.z;
                d.o.rotation.y = wallTurn(p.n);
            }
        } else if ('feature' === d.kind) {
            const at = this.grabbed(e, d);
            if (at) {
                const p = within(at.x, at.z);
                d.o.position.set(p.x, 0, p.z);
            }
        } else if ('size' === d.kind) {
            //  to the half metre (Alt: the cm), about the middle, as the map
            const at = this.grabbed(e, d);
            if (at && this.sizeOutline) {
                const half = v => (fine ? Math.round(v * 200) / 200 : Math.max(0.5, Math.round(v * 4) / 4));
                d.x = half(Math.abs(at.x));
                d.z = half(Math.abs(at.z));
                this.sizeOutline.visible = true;
                this.sizeOutline.scale.set(d.x, 1, d.z);
                d.o.position.set(d.x, 0, d.z);
            }
        }
    }

    buildUp(e) {
        this.fingers.delete(e.pointerId);
        if (this.pinch) {
            //  the last finger up ends it, doing nothing else
            if (!this.fingers.size) {
                this.pinch = null;
            }
            return;
        }
        const p = this.press;
        const d = this.drag;
        this.press = null;
        this.drag = null;
        if (!p) {
            return;
        }
        const zone = this.map.zone();
        if (!zone || !zone.layout) {
            return;
        }
        const held = performance.now() - p.at >= (this.map.holdMs || 450);
        if (p.slide) {
            //  a right-click: walk there
            if (!p.moved && 2 === p.button) {
                const at = this.onLevel(e, 0);
                if (at) {
                    this.map.walkTo(at);
                }
            }
            return;
        }
        if (d && d.moved) {
            this.finishDrag(d);
            return;
        }
        if (p.moved) {
            //  went round the room
            return;
        }
        //  not dragged: a tap
        const hit = p.hit || { kind: null };
        if ('gate' === hit.kind && !held) {
            this.map.select('gate:' + hit.o.userData.name);
            return;
        }
        if ('door' === hit.kind || 'gate' === hit.kind) {
            //  held: through it, as outside build mode
            if (held) {
                this.map.send('go', { exit: hit.o.userData.name });
            }
            return;
        }
        if ('built' === hit.kind) {
            this.map.select(hit.o.userData.id);
            return;
        }
        if ('feature' === hit.kind) {
            this.map.select('feature:' + hit.o.userData.name);
            return;
        }
        if ('anchor' === hit.kind) {
            this.map.select(hit.o.userData.id);
            return;
        }
        if (/^(turn|lift|corner|front|leanF|leanS|sizeX|sizeY|sizeZ)$/.test(hit.kind)) {
            return;
        }
        const at = hit.point;
        if (!at) {
            this.map.select(null);
            return;
        }
        if (held) {
            this.map.walkTo(at);
            return;
        }
        this.map.buildAt(outlineOf(zone.layout.size).inside({ x: snapTo(at.x, e.altKey), z: snapTo(at.z, e.altKey) }));
        this.showBuild();
    }

    //  A drag let go: its edit sent; the thing kept where it was put until
    //  the hub's answer comes (drawn back if it's refused)
    finishDrag(d) {
        if (/^(anchor|shape|front|leanF|leanS)$/.test(d.kind)) {
            this.shapeFinish(d);
            return;
        }
        const id = d.id ? d.id.replace(/^built:/, '') : null;
        const until = performance.now() + 2000;
        if ('thing' === d.kind && d.preview) {
            const at = d.preview.y > 0.001 ? { x: d.preview.x, y: d.preview.y, z: d.preview.z } : { x: d.preview.x, z: d.preview.z };
            this.settle = { id: d.id, preview: d.preview, until };
            this.map.select(d.id);
            this.map.edit({ op: 'move', thing: id, at }, r => this.answered(r));
        } else if ('turn' === d.kind && d.preview) {
            this.settle = { id: d.id, preview: d.preview, until };
            this.map.edit({ op: 'move', thing: id, facing: d.facing }, r => this.answered(r));
        } else if ('lift' === d.kind && d.preview) {
            this.settle = { id: d.id, preview: d.preview, until };
            this.map.edit({ op: 'move', thing: id, at: { x: d.from.x, y: d.preview.y, z: d.from.z } }, r => this.answered(r));
        } else if ('door' === d.kind) {
            this.map.edit({ op: 'door', name: d.name, at: { x: d.o.position.x, z: d.o.position.z } }, r => this.answered(r, true));
        } else if ('gate' === d.kind) {
            this.map.select('gate:' + d.name);
            this.map.edit({ op: 'gate', name: d.name, at: { x: d.o.position.x, z: d.o.position.z } }, r => this.answered(r, true));
        } else if ('feature' === d.kind) {
            this.map.edit({ op: 'feature', name: d.name, at: { x: d.o.position.x, z: d.o.position.z } }, r => this.answered(r, true));
        } else if ('size' === d.kind && d.x) {
            this.map.edit({ op: 'size', x: d.x * 2, z: d.z * 2 }, r => this.answered(r, true));
        } else {
            this.cancelDrag(d);
        }
    }

    //  The hub's answer to a drag: refused, all put back as the hub has it
    answered(r, room = false) {
        if (r && r.ok) {
            return;
        }
        this.settle = null;
        if (room) {
            this.redrawRoom();
        }
    }

    //  the room and its parts drawn again from what the hub says
    redrawRoom() {
        this.roomKey = '';
        this.buildLayerKey = '';
        this.sync();
    }

    //  a drag given up: what it moved put back
    cancelDrag(d = this.drag) {
        this.drag = null;
        if (d && d.moved && ('door' === d.kind || 'gate' === d.kind || 'feature' === d.kind || 'size' === d.kind)) {
            this.redrawRoom();
        }
    }

    buildCancel(e) {
        this.fingers.delete(e.pointerId);
        if (!this.fingers.size) {
            this.pinch = null;
        }
        this.press = null;
        this.cancelDrag();
    }

    //  ── A thing's facts and lean (build_building.md §9.3, step 5b) ─────

    //  a kind's size box when a thing has none of its own (the hub's)
    kindSize(kind) {
        const s = this.map.kindSizes || {};
        return s[kind] || s.decoration || { x: 0.6, y: 0.8, z: 0.6 };
    }

    toggleShape() {
        this.shape = !this.shape;
        this.shapeButton.setAttribute('aria-pressed', this.shape ? 'true' : 'false');
        this.handlesKey = '';
        const zone = this.map.zone();
        if (zone && zone.layout) {
            this.syncBuild(zone);
        }
    }

    //  Shape mode's handles on thing |t|, in |h|: its size box with a knob
    //  on its right, top and front faces; an arrow on the floor for its
    //  look's front; two rings to lean it, forward and to the side
    makeShape(t, h, big) {
        const c = this.colours;
        const box = t.size || this.kindSize(t.kind);
        //  a sign hangs about its middle, the rest stand on their foot
        const base = 'sign' === t.kind ? -box.y / 2 : 0;
        const frame = new Group();
        const lean = new Group();
        if (t.tilt) {
            lean.rotation.x = rad(t.tilt.forward);
            lean.rotation.z = rad(t.tilt.side);
        }
        frame.add(lean);
        const wire = new LineSegments(new EdgesGeometry(new BoxGeometry(1, 1, 1)), new LineBasicMaterial({ color: c.build }));
        lean.add(wire);
        const knob = kind => {
            const k = new Mesh(new SphereGeometry(0.11 * big, 12, 8), onTop(c.build));
            k.renderOrder = 10;
            k.userData = { kind };
            lean.add(k);
            return k;
        };
        this.shapeParts = { frame, lean, wire, base, kx: knob('sizeX'), ky: knob('sizeY'), kz: knob('sizeZ') };
        this.reshape(box);
        //  the look's front: an arrow on the floor, turned round the thing
        const front = new Group();
        front.rotation.y = -rad(t.front || 0);
        const reach = Math.max(box.z / 2, 0.3) + 0.4;
        const arrow = new Mesh(new ConeGeometry(0.14 * big, 0.38, 12), onTop(c.warn));
        arrow.renderOrder = 10;
        arrow.rotation.x = Math.PI / 2;
        arrow.position.set(0, 0.06, reach);
        arrow.userData = { kind: 'front' };
        front.add(arrow, lines([0, 0.06, 0, 0, 0.06, reach], c.warn, 0.9));
        const frontTag = label('front', c.warn, 0.16, 'build');
        frontTag.position.set(0, 0.35, reach);
        front.add(frontTag);
        frame.add(front);
        this.shapeParts.front = front;
        //  leaning: a ring standing across it (forward and back) and one
        //  along it (to either side), round its middle
        const r = Math.max(box.x, box.y, box.z) / 2 + 0.35;
        const middle = base + box.y / 2;
        for (const [kind, turn] of [['leanF', Math.PI / 2], ['leanS', 0]]) {
            const ring = new Mesh(new RingGeometry(r, r + 0.1 * big, 48, 1), new MeshBasicMaterial({ color: c.accent, side: DoubleSide, transparent: true, opacity: 0.5, depthWrite: false }));
            ring.rotation.y = turn;
            ring.position.y = middle;
            ring.userData = { kind };
            frame.add(ring);
        }
        this.shapeParts.middle = middle;
        h.add(frame);
    }

    //  the size box drawn |box| (metres), its knobs on its faces
    reshape(box) {
        const s = this.shapeParts;
        s.wire.scale.set(box.x, box.y, box.z);
        s.wire.position.set(0, s.base + box.y / 2, 0);
        //  its right is -x here (figures face +z)
        s.kx.position.set(-box.x / 2, s.base + box.y / 2, 0);
        s.ky.position.set(0, s.base + box.y, 0);
        s.kz.position.set(0, s.base + box.y / 2, box.z / 2);
    }

    //  How far along the line from |origin| the way |dir| (a unit vector)
    //  the pointer is: the nearest point of that line to the pointer's ray
    along(e, origin, dir) {
        const ray = this.rayAt(e);
        const w0 = ray.origin.clone().sub(origin);
        const b = ray.direction.dot(dir);
        const den = 1 - b * b;
        if (Math.abs(den) < 1e-6) {
            return null;
        }
        return (dir.dot(w0) - b * ray.direction.dot(w0)) / den;
    }

    //  Which of thing |t|'s seats is nearest |point| (in the world), as
    //  drawn; undefined if it isn't drawn
    seatAimed(id, t, point) {
        const lean = this.leanOf(id);
        if (!lean) {
            return undefined;
        }
        lean.updateWorldMatrix(true, false);
        let best;
        let far = Infinity;
        (t.seats || []).forEach((a, i) => {
            const d = lean.localToWorld(new Vector3(-a.at.x, a.at.y, a.at.z)).distanceTo(point);
            if (d < far) {
                far = d;
                best = i;
            }
        });
        return best;
    }

    //  Where someone sitting is drawn (H43 step c): their hips at the seat
    //  (|p|, at its height), as their look last stood: an avatar's hips
    //  bone, or a figure's own hips (hipsOf); a look with none (no joints,
    //  so no sitting pose), sunk into the seat by about its legs
    seatedAt(m, p) {
        const vrm = m.group.userData.vrm;
        const bone = vrm && this.vrms.has(vrm) && vrm.humanoid && vrm.humanoid.getRawBoneNode('hips');
        const hips = bone ? [bone] : this.hipsOf(m.group);
        if (!hips.length) {
            return { ...p, y: Math.max(0, (p.y || 0) - PerchSink * m.group.userData.hips.height) };
        }
        const at = new Vector3();
        const v = new Vector3();
        for (const h of hips) {
            at.add(h.getWorldPosition(v));
        }
        at.divideScalar(hips.length);
        const g = m.group.position;
        return { ...p, x: p.x - (at.x - g.x), y: (p.y || 0) - (at.y - g.y), z: p.z - (at.z - g.z) };
    }

    //  A figure's hips, without an avatar's: a node named hips or pelvis
    //  (KayKit's, Mixamo's), else where its legs join it (Kenney's
    //  leg-left and leg-right, an upper leg's pivot); none for a look
    //  without joints. Found again only when its look changes (with the
    //  look's height, for one without)
    hipsOf(group) {
        const key = group.children.map(o => o.uuid).join();
        const kept = group.userData.hips;
        if (kept && kept.key === key) {
            return kept.nodes;
        }
        const look = group;
        let hips = null;
        const legs = [];
        look.traverse(o => {
            if (o.isMesh || o.isSkinnedMesh) {
                return;
            }
            const n = String(o.name || '');
            if (!hips && /(^|[:_.\s-])(hips|pelvis)$/i.test(n)) {
                hips = o;
            } else if (/leg/i.test(n) && !/lower|shin|calf|foot|knee/i.test(n)) {
                legs.push(o);
            }
        });
        //  the pair of legs nearest the figure's top: upper legs, not their
        //  children
        const top = legs.filter(l => !legs.some(o => o !== l && isAncestor(o, l)));
        const found = hips ? [hips] : top.length >= 2 ? top.slice(0, 2) : [];
        //  its own shape's height (not its name above it)
        const box = new Box3();
        group.traverse(o => {
            if (o.isMesh && !o.isSprite && o.visible) {
                box.union(new Box3().setFromObject(o));
            }
        });
        const height = box.isEmpty() ? 0 : box.max.y - box.min.y;
        group.userData.hips = { key, nodes: found, height: Math.min(height, 3) };
        return found;
    }

    //  a thing's own lean frame, as drawn: where its seats and holds are
    leanOf(id) {
        const m = this.movers.get(id);
        return m ? m.group.children.find(o => o.userData.lean) || null : null;
    }

    //  Shape mode's drags, begun (buildDown): its size, front, lean, or a
    //  seat or hold; null if |hit| isn't one
    shapeDrag(hit, e, t) {
        const k = hit.kind;
        if ('anchor' === k) {
            const lean = this.leanOf(hit.o.userData.id);
            const v = new Vector3();
            hit.o.getWorldPosition(v);
            return lean ? { kind: 'anchor', id: hit.o.userData.id, which: hit.o.userData.which, index: hit.o.userData.index, o: hit.o, lean, level: v.y, moved: false } : null;
        }
        if (!t || !this.shapeParts) {
            return null;
        }
        if ('sizeX' === k || 'sizeY' === k || 'sizeZ' === k) {
            const box = { ...(t.size || this.kindSize(t.kind)) };
            return { kind: 'shape', axis: k.slice(4).toLowerCase(), id: t.id, box0: box, box: { ...box }, moved: false };
        }
        if ('front' === k) {
            return { kind: 'front', id: t.id, front: t.front || 0, moved: false };
        }
        if ('leanF' === k || 'leanS' === k) {
            return { kind: k, id: t.id, tilt: { ...(t.tilt || { forward: 0, side: 0 }) }, moved: false };
        }
        return null;
    }

    //  ... carried on as the pointer moves (buildMove)
    shapeMove(d, e) {
        const fine = e.altKey;
        const step = v => (fine ? Math.round(v * 100) / 100 : Math.round(v * 20) / 20);
        const s = this.shapeParts;
        if ('anchor' === d.kind) {
            const at = this.onLevel(e, d.level);
            if (at) {
                const local = d.lean.worldToLocal(at);
                d.o.position.set(step(local.x), d.o.position.y, step(local.z));
            }
            return;
        }
        if (!s) {
            return;
        }
        s.frame.updateMatrixWorld(true);
        if ('shape' === d.kind) {
            const dir = new Vector3('x' === d.axis ? -1 : 0, 'y' === d.axis ? 1 : 0, 'z' === d.axis ? 1 : 0).transformDirection(s.lean.matrixWorld);
            const from = s.lean.localToWorld(new Vector3(0, 'y' === d.axis ? s.base : s.base + d.box0.y / 2, 0));
            const n = this.along(e, from, dir);
            if (null !== n) {
                const v = Math.max(0.02, step('y' === d.axis ? n : 2 * n));
                d.box = { ...d.box0, [d.axis]: v };
                this.reshape(d.box);
            }
        } else if ('front' === d.kind) {
            const base = new Vector3();
            s.frame.getWorldPosition(base);
            const at = this.onLevel(e, base.y);
            if (at) {
                const local = s.frame.worldToLocal(at);
                const a = (Math.atan2(-local.x, local.z) * 180) / Math.PI;
                d.front = ((((fine ? Math.round(a) : Math.round(a / TurnStep) * TurnStep) % 360) + 360) % 360);
                s.front.rotation.y = -rad(d.front);
            }
        } else if ('leanF' === d.kind || 'leanS' === d.kind) {
            const middle = s.frame.localToWorld(new Vector3(0, s.middle, 0));
            const normal = new Vector3('leanF' === d.kind ? 1 : 0, 0, 'leanS' === d.kind ? 1 : 0).transformDirection(s.frame.matrixWorld);
            const hit = new Vector3();
            if (!this.rayAt(e).intersectPlane(new Plane().setFromNormalAndCoplanarPoint(normal, middle), hit)) {
                return;
            }
            const local = s.frame.worldToLocal(hit);
            const up = local.y - s.middle;
            const a = (Math.atan2('leanF' === d.kind ? local.z : -local.x, up) * 180) / Math.PI;
            const deg = fine ? Math.round(a) : Math.round(a / TurnStep) * TurnStep;
            d.tilt = 'leanF' === d.kind ? { ...d.tilt, forward: deg } : { ...d.tilt, side: deg };
            s.lean.rotation.x = rad(d.tilt.forward);
            s.lean.rotation.z = rad(d.tilt.side);
            const lean = this.leanOf(d.id);
            if (lean) {
                lean.rotation.x = s.lean.rotation.x;
                lean.rotation.z = s.lean.rotation.z;
            }
        }
    }

    //  ... and let go (finishDrag): its edit sent
    shapeFinish(d) {
        const id = d.id.replace(/^built:/, '');
        const back = r => {
            //  refused: drawn again as the hub has it
            if (!(r && r.ok)) {
                this.remake(d.id);
            }
        };
        if ('anchor' === d.kind) {
            const t = this.map.state().entities.get(d.id);
            const list = ((t && t[d.which]) || []).map(a => ({ ...a, at: { ...a.at } }));
            if (!list[d.index]) {
                return;
            }
            //  their right is -x here
            list[d.index].at = { x: -d.o.position.x, y: d.o.position.y, z: d.o.position.z };
            this.map.edit({ op: 'facts', thing: id, [d.which]: list }, back);
        } else if ('shape' === d.kind) {
            this.map.edit({ op: 'facts', thing: id, size: d.box }, back);
        } else if ('front' === d.kind) {
            this.map.edit({ op: 'facts', thing: id, front: d.front }, back);
        } else if ('leanF' === d.kind || 'leanS' === d.kind) {
            this.map.edit({ op: 'move', thing: id, tilt: d.tilt }, back);
        }
    }

    //  a thing and its handles made again from what the hub has
    remake(id) {
        if (this.movers.has(id)) {
            this.dropMover(id, this.movers, this.scene);
        }
        this.handlesKey = '';
        this.sync();
    }

    //  ── Each frame ────────────────────────────────────────────────────

    tick(now) {
        if (this.stopped) {
            return;
        }
        this.frame = requestAnimationFrame(t => this.tick(t));
        const began = performance.now();
        const dt = Math.min(0.1, (now - this.last) / 1000);
        if (this.bench && this.bench.sampling) {
            this.bench.gaps.push(now - this.last);
        }
        this.adapt(now, now - this.last);
        this.sharpen(now);
        this.warmScenes(now);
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
        if (this.build.on) {
            //  round the room, saying nothing to the hub: one's figure
            //  stays as it is (keys still walk, forward as the camera looks)
            if (turn) {
                this.setYaw(this.yaw + turn * TurnSpeed * dt, true);
            }
            if (look) {
                this.build.pitch = Math.min(BuildPitchHigh, Math.max(BuildPitchLow, this.build.pitch - look * PitchSpeed * dt));
            }
        } else if (turn) {
            this.yawTarget = null;
            this.turnedAt = now;
            this.setYaw(this.yaw + turn * TurnSpeed * dt);
        } else if ((this.turningByHand && this.turningByHand()) || now - (this.turnedAt || 0) < OwnTurnMs) {
            //  turning oneself (keys, or dragging just now): the hub's word
            //  of one's facing lags behind it, so isn't followed back
            const mine = this.map.standing();
            if (mine && 'number' === typeof mine.facing) {
                this.facingSeen = mine.facing;
            }
        } else {
            this.followFacing();
            this.turnToTarget(dt);
        }
        if (look && !this.build.on) {
            this.setPitch(this.pitch + look * PitchSpeed * dt);
        }

        const zone = this.map.zone();
        let me = null;
        if (zone && zone.layout) {
            for (const [id, m] of this.movers) {
                let p = (m.item.heldBy && this.inHand(m.item, zone, m)) || this.map.posAt(m.item, zone);
                const held = this.heldAt(id, p);
                if (held) {
                    p = held;
                    if (undefined !== held.facing) {
                        m.group.rotation.y = turnOf(held.facing);
                    }
                } else {
                    this.face(m, p, dt, id === this.map.you() && !this.build.on);
                }
                if (m.item.seat && !held) {
                    p = this.seatedAt(m, p);
                }
                m.group.position.set(p.x, p.y || 0, p.z);
                this.moveLook(m, p);
                //  (none where there's no floor: a weightless sphere's)
                m.shadow.visible = (p.y || 0) > 0.05 && (this.low || 0) >= 0;
                m.shadow.position.set(p.x, 0.02, p.z);
                if (id === this.map.you()) {
                    me = p;
                }
            }
            if (!me && this.firstPerson) {
                const mine = this.map.standing();
                if (mine && mine.place === zone.id && mine.at) {
                    me = this.map.posAt(mine, zone);
                }
            }
        }
        this.me = me;
        this.placeHandles();
        this.doorsAt(zone);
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
        this.moveMouths();
        this.showFaces(now);
        for (const vrm of this.vrms) {
            //  on what the shared clips just set (wear)
            if (vrm.hubArms) {
                fitArms(vrm, vrm.hubArms, vrm.hubMixer, vrm.hubClips);
            }
            vrm.update(dt);
        }
        this.wires.tick(now / 1000);
        this.globesTick();
        this.portalMovers(dt);
        this.screensTick(now);
        this.chessTick();
        this.chessMoves(now);
        this.bobDecks(now / 1000);
        this.showSpeakers(now / 1000);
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
        this.drawPortals();
        this.drawFrame();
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

    //  Where a thing someone holds is (step 10a): in its holder's right
    //  hand, as they walk (a figure faces +z, its right is -x when
    //  unturned); null if they aren't drawn here
    inHand(item, zone, held = null) {
        const by = this.movers.get(item.heldBy);
        if (by && item.grabbed) {
            //  held out by a grabber (10d): in front, at chest height
            const g = by.group, yaw = g.rotation.y;
            return { x: g.position.x + Math.sin(yaw) * GrabAhead3d, y: g.position.y + 1.2, z: g.position.z + Math.cos(yaw) * GrabAhead3d };
        }
        //  in an avatar's own right hand (H43 step c): where its hand is as
        //  last drawn, the thing placed so the first of its hand holds, or
        //  else its middle, meets it
        const palm = by && this.palmOf(by.group);
        if (palm) {
            const grip = this.gripOf(item, held);
            return { x: palm.x - grip.x, y: palm.y - grip.y, z: palm.z - grip.z };
        }
        if (by) {
            const g = by.group, yaw = g.rotation.y;
            return {
                x: g.position.x + Math.sin(yaw) * 0.25 - Math.cos(yaw) * 0.35,
                y: g.position.y + 0.6,
                z: g.position.z + Math.cos(yaw) * 0.25 + Math.sin(yaw) * 0.35,
            };
        }
        let found = null;
        this.map.state().presence.forEach(x => {
            if (x.person === item.heldBy && 'world' === x.source && x.place === zone.id && x.at) {
                found = x;
            }
        });
        if (!found) {
            return null;
        }
        const p = this.map.posAt(found, zone);
        return { x: p.x, y: (p.y || 0) + 0.6, z: p.z };
    }

    //  Where an avatar's right palm is, as last drawn: between the wrist
    //  and the middle finger's first joint (the wrist alone, without one);
    //  null for a look that isn't an avatar (VRM)
    palmOf(group) {
        const vrm = group.userData.vrm;
        if (!vrm || !this.vrms.has(vrm) || !vrm.humanoid) {
            return null;
        }
        const wrist = vrm.humanoid.getRawBoneNode('rightHand');
        if (!wrist) {
            return null;
        }
        const at = wrist.getWorldPosition(new Vector3());
        const finger = vrm.humanoid.getRawBoneNode('rightMiddleProximal');
        return finger ? at.lerp(finger.getWorldPosition(new Vector3()), 0.6) : at;
    }

    //  How far a held thing's grip is from where it stands (its group's
    //  place), in the world as it's turned and leant: its first hand hold
    //  (in its lean frame, drawn at -x), or the middle of its size
    gripOf(item, held) {
        const lean = held && held.group.children.find(o => o.userData.lean);
        const hold = (item.holds || [])[0];
        const size = item.size || this.kindSize(item.kind);
        const local = hold ? new Vector3(-hold.at.x, hold.at.y, hold.at.z) : new Vector3(0, (size.y || 0) / 2, 0);
        if (!lean) {
            return local;
        }
        held.group.updateWorldMatrix(true, true);
        return lean.localToWorld(local).sub(held.group.getWorldPosition(new Vector3()));
    }

    //  A figure turns, not at once, to the way it faces (facing.md): one's
    //  own, the way one looks; others' as the hub says (degrees clockwise
    //  from north); something the hub gives no facing, the way it walks,
    //  keeping the way it last faced when it stands. Looks face +z.
    face(m, p, dt, mine) {
        const was = m.was;
        m.was = { x: p.x, z: p.z };
        const r = m.group.rotation;
        let want = null;
        if (mine) {
            want = Math.PI - this.yaw;
        } else if ('number' === typeof m.item.facing) {
            want = Math.PI - (m.item.facing * Math.PI) / 180;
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
        if (this.still) {
            r.y = want;
            return;
        }
        r.y += by * Math.min(1, dt * FaceSpeed);
    }

    placeCamera(zone, me, dt) {
        if (!this.build.on && this.overBoard && this.overBoardCamera(me)) {
            return;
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
        const yaw = this.build.on ? this.yaw : this.yaw + look.yaw;
        const pitch = this.build.on ? this.pitch : Math.min(MaxPitch, Math.max(-MaxPitch, this.pitch + look.pitch));
        const forward = new Vector3(Math.sin(yaw), 0, -Math.cos(yaw));
        if (this.build.on && zone && zone.layout) {
            //  round what it circles, from above
            const b = this.build;
            const at = 'me' === b.focus && me ? new Vector3(me.x, (me.y || 0) + 0.8, me.z) : new Vector3(0, 0.5, 0);
            at.add(b.pan);
            const level = Math.cos(b.pitch) * b.dist;
            this.camera.position.set(at.x - forward.x * level, Math.max(0.3, at.y + Math.sin(b.pitch) * b.dist), at.z - forward.z * level);
            this.camera.lookAt(at);
            return;
        }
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
                const eye = new Vector3(me.x + forward.x * level * a, y + EyeHeight + Math.sin(pitch) * a, me.z + forward.z * level * a);
                const top = this.ceiling > 0 ? this.ceiling - 0.2 : Infinity;
                eye.y = Math.min(top, Math.max((this.low || 0) + 0.2, eye.y));
                this.inBall(eye, 0.3);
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
                this.inBall(this.camera.position, 0.4);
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

    //  Whether the sun casts shadows
    shadows() {
        return 'medium' === this.detail || 'high' === this.detail;
    }

    //  A surface's material: plain light at Debug and Light, a physically
    //  based one (lit by the room's soft light) at Standard and Full
    stuff(opts) {
        return 'medium' === this.detail || 'high' === this.detail ? new MeshStandardMaterial({ roughness: 0.8, metalness: 0, ...opts }) : new MeshLambertMaterial(opts);
    }

    //  The renderer, the lights and the environment as the detail says;
    //  |rebuild|, everything drawn again in its new materials
    applyDetail(rebuild = true) {
        const r = this.renderer;
        //  frames redrawn and looks read again: not judged for a while
        this.settleUntil = performance.now() + 5000;
        const lit = 'medium' === this.detail || 'high' === this.detail;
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
        this.scene.environment = lit ? this.environmentHere() : null;
        this.hemi.intensity = this.skyLight();
        this.scene.environmentIntensity = this.indoors ? IndoorReflections : 1;
        if (lit && !this.sun) {
            this.sun = new DirectionalLight(0xffffff, OutdoorSun);
            this.sun.castShadow = true;
            this.sun.shadow.bias = -0.0005;
            this.sun.shadow.normalBias = 0.02;
            this.scene.add(this.sun, this.sun.target);
        }
        //  High's effects, read the first time they're wanted
        this.effects('high' === this.detail);
        if (this.sun) {
            this.sun.visible = lit;
            this.sun.intensity = this.indoors ? IndoorSun : OutdoorSun;
            const size = 'high' === this.detail ? 2048 : 1024;
            if (this.sun.shadow.mapSize.x !== size) {
                this.sun.shadow.mapSize.set(size, size);
                this.sun.shadow.map?.dispose();
                this.sun.shadow.map = null;
            }
            this.sun.shadow.radius = 'high' === this.detail ? 2 : 4;
        }
        if (rebuild) {
            this.dropMovers(this.movers, this.scene);
            this.redrawRoom();
        }
    }

    //  How strong the light from above is, at this detail and in this place
    skyLight() {
        if (this.shadows()) {
            return this.indoors ? IndoorSky : OutdoorSky;
        }
        return this.daylight ? PlainDaylight : PlainLight;
    }

    //  Lit as |indoors| or out of doors: the sun, the sky and what's
    //  reflected; |daylight|, a place whose own model is the open air
    lightAs(indoors, daylight = false) {
        this.indoors = indoors;
        this.daylight = daylight;
        if (this.sun) {
            this.sun.intensity = indoors ? IndoorSun : OutdoorSun;
        }
        if (this.hemi) {
            this.hemi.intensity = this.skyLight();
        }
        this.scene.environmentIntensity = indoors ? IndoorReflections : 1;
        if (this.shadows()) {
            this.scene.environment = this.environmentHere();
        }
    }

    //  The light reflected and taken from all round (Standard and Full): in a
    //  room with its own shell, the studio light made in code; out of doors,
    //  the sky picture once read (read the first time it's wanted), the
    //  studio light till then
    environmentHere() {
        if (this.indoors) {
            return this.environment;
        }
        if (!this.sky && !this.skyAsked) {
            this.skyAsked = true;
            new HDRLoader().load(
                SkyUrl,
                picture => {
                    if (this.stopped) {
                        picture.dispose();
                        return;
                    }
                    picture.mapping = EquirectangularReflectionMapping;
                    const pmrem = new PMREMGenerator(this.renderer);
                    this.sky = pmrem.fromEquirectangular(picture).texture;
                    pmrem.dispose();
                    picture.dispose();
                    if (this.shadows() && !this.indoors) {
                        this.scene.environment = this.sky;
                    }
                },
                undefined,
                e => console.warn(`3D view: the sky couldn't be read: ${e?.message ?? e}`)
            );
        }
        return this.sky || this.environment;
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
    //  Off; build mode's own, and all, while building), and kept between
    //  its size's least and most height on the screen (those gone from the
    //  scene let go)
    capTags() {
        const k = this.h / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
        const mode = this.map.labels ? this.map.labels() : 'all';
        const size = LabelSizes[this.map.labelSize ? this.map.labelSize() : 'm'] || LabelSizes.m;
        const building = !!(this.build && this.build.on);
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
            if (show && !building && 'build' !== kind) {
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
        if (this.fxWanted && !this.fx && !this.fxFailed) {
            try {
                this.fx = new Effects(this.renderer, this.scene, this.camera);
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
    }

    //  The next detail, kept in this browser
    cycleDetail() {
        this.detail = Details[(Details.indexOf(this.detail) + 1) % Details.length];
        this.detailChosen = true;
        //  kept by the map page, as its other settings are
        if (this.map.setDetail) {
            this.map.setDetail(this.detail);
        }
        this.detailButton.textContent = 'Detail: ' + DetailNames[this.detail];
        this.benchButton.hidden = this.longBenchButton.hidden = 'debug' !== this.detail;
        this.applyDetail();
    }

    //  The sun over a room |sx| by |sz| and |tall|: high, a little to the
    //  south-west, its shadows covering the room
    placeSun(sx, sz, tall) {
        if (!this.sun) {
            return;
        }
        const reach = Math.max(sx, sz) / 2 + 1;
        this.sun.position.set(-reach * 0.5, Math.max(tall, 6) * 2, reach * 0.7);
        this.sun.target.position.set(0, 0, 0);
        const cam = this.sun.shadow.camera;
        cam.left = -reach;
        cam.right = reach;
        cam.top = reach;
        cam.bottom = -reach;
        cam.near = 0.5;
        cam.far = Math.max(tall, 6) * 4 + reach * 2;
        cam.updateProjectionMatrix();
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
            //  an avatar's parts are its own: all their pictures go with it
            //  (what it wears is a look like any other)
            if (o.userData.vrm) {
                this.vrms.delete(o.userData.vrm);
                this.dropFlipbooks(o);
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
                    o.material.dispose();
                }
                return;
            }
            o.geometry?.dispose?.();
            //  (an avatar's part drawn with an outline has two materials)
            for (const m of o.material ? [o.material].flat() : []) {
                if (own.has(o)) {
                    freeMaterial(m);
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

    stop() {
        this.stopped = true;
        cancelAnimationFrame(this.frame);
        this.starSky?.dispose();
        for (const g of this.globes) {
            g.dispose();
        }
        this.globes.clear();
        this.dropPortals();
        this.dropPockets();
        clearTimeout(this.toldTimer);
        this.effects(false);
        if (this.audio) {
            this.audio.pause();
            this.audio.removeAttribute('src');
            this.audio = null;
        }
        if (document.fullscreenElement === this.stage) {
            document.exitFullscreen?.();
        }
        //  out of the page's build bar and menu
        this.backButton?.remove();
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
        this.warmTarget?.dispose();
        this.renderer?.dispose();
        this.box.textContent = '';
    }
}
