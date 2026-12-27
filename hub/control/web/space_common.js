//  Sizes, small sums and helpers the 3D view's parts share (space_3d.js).

import {
    Box3, BufferGeometry, Float32BufferAttribute, LineBasicMaterial, LineSegments, MeshBasicMaterial, Vector3,
} from '../vendor/three/build/three.module.js';

//  Looks (looks.ts, build_board_manifest.md decision 12): what the hub
//  says to draw for a slot, in place of the shape built in here. A model is
//  fitted into its slot's box (width, height, depth in metres), keeping its
//  proportions, standing on the floor; a room's is drawn at its own size
export const SlotBoxes = {
    door: [1.4, 2.3, 0.4],
    portal: [1.2, 3, 1.2],
    board: [2.4, 1.6, 0.4],
    person: [0.8, 1.8, 0.8],
    mob: [1, 1.8, 1],
    object: [0.6, 1.2, 0.6],
};

//  only the hub's own files, by hash
export const isLook = look => !!look && 'string' === typeof look.url && /^\/assets\/[0-9a-f]{64}$/.test(look.url);

export const lookUrl = look => (isLook(look) ? look.url : null);

//  Whether a pointer's |hit|, on what's of |kind|, is on a shape not shown: the
//  built-in one of a thing, a mob or a person, hidden once its look came
//  (the raycaster hits it all the same). A place's floor under its own
//  model, or a clear gate's opening, is hidden and still clicked
export function unseen(hit, kind) {
    if ('built' !== kind && 'object' !== kind && 'person' !== kind) {
        return false;
    }
    let o = hit.object;
    while (o && o.visible) {
        o = o.parent;
    }
    return !!o;
}

//  The triangles a model draws
export function triangles(model) {
    let n = 0;
    model.traverse(o => {
        if (o.isMesh && o.geometry) {
            const g = o.geometry;
            n += Math.floor((g.index ? g.index.count : g.attributes.position ? g.attributes.position.count : 0) / 3);
        }
    });
    return n;
}

//  |book| showing its frame for |seconds| (a glTF picture's first row at
//  the top: the frames read left to right, top to bottom)
export function flipFrame(book, seconds) {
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
export function fit(model, [w, h, d]) {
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

//  the heights a wearer may set (profiles.ts), in centimetres
export const LookHeights = [30, 250];

//  how near a live screen must be to be drawn on, in metres
export const ScreenSeen = 20;

//  the camera's angle above one, behind, when looking level (radians)
export const Over = 0.38;

export const OutdoorSun = 1.6;

export const IndoorSun = 0.25;

//  At the simpler details, with no sun nor reflections: the one light there
//  is, and that of a place drawn as out of doors by day
export const PlainLight = 2.2;

export const IndoorReflections = 0.4;

//  how near someone comes for a door that opens "near" to open (doorsAt)
export const DoorNear = 2.2;

export const WallHeight = 3;

export const DetailNames = { debug: 'Debug', low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra' };

//  What each Detail draws with:
//  - lit: physically based materials, the sun and its shadows, reflections
//  - sun, soft: the side of the sun's shadow picture, and its edges' blur
//  - effects: glow and corner shadows (space_fx.js); smooth: samples a dot
//    in them; corners, cornerDots: samples for a corner's shadow, and
//    the share of the view's dots they're worked out at (at Ultra, the
//    screen's own: finer costs a third of the frames, and shows nothing)
//  - glass: real glass, seen through bent; gates: the far side's share of
//    the view's own dots
//  - mirror: a polished floor's reflection, as a share of the view's dots;
//    zones: the side of the pictures a room's surfaces reflect
//    (space_light.js); roomShadows: how many of the lamps such a room
//    marks cast shadows
//  - lampShadows: how many of a room's lamps cast shadows; all: things
//    take shadows too, not the place alone
const Plain = { lit: false, sun: 0, soft: 0, effects: false, smooth: 0, corners: 16, cornerDots: 1, glass: false, gates: 0.5, mirror: 0, zones: 256, roomShadows: 2, lampShadows: 0, all: false };
const Draws = {
    debug: Plain,
    low: Plain,
    medium: { ...Plain, lit: true, sun: 1024, soft: 4 },
    high: { ...Plain, lit: true, sun: 2048, soft: 2, effects: true, glass: true, gates: 1 },
    ultra: { ...Plain, lit: true, sun: 8192, soft: 3, effects: true, smooth: 4, corners: 32, cornerDots: 0.5, glass: true, gates: 1, mirror: 0.5, zones: 512, roomShadows: 4, lampShadows: 3, all: true },
};
export const drawsAt = detail => Draws[detail] || Plain;

//  how far a seat is above one's feet, for a look without hips (H43 step c)
//  whether |a| holds |b|, however deep
export const isAncestor = (a, b) => {
    for (let o = b.parent; o; o = o.parent) {
        if (o === a) {
            return true;
        }
    }
    return false;
};

export const BuildPitch = 0.8;

export const BuildPitchLow = 0.12;

export const BuildPitchHigh = 1.45;

export const rad = deg => (deg * Math.PI) / 180;

//  a handle's stuff, drawn over the thing it's on (seen through it)
export const onTop = (color, opacity = 1) => new MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false });

export const WalkHelp =
    'Drag, or ← → and Page Up / Page Down, to look around; hold the middle button and drag to look round yourself without turning (it stays there till you move); the wheel, - + or two fingers to come nearer (in first person, to look further ahead); P first person; V full screen; < > or the arrows to turn; click or tap to turn and walk to a spot, someone or something; hold, right-click or E to use it (open it, go through, face someone).';

export function lines(segments, colour, opacity) {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(segments, 3));
    return new LineSegments(geometry, new LineBasicMaterial({ color: colour, transparent: true, opacity }));
}
