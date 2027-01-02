//  The view API, version 1.21 (build_view_host.md, H42 step 1): everything a
//  view of the world may ask of the page that hosts it, and nothing more.
//  The hub's own 3D view is given this, not the map page's whole
//  window.hubMap; a view in a frame (step 2) will be given the same calls
//  as messages. So what a view can see and do is written down here, in one
//  place, and a view written against it works wherever it's hosted.
//
//  A plain module the browser runs as it is (no build step), like the views.
//
//  Use:  import { viewApi } from '/web/view_api.js';
//        const view = start(box, viewApi(window.hubMap));

//  (1.1: gridOf and playMove, a chessboard drawn and played, H49; 1.2:
//  onUse, E's use taken by the view, and moveHints, H49 step 3; 1.3: bound, the
//  person's own keys for the view's acts; 1.4: onAim, E and F on what the
//  pointer is over; 1.5: hubNow, the hub's clock, for a globe turned to
//  the real time, H50; 1.6: showSatellite, a satellite picked in the view
//  shown on the page's world map too, H50 step 3; 1.7: joinScreens, what's
//  cast to a place's screens, the arcade; 1.8: goingBy, the thing the viewer
//  asked to be taken somewhere by; 1.9: picked, picking, selectMore and
//  groupEdit, several things selected in build mode; 1.10: partOn and
//  pickPart, the part of a thing's model chosen in its panel; 1.11: partOn's own metres to
//  a unit, and whether bones hold it, for its handles;
//  1.12: throwAt's point with its height, y, for putting a thing down on
//  another: throwAim is on for that too; 1.13: heldOut, where someone carries what they
//  hold out; 1.14: and its facing, where they turned it; 1.15: steerBy, walking
//  by the view's own stick, vrMoves and setVrMoves, how one moves in a headset;
//  1.16: inHeadset, the wheel and what the page says, drawn by the view while a
//  headset is worn; 1.17: vrHeight and setVrHeight, how high one is there; 1.18: inHeadset's
//  tools and takeTool, which hand has the dev tool; 1.19: its slate, Inspect's panel; 1.20: its keys, the
//  keyboard; 1.21: withUnder, what goes along with a thing, being under it;
//  1.22: a built thing's rides and pickedWith, in state; 1.23: fliesBy and
//  moving, the view flying by itself while building; 1.24: useOn's material,
//  brushOn, and pickedColour, the eyedropper's; 1.25: with the finish there;
//  1.26: and the library's texture; 1.27: and which model's it is, and where)
export const ViewApiVersion = '1.27';

//  The calls, by what they're for. Each is the map page's own (map_page.ts,
//  window.hubMap), passed through as it is; a value that isn't a function
//  (Values) is read from the page each time, so it stays current.
export const ViewCalls = {
    //  the live model, as this viewer has it (already cut to what they may
    //  see), and what the page works out from it
    reading: [
        'state', //  the whole state: entities by id, and the rest (live_model.md)
        'you', //  the viewer's own id
        'zone', //  the place shown
        'goingBy', //  the thing the viewer asked to be taken somewhere by, till they move
        'standing', //  the viewer's own entity, where they stand
        'here', //  whether the viewer is in the place shown
        'peopleAt', //  the people at a board
        'mobsAt', //  the creatures in a place
        'objectsOf', //  a board's live objects
        'nameOf', //  a name, as the page shows it
        'describe', //  a thing's words, as the page shows them
        'emblemOf', //  a board's emblem picture
        'gridOf', //  a chessboard's squares, last move, turn and clocks
        'posAt', //  where an entity is at a time (walks, flights), as the map agrees
        'hubNow', //  the hub's clock now, ms: a globe and the sky turned to it
        'heldOut', //  where a thing someone holds out is carried just now, if they say
        'physicsOf', //  a place's physics (gravity and the rest)
        'walkingHere', //  whether a person is walking into the place
        'joinScreens', //  what's cast to the screens there, to watch
        'speaking', //  who is talking now (voice), for rings and mouths
        'expressions', //  people's faces (VRM expressions)
        'mouths', //  people's mouth shapes as they talk
        'kindSizes', //  each kind of built thing's size, where it has none of its own
    ],
    //  the viewer's own settings for views, kept by the page
    settings: [
        'detail', //  the level of detail chosen (Low, Standard, debug)
        'setDetail',
        'detailFound', //  what this device came down to before, slow frames twice in a month
        'foundSlow', //  told that it did now
        'labels', //  which name labels to show
        'labelSize',
        'wires', //  whether links are drawn
        'setWires',
        'backdrop', //  the light or dark backdrop
        'setBackdrop',
        'coarse', //  a touch screen (bigger targets)
        'holdMs', //  how long a press is held to use what it's on
        'keyTurn', //  turning by the keys, for the view's own turning
        'isFull', //  whether the world fills the screen; present: full screen is the page's
        'toggleFull',
        'keysOn', //  whether keys go to the view now (not to the chat)
        'bound', //  whether a key is one the person chose for an act
        'vrMoves', //  how one moves in a headset: by jumps, or smoothly
        'setVrMoves',
        'vrHeight', //  how much higher one's eyes are there than by themselves
        'setVrHeight',
        'moveHints', //  whether a held chess piece shows where it may go
    ],
    //  the viewer's own acts, each sent to the hub and checked there as if
    //  done by hand (decision 3)
    acting: [
        'send', //  a space message (walk, go, use, take...), as the viewer
        'walkTo',
        'steerBy', //  walking by the view's own stick, as a controller's
        'fliesBy', //  the view flies by itself: the viewer stands still meanwhile
        'moving', //  which way the viewer's keys and sticks say to go now
        'setYaw', //  which way the viewer faces
        'useAim',
        'useOn', //  (the thing, and which of its model's materials)
        'brushOn', //  the building bar's paint, on one
        'pickedColour', //  what the eyedropper was pointed at: its colour, finish and texture, or its model
        'throwAim',
        'throwAt',
        'sitOn',
        'playMove', //  a move on a chessboard, square to square
        'edit', //  a building edit (build mode)
        'buildAt',
        'wheelOn', //  the wheel of what may be done with a thing or a person
        'ownWheel', //  the viewer's own: faces and emoji, or what there is to add
        'select', //  what the viewer picked, for the page's panels
    ],
    //  asking the page to open something in its own panels (the view never
    //  navigates)
    opening: ['openBoard', 'openObject', 'openIface', 'openDeck', 'enterPortal', 'showSatellite'],
    //  build mode, as the page's bar and panel have it
    building: [
        'building',
        'armed',
        'selected',
        'picked', //  all those selected at once
        'withUnder', //  those named, and every thing under them
        'picking', //  whether a tap adds to them
        'selectMore', //  one more, or one taken off
        'groupEdit', //  a building edit of them all
        'partOn', //  the part of the thing's model chosen in its panel
        'pickPart', //  another one, clicked
    ],
    //  the page's drawing: told when the map draws, so the view follows
    //  inHeadset: { show, hide, say, own, slate, keys, lineAt, tools, takeTool } while the view is drawn in one, and
    //  null after: the page's wheel and words are the view's to show
    page: ['onDraw', 'onUse', 'onAim', 'inHeadset'],
};

//  The calls that are values on the page, not functions
const Values = new Set(['coarse', 'holdMs', 'kindSizes']);

export const ViewCallNames = Object.values(ViewCalls).flat();

//  What a view is given: an object with the API's calls alone, each the
//  page's own (|page|, the map page's window.hubMap). A call the page
//  doesn't have is left out, so a view can tell (as with isFull).
export function viewApi(page) {
    const api = { version: ViewApiVersion };
    for (const name of ViewCallNames) {
        if (!(name in page)) {
            continue;
        }
        if (Values.has(name)) {
            Object.defineProperty(api, name, { get: () => page[name], enumerable: true });
        } else if ('function' === typeof page[name]) {
            api[name] = page[name].bind(page);
        }
    }
    return Object.freeze(api);
}

//  ── Views in a frame (build_view_host.md step 2) ──────────────────────

//  What a view may declare it does as its viewer (decision 3), and the
//  space messages (and, for edit, its ops) each covers. A view sends only
//  what its manifest's acts cover; the hub checks each as always
const CarryEdits = ['take', 'drop', 'home', 'throw'];
const UseEdits = ['use', 'touch', 'sit', 'stand', 'tune', 'interface', 'files', 'copy'];
export const ActKinds = {
    move: ['go', 'approach', 'walk', 'jump', 'head', 'stop', 'face', 'express'],
    use: ['use'],
    carry: ['hold'],
    //  building in words; every edit not another act's is building too
    build: ['build'],
};

//  The act a space message is, or null for one no view may send (opening
//  a board, "at", is the host's own)
export function actOf(kind, op) {
    if ('edit' === kind) {
        if ('string' !== typeof op) {
            return null;
        }
        return CarryEdits.includes(op) ? 'carry' : UseEdits.includes(op) ? 'use' : 'build';
    }
    for (const [act, kinds] of Object.entries(ActKinds)) {
        if (kinds.includes(kind)) {
            return act;
        }
    }
    return null;
}
