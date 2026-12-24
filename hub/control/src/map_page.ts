//  The map of the common space (hub plan H17): the hub's BBSes around the
//  chat room, and who is at each, drawn from the live model (live.ts).
//
//  Places (H23, build_places.md): the map draws one place at a time, the
//  one the viewer stands in, or, for someone only watching, the entryway or
//  the place they chose. Its exits are doors at the edges; the boards are
//  around the entryway. People stand by what they are near. Someone in the
//  world goes through a door by clicking it, and steps up to a person (or
//  the middle) by clicking them.
//
//  Opening a board from here tells the hub which one, for as long as its
//  window and this page stay open: that is how someone who uses a board in
//  the browser appears there (H14's first source). Names only ever reach
//  the page as text.

import { Colours, GrabAhead, KindSizes, MaxAnchors } from './building.ts';
import { SimplifiedNote } from './levels.ts';
import { Protocols } from './protocols.ts';
import { RoomSoundCss, RoomSoundJs } from './room_sound.ts';

export const MapScriptPath = '/space/map.js';

//  The world's frame (mapPane): the bar, the menus off it, the view and
//  the text panel beside it, over it (the HUD), or under it on a phone;
//  all of it full screen together
const WorldCss = `
main, header.page-head { max-width: 96rem; }
${RoomSoundCss}
.world { --side: 22rem; background: var(--bg); }
.world-bar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2) var(--s3); padding: var(--s2) 0; }
.world-bar .world-status { font-size: var(--t-sm); }
.world-bar button { padding: .15rem .7rem; font-size: var(--t-sm); }
.world-bar .seg { display: inline-flex; }
.world-bar .seg button { border-radius: 0; padding: .15rem .7rem; }
.world-bar .seg button:first-child { border-radius: var(--radius-sm) 0 0 var(--radius-sm); }
.world-bar .seg button + button { border-left-width: 0; border-radius: 0 var(--radius-sm) var(--radius-sm) 0; }
.world-bar .voice-bar { display: inline-flex; flex-wrap: wrap; align-items: center; gap: var(--s2); }
.world-bar .voice-bar[hidden], .world-bar .seg[hidden], .world-bar .build-btn[hidden] { display: none; }
.world-bar .build-btn[aria-pressed="true"] { border-color: var(--build); }
.voice-bar[data-state="joining"] #voice-on { opacity: .7; }
.voice-bar #voice-talk { font-size: var(--t-xs); }
.voice-bar #voice-said.bad { color: var(--danger); font-weight: 600; }
.world-menu { margin-left: auto; }
.drop { position: relative; }
.drop[hidden] { display: none; }
.drop > summary { list-style: none; cursor: pointer; display: inline-block; padding: .15rem .7rem; border: 1px solid var(--accent); border-radius: var(--radius-sm); color: var(--accent); font-size: var(--t-sm); }
.drop > summary::-webkit-details-marker { display: none; }
.drop > summary::after { content: " \\25BE"; }
.drop[open] > summary { background: var(--accent); color: var(--on-accent); }
.drop > .drop-body { position: absolute; z-index: 40; top: calc(100% + var(--s1)); min-width: 16rem; max-width: min(26rem, 92vw); max-height: 70vh; overflow: auto;
  padding: var(--s2) var(--s3); background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: 0 6px 24px rgb(0 0 0 / .35); }
.world-menu > .drop-body { right: 0; }
.places-drop > .drop-body { left: 0; }
.drop-body h3 { margin: var(--s2) 0 var(--s1); font-size: var(--t-sm); color: var(--dim); }
.drop-body h3:first-child { margin-top: 0; }
.drop-body p { margin: var(--s1) 0; }
.menu-checks label { display: block; margin: var(--s1) 0; }
.menu-tools, .space-places { display: flex; flex-wrap: wrap; gap: var(--s1); }
.menu-tools button, .space-places button { padding: .1rem .5rem; font-size: var(--t-sm); }
.menu-tools button[hidden] { display: none; }
.drop-body details { margin: var(--s2) 0; }
.drop-body details > summary { cursor: pointer; color: var(--accent); }
.drop-body .hint { font-size: var(--t-sm); }
.place-sound { margin: 0 0 var(--s2); }
.world-main { display: grid; grid-template-columns: minmax(0, 1fr) var(--side); gap: var(--s3); align-items: start; position: relative; }
.world.no-text .world-main { grid-template-columns: minmax(0, 1fr); }
.world.no-text .world-side { display: none; }
.world-view { min-width: 0; position: relative; }
.face-wheel { position: absolute; z-index: 40; left: 50%; top: 50%; width: 19rem; height: 19rem; margin: -9.5rem 0 0 -9.5rem; border-radius: 50%;
  background: color-mix(in srgb, var(--surface) 92%, transparent); border: 1px solid var(--line); box-shadow: 0 6px 24px rgba(0,0,0,.35); }
.face-wheel[hidden] { display: none; }
.face-wheel button { position: absolute; width: 2.6rem; height: 2.6rem; margin: -1.3rem 0 0 -1.3rem; padding: 0; border-radius: 50%;
  font-size: 1.5rem; line-height: 1; background: var(--bg); border: 1px solid var(--line); }
.face-wheel button:hover, .face-wheel button:focus-visible { border-color: var(--accent); outline: 2px solid var(--accent); }
.face-wheel .hub { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); font-size: var(--t-xs); color: var(--dim); text-align: center; width: 6rem; pointer-events: none; }
.world:not(.full):not(:fullscreen) .map-stage .map { max-height: 78vh; }
/* beside the view: as tall as it, scrolling within (height 0 so it never
   sets the row's height itself) */
.world-side { align-self: stretch; height: 0; min-height: 100%; display: flex; flex-direction: column; gap: var(--s2); overflow: hidden; }
.side-map { flex: none; }
.side-map[hidden] { display: none; }
.side-map .map { max-height: 20vh; }
.side-place { flex: 0 1 auto; overflow-y: auto; min-height: 3rem; max-height: 35%; }
.world.no-chat .side-place { max-height: none; }
.world-side > .pane { flex: 1 1 0; min-height: 9rem; display: flex; flex-direction: column; }
.world-side .pane-body > p, .world-side .chat-join { margin: 0 0 var(--s1); }
.world-side .chat-say { margin-top: var(--s1); }
.world-side .chat { display: flex; flex-direction: column; flex: 1 1 0; min-height: 0; }
.world-side .chat > div:first-child { display: flex; flex-direction: column; flex: 1 1 0; min-height: 0; }
.world-side .chat-log { height: auto; flex: 1 1 0; min-height: 4rem; }
.world-side .chat > aside { display: none; }
.world-side .pane-body { display: flex; flex-direction: column; flex: 1 1 0; min-height: 0; }
.world-side .chat-join .hint { display: block; font-size: var(--t-xs); }
.world-side .space-list h3 { font-size: var(--t-md); }
/* the HUD: the panel over the view's right side, see-through */
.world.hud .world-main { grid-template-columns: minmax(0, 1fr); }
.world.hud .world-side { position: absolute; top: var(--s2); right: var(--s2); bottom: var(--s2); width: min(var(--side), 45%); height: auto; min-height: 0;
  padding: var(--s2); z-index: 6; border: 1px solid var(--line); border-radius: var(--radius);
  background: color-mix(in srgb, var(--bg) 82%, transparent); backdrop-filter: blur(3px); box-sizing: border-box; }
.world.hud .chat-log { background: transparent; }
/* full screen: the whole frame, the view filling what the bar leaves */
.world:fullscreen, .world.full { position: fixed; inset: 0; z-index: 50; display: flex; flex-direction: column; padding: 0 var(--s3) var(--s2); box-sizing: border-box; overflow: hidden; }
body:has(.world.full) { overflow: hidden; }
.world:fullscreen .world-main, .world.full .world-main { flex: 1 1 0; min-height: 0; align-items: stretch; grid-template-rows: minmax(0, 1fr); }
.world:fullscreen .world-view, .world.full .world-view { display: flex; flex-direction: column; min-height: 0; }
.world:fullscreen .map-stage, .world.full .map-stage { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; }
.world:fullscreen .map-stage .map, .world.full .map-stage .map { flex: 1 1 0; min-height: 0; height: 100%; }
.world:fullscreen .map-stage .build-panel, .world.full .map-stage .build-panel { max-height: 40%; overflow: auto; }
.world:fullscreen .space-3d, .world.full .space-3d { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; }
.world:fullscreen .space-3d .stage, .world.full .space-3d .stage { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; }
.world:fullscreen .space-3d .view, .world.full .space-3d .view { flex: 1 1 0; min-height: 0; overflow: hidden; }
.world:fullscreen .space-3d .build-panel, .world.full .space-3d .build-panel { max-height: 40%; overflow: auto; }
.world .world-view .map-stage[hidden], .world .world-view .space-3d[hidden] { display: none; }
/* the interface window (a node terminal's): under the view, over it in
   full screen */
.world-view { position: relative; }
.iface-window { margin-top: var(--s2); padding: var(--s2) var(--s3); border: 1px solid var(--line); border-radius: var(--radius); background: var(--bg); max-height: 70vh; overflow: auto; }
.iface-window[hidden] { display: none; }
.iface-window h3 { display: flex; justify-content: space-between; align-items: center; gap: var(--s2); margin: 0 0 var(--s1); }
.iface-tabs { display: flex; flex-wrap: wrap; gap: var(--s1); margin: var(--s2) 0; border-bottom: 1px solid var(--line); }
.iface-tabs [role=tab] { border-bottom-left-radius: 0; border-bottom-right-radius: 0; }
.iface-tabs [role=tab][aria-selected=true] { background: var(--accent); color: var(--bg); }
.iface-table { border-collapse: collapse; margin: var(--s1) 0; }
.iface-table th, .iface-table td { text-align: left; padding: 2px var(--s2); border-bottom: 1px solid var(--line); }
.iface-window details { margin: 2px 0 2px var(--s2); }
/* a thing's own panel, lent to a tab: the window has the title and Close */
.iface-window .space-object > h3 { display: none; }
.world:fullscreen .iface-window, .world.full .iface-window { position: absolute; inset: var(--s3); margin: 0; max-height: none; z-index: 30; }
/* a view someone made, in its frame (H42 step 2, web/view_frame.js) */
.space-view iframe.view-frame { display: block; width: 100%; height: min(70vh, 640px); border: 0; background: #101018; }
.world:fullscreen .space-view iframe.view-frame, .world.full .space-view iframe.view-frame { flex: 1 1 0; height: auto; min-height: 0; }
.views-menu { margin: var(--s2) 0; padding: var(--s2) var(--s3); border: 1px solid var(--line); border-radius: var(--radius); max-width: 34rem; }
.views-menu[hidden] { display: none; }
.views-menu ul { list-style: none; margin: var(--s1) 0; padding: 0; }
.views-menu li { margin: var(--s1) 0; }
.views-menu li button { text-align: left; }
.views-menu .view-acts { font-size: var(--t-xs); }
@media (max-width: 60rem) {
  .world-main { grid-template-columns: minmax(0, 1fr); }
  .world.hud .world-side { top: auto; left: var(--s2); width: auto; height: 50%; }
  .world:fullscreen .world-main, .world.full .world-main { grid-template-rows: minmax(0, 1fr) auto; }
  .world:fullscreen .world-side, .world.full .world-side { height: 40vh; }
  /* under the view, flowing with the page (not in full screen or the HUD) */
  .world.flow .world-side { height: auto; min-height: 0; overflow: visible; }
  .world.flow .side-place { max-height: none; overflow: visible; }
  .world.flow .world-side > .pane, .world.flow .world-side .chat, .world.flow .world-side .chat > div:first-child, .world.flow .world-side .pane-body { flex: none; min-height: 0; }
  .world.flow .world-side .chat-log { flex: none; height: 14rem; }
  .world.flow .side-map .map { max-height: 22vh; }
}
/* in a box (the HUD, full screen): the chat keeps its room, the map smaller */
.world.hud .side-map .map, .world.full .side-map .map, .world:fullscreen .side-map .map { max-height: 16vh; }
.world.hud .side-place, .world.full .side-place, .world:fullscreen .side-place { max-height: 35%; }
.world.hud .chat-join .hint { display: none; }
`;

//  What a page puts in the world's frame besides the map: |side|, below
//  the place's text in the side panel (the chat, on /space); |panel|, the
//  person card (moderation_page.ts), by the people here; |menu| and |help|,
//  more in the menu
export interface WorldParts {
    side?: string;
    panel?: string;
    menu?: string;
    help?: string;
}

//  The world (design pass step 2, ui_audit.md): one frame, which is what
//  goes full screen. A bar on top (the place, 2D or 3D, voice, Build and a
//  menu with the rest), the view, and beside it, or over it as a HUD, the
//  text panel: the place's text, who is here, the chat, and in 3D the map.
//  Nothing but the build bar over the view.
//  listHtml: who is around, from the server, for when the script can't run
//  |voice|: whether the hub has voice in places (voice.ts), for its bar
export function mapPane(listHtml: string, voice = false, opts: WorldParts = {}): string {
    return `<style>
${WorldCss}
.map { width: 100%; height: auto; display: block; border: 1px solid var(--line); border-radius: 4px; -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }
.map text { fill: var(--fg); font: calc(13px * var(--mt, 1)) ui-monospace, Consolas, monospace; }
.map .place rect, .map .place circle.hub { fill: var(--bg); stroke: var(--accent); stroke-width: 1.5; }
.map .place.off rect { stroke: var(--line); stroke-dasharray: 4 3; }
.map .place.off text { fill: var(--dim); }
.map .place.go { cursor: pointer; }
.map .place.go:hover rect, .map .place.go:focus rect { stroke-width: 3; }
.map .place:focus { outline: none; }
.map .names text { fill: var(--dim); font-size: calc(12px * var(--mt, 1)); }
.map .names text.you { fill: var(--accent); font-weight: bold; }
.map circle.dot { fill: var(--accent); }
.map circle.dot.you { stroke: var(--fg); stroke-width: 2; }
.map .mob rect { fill: var(--bg); stroke: var(--accent); stroke-width: 1.5; }
.map polygon.facing { fill: var(--accent); }
.map polygon.facing.you { fill: var(--fg); }
.map ellipse.shadow { fill: var(--fg); opacity: 0.18; }
.map .built rect { fill: var(--bg); stroke: var(--dim); stroke-width: 1.5; }
.map .built.rough rect { stroke-dasharray: 3 2; }
.map .built polygon.footprint { fill: none; stroke: var(--dim); stroke-width: 1; stroke-dasharray: 4 3; }
.map .built polygon.partition { fill: var(--fg); fill-opacity: .55; stroke: var(--fg); stroke-width: 1; }
.map .built polygon.partition.window { fill-opacity: .15; stroke-dasharray: 3 2; }
.map .built.glow rect { stroke: var(--warn); stroke-width: 3; filter: drop-shadow(0 0 4px var(--warn)); }
.map .built.dark rect { opacity: .55; }
.map .built.draft { opacity: 0.5; }
.map-stage { position: relative; }
.map-stage, .space-3d { --build: var(--person-2); }
.map[hidden] { display: none; }
.map-stage.building .map { outline: 5px solid var(--build); outline-offset: -5px; }
.build-bar { display: flex; flex-direction: column; gap: var(--s1); margin: 0 0 var(--s1); padding: var(--s1) var(--s2); border-left: 5px solid var(--build); background: var(--surface); font-size: var(--t-sm); }
.build-groups { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2) var(--s4); }
.bgroup { display: inline-flex; flex-wrap: wrap; align-items: center; gap: var(--s1); }
.bgroup[hidden] { display: none; }
.bgroup .blabel { color: var(--dim); font-size: var(--t-xs); text-transform: uppercase; letter-spacing: .06em; margin-right: var(--s1); }
.bgroup.bend { margin-left: auto; }
.build-bar .tools { display: inline-flex; flex-wrap: wrap; gap: var(--s1); }
.build-room { margin: var(--s1) 0 0; padding: var(--s2) var(--s3); border-left: 5px solid var(--build); background: var(--surface); font-size: var(--t-sm); }
.build-room[hidden] { display: none; }
.build-room label.surface { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2); margin: var(--s1) 0; }
.build-room h3 { margin: 0 0 var(--s1); font-size: var(--t-sm); }
.build-bar[hidden], .build-panel[hidden] { display: none; }
.build-bar .said { margin: 0; }
.build-bar .said.refused { color: var(--warn); font-weight: bold; }
/* a question in the bar (a name to give): only it while it's asked */
.build-bar.asking > :not(.ask) { display: none; }
.build-bar .ask { display: flex; flex-wrap: wrap; align-items: center; gap: .3rem .5rem; flex: 1 1 100%; margin: 0; }
.build-bar .ask[hidden] { display: none; }
.build-bar .ask input { flex: 1 1 10rem; min-width: 8rem; font: inherit; padding: .2rem .4rem; }
.build-bar button, .build-panel button { margin: 0; padding: .1rem .5rem; font-size: .8rem; }
.build-bar button[aria-pressed="true"] { background: var(--build); border-color: var(--build); color: var(--bg); }
.build-bar button.kit { border-style: dashed; }
.build-panel { margin: var(--s1) 0 0; padding: var(--s2) var(--s3) 0; border-left: 5px solid var(--build); background: var(--surface); font-size: var(--t-sm); max-height: 60vh; overflow-y: auto; }
.build-panel > h3 { margin: 0; font-size: var(--t-md); }
.build-panel details.bsec { border-top: 1px solid var(--line); padding: var(--s1) 0; }
.build-panel details.bsec > summary { cursor: pointer; color: var(--accent); font-weight: 600; padding: var(--s1) 0; }
.build-panel .foot { position: sticky; bottom: 0; display: flex; flex-wrap: wrap; gap: var(--s2); margin: var(--s2) calc(-1 * var(--s3)) 0; padding: var(--s2) var(--s3); background: var(--surface); border-top: 1px solid var(--line); }
.build-panel .foot .danger { margin-left: auto; }
.build-panel label { display: block; margin: .2rem 0; }
.build-panel input, .build-panel textarea { width: 100%; box-sizing: border-box; font: inherit; }
.build-panel .gate input[type=number], .build-panel .gate input[type=color] { width: 6em; }
.build-panel .gate input[type=range] { width: 14em; }
.build-panel .row { display: flex; flex-wrap: wrap; gap: .4rem; margin-top: .3rem; }
.build-panel .trio { display: flex; flex-wrap: wrap; gap: .3rem .6rem; align-items: center; margin: .2rem 0; }
.build-panel .trio label { display: inline-flex; gap: .3rem; align-items: center; margin: 0; }
.build-panel .trio input { width: 5.5em; }
.map .built.sel rect { stroke: var(--build); stroke-width: 3; }
.map .turner line { stroke: var(--build); stroke-width: 2; }
.map .feature path { fill: var(--bg); stroke: var(--build); stroke-width: 1.5; }
.map .feature text { fill: var(--dim); font-size: calc(12px * var(--mt, 1)); }
.map .feature.sel path { fill: var(--build); }
.map-stage.building .map .feature, .map-stage.building .map .door { cursor: grab; }
.map .sizer { fill: var(--bg); stroke: var(--build); stroke-width: 2.5; cursor: nwse-resize; }
.map .size-preview { fill: none; stroke: var(--build); stroke-width: 2; stroke-dasharray: 6 4; pointer-events: none; }
.map .turner circle { fill: var(--bg); stroke: var(--build); stroke-width: 2.5; cursor: grab; }
.map-stage.building .map .built { cursor: grab; }
.map-stage.building .map .floor { cursor: crosshair; }
/* a finger drags in build mode rather than scrolling the page (4c) */
.map-stage.building .map { touch-action: none; }
/* the room's name in the middle: taps go through to the floor in build mode */
.map-stage.building .map .place.zone { pointer-events: none; }
.map .grip { fill: transparent; }
.map .built text { fill: var(--dim); font-size: calc(11px * var(--mt, 1)); }
.map .built polygon.facing { fill: var(--dim); }
.map .gate line { stroke: var(--accent); stroke-width: 6; stroke-linecap: round; cursor: pointer; }
.map .gate.window line { stroke-width: 3; stroke-dasharray: 6 4; }
.map .gate line.pair { stroke-width: 1.5; stroke-dasharray: 2 5; }
.map .gate.selected line { stroke: var(--build); }
.map-stage.building .map .gate { cursor: grab; }
.map .gate text { font-size: calc(11px * var(--mt, 1)); fill: var(--accent); }
.map .thing circle { fill: var(--accent); stroke: var(--fg); stroke-width: 1; }
.map .altimeter line { stroke: var(--dim); stroke-width: 3; stroke-linecap: round; }
.map .altimeter text { font-size: calc(11px * var(--mt, 1)); fill: var(--dim); }
.map .altimeter text.you { fill: var(--fg); font-weight: bold; }
.map .altimeter path.pointer { fill: var(--accent); }
.map .altimeter circle.other { fill: var(--fg); opacity: 0.7; }
.map .altimeter rect.opening { fill: var(--accent); opacity: 0.6; }
.map .mob text { font-size: calc(12px * var(--mt, 1)); }
.map image.face { clip-path: circle(50%); }
.map circle.ring { fill: none; stroke: var(--accent); stroke-width: 1.5; }
.map circle.ring.you { stroke: var(--fg); stroke-width: 2.5; }
.map circle.speaking { fill: none; stroke: var(--accent); stroke-width: 2; opacity: .8; }
.voice-bar button[aria-pressed="true"] { font-weight: bold; }
.map line.link { stroke: var(--accent); stroke-opacity: .35; stroke-dasharray: 3 4; }
.map .wires line { stroke-width: 2; stroke-opacity: .85; stroke-linecap: round; }
.map .wires line.seat { stroke-dasharray: 6 3; }
.map .wires .iface { fill: #c8f0ff; fill-opacity: .7; stroke: #fff; stroke-width: 1.5; }
.map .near .wires text { font-size: calc(10px * var(--mt, 1)); paint-order: stroke; stroke: var(--bg); stroke-width: 3px; }
.map image.emblem { image-rendering: pixelated; }
.map .place.off image.emblem { opacity: .5; }
.map .badge rect { fill: var(--bg); stroke: var(--accent); stroke-width: 1; }
.map .badge text { font-size: calc(16px * var(--mt, 1)); dominant-baseline: central; }
.map .badge .symbol { font-size: 32px; }
.map .badge.stale rect { stroke: var(--line); stroke-dasharray: 2 2; }
.map { --bad: var(--danger); }
.map .badge .good { fill: var(--accent); }
.map .badge .warning { fill: var(--caution); }
.map .badge .bad { fill: var(--bad); }
.map .badge .neutral { fill: var(--dim); }
.map .badge rect.track { fill: var(--line); stroke: none; }
.map .badge rect.fill { fill: var(--accent); stroke: none; }
.map .badge.stale text { fill: var(--dim); }
.map .badge:hover rect, .map .badge:focus rect { stroke-width: 2; }
.map .door rect { fill: var(--bg); stroke: var(--accent); stroke-width: 1.5; stroke-dasharray: 6 2; }
.map .door text { font-size: calc(12px * var(--mt, 1)); }
.map .door, .map .step { cursor: pointer; }
.map .portal circle { fill: var(--bg); stroke: var(--accent); stroke-width: 2; stroke-dasharray: 3 3; }
.map .portal text { font-size: calc(12px * var(--mt, 1)); }
.map .portal { cursor: pointer; }
.map .portal.off circle { stroke: var(--line); }
.map .portal:hover circle, .map .portal:focus circle { stroke-width: 3.5; }
.map .mudlink text { font-size: calc(11px * var(--mt, 1)); fill: var(--accent); text-decoration: underline; }
.map .floor { fill: transparent; stroke: var(--line); stroke-dasharray: 2 6; cursor: crosshair; }
.map .door:hover rect, .map .door:focus rect { stroke-width: 3; }
.map .near text { fill: var(--dim); font-size: calc(11px * var(--mt, 1)); }
.map .badge rect.sq { stroke: none; }
.map .badge rect.sq.l { fill: #e9dcc0; } .map .badge rect.sq.d { fill: #a8855e; }
.map .badge rect.sq.l.last { fill: #f2e27c; } .map .badge rect.sq.d.last { fill: #c9ae45; }
.map .badge circle.pw { fill: #fff; stroke: #000; stroke-width: .6; } .map .badge circle.pb { fill: #111; }
.map .badge text.grid { font-size: calc(13px * var(--mt, 1)); }
.space-object { border: 1px solid var(--line); border-radius: 6px; padding: .4rem .8rem; margin: .5rem 0; }
.map .nodemark rect { fill: var(--bg); stroke: var(--accent); stroke-width: 2; }
.map .nodemark.off rect { stroke: var(--dim); stroke-dasharray: 2 2; }
.map .nodemark { cursor: pointer; }
.map .nodemark:hover rect, .map .nodemark:focus rect { stroke-width: 3; }
.map .nodemark.alert rect { stroke: var(--caution); }
.map .nodemark .alertdot { fill: var(--caution); }
.space-node .node-files { max-height: 26rem; overflow-y: auto; padding-left: 1.2rem; margin: .3rem 0; }
.space-node .node-files li { margin: .25rem 0; }
.space-node .node-files button { margin: 0 0 0 .3rem; padding: .05rem .5rem; font-size: .85rem; }
.space-node .node-files img { max-width: 128px; max-height: 128px; border: 1px solid var(--line); margin-top: .2rem; }
.space-node .node-files pre { max-height: 16rem; overflow: auto; white-space: pre; font: .8rem/1.2 ui-monospace, Consolas, monospace; }
.space-node .node-sites { padding-left: 1.2rem; margin: .3rem 0; }
.space-node .node-sites > li { margin: .5rem 0; }
.space-node .node-sites ul { padding-left: 1.1rem; margin: .2rem 0; }
.space-node .node-sites img { max-width: 100%; max-height: 240px; border: 1px solid var(--line); margin-top: .2rem; }
.space-object h3 { margin: .2rem 0; font-size: 1rem; }
.ground-track { display: block; width: 100%; height: auto; border-radius: 4px; background: #000; margin: .3rem 0; }
.ground-track text { font: 9px system-ui, sans-serif; fill: #fff; paint-order: stroke; stroke: #000; stroke-width: 2px; }
.space-object h3 button { margin-left: .5rem; padding: .1rem .6rem; font-size: .85rem; }
.space-object form { margin: .3rem 0; }
.space-object form label { margin-right: .5rem; }
.space-object .grid-tools { margin: .3rem 0; font-size: .9rem; }
.space-object .grid-clocks { margin: .3rem 0; font: 1rem ui-monospace, Consolas, monospace; }
.space-object .grid-moves { margin: .3rem 0; max-height: 4.5em; overflow-y: auto; font: .85rem/1.5 ui-monospace, Consolas, monospace; }
.chessboard button { all: unset; box-sizing: border-box; display: flex; align-items: center; justify-content: center;
  width: 100%; height: 100%; cursor: pointer; touch-action: none; user-select: none; }
.chessboard button:focus-visible { outline: 3px solid var(--accent); outline-offset: -3px; }
.chessboard td.picked { box-shadow: inset 0 0 0 3px var(--accent); }
.map .place:focus, .map .door:focus { outline: none; }
/* the map's items, focused from the keyboard: a glow in the accent, seen at any size (H44 step 4) */
.map [tabindex]:focus-visible { outline: none; filter: drop-shadow(0 0 2px var(--accent)) drop-shadow(0 0 4px var(--accent)); }
/* the label modes on the map (Nearby shows all: the map is the whole place) */
.map[data-labels="off"] text, .map[data-labels="people"] text:not(.lbl-person) { display: none; }
.menu-labels label { display: inline; margin: 0 var(--s1) 0 0; }
.space-list .objects { margin: -.4rem 0 .6rem; }
.space-units { margin: .3rem 0; }
.space-by { margin: .3rem 0; font-weight: bold; }
.space-3d { position: relative; }
.space-3d .stage { position: relative; background: var(--bg); }
.space-3d .view { position: relative; }
.space-3d .stage.building canvas, .space-3d .stage.building canvas:focus { outline: 5px solid var(--build); outline-offset: -5px; }
.space-3d .stage .build-bar { margin: 0; }
.space-3d canvas { display: block; width: 100%; touch-action: none; border: 1px solid var(--line); -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }
.space-3d canvas:focus { outline: 2px solid var(--accent); outline-offset: -2px; }
.space-3d .fps { position: absolute; top: .3rem; right: .5rem; font-size: .75rem; color: var(--dim); }
.space-3d .bench { position: absolute; left: .5rem; right: .5rem; bottom: .5rem; max-height: 80%; overflow: auto; padding: .5rem; background: var(--bg); opacity: .95; border-radius: 4px; }
.space-3d .bench pre { margin: 0 0 .4rem; font-size: .75rem; white-space: pre; overflow-x: auto; }
.space-3d .by { position: absolute; left: .5rem; bottom: .3rem; margin: 0; padding: .1rem .4rem; font-size: .85rem; background: var(--bg); opacity: .85; }
.screen-view { position: absolute; inset: 0; z-index: 20; background: #000; cursor: pointer; }
body > .screen-view { position: fixed; z-index: 60; }
.screen-view .screen-canvas { display: block; width: 100%; height: 100%; object-fit: contain; }
.screen-view button { position: absolute; top: .5rem; right: .5rem; }
.space-3d .told { position: absolute; top: 2.2rem; left: 50%; transform: translateX(-50%); max-width: 80%; margin: 0; padding: .3rem .6rem; font-size: .9rem; background: var(--bg); opacity: .9; border-radius: 4px; }
.space-3d .credit { position: absolute; right: .5rem; bottom: .3rem; margin: 0; padding: .1rem .4rem; font-size: .75rem; color: var(--dim); background: var(--bg); opacity: .85; }
.space-3d > .bar { display: none; }
.space-list h3 { margin: .2rem 0; font-size: 1rem; }
.space-list h3 button { margin: 0 0 0 .5rem; padding: .1rem .6rem; font-size: .85rem; }
.space-list p { margin: .2rem 0 .6rem; }
</style>
<div id="world" class="world${opts.side ? '' : ' no-chat'}">
<div class="world-bar">
<span id="map-status" class="world-status dim" role="status">Connecting…</span>
<details class="drop places-drop" id="places-drop" hidden><summary id="places-now">Places</summary>
<div class="drop-body"><p class="space-places" id="space-places"></p></div></details>
<span class="space-switch seg" id="space-switch" role="group" aria-label="View" hidden>
<button type="button" id="view-2d" aria-pressed="true">2D</button>
<button type="button" id="view-3d" aria-pressed="false">3D</button>
<button type="button" id="view-other" aria-pressed="false" aria-haspopup="true" aria-expanded="false">Views</button></span>
<div id="views-menu" class="views-menu" hidden>
<p class="dim">Views others made, each in a frame of its own: it sees what you see, and can do only what it says it does.</p>
<ul id="views-list"></ul>
<label>Try a view from your device (a .zip) <input type="file" id="view-file" accept=".zip,application/zip"></label>
<label><input type="checkbox" id="view-own-theme"> Keep my own page theme when a view brings one</label>
<p id="views-said" class="dim" aria-live="polite"></p>
</div>
<span class="voice-bar" id="voice-bar" hidden${voice ? ' data-voice="on"' : ''}><button type="button" id="voice-on" aria-pressed="false">Voice</button>
<button type="button" id="voice-mic" aria-pressed="false" hidden title="Your mic on or off; or hold the Talk key (Z, unless you changed it in Controls)">Mic</button> <span id="voice-talk" class="dim" hidden></span>
<button type="button" id="voice-retry" class="small" hidden>Try again</button> <span id="voice-said" class="dim" role="status"></span></span>
<button type="button" id="build-btn" class="build-btn" aria-pressed="false" hidden>Build</button>
<details class="drop world-menu" id="world-menu"><summary>Menu</summary>
<div class="drop-body">
<h2 class="sr">Menu</h2>
<h3>Show</h3>
<p class="menu-checks"><label><input type="checkbox" id="show-text" checked> The text panel</label>
<label><input type="checkbox" id="show-map" checked> The map beside the 3D view</label>
<label><input type="checkbox" id="show-hud"> Over the view (HUD)</label></p>
<p class="menu-labels"><label for="show-labels">Labels (L)</label> <select id="show-labels"><option value="all">All</option><option value="near">Nearby</option><option value="people">People only</option><option value="off">Off</option></select>
<label for="label-size">Label size</label> <select id="label-size"><option value="s">Small</option><option value="m" selected>Medium</option><option value="l">Large</option></select></p>
<p><button type="button" id="world-full" aria-pressed="false" title="Full screen (V)">Full screen</button>
<button type="button" id="face-open" title="Faces and emoji (R)">Faces and emoji</button></p>
<div id="menu-2d"><h3>The map</h3><div class="menu-tools"><button type="button" id="map-wires" aria-pressed="false" title="Show the room's connections: each thing a node drives wired to the room's node interface, in its node's colour, and players' chairs to their game in gold (always shown at Debug)">Wires</button>
<button type="button" id="map-debug" aria-pressed="false" title="The Debug view: the wires, each named, and who made each model (the 3D view's Detail: Debug)">Debug</button></div></div>
<div id="menu-3d" hidden><h3>The 3D view</h3><div id="menu-tools" class="menu-tools"></div></div>
<details id="room-sound" class="room-sound" hidden><summary>Room sound</summary>
<div id="room-sound-ctl"></div></details>
<details class="menu-help"><summary>How to move</summary><div id="menu-help-3d"></div>${MapHint}${opts.help ?? ''}</details>
${opts.menu ?? ''}</div></details>
</div>
<p id="place-sound" class="place-sound warn" role="status" hidden></p>
<div class="world-main">
<div class="world-view">
<div id="map-stage" class="map-stage">
<div id="build-bar" class="build-bar" hidden><p class="said" id="build-said" role="status"></p>
<div class="build-groups">
<span class="bgroup" role="group" aria-labelledby="bg-add"><span class="blabel" id="bg-add">Add</span><span id="build-kinds" class="tools"></span></span>
<span class="bgroup" id="build-gear-group" role="group" aria-labelledby="bg-gear" hidden><span class="blabel" id="bg-gear">Tools</span><span id="build-gear" class="tools"></span></span>
<span class="bgroup" role="group" aria-labelledby="bg-change"><span class="blabel" id="bg-change">Change</span><span id="build-tools" class="tools"></span></span>
<span class="bgroup bend"><button type="button" id="build-undo">Undo</button><button type="button" id="build-conflicts" hidden>Conflicts</button>
<button type="button" id="build-share" hidden>Share</button><button type="button" id="build-team" hidden>Team</button><button type="button" id="build-publish" hidden>Publish</button>
<button type="button" id="build-discard" class="danger" hidden>Discard</button><button type="button" id="build-done" class="primary" title="Leave build mode: clicks walk again">Done building</button></span>
</div>
<form id="build-ask" class="ask" hidden><span id="build-ask-label"></span><span id="build-ask-fields" class="ask"></span>
<button type="submit">OK</button><button type="button" id="build-ask-cancel">Cancel</button></form></div>
<svg id="map" class="map" viewBox="0 0 800 520" role="application" aria-roledescription="map" aria-label="Map of the common space" hidden></svg>
<section id="build-panel" class="build-panel" aria-label="The thing selected" hidden></section></div>
<div id="space-3d" class="space-3d" hidden></div>
<div id="space-view" class="space-3d space-view" hidden></div>
<section id="iface-window" class="iface-window" aria-label="Its interface" hidden></section>
<div id="face-wheel" class="face-wheel" role="menu" aria-label="Faces and emoji" hidden></div>
</div>
<aside id="world-side" class="world-side" aria-label="The place in words">
<h2 class="sr">The place in words</h2>
<div id="side-map" class="side-map" hidden></div>
<div class="side-place">
<section id="people-here" class="people-here" aria-label="People here" hidden><ul id="people-list" class="people-list"></ul></section>
${opts.panel ?? ''}
<p class="space-by" id="space-by" role="status" hidden></p>
<section id="space-object" class="space-object" aria-label="A live object" hidden></section>
<section id="space-node" class="space-object space-node" aria-label="Your node" hidden></section>
<div id="space-list" class="space-list">${listHtml}</div>
<p id="space-news" class="sr" role="status"></p>
<p class="space-units dim" id="space-units" hidden><label>Temperatures in <select id="units"><option value="c">°C</option><option value="f">°F</option></select></label></p>
</div>
${opts.side ?? ''}
</aside>
</div>
</div>`;
}

export const MapHint = `<p class="hint">Only people who chose to be shown appear here. Open a system from this page and, with being
shown on, others see you there while its window and this page stay open.</p>
<p class="hint">In the world, click the map, then move with W A S D or the arrows (or a game controller), Space to
jump (or go up, where you can fly), C to go down, < and > to turn, F for the status and settings of what you stand by, V for full screen, L for the labels (all, nearby, people only, or none), M for your mic, Y or Enter to the chat, Escape for the Menu; the keys move you without turning you. Click or tap a spot, someone or something to turn and walk there; hold the click or your finger, or press E (on what the pointer is over in 3D, within reach; else what you stand by) to use it: open it, go through it, or face someone; F or a right-click shows its status and settings. Change
them in <a href="/me/controls">Controls</a>.</p>`;

//  The map on its own page. panel: muting and reporting someone
//  (moderation_page.ts); chat: whether there is a chat to link to
export function mapPageBody(listHtml: string, chat: boolean, panel = '', voice = false): string {
    return `${mapPane(listHtml, voice, { panel })}
${chat ? '<p><a href="/space">The whole space</a> · <a href="/space/chat">Chat</a></p>' : ''}
<script src="${MapScriptPath}" defer></script>`;
}

export const MapScript = String.raw`(function () {
${RoomSoundJs}
    'use strict';
    var SpaceVersion = '${Protocols.space.version}';
    var SimplifiedNote = ${JSON.stringify(SimplifiedNote)};
    //  each kind's size box when a thing has none of its own (5b)
    var KindSizes = ${JSON.stringify(KindSizes)}, MaxAnchors = ${MaxAnchors}, Colours = ${JSON.stringify(Colours)}, GrabAhead = ${GrabAhead};
    var NS = 'http://www.w3.org/2000/svg';
    var W = 800, H = 520, MaxNames = 3;
    var byId = function (id) { return document.getElementById(id); };
    var svg = byId('map'), list = byId('space-list'), status = byId('map-status');
    var state = null, you = null, base = null, ws = null, retries = 0, stopped = false, ended = false, retryTimer = null;
    //  the place a watcher chose to look at (someone in the world sees theirs)
    var chosen = null;
    //  boards opened from this page: { name, win }, the latest last
    var opened = [];
    //  The map's words kept readable when it's drawn small (a phone): their
    //  sizes are in the map's own units, so scaled up as the map is scaled
    //  down, to about 95% of their size on screen, at most 2.6 times
    function textScale() {
        var w = svg.getBoundingClientRect().width;
        if (w > 0) { svg.style.setProperty('--mt', String(Math.min(2.6, Math.max(1, 0.95 * W / w)).toFixed(2))); }
    }
    if (window.ResizeObserver) { new ResizeObserver(textScale).observe(svg); }

    function setStatus(text) { status.textContent = text; }
    function el(name, attrs, text) {
        var e = document.createElementNS(NS, name);
        for (var k in attrs) { e.setAttribute(k, String(attrs[k])); }
        if (text !== undefined) { e.textContent = text; }
        return e;
    }
    //  a look's picture for the map (build_asset_levels step 5): from the
    //  hub's own address only; null where its maker gave none
    function iconOf(e) {
        var u = e && e.model && e.model.icon && e.model.icon.url;
        return 'string' === typeof u && /^\/assets\/[0-9a-f]{64}$/.test(u) ? u : null;
    }
    function iconImage(href, x, y, size) {
        return el('image', { class: 'icon', href: href, x: x - size / 2, y: y - size / 2, width: size, height: size, preserveAspectRatio: 'xMidYMid meet' });
    }
    function html(name, text, cls) {
        var e = document.createElement(name);
        if (text !== undefined) { e.textContent = text; }
        if (cls) { e.className = cls; }
        return e;
    }
    function clip(text, n) { return text.length > n ? text.slice(0, n - 1) + '…' : text; }

    //  Live objects' values, as words and a symbol: the weather type's WMO
    //  codes, by the lowest code of each kind
    var Skies = [
        [0, 'clear', '☀', '☾'], [1, 'mainly clear', '\u{1F324}', '☾'], [2, 'partly cloudy', '⛅', '☁'],
        [3, 'overcast', '☁', '☁'], [45, 'fog', '\u{1F32B}', '\u{1F32B}'], [51, 'drizzle', '\u{1F326}', '\u{1F327}'],
        [61, 'rain', '\u{1F327}', '\u{1F327}'], [71, 'snow', '❄', '❄'], [80, 'showers', '\u{1F326}', '\u{1F327}'],
        [85, 'snow showers', '\u{1F328}', '\u{1F328}'], [95, 'thunderstorm', '⛈', '⛈']
    ];
    function sky(v) {
        if ('number' !== typeof v.code) { return null; }
        var found = null;
        Skies.forEach(function (s) { if (v.code >= s[0]) { found = s; } });
        return found && { words: found[1], symbol: false === v.isDay ? found[3] : found[2] };
    }
    var units = 'c';
    try { units = 'f' === localStorage.getItem('hub-units') ? 'f' : 'c'; } catch (e) { /* none kept */ }
    //  the 3D view's detail (debug, low, medium, high), kept here for it
    var detail3d = null;
    try { detail3d = localStorage.getItem('hub-detail-3d'); } catch (e) { /* none kept */ }
    //  and its Wires switch (resource_node.md §1.2)
    var wires3d = false;
    try { wires3d = '1' === localStorage.getItem('hub-wires-3d'); } catch (e) { /* none kept */ }
    //  kept for both views: the map beside the 3D view draws them too
    function setWires(on) {
        wires3d = !!on;
        try { localStorage.setItem('hub-wires-3d', on ? '1' : '0'); } catch (e) { /* this page only */ }
        mapTools();
        if (state) { draw(); }
    }
    //  when the 3D view's frames were slow enough here that it stepped down
    //  to Low, kept on this device a month: after two, it starts there. A
    //  Detail the person picks clears it
    var SlowKept = 30 * 24 * 3600 * 1000;
    function slowTimes() {
        try {
            var had = JSON.parse(localStorage.getItem('hub-detail-slow') || '[]'), now = Date.now();
            return Array.isArray(had) ? had.filter(function (t) { return 'number' === typeof t && t <= now && now - t < SlowKept; }) : [];
        } catch (e) { return []; }
    }
    function detailFound() { return slowTimes().length >= 2 ? 'low' : null; }
    function foundSlow() {
        try { localStorage.setItem('hub-detail-slow', JSON.stringify(slowTimes().concat(Date.now()).slice(-2))); } catch (e) { /* none kept */ }
    }
    function setDetail(d) {
        var was = detail3d;
        detail3d = d;
        try { localStorage.removeItem('hub-detail-slow'); } catch (e) { /* none kept */ }
        try { if (d) { localStorage.setItem('hub-detail-3d', d); } else { localStorage.removeItem('hub-detail-3d'); } } catch (e) { /* this page only */ }
        mapTools();
        if (state && ('debug' === was) !== ('debug' === d)) { draw(); }
    }
    //  the map's own Wires and Debug (the 3D view's Detail: Debug); Debug
    //  off puts back the detail chosen before it, else none (the 3D view's
    //  own choice)
    var detailBefore = null;
    function mapTools() {
        var w = byId('map-wires'), d = byId('map-debug');
        if (w) { w.setAttribute('aria-pressed', wires3d ? 'true' : 'false'); }
        if (d) { d.setAttribute('aria-pressed', 'debug' === detail3d ? 'true' : 'false'); }
    }
    //  the wires' colours and where the room's node interface is, as the
    //  3D view has them (web/wire_plan.js): fetched when first drawn
    var wirePlan = null, wirePlanAsked = false;
    //  a place's shape (web/room_shape.js), fetched when a place not a
    //  rectangle is first drawn; a rectangle's walls are worked out here
    var roomShape = null, roomShapeAsked = false;
    function shaped(zone) {
        var size = zone && zone.layout && zone.layout.size;
        if (!size || !size.shape || 'rectangle' === size.shape) { return null; }
        if (!roomShape) {
            if (!roomShapeAsked) {
                roomShapeAsked = true;
                import('/web/room_shape.js').then(function (m) { roomShape = m; draw(); }).catch(function () { roomShapeAsked = false; });
            }
            return null;
        }
        return roomShape.outlineOf(size);
    }
    //  A spot |at| along a place's |wall| from its middle, and the wall's
    //  outward normal |n| and its way along |t|; null until its shape is here
    function wallSpot(zone, wall, at) {
        var size = zone.layout.size, o = shaped(zone);
        if (o) { return o.has(wall) ? o.spot(wall, at) : null; }
        if (size.shape && 'rectangle' !== size.shape) { return null; }
        var hx = size.x / 2, hz = size.z / 2;
        var p = 'north' === wall ? { x: at, z: -hz, n: { x: 0, z: -1 } } : 'south' === wall ? { x: at, z: hz, n: { x: 0, z: 1 } }
            : 'east' === wall ? { x: hx, z: at, n: { x: 1, z: 0 } } : 'west' === wall ? { x: -hx, z: at, n: { x: -1, z: 0 } } : null;
        if (p) { p.t = { x: -p.n.z, z: p.n.x }; }
        return p;
    }
    function wiresShown() { return wires3d || 'debug' === detail3d; }
    //  A room's wires on the map (resource_node.md §1.2), under what's in
    //  it: from each wired thing (|placed|: where each was drawn, by id) to
    //  the room's node interface, a mark on its wall, or to what it's wired
    //  to (a person's deck, a game's table); named at Debug
    function drawWires(g, zone, placed) {
        if (!wiresShown() || !state.links) { return; }
        if (!wirePlan) {
            if (!wirePlanAsked) {
                wirePlanAsked = true;
                import('/web/wire_plan.js').then(function (m) { wirePlan = m; draw(); }).catch(function () { wirePlanAsked = false; });
            }
            return;
        }
        var P = wirePlan, debug = 'debug' === detail3d, here = [];
        state.links.forEach(function (l) { if (l.zone === zone.id) { here.push(l); } });
        if (!here.length) { return; }
        //  the interface's place, worked out as the 3D view does: by all
        //  that's wired to it, clear of the ways through and what's built
        var others = [];
        state.entities.forEach(function (t) { if ('built' === t.type && t.zone === zone.id && t.at) { others.push(t.at); } });
        var things = here.map(function (l) { return placed[l.from]; }).filter(Boolean).map(function (p) { return p.m; });
        //  (kept inside the map: a wall may be its very edge)
        var iq = project(zone, P.ifaceSpot(zone, P.waysOf(zone), 0, things, others));
        iq = { x: Math.max(8, Math.min(W - 8, iq.x)), y: Math.max(8, Math.min(H - 8, iq.y)) };
        var layer = el('g', { class: 'wires' }), toIface = false;
        here.forEach(function (l) {
            var a = placed[l.from], iface = /^iface:/.test(l.to), b = iface ? { q: iq } : placed[l.to];
            if (!a || !b) { return; }
            toIface = toIface || iface;
            var colour = P.cssColour(P.wireHex(l)), words = P.wireWords(l);
            var line = el('line', { class: l.kind || 'data', x1: a.q.x, y1: a.q.y, x2: b.q.x, y2: b.q.y, style: 'stroke:' + colour });
            line.appendChild(el('title', {}, nearName(zone, l.from) + ' to ' + (iface ? 'the room’s node interface' : nearName(zone, l.to)) + ': ' + words));
            layer.appendChild(line);
            if (debug) {
                //  left of the wire, clear of the names to the right of things
                layer.appendChild(el('text', { x: (a.q.x + b.q.x) / 2 - 8, y: (a.q.y + b.q.y) / 2 + 4, 'text-anchor': 'end', style: 'fill:' + colour }, words));
            }
        });
        if (toIface) {
            var mark = el('circle', { class: 'iface', cx: iq.x, cy: iq.y, r: 6 });
            mark.appendChild(el('title', {}, 'The room’s node interface: every node with something here meets the room here'));
            layer.appendChild(mark);
        }
        g.insertBefore(layer, g.firstChild);
    }
    //  the 3D view's background: 'light' or 'dark', or '' for the page's own
    var backdrop3d = '';
    try { backdrop3d = localStorage.getItem('hub-backdrop-3d') || ''; } catch (e) { /* none kept */ }
    //  the labels in both views (H44 follow-up, 2026-12-18): All, Nearby
    //  (in 3D, those within 10 m; on the map, all), People only, or Off,
    //  in turn with the labels key (L); and their size in 3D. Kept on this
    //  device, as the view's other settings
    var LabelModes = ['all', 'near', 'people', 'off'];
    var LabelNames = { all: 'All', near: 'Nearby', people: 'People only', off: 'Off' };
    var labelsMode = 'all', labelSize = 'm';
    try {
        var keptLabels = localStorage.getItem('hub-labels'), keptSize = localStorage.getItem('hub-label-size');
        if (LabelModes.indexOf(keptLabels) >= 0) { labelsMode = keptLabels; }
        if (['s', 'm', 'l'].indexOf(keptSize) >= 0) { labelSize = keptSize; }
    } catch (e) { /* none kept */ }
    function temperature(v, rounded) {
        if ('number' !== typeof v.temperature) { return ''; }
        var t = 'f' === units ? v.temperature * 9 / 5 + 32 : v.temperature;
        return (rounded ? Math.round(t) : Math.round(t * 10) / 10) + ('f' === units ? '°F' : '°C');
    }
    //  Numbers as the viewer's language writes them; |short|, as 1.2K
    function num(n, short) {
        try {
            return new Intl.NumberFormat(undefined, short ? { notation: 'compact', maximumFractionDigits: 1 } : { maximumFractionDigits: 2 }).format(n);
        } catch (e) { return String(n); }
    }
    //  where a gauge's value is in its range, 0 to 1
    function share(v) {
        var min = 'number' === typeof v.min ? v.min : 0, max = 'number' === typeof v.max ? v.max : 100;
        return 'number' === typeof v.value && max > min ? Math.min(1, Math.max(0, (v.value - min) / (max - min))) : null;
    }
    //  One type's values in words (build_value_types.md §2.1)
    function words(kind, v) {
        var parts = [], w;
        if ('weather' === kind) {
            var s = sky(v);
            if (s) { parts.push(s.words); }
            if (temperature(v)) { parts.push(temperature(v)); }
        } else if ('counter' === kind) {
            if ('number' === typeof v.value) {
                parts.push((v.label ? v.label + ' ' : '') + num(v.value) + (v.unit ? ' ' + v.unit : ''));
            }
        } else if ('status' === kind) {
            w = [v.text, v.state && 'neutral' !== v.state ? '(' + v.state + ')' : ''].filter(Boolean).join(' ');
            if (w) { parts.push(w); }
        } else if ('gauge' === kind) {
            if (null !== share(v)) {
                parts.push((v.label ? v.label + ' ' : '') + num(v.value) + (v.unit ? ' ' + v.unit : '') +
                    ' of ' + num('number' === typeof v.min ? v.min : 0) + ' to ' + num('number' === typeof v.max ? v.max : 100));
            }
        } else if ('price' === kind) {
            if ('number' === typeof v.amount) {
                w = (v.label ? v.label + ' ' : '') + num(v.amount) + (v.currency ? ' ' + v.currency : '');
                if ('number' === typeof v.change) {
                    w += ', ' + (v.change < 0 ? 'down ' : 'up ') + num(Math.abs(v.change)) + '%' + (v.period ? ' over ' + v.period : '');
                }
                parts.push(w);
            }
        } else if ('chess' === kind) {
            if (v.white || v.black) {
                parts.push((v.white || 'no one') + ' (white) against ' + (v.black || 'no one') + ' (black)');
            }
            if ('number' === typeof v.moves && v.moves > 0) { parts.push(num(v.moves) + (1 === v.moves ? ' move made' : ' moves made')); }
        }
        return parts;
    }
    //  A board's own type's values in words (build_board_types.md §4): each
    //  field set, its label, value and unit, in the type's order
    //  |short|, for a badge: numbers as 1.2K, a time as its hour and minute
    function fieldText(f, x, short) {
        if ('boolean' === typeof x) { return x ? 'yes' : 'no'; }
        if ('number' === typeof x) { return num(x, short) + (f.unit ? ' ' + f.unit : ''); }
        if (/^\d{4}-\d\d-\d\dT/.test(x)) {
            return short ? new Date(x).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : new Date(x).toLocaleString();
        }
        return String(x);
    }
    function boardWords(t, v) {
        return (t.fields || []).filter(function (f) { return undefined !== v[f.name]; }).map(function (f) {
            return f.label + ' ' + fieldText(f, v[f.name]);
        });
    }
    //  An object's values as a sentence, for its badge's title and the list:
    //  each of its types, the first first
    function describe(o) {
        //  a built thing: as the hub says it
        if ('built' === o.type) { return [o.said || o.title, o.description || ''].join(' ').trim(); }
        //  one not run here (static, or waiting for its board's compute):
        //  why, in place of its values
        if (o.note) { return o.title + ': ' + o.note; }
        var parts = o.boardType ? boardWords(o.boardType, o.values || {}) : words(o.kind, o.values || {});
        var others = o.boardTypes || {};
        //  a shared type a board type shows as is said in the board type's
        //  own words already (build_board_types.md §8)
        var said = [o.boardType].concat(Object.keys(others).map(function (k) { return others[k]; }))
            .map(function (t) { return t && t.showsAs; }).filter(Boolean);
        (o.kinds || []).slice(1).forEach(function (k) {
            if (others[k]) { parts = parts.concat(boardWords(others[k], (o.more || {})[k] || {})); }
            else if (said.indexOf(k) < 0) { parts = parts.concat(words(k, (o.more || {})[k] || {})); }
        });
        var text = o.title + (parts.length ? ': ' + parts.join(', ') : ': no reading yet');
        if (o.stale && o.updatedAt) { text += ' (not updated since ' + new Date(o.updatedAt).toLocaleString() + ')'; }
        var credit = (o.look && o.look.credit || []).map(function (c) { return c.text; }).join('; ');
        return credit ? text + '. ' + credit : text;
    }
    //  An object's badge, for its first type: a symbol, twice the size of
    //  its text (its class giving a status's colour), the text, and a
    //  gauge's bar
    //  a mob not run here, said so after its name
    function still(o) { return o.note ? ('waiting' === o.runs ? ' (waiting)' : ' (static)') : ''; }
    function badgeParts(o) {
        if (o.note) { return { symbol: '', text: 'waiting' === o.runs ? 'Waiting' : 'Static' }; }
        var v = o.values || {};
        //  a board type that shows as a shared type has that type's badge
        var as = o.boardType && o.boardType.showsAs;
        if (as && o.more && o.more[as]) {
            return badgeParts({ title: o.title, kind: as, values: o.more[as] });
        }
        if ('weather' === o.kind) {
            var s = sky(v);
            return { symbol: s ? s.symbol : '', text: temperature(v, true) || (s ? '' : '…') };
        }
        if ('counter' === o.kind && 'number' === typeof v.value) {
            return { symbol: '', text: clip(num(v.value, true) + (v.unit ? ' ' + v.unit : ''), 9) };
        }
        if ('status' === o.kind && (v.text || v.state)) {
            return { symbol: '●', cls: v.state || 'neutral', text: clip(v.text || v.state, 6) };
        }
        if ('gauge' === o.kind && null !== share(v)) {
            return { symbol: '', text: clip(num(v.value, true) + (v.unit ? ' ' + v.unit : ''), 9), bar: share(v) };
        }
        if ('price' === o.kind && 'number' === typeof v.amount) {
            var move = 'number' === typeof v.change && v.change ? v.change : 0;
            return { symbol: move > 0 ? '▲' : move < 0 ? '▼' : '', cls: move > 0 ? 'good' : move < 0 ? 'bad' : '', small: true, text: clip(num(v.amount, true), 7) };
        }
        if ('chess' === o.kind && v.state) {
            var side = 'black' === v.turn ? 'Black' : 'White';
            var said = { waiting: 'Open', playing: side, check: side + '+', checkmate: 'Mate', stalemate: 'Draw', draw: 'Draw',
                resigned: '0-1' === v.result ? '0–1' : '1–0', timeout: '0-1' === v.result ? '0–1' : '1–0' }[v.state];
            return { symbol: '♞', cls: 'check' === v.state ? 'warning' : '', text: said || '…' };
        }
        if (o.boardType) {
            var first = (o.boardType.fields || []).filter(function (f) { return undefined !== v[f.name]; })[0];
            if (first) { return { symbol: '', text: clip(fieldText(first, v[first.name], true), 9) }; }
        }
        return { symbol: '', text: o.kind && Object.keys(v).length ? clip(o.title, 8) : '…' };
    }
    //  The grid look (build_object_actions.md §6.3): a board drawn from an
    //  object's values. A chess position's squares from its FEN, rank 8
    //  first and a to h, '' where empty; null if it isn't one
    var FenRe = /^([pnbrqkPNBRQK1-8]{1,8}\/){7}[pnbrqkPNBRQK1-8]{1,8} [wb] /;
    function gridSquares(o) {
        var v = o.values || {};
        if ('chess' !== o.kind || 'string' !== typeof v.board || !FenRe.test(v.board)) { return null; }
        var out = [], ranks = v.board.split(' ')[0].split('/');
        for (var i = 0; i < 8; i++) {
            var row = [];
            ranks[i].split('').forEach(function (c) {
                if (/\d/.test(c)) { for (var n = 0; n < +c; n++) { row.push(''); } } else { row.push(c); }
            });
            if (8 !== row.length) { return null; }
            out = out.concat(row);
        }
        return out;
    }
    function isGrid(o) { return !!(o.look && 'grid' === o.look.kind && gridSquares(o)); }
    function squareName(i) { return 'abcdefgh'.charAt(i % 8) + (8 - Math.floor(i / 8)); }
    //  the squares of a move said as e2e4, by index
    function moveSquares(text) {
        var m = /^([a-h])([1-8])([a-h])([1-8])/.exec(text || '');
        if (!m) { return []; }
        return [(8 - m[2]) * 8 + 'abcdefgh'.indexOf(m[1]), (8 - m[4]) * 8 + 'abcdefgh'.indexOf(m[3])];
    }
    var PieceGlyphs = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
    var PieceNames = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
    function isWhite(c) { return !!c && c !== c.toLowerCase(); }
    function squareSaid(squares, i) {
        var c = squares[i];
        return squareName(i) + (c ? ', ' + (isWhite(c) ? 'white ' : 'black ') + PieceNames[c.toLowerCase()] : '');
    }
    //  a drag from one square to another as the chessboard takes it,
    //  e2e4: a pawn reaching the last rank becomes |promote| (q, r, b, n)
    function moveText(squares, from, to, promote) {
        var c = squares[from];
        if (!c || from === to) { return null; }
        var last = 'P' === c ? to < 8 : 'p' === c ? to >= 56 : false;
        return squareName(from) + squareName(to) + (last ? promote || 'q' : '');
    }
    //  a game's moves, numbered from where its record starts: "1. e4 e5 2. Nf3"
    function movesText(v) {
        var moves = 'string' === typeof v.history ? v.history.split(' ').filter(Boolean) : [];
        var from = 'string' === typeof v.from ? v.from.split(' ') : null;
        var n = from ? Math.max(1, +from[5] || 1) : 1, blackFirst = !!from && 'b' === from[1], out = [];
        for (var i = 0; i < moves.length;) {
            if (blackFirst) {
                out.push(n + '... ' + moves[i]);
                i++;
                blackFirst = false;
            } else {
                out.push(n + '. ' + moves[i] + (moves[i + 1] ? ' ' + moves[i + 1] : ''));
                i += 2;
            }
            n++;
        }
        return out.join(' ');
    }
    //  a time left as a clock shows it, 4:05 or 1:02:03, a part second
    //  counting as one
    function clockText(ms) {
        var s = Math.ceil(Math.max(0, ms) / 1000), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
        var two = function (n) { return (n < 10 ? '0' : '') + n; };
        return h ? h + ':' + two(m) + ':' + two(s % 60) : m + ':' + two(s % 60);
    }
    //  a chessboard's clocks at |now|: "White 4:05 (running) · Black 5:00",
    //  or '' without one
    function clocksText(v, now) {
        if ('number' !== typeof v.whiteClock || 'number' !== typeof v.blackClock) { return ''; }
        var since = 'string' === typeof v.clockSince ? Date.parse(v.clockSince) : NaN;
        var running = isFinite(since) ? ('black' === v.turn ? 'black' : 'white') : null;
        var gone = running ? Math.max(0, now - since) : 0;
        var side = function (name, left) {
            return (name === 'white' ? 'White ' : 'Black ') + clockText(left - (running === name ? gone : 0)) + (running === name ? ' (running)' : '');
        };
        return side('white', v.whiteClock) + ' · ' + side('black', v.blackClock);
    }
    //  an object's page, only one on this hub
    function pageOf(o) { return /^\/objects\/[a-z0-9-]+\/[A-Za-z0-9._:~%-]+$/.test(o.page) ? o.page : null; }

    //  What this page has open, told to the hub
    function tell() {
        if (!ws || 1 !== ws.readyState || !base) { return; }
        var last = opened.length ? opened[opened.length - 1] : null;
        ws.send(JSON.stringify({ $type: base + '.at', place: last ? 'leaf:' + last.name : null }));
    }
    //  Through a portal into a text world: its board's terminal. Someone in
    //  the world walks up to it first, to stand by it while away: a new
    //  window must open on the click itself, so it opens empty now, and goes
    //  to the terminal once they're there (or after a few seconds at most)
    function enterPortal(x, here) {
        if (!x.terminal) { setStatus(x.title + ' is closed: ' + x.board + ' is offline.'); return; }
        var open = opened.some(function (o) { return o.name === x.board && !o.win.closed; });
        if (!here || open) {
            openBoard({ name: x.board, terminal: x.terminal });
            if (here) { send('approach', { near: 'portal:' + x.name }); }
            return;
        }
        var win = window.open('', 'bbs-' + x.board);
        if (!win) { setStatus('Your browser stopped the board opening in a new window.'); return; }
        //  a window still empty (not one by that name already elsewhere)
        try {
            if ('about:blank' === win.location.href) { win.document.title = x.title; win.document.body.textContent = 'Walking up to ' + x.title + '...'; }
        } catch (e) { /* another site's page: leave it be */ }
        opened = opened.filter(function (o) { return o.name !== x.board; });
        opened.push({ name: x.board, win: win });
        tell();
        send('approach', { near: 'portal:' + x.name });
        var near = 'portal:' + x.name, started = Date.now();
        var wait = function () {
            var mine = standing(), zone = mine && state.entities.get(mine.place);
            var there = mine && mine.near === near && (!zone || !mine.at || !posAt(mine, zone).moving);
            if (there || Date.now() - started > 6000 || win.closed) {
                if (!win.closed) { win.location.href = x.terminal; }
                return;
            }
            setTimeout(wait, 150);
        };
        setTimeout(wait, 150);
    }
    function openBoard(leaf) {
        for (var i = 0; i < opened.length; i++) {
            if (opened[i].name === leaf.name && !opened[i].win.closed) { opened[i].win.focus(); return; }
        }
        var win = window.open(leaf.terminal, 'bbs-' + leaf.name);
        if (!win) { setStatus('Your browser stopped the board opening in a new window.'); return; }
        opened = opened.filter(function (o) { return o.name !== leaf.name; });
        opened.push({ name: leaf.name, win: win });
        tell();
    }
    setInterval(function () {
        var before = opened.length;
        opened = opened.filter(function (o) { return !o.win.closed; });
        if (opened.length !== before) { tell(); }
    }, 2000);

    function apply(message) {
        var kinds = ['entities', 'presence', 'groups', 'links'];
        //  the hub's clock, against this one's (decision 5)
        var told = 'string' === typeof message.now ? Date.parse(message.now) : NaN;
        if (told) { clockOffset = hubClock ? hubClock.hear(told, Date.now()) : told - Date.now(); }
        if (heard(message)) { return; }
        //  a line typed here, to be spoken (build_voice.md §2e)
        if (/\.said$/.test(message.$type)) { voiceLine(message); return; }
        //  a face or emoji shown here (build_avatars.md, faces and the wheel)
        if (/\.expressed$/.test(message.$type)) { expressed(message); return; }
        var fresh = /\.snapshot$/.test(message.$type);
        if (fresh) {
            base = message.$type.replace(/\.snapshot$/, '');
            you = message.you;
            state = {};
            kinds.forEach(function (k) {
                state[k] = new Map();
                (message[k] || []).forEach(function (x) { state[k].set(x.id, x); });
            });
            tell();
        } else if (state && /\.change$/.test(message.$type)) {
            kinds.forEach(function (k) {
                ((message.put || {})[k] || []).forEach(function (x) { state[k].set(x.id, x); });
                ((message.remove || {})[k] || []).forEach(function (id) { state[k].delete(id); });
            });
            //  the thing selected as it is now (made, turned, renamed)
            panelStale = true;
        } else if (/\.notice$/.test(message.$type) && 'string' === typeof message.text) {
            //  the hub's answer to this viewer alone ("There's no exit…")
            setStatus(clip(message.text, 200));
            if (shown) { shown.said.textContent = clip(message.text, 200); }
            return;
        } else if (/\.acted$/.test(message.$type) && 'string' === typeof message.text) {
            //  something done to an object here: said in its panel, if open
            if (shown && shown.id === message.object) { shown.said.textContent = clip(message.text, 200); }
            return;
        } else {
            return;
        }
        if (ownWalk) { ownWalk.heard(standing(), hubNow()); }
        if (fresh) { draw(); } else { drawSoon(); }
        //  after a dropped line: a key let go of meanwhile was never told,
        //  nor one pressed. (Standing still before and now: nothing to say)
        if (fresh) {
            if ('stop' !== sentKey) { sentKey = null; }
            steer();
        }
    }

    //  Moving (H23), for someone in the world
    function send(kind, fields) {
        if (!ws || 1 !== ws.readyState || !base) { return; }
        var m = { $type: base + '.' + kind };
        //  (its kind is what was asked: a view's fields can't make it another)
        for (var k in fields) { if ('$type' !== k) { m[k] = fields[k]; } }
        ws.send(JSON.stringify(m));
    }
    //  where the viewer stands, if they are in the world
    function standing() {
        var found = null;
        state.presence.forEach(function (p) { if (p.person === you && 'world' === p.source) { found = p; } });
        return found;
    }
    function zones() {
        var out = [];
        state.entities.forEach(function (e) { if ('zone' === e.type) { out.push(e); } });
        return out;
    }
    //  the place the map shows: the viewer's, or the one chosen, or the entryway
    function shownZone() {
        var z = zones(), mine = standing();
        if (mine && state.entities.get(mine.place)) { return state.entities.get(mine.place); }
        if (chosen && state.entities.get(chosen)) { return state.entities.get(chosen); }
        return z.filter(function (x) { return x.entry; })[0] || z[0] || null;
    }
    //  Where a door goes on the edge, by its name
    var Doors = {
        north: [400, 26], south: [400, 494], east: [740, 250], west: [60, 250], northeast: [720, 50],
        northwest: [80, 50], southeast: [720, 470], southwest: [80, 470], up: [560, 26], down: [240, 494]
    };
    var Spare = [[240, 26], [560, 494], [60, 130], [740, 370], [60, 370], [740, 130], [560, 26], [240, 494]];
    function doorsOf(zone) {
        var used = {}, out = [];
        zone.exits.forEach(function (x) {
            var at = Doors[x.name.replace(/\s+/g, '')];
            if (at && !used[at.join()]) { used[at.join()] = 1; out.push({ exit: x, x: at[0], y: at[1] }); }
        });
        zone.exits.forEach(function (x) {
            if (out.some(function (d) { return d.exit === x; })) { return; }
            var at = Spare.filter(function (a) { return !used[a.join()]; })[0];
            if (at) { used[at.join()] = 1; out.push({ exit: x, x: at[0], y: at[1] }); }
        });
        return out;
    }

    function places() {
        var rooms = [], leaves = [], zone = shownZone();
        state.entities.forEach(function (e) {
            //  without places, the one room; with them, the place shown (the
            //  hub's channels are rooms too, but nowhere on the map)
            if ('room' === e.type && !zone) { rooms.push(e); }
            if ('leaf' === e.type && (!zone || !e.zone || e.zone === zone.id)) { leaves.push(e); }
        });
        if (zone) { rooms.push(zone); }
        byId('space-units').hidden = !objectsOf(null).length;
        leaves.sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
        return { rooms: rooms, leaves: leaves };
    }
    function peopleAt(placeId) {
        var out = [];
        state.presence.forEach(function (p) {
            var person = state.entities.get(p.person);
            if (p.place === placeId && person) { out.push(person); }
        });
        out.sort(function (a, b) { return (b.id === you) - (a.id === you) || (a.label < b.label ? -1 : 1); });
        return out;
    }
    //  the live objects of a place (all of them, for null); mobs, which
    //  move about the places, are drawn where they are instead
    function objectsOf(placeId) {
        var out = [];
        state.entities.forEach(function (e) {
            if ('object' === e.type && !e.mob && (null === placeId || e.owner === placeId)) { out.push(e); }
        });
        out.sort(function (a, b) { return a.id < b.id ? -1 : 1; });
        return out;
    }
    function nameOf(place) {
        if ('zone' === place.type && /^leaf:/.test(place.owner || '')) {
            //  a board's room (build_board_places.md): whose; shut, to an admin
            return (place.title || place.name) + ' (' + place.owner.slice(5) + "'s" + (false === place.open ? ', shut' : '') + ')';
        }
        return 'leaf' === place.type || 'zone' === place.type ? place.title || place.name : place.name;
    }
    //  a board's emblem (F21), as the hub drew it, unless the view shows art
    //  as text; only a picture the hub serves itself
    var EmblemMax = { width: 64, height: 32 };
    function emblemOf(place) {
        var e = 'leaf' === place.type && place.emblem;
        if (!e || 'text' === document.documentElement.getAttribute('data-art') ||
            !/^\/assets\/[0-9a-f]{64}$/.test(e.url) || !(e.width > 0 && e.height > 0)) { return null; }
        var s = Math.min(1, EmblemMax.width / e.width, EmblemMax.height / e.height);
        return { url: e.url, width: Math.round(e.width * s), height: Math.round(e.height * s), label: e.label };
    }
    function canOpen(place) { return 'leaf' === place.type && place.online && place.terminal; }

    //  The radio one listens to (resource_node.md §1.2): its station played
    //  here, from the station itself, while one chose to listen, it's on,
    //  and one stands in its room; nothing plays otherwise
    //  Listening (resource_node.md §1.2): once one chose to, the nearest
    //  radio playing in the room one stands in, quieter further off, and
    //  nothing once one leaves; a stream from its station, or a node's own
    //  tracks from the hub, in step with everyone (which track, how far in,
    //  from when its station began)
    //  (on unless one muted radios on this device; an outside station's site,
    //  which sees the listener, only once one said yes to it here)
    var radio = { on: false, audio: null, key: '', timer: null, sites: {} };
    var LicenceNames = { 'CC0-1.0': 'CC0', 'CC-BY-3.0': 'CC BY 3.0', 'CC-BY-4.0': 'CC BY 4.0', 'CC-BY-SA-3.0': 'CC BY-SA 3.0', 'CC-BY-SA-4.0': 'CC BY-SA 4.0', 'own': 'the node owner’s own' };
    function stationOf(o) {
        var z = o && state && state.entities.get(o.zone), list = (z && z.stations) || [], found = null;
        list.forEach(function (s) { if (s.id === o.tuned) { found = s; } });
        return { here: list, station: found };
    }
    //  a station of a node's own tracks: which plays now, and how far in
    function trackNow(o, st) {
        var ts = (st && st.tracks) || [], total = 0;
        ts.forEach(function (t) { total += t.seconds; });
        var began = Date.parse(o.playingSince || '');
        if (!total || !began) { return null; }
        var at = ((hubNow() - began) / 1000) % total;
        if (at < 0) { at += total; }
        for (var i = 0; i < ts.length; i++) {
            if (at < ts[i].seconds) { return { n: i, track: ts[i], offset: at, left: ts[i].seconds - at }; }
            at -= ts[i].seconds;
        }
        return { n: 0, track: ts[0], offset: 0, left: ts[0].seconds };
    }
    function trackUrl(st, t) { return '/node/tracks/' + st.node.replace(/^leaf:/, '') + '/' + t.sha256; }
    function nearestRadio() {
        var me = state && standing(), best = null, far = Infinity;
        if (!me || !me.at) { return null; }
        state.entities.forEach(function (e) {
            if ('built' !== e.type || 'radio' !== e.player || !e.on || e.zone !== me.place || !e.at) { return; }
            var d = Math.hypot(e.at.x - me.at.x, e.at.z - me.at.z);
            if (d < far) { far = d; best = e; }
        });
        return best && { o: best, far: far };
    }
    function stopRadio() {
        radio.key = '';
        if (radio.audio) { radio.audio.pause(); radio.audio.removeAttribute('src'); radio.audio.load(); }
    }
    function syncRadio() {
        var near = radio.on ? nearestRadio() : null;
        var st = near && stationOf(near.o).station;
        if (!near || !st || false === st.live || (st.url && !radio.sites[hostOf(st.url)])) { return stopRadio(); }
        var now = st.url ? null : trackNow(near.o, st);
        var url = st.url || (now ? trackUrl(st, now.track) : '');
        if (!url) { return stopRadio(); }
        if (!radio.audio) {
            radio.audio = new Audio();
            radio.audio.preload = 'auto';
            //  a track over: the next, as the room hears it
            radio.audio.addEventListener('ended', function () { radio.key = ''; syncRadio(); });
        }
        //  full within 3 metres, fading to a murmur by 15
        radio.audio.volume = Math.max(0.08, Math.min(1, 1 - (near.far - 3) / 12));
        var key = near.o.id + '|' + url + '|' + (near.o.playingSince || '');
        if (key !== radio.key) {
            radio.key = key;
            radio.audio.src = url;
            if (now) {
                var seek = function () { radio.audio.currentTime = trackNow(near.o, st) ? trackNow(near.o, st).offset : 0; };
                radio.audio.addEventListener('loadedmetadata', seek, { once: true });
            }
            radio.audio.play().catch(function () { radio.key = ''; });
        } else if (now && !radio.audio.paused && Math.abs(radio.audio.currentTime - now.offset) > 3) {
            //  drifted: back in step with the room
            radio.audio.currentTime = now.offset;
        }
    }
    function listen(on) {
        radio.on = on;
        try { localStorage.setItem('hub-radio-muted', on ? '0' : '1'); } catch (e) { /* this page only */ }
        clearInterval(radio.timer);
        radio.timer = on ? setInterval(function () { syncRadio(); if (shown && !shown.iface) { updateObject(); } }, 2000) : null;
        syncRadio();
    }
    //  outside stations' sites here one hasn't said yes to
    function sitesToAsk(stations) {
        return stations.filter(function (s) { return s.url && !radio.sites[hostOf(s.url)]; })
            .map(function (s) { return hostOf(s.url); })
            .filter(function (h, i, a) { return a.indexOf(h) === i; });
    }
    //  the outside stations' sites one said yes to, kept on this device
    function keepSites() {
        try { localStorage.setItem('hub-radio-sites', JSON.stringify(Object.keys(radio.sites))); } catch (e) { /* this page only */ }
    }
    (function () {
        var muted = false;
        try {
            muted = '1' === localStorage.getItem('hub-radio-muted');
            var kept = JSON.parse(localStorage.getItem('hub-radio-sites') || '[]');
            if (Array.isArray(kept)) { kept.forEach(function (h) { if ('string' === typeof h && h.length < 254) { radio.sites[h] = true; } }); }
        } catch (e) { /* none kept */ }
        if (!muted) { listen(true); }
    })();
    //  A thing's screen over the view (the 3D view's, in full screen too; else
    //  the page), drawn live at its size: rain, with the words of the node
    //  whose screen it shows; closed by Close, Esc or a click on it
    var screenView = null;
    function closeScreen() {
        if (!screenView) { return; }
        cancelAnimationFrame(screenView.frame);
        document.removeEventListener('keydown', screenView.key, true);
        screenView.rain.dispose();
        screenView.box.remove();
        screenView = null;
    }
    function viewScreen(id) {
        closeScreen();
        import('/web/space_screens.js').then(function (m) {
            var host = document.querySelector('.space-3d .view') || document.body;
            var box = html('div', undefined, 'screen-view');
            box.setAttribute('role', 'dialog');
            box.setAttribute('aria-label', 'Its screen, over the view');
            //  the screen's own shape (3:2, as the laptop's), letterboxed to fit
            var hw = host.clientWidth || window.innerWidth;
            var hh = (host === document.body ? window.innerHeight : host.clientHeight) || 400;
            var w = Math.max(300, Math.min(1920, Math.min(hw, hh * 1.5)));
            var h = Math.round(w / 1.5);
            var rain = new m.RainScreen(w, h, Math.max(14, Math.round(w / 40)));
            rain.canvas.className = 'screen-canvas';
            var x = html('button', 'Close');
            x.type = 'button';
            box.appendChild(rain.canvas);
            box.appendChild(x);
            host.appendChild(box);
            var key = function (e) { if ('Escape' === e.key) { e.preventDefault(); e.stopPropagation(); closeScreen(); } };
            screenView = { box: box, rain: rain, key: key, frame: 0 };
            box.addEventListener('click', closeScreen);
            document.addEventListener('keydown', key, true);
            var draw = function (now) {
                if (!screenView || screenView.rain !== rain) { return; }
                var o = state && state.entities.get(id);
                if (!o || !o.screen) { return closeScreen(); }
                var z = 'node' === o.screen ? state.entities.get(o.zone) : null;
                var sc = z && z.screens && z.screens[0];
                rain.setWords((sc && sc.words) || []);
                rain.setValues((sc && sc.values) || null);
                rain.step(now);
                screenView.frame = requestAnimationFrame(draw);
            };
            screenView.frame = requestAnimationFrame(draw);
            x.focus();
        });
    }
    function hostOf(url) { try { return new URL(url).host; } catch (e) { return url; } }
    //  Focus through a redraw (H44 step 4): the map and the room list are
    //  drawn afresh, so what had focus is gone; the item drawn again with the
    //  same name (its id, label or words) takes it back, else the map
    function focusKey(e) {
        return e.tagName + '|' + (e.id || e.getAttribute('aria-label') || (e.textContent || '').trim().slice(0, 80));
    }
    function heldFocus() {
        var e = document.activeElement;
        if (!e || e === document.body) { return null; }
        var box = [svg, list, byId('build-bar'), byId('build-panel'), byId('people-list')].filter(function (b) { return b && b.contains(e); })[0] || null;
        return box ? { box: box, key: e === box ? null : focusKey(e) } : null;
    }
    function giveFocusBack(held) {
        if (!held || (document.activeElement && document.activeElement !== document.body)) { return; }
        var back = null;
        if (held.key) {
            back = Array.prototype.filter.call(held.box.querySelectorAll('[tabindex], button, a[href], input, select, summary'), function (n) {
                return focusKey(n) === held.key;
            })[0] || null;
        }
        if (!back && held.box === svg && !svg.hasAttribute('hidden')) { back = svg; }
        if (back) { back.focus({ preventScroll: true }); }
    }

    function keepingFocus(fn) {
        var held = heldFocus();
        try { fn(); } finally { giveFocusBack(held); }
    }
    function draw() {
        clearTimeout(drawLater);
        drawLater = 0;
        drawnAt = performance.now();
        keepingFocus(drawAll);
    }
    //  What the hub says is drawn a frame later, all that came by then at
    //  once: with people walking about, it says something every few
    //  milliseconds. The 3D view hears each frame; the flat map, the lists
    //  and the panels, only so often (|DrawMs|, and less beside a view,
    //  where nobody watches the map for how one walks). A page nobody
    //  looks at has no frames, so a timer stands in (the lists and the
    //  sounds go on)
    var DrawMs = 50, BesideMs = 150, NoFrameMs = 250;
    var soonFrame = 0, soonTimer = 0, drawLater = 0, drawnAt = 0, panelStale = false;
    function drawSoon() {
        if (soonFrame) { return; }
        soonFrame = requestAnimationFrame(soonCome);
        soonTimer = setTimeout(soonCome, NoFrameMs);
    }
    function soonCome() {
        cancelAnimationFrame(soonFrame);
        clearTimeout(soonTimer);
        soonFrame = 0;
        if (!state) { return; }
        var wait = drawnAt + (threeD || viewing ? BesideMs : DrawMs) - performance.now();
        if (wait <= 0) { return drawHeard(); }
        tellViews();
        if (!drawLater) { drawLater = setTimeout(drawHeard, wait); }
    }
    function drawHeard() {
        drawLater = 0;
        if (!state) { return; }
        //  (its panel, unless one is typing in it)
        if (panelStale && selected && !buildPanel.contains(document.activeElement)) { fillPanel(); }
        panelStale = false;
        draw();
    }
    //  the views on the page (3D, or one someone made) told of the change
    function tellViews() {
        drawn.forEach(function (fn) { try { fn(); } catch (err) { /* the view's own */ } });
    }
    //  the map's labels as the mode says (all of them while building)
    function syncMapLabels() {
        svg.setAttribute('data-labels', building && building.on ? 'all' : labelsMode);
    }
    function setLabels(mode, say) {
        labelsMode = mode;
        try { localStorage.setItem('hub-labels', mode); } catch (e) { /* this page only */ }
        var sel = byId('show-labels');
        if (sel) { sel.value = mode; }
        syncMapLabels();
        if (say) { setStatus('Labels: ' + LabelNames[mode] + '.'); }
    }
    function nextLabels() {
        setLabels(LabelModes[(LabelModes.indexOf(labelsMode) + 1) % LabelModes.length], true);
    }
    function drawAll() {
        syncMapLabels();
        syncRadio();
        //  the interface window closes when what it's for goes, or one leaves
        //  its room
        var win = ifaceWin && ifaceWin.current(), of = win && state && state.entities.get(win.id), me0 = win && standing();
        if (win && (!of || !me0 || (of.zone && me0.place !== of.zone))) { ifaceWin.close(); }
        //  (voice's and the people panel's trouble never stops the map
        //  being drawn: said in the console, the rest drawn)
        try { syncVoice(); } catch (err) { if (window.console) { console.error('voice bar:', err); } }
        try { drawPeople(); } catch (err) { if (window.console) { console.error('people panel:', err); } }
        var p = places(), all = p.rooms.concat(p.leaves), at = {};
        while (svg.firstChild) { svg.removeChild(svg.firstChild); }
        //  (an svg has no hidden property: the attribute itself)
        svg.toggleAttribute('hidden', !all.length || (threeD && !layout.map));
        //  the room in the middle, boards around it
        p.rooms.forEach(function (r, i) { at[r.id] = { x: W / 2 + i * 140, y: H / 2 }; });
        var ring = p.rooms.length ? 1 : 0;
        p.leaves.forEach(function (l, i) {
            //  an even number of boards starts beside the room, not above it
            var n = p.leaves.length, a = -Math.PI / 2 + (n % 2 ? 0 : Math.PI / n) + (2 * Math.PI * i) / Math.max(n, 1);
            var rx = ring || n > 1 ? 300 : 0, ry = ring || n > 1 ? 180 : 0;
            at[l.id] = { x: W / 2 + rx * Math.cos(a), y: H / 2 - 20 + ry * Math.sin(a) };
        });
        var zone = p.rooms.filter(function (r) { return 'zone' === r.type; })[0] || null, mine = standing();
        var here = !!(mine && zone && mine.place === zone.id);
        //  whether one may build here, asked on coming in
        if (here && zone.layout) { askStatus(zone); }
        showBuild();
        //  where the hub laid out the place's boards and doors (space.ts)
        var spotOf = function (id) {
            var s = zone && zone.layout && zone.layout.spots[id];
            return s ? project(zone, s) : null;
        };
        p.leaves.forEach(function (l) { at[l.id] = spotOf(l.id) || at[l.id]; });
        //  the place's doors, at the edges
        var doors = zone ? doorsOf(zone) : [];
        doors.forEach(function (d) {
            var s = spotOf('exit:' + d.exit.name);
            if (s) { d.x = s.x; d.y = s.y; }
        });
        //  the place's floor: where they are, a click walks them there
        if (zone && zone.layout && here) {
            var l = zone.layout, k = scaleOf(zone), outline = shaped(zone);
            //  an octagon's or a round place's floor by its outline
            var floor = outline ? el('polygon', {
                class: 'floor', points: outline.points.map(function (p) { var q = project(zone, p); return q.x + ',' + q.y; }).join(' ')
            }) : el('rect', {
                class: 'floor', x: W / 2 - l.size.x * k / 2, y: H / 2 - l.size.z * k / 2,
                width: l.size.x * k, height: l.size.z * k
            });
            floor.appendChild(el('title', {}, building.on ? 'Click to place what you picked, or to deselect; hold (or right-click) to walk here' : 'Click to walk here'));
            floor.addEventListener('click', function (e) {
                //  a click walks there (facing.md), and readies the map for
                //  keys and controllers (decision 11)
                //  in build mode, the map's own handlers take it (floor taps)
                if (building.on) { return; }
                if (!touchy(e)) { svg.focus(); }
                if (throwAim) { throwTo(e); return; }
                walkTo(e);
            });
            //  aiming a throw (10b): it goes where one clicks, or as near
            function throwTo(e) {
                var m = svg.getScreenCTM();
                if (!m) { return; }
                var q = svg.createSVGPoint();
                q.x = e.clientX;
                q.y = e.clientY;
                q = q.matrixTransform(m.inverse());
                throwAt({ x: Math.round((q.x - W / 2) / k * 10) / 10, z: Math.round((q.y - H / 2) / k * 10) / 10 });
            }
            function walkTo(e) {
                var m = svg.getScreenCTM();
                if (!m) { return; }
                var q = svg.createSVGPoint();
                q.x = e.clientX;
                q.y = e.clientY;
                q = q.matrixTransform(m.inverse());
                send('walk', { x: Math.round((q.x - W / 2) / k * 10) / 10, z: Math.round((q.y - H / 2) / k * 10) / 10 });
            }
            svg.appendChild(floor);
            if (building.on) {
                var fx = W / 2 + l.size.x * k / 2, fy = H / 2 + l.size.z * k / 2;
                svg.appendChild(el('rect', { class: 'size-preview', x: W / 2 - l.size.x * k / 2, y: H / 2 - l.size.z * k / 2, width: l.size.x * k, height: l.size.z * k }));
                var sizer = el('circle', { class: 'sizer', cx: Math.min(W - 10, fx), cy: Math.min(H - 10, fy), r: coarse ? 15 : 9 });
                sizer.appendChild(el('title', {}, 'Drag to resize the room (' + l.size.x + ' m by ' + l.size.z + ' m), about its middle'));
                buildDrag(sizer, 'size', 'room', zone);
                svg.appendChild(sizer);
            }
        }
        //  gates (build_places_physics.md): a bar on its wall, a line to its
        //  partner in the same place, or where it leads
        if (zone && zone.layout) {
            (zone.gates || []).forEach(function (gt) {
                var half = gt.width / 2, e0 = wallSpot(zone, gt.wall, gt.at - half), e1 = wallSpot(zone, gt.wall, gt.at + half);
                if (!e0 || !e1) { return; }
                var a = project(zone, e0), b = project(zone, e1);
                var mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
                at['gate:' + gt.name] = mid;
                var to = state.entities.get(gt.to), same = gt.to === zone.id;
                //  a window (the owner's, 2026-12-22): seen through, not gone through
                var window3 = false === gt.pass;
                var says = gt.title + (same ? '' : ', to ' + (to ? nameOf(to) : 'elsewhere')) + (window3 ? ', a window: seen through, not gone through' : gt.see ? ', seen through' : '') + ' (its opening from the floor to ' + gt.height + ' m up)';
                var g = el('g', { class: 'gate' + (window3 ? ' window' : '') + (building.on && selected === 'gate:' + gt.name ? ' selected' : ''), tabindex: 0, role: 'button' });
                g.setAttribute('aria-label', (here && !window3 ? 'Go through ' : 'Look at ') + says);
                g.appendChild(el('title', {}, says));
                g.appendChild(el('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y }));
                var lx = Math.max(40, Math.min(W - 60, mid.x)), ly = Math.max(14, Math.min(H - 8, mid.y + ('north' === gt.wall ? 16 : -8)));
                g.appendChild(el('text', { x: lx, y: ly, 'text-anchor': 'middle' }, clip(same ? gt.title : 'to ' + (to ? nameOf(to) : '?'), 20)));
                if (same) {
                    var partner = (zone.gates || []).filter(function (x) { return x.name === gt.toGate; })[0];
                    if (partner && partner.name > gt.name) {
                        var c2 = wallSpot(zone, partner.wall, partner.at);
                        var q2 = c2 ? project(zone, c2) : mid;
                        g.appendChild(el('line', { class: 'pair', x1: mid.x, y1: mid.y, x2: q2.x, y2: q2.y }));
                    }
                }
                var go = function () { if (here) { send('go', { exit: gt.name }); } };
                //  while building where one may: dragged along the walls, or
                //  chosen for its panel (held, gone through)
                if (here && building.on && mayGate()) {
                    buildDrag(g, 'gate', gt.name, zone);
                    g.addEventListener('keydown', function (e) {
                        if ('Enter' !== e.key && ' ' !== e.key) { return; }
                        e.preventDefault();
                        e.stopPropagation();
                        select('gate:' + gt.name);
                    });
                } else { pressable(g, go, go); }
                svg.appendChild(g);
            });
        }
        doors.forEach(function (d) {
            at['exit:' + d.exit.name] = { x: d.x, y: d.y };
            var to = state.entities.get(d.exit.to), g = el('g', { class: 'door', tabindex: 0, role: 'button' });
            var label = clip(d.exit.name, 14), w = Math.max(60, label.length * 8 + 16);
            var says = d.exit.name + (to ? ' to ' + nameOf(to) : '');
            g.setAttribute('aria-label', (here ? 'Go ' : 'Look ') + says);
            g.appendChild(el('title', {}, says));
            g.appendChild(el('rect', { x: d.x - w / 2, y: d.y - 13, width: w, height: 26, rx: 3 }));
            g.appendChild(el('text', { x: d.x, y: d.y + 4, 'text-anchor': 'middle' }, label));
            var use = function () {
                //  (the hub walks them up to it first, then through)
                if (here) { send('go', { exit: d.exit.name }); } else if (to) { chosen = to.id; draw(); }
            };
            if (here && building.on && !d.exit.board) { buildDrag(g, 'door', d.exit.name, zone); } else { pressable(g, use, use); }
            svg.appendChild(g);
        });
        //  ways into text worlds (build_places.md §5, stage 3): through one,
        //  its board's terminal opens, and they stand by it
        ((zone && zone.portals) || []).forEach(function (x) {
            var s = spotOf('portal:' + x.name);
            if (!s) { return; }
            at['portal:' + x.name] = { x: s.x, y: s.y };
            var g = el('g', { class: 'portal' + (x.terminal ? '' : ' off'), tabindex: 0, role: 'button' });
            var says = x.title + (x.description ? ': ' + x.description : '') + (x.terminal ? '' : ' (' + x.board + ' is offline)');
            g.setAttribute('aria-label', (here ? 'Enter ' : '') + says);
            g.appendChild(el('title', {}, says));
            g.appendChild(el('circle', { cx: s.x, cy: s.y, r: 11 }));
            g.appendChild(el('text', { x: s.x, y: s.y + 26, 'text-anchor': 'middle' }, clip(x.title, 18)));
            pressable(g, function () {
                if (here) { send('approach', { near: 'portal:' + x.name }); } else { enterPortal(x, here); }
            }, function () { enterPortal(x, here); });
            svg.appendChild(g);
            //  the same MUD from a MUD client: the page for a key
            //  (build_mud_clients.md), from the hub's own address only
            if ('string' === typeof x.mud && 0 === x.mud.indexOf(location.origin + '/mud?')) {
                var a = el('a', { href: x.mud, target: '_blank', rel: 'noopener', class: 'mudlink' });
                a.appendChild(el('title', {}, x.title + ' from a MUD client'));
                //  below the portal's name, or above the portal by the map's
                //  bottom edge, where it would be cut off
                a.appendChild(el('text', { x: s.x, y: s.y + 44 > H ? s.y - 18 : s.y + 40, 'text-anchor': 'middle' }, 'MUD client'));
                svg.appendChild(a);
            }
        });
        //  someone in two places at once: a line between them
        var where = {};
        state.presence.forEach(function (x) { if ('world' !== x.source) { (where[x.person] = where[x.person] || []).push(x.place); } });
        var links = el('g');
        Object.keys(where).forEach(function (person) {
            var list = where[person].filter(function (id) { return at[id]; });
            for (var i = 1; i < list.length; i++) {
                links.appendChild(el('line', { class: 'link', x1: at[list[0]].x, y1: at[list[0]].y, x2: at[list[i]].x, y2: at[list[i]].y }));
            }
        });
        svg.appendChild(links);
        all.forEach(function (place) {
            var c = at[place.id], room = 'room' === place.type || 'zone' === place.type;
            //  in a place, those at its entrance stand round the middle
            //  (where the hub says where exactly, everyone is drawn there)
            //  someone also walking in the place on view is drawn once, where
            //  they walk, with a line here (drawPlaced), not again by the board
            var people = 'zone' !== place.type ? peopleAt(place.id).filter(function (x) { return 'leaf' !== place.type || !walkingHere(x.id); }) : place.layout ? [] :
                peopleAt(place.id).filter(function (x) { return !nearOf(x.id); });
            var counted = peopleAt(place.id).length;
            var g = el('g', { class: 'place' + ('zone' === place.type ? ' zone' : '') + ('leaf' === place.type && !place.online ? ' off' : '') + (canOpen(place) ? ' go' : '') });
            var emblem = emblemOf(place), half = emblem ? 90 : 70;
            var label = clip(nameOf(place), emblem ? 13 : 16);
            var title = nameOf(place) + ('leaf' === place.type ? (place.online ? ', online' : ', offline') : 'zone' === place.type ? '' : ', chat') +
                ', ' + counted + (1 === counted ? ' person' : ' people');
            g.appendChild(el('title', {}, title));
            if (room) {
                g.appendChild(el('circle', { class: 'hub', cx: c.x, cy: c.y, r: 46 }));
            } else {
                g.appendChild(el('rect', { x: c.x - half, y: c.y - 20, width: 2 * half, height: 40, rx: 6 }));
            }
            var textX = c.x;
            if (emblem) {
                //  the emblem at the left of the box, the name in the rest
                var left = c.x - half + 6, image = el('image', {
                    class: 'emblem', href: emblem.url, x: left, y: c.y - emblem.height / 2,
                    width: emblem.width, height: emblem.height, preserveAspectRatio: 'xMidYMid meet'
                });
                image.appendChild(el('title', {}, emblem.label));
                g.appendChild(image);
                textX = (left + emblem.width + 4 + c.x + half) / 2;
            }
            g.appendChild(el('text', { x: textX, y: c.y + 5, 'text-anchor': 'middle' }, label));
            //  a dot for each person: around a room; under a board's box, in
            //  rows, clear of its badges along the top and above its names
            var perRow = Math.max(1, Math.floor((2 * half) / 20)), rows = Math.ceil(people.length / perRow);
            people.forEach(function (person, i) {
                var px, py;
                if (room) {
                    var a = -Math.PI / 2 + (2 * Math.PI * i) / Math.max(people.length, 6);
                    px = c.x + 58 * Math.cos(a);
                    py = c.y + 58 * Math.sin(a);
                } else {
                    var row = Math.floor(i / perRow), col = i % perRow, inRow = Math.min(perRow, people.length - row * perRow);
                    px = c.x + (col - (inRow - 1) / 2) * 20;
                    py = c.y + 32 + row * 20;
                }
                var mine = person.id === you ? ' you' : '';
                //  their Bluesky picture (pictures.ts), round, else a dot
                if (person.picture && /^\/pictures\/[0-9a-f]{64}$/.test(person.picture.url)) {
                    var face = el('image', { class: 'face', href: person.picture.url, x: px - 9, y: py - 9, width: 18, height: 18, preserveAspectRatio: 'xMidYMid slice' });
                    face.appendChild(el('title', {}, person.label));
                    g.appendChild(face);
                    g.appendChild(el('circle', { class: 'ring' + mine, cx: px, cy: py, r: 9 }));
                } else {
                    var dot = el('circle', { class: 'dot' + mine, cx: px, cy: py, r: 5 });
                    dot.appendChild(el('title', {}, person.label));
                    g.appendChild(dot);
                }
                if ('zone' === place.type && here && !mine) {
                    var hit = el('circle', { class: 'step', cx: px, cy: py, r: 10, fill: 'transparent' });
                    hit.appendChild(el('title', {}, 'Click to walk up to ' + person.label + '; hold or right-click to face them'));
                    pressPerson(hit, person.id);
                    g.appendChild(hit);
                }
            });
            var names = el('g', { class: 'names' }), namesY = c.y + (room ? 72 : 52 + Math.max(0, rows) * 20);
            people.slice(0, MaxNames).forEach(function (person, i) {
                names.appendChild(el('text', { class: 'lbl-person' + (person.id === you ? ' you' : ''), x: c.x, y: namesY + i * 15, 'text-anchor': 'middle' }, clip(person.label, 22) + bubbleOf(person.id)));
            });
            if (people.length > MaxNames) {
                names.appendChild(el('text', { x: c.x, y: namesY + MaxNames * 15, 'text-anchor': 'middle' }, '+' + (people.length - MaxNames) + ' more'));
            }
            g.appendChild(names);
            //  its live objects: a badge each, along the top of its box
            objectsOf(place.id).slice(0, 3).forEach(function (o, i) {
                var page = pageOf(o), bw = 88, bh = 40, bx = c.x + half - bw - i * (bw + 4), by = c.y - 24 - bh;
                var badge = el(page ? 'a' : 'g', { class: 'badge' + (o.stale || o.note ? ' stale' : '') });
                if (page) {
                    badge.setAttribute('href', page);
                    badge.setAttribute('aria-label', describe(o));
                    badge.addEventListener('click', function (e) { e.stopPropagation(); });
                    badge.addEventListener('keydown', function (e) { e.stopPropagation(); });
                }
                badge.appendChild(el('title', {}, describe(o)));
                //  one to use opens beside the map (§4), its page linked there
                if ((o.actions || []).length || isGrid(o)) {
                    if (!page) {
                        badge.setAttribute('tabindex', '0');
                        badge.setAttribute('role', 'button');
                        badge.setAttribute('aria-label', describe(o));
                        badge.addEventListener('keydown', function (e) {
                            if ('Enter' === e.key || ' ' === e.key) { e.preventDefault(); e.stopPropagation(); openObject(o.id); }
                        });
                    }
                    badge.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); openObject(o.id); });
                }
                var grid = isGrid(o);
                badge.appendChild(el('rect', { x: bx, y: by, width: bw, height: bh, rx: grid ? 6 : bh / 2 }));
                var parts = badgeParts(o), label = el('text', { x: bx + bw / 2, y: by + bh / 2, 'text-anchor': 'middle' });
                if (grid) {
                    //  a small board, and how it stands beside it
                    drawSmallBoard(badge, o, bx + 4, by + 4, 4);
                    label = el('text', { class: 'grid', x: bx + 36 + (bw - 36) / 2, y: by + bh / 2, 'text-anchor': 'middle' }, parts.text);
                    parts = {};
                }
                if (parts.symbol) {
                    label.appendChild(el('tspan', { class: (parts.small ? '' : 'symbol ') + (parts.cls || '') }, parts.symbol));
                }
                if (parts.text) { label.appendChild(el('tspan', { dx: parts.symbol ? 4 : 0 }, parts.text)); }
                if ('number' === typeof parts.bar) {
                    label.setAttribute('y', by + bh / 2 - 5);
                    badge.appendChild(el('rect', { class: 'track', x: bx + 12, y: by + bh - 11, width: bw - 24, height: 4, rx: 2 }));
                    badge.appendChild(el('rect', { class: 'fill', x: bx + 12, y: by + bh - 11, width: Math.max(2, (bw - 24) * parts.bar), height: 4, rx: 2 }));
                }
                badge.appendChild(label);
                g.appendChild(badge);
            });
            if (canOpen(place)) {
                g.setAttribute('tabindex', '0');
                g.setAttribute('role', 'button');
                g.setAttribute('aria-label', 'Open ' + nameOf(place));
                //  a board is a text world too. Go: walk up to it (out of the
                //  world, open it); use: open it, and walk up to it to stand
                //  by it while away
                var walkable = function () { var me = standing(); return !!(me && zone && me.place === zone.id && place.zone === zone.id); };
                pressable(g, function () {
                    if (walkable()) { send('approach', { near: place.id }); } else { openBoard(place); }
                }, function () {
                    openBoard(place);
                    if (walkable()) { send('approach', { near: place.id }); }
                });
            } else if ('zone' === place.type && here) {
                //  back to the middle (the entrance)
                g.setAttribute('class', g.getAttribute('class') + ' step');
                g.addEventListener('click', function () { send('approach', { near: null }); });
            }
            svg.appendChild(g);
        });
        //  in build mode, the doors and the room's corner over the boards, so
        //  a door dug where a board stands can still be dragged or gone through
        if (building.on) {
            Array.prototype.forEach.call(svg.querySelectorAll('.door, .sizer'), function (n) { svg.appendChild(n); });
        }
        if (zone) { drawNear(zone, at, here); }
        drawList(p);
        showBy();
        tellViews();
        showSwitch();
        updateObject();
        placeNodeMark();
    }

    //  A grid look's board, small, in its badge: |s| a square's side
    function drawSmallBoard(g, o, x, y, s) {
        var squares = gridSquares(o), last = moveSquares((o.values || {}).lastMove);
        squares.forEach(function (c, i) {
            var f = i % 8, r = Math.floor(i / 8);
            var shade = (f + r) % 2 ? 'd' : 'l';
            g.appendChild(el('rect', { class: 'sq ' + shade + (last.indexOf(i) >= 0 ? ' last' : ''), x: x + f * s, y: y + r * s, width: s, height: s }));
            if (c) { g.appendChild(el('circle', { class: isWhite(c) ? 'pw' : 'pb', cx: x + f * s + s / 2, cy: y + r * s + s / 2, r: s * 0.36 })); }
        });
    }

    //  Your own resource node (build_resource_nodes.md, decision 9): a mark
    //  beside you, for you alone (its list comes from /node/files.json,
    //  which answers only for one's own nodes, so nobody else's map has
    //  it), and its files in a panel of their own
    var nodePanel = byId('space-node'), myNodes = [];
    function loadNodes() {
        if (!nodePanel || !window.fetch) { return; }
        fetch('/node/files.json', { credentials: 'same-origin' })
            .then(function (r) { return r.ok ? r.json() : { nodes: [] }; })
            .then(function (j) {
                myNodes = (j && Array.isArray(j.nodes)) ? j.nodes : [];
                placeNodeMark();
                if (!nodePanel.hidden) { fillNodePanel(); }
            })
            .catch(function () { /* tried again in a minute */ });
    }
    function sizeText(n) {
        return n < 1024 ? n + ' B' : n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
    }
    function placeNodeMark() {
        if (!svg) { return; }
        var old = svg.querySelector('.nodemark');
        if (old) { old.parentNode.removeChild(old); }
        var me = svg.querySelector('.ring.you, .dot.you');
        if (!myNodes.length || !me) { return; }
        var n = myNodes[0], count = n.files.length;
        var x = Number(me.getAttribute('cx')) + 15, y = Number(me.getAttribute('cy')) - 15;
        var unwell = accountsUnwell(n);
        var says = 'Your node ' + n.name + ': ' + count + ' file' + (1 === count ? '' : 's') +
            ('active' !== n.state ? ', suspended by the hub’s admin' : n.connected ? '' : ', not connected') +
            (unwell.length ? '; ' + unwell.join('; ') : '');
        var g = el('g', { class: 'nodemark' + (n.connected && 'active' === n.state ? '' : ' off') + (unwell.length ? ' alert' : ''), tabindex: 0, role: 'button' });
        g.setAttribute('aria-label', says);
        g.appendChild(el('title', {}, says));
        g.appendChild(el('rect', { x: x - 5, y: y - 5, width: 10, height: 10, rx: 2, transform: 'rotate(45 ' + x + ' ' + y + ')' }));
        if (unwell.length) { g.appendChild(el('circle', { class: 'alertdot', cx: x + 6, cy: y - 6, r: 3 })); }
        g.addEventListener('click', function (e) { e.stopPropagation(); openNode(); });
        g.addEventListener('keydown', function (e) { if ('Enter' === e.key || ' ' === e.key) { e.preventDefault(); openNode(); } });
        svg.appendChild(g);
    }
    //  What isn't well with a node's accounts, in a few words each
    var ServiceNames = { dropbox: 'Dropbox' };
    function accountsUnwell(n) {
        return (Array.isArray(n.accounts) ? n.accounts : []).filter(function (a) {
            return 'failing' === a.state || 'withdrawn' === a.state;
        }).map(function (a) {
            var name = ServiceNames[a.service] || 'An account';
            return 'withdrawn' === a.state ? name + ' needs connecting again' : name + ' isn\u2019t answering';
        });
    }
    function sinceText(iso) {
        return 'string' === typeof iso ? iso.slice(0, 16).replace('T', ' ') + ' UTC' : '';
    }
    //  An account in the node's panel: how it is, and what to do
    function accountItem(a) {
        var li = html('li');
        var name = ServiceNames[a.service] || a.service;
        li.appendChild(html('strong', name));
        li.appendChild(html('span', ' ' + ('full' === a.access ? 'all of it, read-only' : 'folder' === a.access ? 'its own folder' : ''), 'dim'));
        if ('ok' === a.state) {
            li.appendChild(html('div', a.files + ' file' + (1 === a.files ? '' : 's') + ' shown' +
                (a.syncedAt ? ', looked at ' + sinceText(a.syncedAt) : ''), 'dim'));
        } else if ('failing' === a.state) {
            li.appendChild(html('div', name + ' hasn\u2019t answered your node' + (a.since ? ' since ' + sinceText(a.since) : '') +
                '. Its files cached on your node and the hub still open; your node keeps trying every 5 minutes.', 'warn'));
        } else {
            li.appendChild(html('div', name + ' no longer lets your node in' + (a.since ? ' (since ' + sinceText(a.since) + ')' : '') +
                ': it was disconnected there, or its permission was taken back. Connect it again on your node\u2019s settings page.', 'warn'));
        }
        if (a.problem && 'ok' !== a.state) { li.appendChild(html('div', 'It said: ' + a.problem, 'dim')); }
        else if (a.problem) { li.appendChild(html('div', 'Lately: ' + a.problem, 'warn')); }
        return li;
    }
    function openNode() {
        if (!nodePanel) { return; }
        loadNodes();
        fillNodePanel();
        nodePanel.hidden = false;
        var h = nodePanel.querySelector('h3');
        if (h) { h.setAttribute('tabindex', '-1'); h.focus(); }
    }
    function closeNode() {
        nodePanel.hidden = true;
        while (nodePanel.firstChild) { nodePanel.removeChild(nodePanel.firstChild); }
    }
    function fileItem(f) {
        var li = html('li');
        li.appendChild(html('span', f.path));
        li.appendChild(html('span', ' ' + sizeText(f.size), 'dim'));
        if (!f.url || !/^\/node\/files\/[0-9a-f]{64}$/.test(f.url)) {
            li.appendChild(html('span', ': ' + (f.problem || 'can\u2019t be opened'), 'dim'));
            return li;
        }
        //  where it opens from: the hub's copy, or the node, which must be on
        li.appendChild(html('span', f.cached ? ', cached on the hub' : ', on your node only', f.cached ? 'dim' : 'dim node-only'));
        if ('image' === f.form) {
            var img = html('img');
            img.src = f.url;
            img.alt = f.path;
            img.loading = 'lazy';
            li.appendChild(html('br'));
            li.appendChild(img);
        } else if ('model' === f.form) {
            var a = html('a', 'Open in 3D');
            a.href = '/node/model/' + f.url.slice('/node/files/'.length);
            a.target = '_blank';
            a.rel = 'noopener';
            li.appendChild(document.createTextNode(' '));
            li.appendChild(a);
        } else {
            var b = html('button', 'Show'), pre = html('pre');
            b.type = 'button';
            pre.hidden = true;
            b.addEventListener('click', function () {
                if (!pre.hidden) { pre.hidden = true; b.textContent = 'Show'; return; }
                fetch(f.url + ('ansi' === f.form ? '?as=text' : ''), { credentials: 'same-origin' })
                    .then(function (r) { return r.ok ? r.text() : Promise.reject(new Error('not there')); })
                    .then(function (t) { pre.textContent = t; })
                    .catch(function () { pre.textContent = 'Not available just now: its node may be off.'; })
                    .then(function () { pre.hidden = false; b.textContent = 'Hide'; });
            });
            li.appendChild(document.createTextNode(' '));
            li.appendChild(b);
            li.appendChild(pre);
        }
        return li;
    }
    function fillNodePanel() {
        while (nodePanel.firstChild) { nodePanel.removeChild(nodePanel.firstChild); }
        if (!myNodes.length) { closeNode(); return; }
        myNodes.forEach(function (n, i) {
            var h = html('h3', 'Your node: ' + n.name);
            if (0 === i) {
                var close = html('button', 'Close');
                close.type = 'button';
                close.addEventListener('click', closeNode);
                h.appendChild(close);
            }
            nodePanel.appendChild(h);
            nodePanel.appendChild(html('p', ('active' !== n.state ? 'Suspended by the hub’s admin: its files don’t open until it’s resumed' :
                n.connected ? 'Connected' : 'Not connected: what’s cached on the hub still opens') +
                (n.listedAt ? '. Its list was read ' + n.listedAt.slice(0, 16).replace('T', ' ') + ' UTC' : '') + '. Only you see this.', 'dim'));
            if (n.files.length) {
                var cached = n.files.filter(function (f) { return f.cached; });
                var bytes = cached.reduce(function (sum, f) { return sum + f.size; }, 0);
                nodePanel.appendChild(html('p', cached.length + ' of ' + n.files.length + ' cached on the hub (' + sizeText(bytes) + ').'));
            }
            if (n.problem) { nodePanel.appendChild(html('p', n.problem, 'warn')); }
            var ul = html('ul', undefined, 'node-files');
            n.files.forEach(function (f) { ul.appendChild(fileItem(f)); });
            if (!n.files.length) { ul.appendChild(html('li', n.listedAt ? 'It lists no files.' : 'No files yet: the hub reads your node\u2019s list once it\u2019s connected.', 'dim')); }
            nodePanel.appendChild(ul);
            //  your accounts on it (build_resource_nodes_2.md, 2b)
            if (Array.isArray(n.accounts) && n.accounts.length) {
                nodePanel.appendChild(html('h4', 'Accounts'));
                var au = html('ul', undefined, 'node-accounts');
                n.accounts.forEach(function (a) { au.appendChild(accountItem(a)); });
                nodePanel.appendChild(au);
            }
            //  the sites it fetches for you (build_resource_nodes_2.md, 2a)
            if (n.sites && n.sites.length) {
                nodePanel.appendChild(html('h4', 'Sites'));
                var su = html('ul', undefined, 'node-sites');
                n.sites.forEach(function (site) { su.appendChild(siteItem(site)); });
                nodePanel.appendChild(su);
            }
        });
    }

    //  A link out, to the site itself, in a new tab; only http(s)
    function linkOut(href, text) {
        if ('string' !== typeof href || !/^https?:\/\//.test(href)) { return html('span', text); }
        var a = html('a', text);
        a.href = href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        return a;
    }

    //  A site in the node's panel: a feed's latest items, each opening the
    //  site itself; a picture as itself; when it was fetched, and what went
    //  wrong lately
    function siteItem(site) {
        var li = html('li');
        li.appendChild(linkOut(site.url, site.name));
        li.appendChild(html('span', ' ' + ('feed' === site.kind ? 'feed' : 'picture') +
            (site.fetchedAt ? ', fetched ' + site.fetchedAt.slice(0, 16).replace('T', ' ') + ' UTC' : ', not fetched yet'), 'dim'));
        if ('string' === typeof site.description && site.description) { li.appendChild(html('div', site.description)); }
        if (site.problem) { li.appendChild(html('div', 'Lately: ' + site.problem, 'warn')); }
        if ('feed' === site.kind && site.items) {
            if (site.title) { li.appendChild(html('div', site.title, 'dim')); }
            var items = html('ul');
            site.items.forEach(function (item) {
                var it = html('li');
                it.appendChild(linkOut(item.link, item.title));
                if (item.date) { it.appendChild(html('span', ' ' + item.date.slice(0, 10), 'dim')); }
                items.appendChild(it);
            });
            if (!site.items.length) { items.appendChild(html('li', 'Nothing in it.', 'dim')); }
            li.appendChild(items);
        } else if ('picture' === site.kind && 'string' === typeof site.picture && /^\/node\/files\/[0-9a-f]{64}$/.test(site.picture)) {
            var img = html('img');
            img.src = site.picture;
            img.alt = site.name;
            li.appendChild(html('br'));
            li.appendChild(img);
        }
        return li;
    }

    //  The object opened beside the map (build_object_actions.md §4): its
    //  values in words, a grid look's board to play on, and a form for each
    //  of its actions. Built when opened and kept, its board and words
    //  brought up to date as the object changes, so what someone is typing
    //  or the square they picked stays
    var panel = byId('space-object'), shown = null;
    //  (|settings|: its status and settings even where using it opens
    //  something else, a node terminal's drives)
    function openObject(id, settings) {
        var o = state && state.entities.get(id);
        if (!panel || !o) { return; }
        //  a node terminal's interface: its files, or its status (|settings|
        //  'configure': F, a right-click)
        if ('built' === o.type && o.terminal && true !== settings) { openTerminal(id, 'configure' === settings ? 'storage' : 'files'); return; }
        while (panel.firstChild) { panel.removeChild(panel.firstChild); }
        if (shown && shown.stop) { shown.stop(); }
        shown = { id: id, picked: null, from: null, turned: null, promote: 'q', actions: '' };
        var h = html('h3', o.title);
        var close = html('button', 'Close');
        close.type = 'button';
        close.addEventListener('click', closeObject);
        h.appendChild(close);
        panel.appendChild(h);
        shown.words = html('p');
        panel.appendChild(shown.words);
        if (isGrid(o)) { buildBoard(); }
        shown.said = html('p', '', 'dim');
        shown.said.setAttribute('role', 'status');
        panel.appendChild(shown.said);
        shown.forms = html('div');
        panel.appendChild(shown.forms);
        //  a globe with satellites (H50 step 3): the Earth flat, the
        //  stations over it
        if ('built' === o.type && o.globe && o.orbits) { groundTrack(panel, o); }
        //  one not connected: what it needs
        if ('built' === o.type && o.globe && !o.orbits) {
            panel.insertBefore(html('p', o.node ? 'Its data input is connected, but no satellites have come yet.' : 'Its data input isn\u2019t connected, so it shows no satellites. Its builders connect it to a source of orbits: in build mode, Wiring, Data input (or /connect ' + o.title + ' to hub).', 'dim'), shown.forms);
        }
        //  the files it's made of (a globe's), which go with it into a kit
        if ('built' === o.type && Array.isArray(o.files) && o.files.length) {
            var parts = html('details', undefined, 'parts');
            parts.appendChild(html('summary', 'Its files (' + o.files.length + ')'));
            var plist = html('ul');
            o.files.forEach(function (f) {
                var li = html('li'), a = html('a', String(f.path).split('/').pop());
                a.href = f.path;
                li.appendChild(a);
                li.appendChild(document.createTextNode(', ' + Math.round(f.bytes / 1024).toLocaleString('en') + ' KB: ' + f.credit));
                li.title = 'SHA-256 ' + f.sha256;
                plist.appendChild(li);
            });
            parts.appendChild(plist);
            panel.insertBefore(parts, shown.forms);
        }
        var page = pageOf(o);
        if (page) {
            var more = html('p'), a = html('a', 'Its page: what it is, who made it, its program');
            a.href = page;
            more.appendChild(a);
            panel.appendChild(more);
        }
        panel.hidden = false;
        updateObject();
        h.setAttribute('tabindex', '-1');
        h.focus();
    }
    //  A globe's world map (H50 step 3): the Earth laid flat, the night
    //  side shaded where it is now, and the space stations where they are,
    //  each with its track from half an orbit ago to one orbit ahead; kept
    //  up to date while its panel is open. Worked out here from the orbits
    //  the hub serves and its clock (web/sat_facts.js, web/sky_math.js), as
    //  the 3D view does
    var TrackStations = { 'ISS (ZARYA)': 'ISS', 'CSS (TIANHE)': 'Tiangong' };
    var trackKit = { at: null, kit: null };
    //  the satellite picked in a view (its elements, and its group's
    //  colour), drawn with the stations; null for none
    var trackPicked = null;
    function showSatellite(sat, colour) {
        trackPicked = sat && sat.OBJECT_NAME ? { sat: sat, colour: /^#[0-9a-f]{6}$/i.test(String(colour)) ? colour : '#ffd400' } : null;
        if (shown && shown.redraw) { shown.redraw(); }
    }
    function groundTrack(box, o) {
        var NS = 'http://www.w3.org/2000/svg', id = o.id;
        var el = function (name, attrs) { var e = document.createElementNS(NS, name); Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); }); return e; };
        var svg = el('svg', { viewBox: '0 0 360 180', 'class': 'ground-track', role: 'img', 'aria-label': 'The Earth laid flat: where the space stations are, and night' });
        svg.appendChild(el('image', { href: '/web/globe/earth-day-2k.jpg', x: 0, y: 0, width: 360, height: 180, preserveAspectRatio: 'none' }));
        var night = el('path', { fill: 'rgba(0, 0, 25, 0.55)' });
        var tracks = el('g', {});
        svg.appendChild(night);
        svg.appendChild(tracks);
        var words = html('p', '', 'dim');
        box.insertBefore(words, shown.forms);
        box.insertBefore(svg, words);
        if (trackKit.at !== o.orbits.at) {
            trackKit = {
                at: o.orbits.at,
                kit: Promise.all([
                    import('/web/sat_facts.js'), import('/web/sky_math.js'), fetch('/space/orbits.json').then(function (r) { return r.json(); }),
                    //  what lies under each place, for the words (none if it can't be read)
                    fetch('/web/globe/places.json').then(function (r) { return r.json(); }).catch(function () { return null; })
                ])
            };
        }
        var timer = null;
        var xy = function (lon, lat) { return [(lon + 180).toFixed(1), (90 - lat).toFixed(1)]; };
        trackKit.kit.then(function (got) {
            var facts = got[0], sky = got[1], groups = (got[2] && got[2].groups) || [], placeGrid = got[3];
            var shows = !Array.isArray(o.satellites) || o.satellites.indexOf('stations') >= 0;
            var sats = [];
            groups.forEach(function (g) {
                if ('stations' !== g.group || !shows || !Array.isArray(g.sats)) { return; }
                g.sats.forEach(function (s) { if (TrackStations[s.OBJECT_NAME]) { sats.push(s); } });
            });
            var draw = function () {
                if (!shown || shown.id !== id) { clearInterval(timer); return; }
                var drawn = sats.map(function (s) { return { sat: s, name: TrackStations[s.OBJECT_NAME], colour: '#ffffff' }; });
                if (trackPicked && !TrackStations[trackPicked.sat.OBJECT_NAME]) { drawn.push({ sat: trackPicked.sat, name: trackPicked.sat.OBJECT_NAME, colour: trackPicked.colour }); }
                var ms = hubNow();
                var t = sky.terminator(ms, 2), edge = t.darkPole < 0 ? 180 : 0;
                night.setAttribute('d', 'M0,' + edge + ' ' + t.line.map(function (p) { return 'L' + xy(p[0], p[1]).join(','); }).join(' ') + ' L360,' + edge + ' Z');
                while (tracks.firstChild) { tracks.removeChild(tracks.firstChild); }
                var said = [];
                drawn.forEach(function (d) {
                    var s = d.sat, minutes = Math.min(facts.periodMinutes(s) || 92, 1440), step = Math.max(1, minutes / 150), runs = [], run = [], last = null;
                    for (var k = -minutes / 2; k <= minutes; k += step) {
                        var w = facts.whereIs(s, ms + k * 60000);
                        if (!w) { continue; }
                        if (last && Math.abs(w.lon - last.lon) > 180) { runs.push(run); run = []; }
                        run.push(xy(w.lon, w.lat).join(','));
                        last = w;
                    }
                    runs.push(run);
                    runs.forEach(function (r) { if (r.length > 1) { tracks.appendChild(el('polyline', { points: r.join(' '), fill: 'none', stroke: d.colour, 'stroke-opacity': 0.55, 'stroke-width': 0.8 })); } });
                    var f = facts.satFacts(s, ms);
                    if (!f) { return; }
                    var at = xy(f.lon, f.lat);
                    tracks.appendChild(el('circle', { cx: at[0], cy: at[1], r: 2.6, fill: d.colour, stroke: '#000', 'stroke-width': 0.6 }));
                    var label = el('text', { x: Number(at[0]) + 4, y: Number(at[1]) - 3 });
                    label.textContent = d.name;
                    tracks.appendChild(label);
                    said.push(d.name + ': ' + facts.whereWords(f, placeGrid) + '.');
                });
                words.textContent = said.length ? said.join(' ') : 'No space stations shown on this globe.';
            };
            draw();
            timer = setInterval(draw, 5000);
            if (shown && shown.id === id) { shown.stop = function () { clearInterval(timer); }; shown.redraw = draw; } else { clearInterval(timer); }
        }).catch(function () { words.textContent = 'The world map couldn’t be drawn just now.'; });
    }
    //  A room's node interface (resource_node.md §1.2): its plain panel,
    //  the nodes merged into it and what each drives here, kept up to date
    function openIface(zone) {
        if (!panel || !state) { return; }
        while (panel.firstChild) { panel.removeChild(panel.firstChild); }
        shown = { id: 'iface:' + zone, iface: zone, picked: null, from: null, turned: null, promote: 'q', actions: '' };
        var h = html('h3', 'Node interface');
        var close = html('button', 'Close');
        close.type = 'button';
        close.addEventListener('click', closeObject);
        h.appendChild(close);
        panel.appendChild(h);
        panel.appendChild(html('p', 'Every node with anything in this room, merged into one. Each thing a node drives is wired to it; how busy a wire has been lately is shown, never what passes.', 'dim'));
        shown.words = html('div');
        panel.appendChild(shown.words);
        //  its totals: what each node sent here and its programs' work, as the
        //  hub counts them (asked again every few seconds while it's open)
        shown.totals = html('div');
        panel.appendChild(shown.totals);
        shown.said = html('p', '', 'dim');
        shown.forms = html('div');
        panel.appendChild(shown.said);
        panel.hidden = false;
        updateIface();
        askTotals();
        h.setAttribute('tabindex', '-1');
        h.focus();
    }
    function askTotals() {
        if (!shown || !shown.iface) { return; }
        var mine = shown;
        edit({ op: 'interface' }, function (r) {
            if (shown !== mine) { return; }
            var lines = String(r.said || '').split('\n').filter(function (l) { return 0 === l.indexOf('Totals: '); });
            while (mine.totals.firstChild) { mine.totals.removeChild(mine.totals.firstChild); }
            if (lines.length) {
                mine.totals.appendChild(html('h4', 'Totals'));
                lines.forEach(function (l) { mine.totals.appendChild(html('p', l.slice(8), 'dim')); });
            }
            setTimeout(askTotals, 10000);
        });
    }
    //  A person's deck (resource_node.md §1.2): what their node offers in the
    //  room they're in, kept up to date
    function openDeck(personId) {
        if (!panel || !state) { return; }
        while (panel.firstChild) { panel.removeChild(panel.firstChild); }
        var p = state.entities.get(personId);
        shown = { id: 'deck:' + personId, deck: personId, iface: null, picked: null, from: null, turned: null, promote: 'q', actions: '' };
        var h = html('h3', (p ? nameOf(p) || p.label : 'Someone') + '\u2019s deck');
        var close = html('button', 'Close');
        close.type = 'button';
        close.addEventListener('click', closeObject);
        h.appendChild(close);
        panel.appendChild(h);
        panel.appendChild(html('p', 'The device they carry to work the electronics around them; with a node of their own, that node: what it offers in this room while they\u2019re here.', 'dim'));
        shown.words = html('div');
        panel.appendChild(shown.words);
        //  what their node shares with this person, to open (resource_node.md §4)
        shown.files = html('div');
        panel.appendChild(shown.files);
        shown.said = html('p', '', 'dim');
        shown.forms = html('div');
        panel.appendChild(shown.said);
        panel.hidden = false;
        updateDeck();
        var mine = shown;
        fetch('/node/shared.json?owner=' + encodeURIComponent(personId.replace(/^person:/, '')), { credentials: 'same-origin' })
            .then(function (r) { return r.ok ? r.json() : { files: [] }; })
            .then(function (j) {
                if (shown !== mine) { return; }
                mine.files.appendChild(html('h4', 'Shared with you'));
                if (!j.files || !j.files.length) { mine.files.appendChild(html('p', 'Nothing of theirs is shared with you.', 'dim')); return; }
                mine.files.appendChild(fileList(j.files, function (t) { if (shown === mine) { mine.said.textContent = t; } }, true));
            })
            .catch(function () { /* none to show */ });
        h.setAttribute('tabindex', '-1');
        h.focus();
    }
    //  A list of node files to open, each in a new tab; with |copy|, a button
    //  copying each to one's own node's inbox, what the hub says passed to
    //  |say|; with |inFolder|, not saying the folder each is in
    function fileList(files, say, copy, inFolder) {
        var ul = html('ul');
        files.forEach(function (f) {
            var li = html('li'), a = html('a', f.path.split('/').pop());
            a.href = f.url;
            a.target = '_blank';
            a.rel = 'noopener';
            li.appendChild(a);
            var folder = f.path.split('/').slice(0, -1).join('/');
            li.appendChild(document.createTextNode(' (' + f.form + ', ' + sizeWords(f.size) + (folder && !inFolder ? ', in ' + folder : '') + ') '));
            if (copy) {
                var cp = html('button', 'Copy to my node');
                cp.type = 'button';
                cp.title = 'Your own node fetches a copy into its inbox folder, with a note of where it came from';
                cp.addEventListener('click', function () {
                    edit({ op: 'copy', file: f.sha256 || f.path }, function (r) { say(String(r.said || '')); });
                });
                li.appendChild(cp);
            }
            ul.appendChild(li);
        });
        return ul;
    }
    function sizeWords(n) { return n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : Math.round(n / 104857.6) / 10 + ' MB'; }
    //  |files| under |at| as folders to open, each with how many files it
    //  holds, the files at |at| itself listed after them
    function folderTree(files, at, say, copy) {
        var box = html('div'), here = [], folders = new Map();
        files.forEach(function (f) {
            var rest = f.path.slice(at.length), cut = rest.indexOf('/');
            if (cut < 0) { here.push(f); return; }
            var name = rest.slice(0, cut);
            if (!folders.has(name)) { folders.set(name, []); }
            folders.get(name).push(f);
        });
        folders.forEach(function (list, name) {
            var d = html('details'), sum = html('summary', name + '/ (' + list.length + ' ' + (1 === list.length ? 'file' : 'files') + ')');
            d.appendChild(sum);
            //  drawn when first opened
            d.addEventListener('toggle', function () { if (d.open && 1 === d.children.length) { d.appendChild(folderTree(list, at + name + '/', say, copy)); } });
            box.appendChild(d);
        });
        if (here.length) { box.appendChild(fileList(here, say, copy, true)); }
        return box;
    }
    //  The interface window (the owner's, 2026-12-21): a large panel under
    //  the view, over it in full screen, for what has an interface of its
    //  own (node terminals now; decks, the node interface and terminals'
    //  own programs later), in tabs. One at a time; Close or Escape closes
    //  it. A tab may borrow the side panel (a thing's settings) while shown
    var ifaceWin = (function () {
        var box = byId('iface-window'), cur = null, home = null;
        function giveBack() {
            if (!home) { return; }
            home.parent.insertBefore(panel, home.next);
            home = null;
            closeObject();
        }
        function close() {
            if (!cur) { return; }
            giveBack();
            cur = null;
            box.hidden = true;
            while (box.firstChild) { box.removeChild(box.firstChild); }
        }
        function show(key) {
            if (!cur) { return; }
            giveBack();
            cur.tab = key;
            cur.said.textContent = '';
            cur.tabs.forEach(function (t) {
                t.button.setAttribute('aria-selected', t.key === key ? 'true' : 'false');
                t.button.tabIndex = t.key === key ? 0 : -1;
            });
            while (cur.body.firstChild) { cur.body.removeChild(cur.body.firstChild); }
            cur.tabs.filter(function (t) { return t.key === key; })[0].draw(cur.body, cur);
        }
        //  |o|: { id, title, about, tabs: [{ key, label, draw(into, win) }], tab }
        function open(o) {
            close();
            var win = { id: o.id, tabs: o.tabs, data: {}, said: html('p', '', 'dim') };
            cur = win;
            win.say = function (t) { if (cur === win) { win.said.textContent = t; } };
            var h = html('h3', o.title), x = html('button', 'Close');
            x.type = 'button';
            x.title = 'Close it (Esc)';
            x.addEventListener('click', close);
            h.appendChild(x);
            box.appendChild(h);
            if (o.about) { box.appendChild(html('p', o.about, 'dim')); }
            var bar = html('div', undefined, 'iface-tabs');
            bar.setAttribute('role', 'tablist');
            o.tabs.forEach(function (t, i) {
                var b = html('button', t.label);
                b.type = 'button';
                b.setAttribute('role', 'tab');
                b.addEventListener('click', function () { show(t.key); });
                //  the arrows between tabs, as tab lists go
                b.addEventListener('keydown', function (e) {
                    var step = 'ArrowRight' === e.key ? 1 : 'ArrowLeft' === e.key ? -1 : 0;
                    if (!step) { return; }
                    e.preventDefault();
                    var next = o.tabs[(i + step + o.tabs.length) % o.tabs.length];
                    show(next.key);
                    next.button.focus();
                });
                t.button = b;
                bar.appendChild(b);
            });
            box.appendChild(bar);
            win.body = html('div', undefined, 'iface-body');
            win.body.setAttribute('role', 'tabpanel');
            box.appendChild(win.body);
            box.appendChild(win.said);
            box.hidden = false;
            show(o.tab || o.tabs[0].key);
            h.setAttribute('tabindex', '-1');
            h.focus({ preventScroll: isFull() });
            if (!isFull() && box.scrollIntoView) { box.scrollIntoView({ block: 'nearest' }); }
        }
        box.addEventListener('keydown', function (e) { if ('Escape' === e.key) { e.preventDefault(); e.stopPropagation(); close(); } });
        return {
            open: open,
            close: close,
            show: show,
            current: function () { return cur; },
            //  the side panel shown in |into| until another tab or Close
            lendPanel: function (into) {
                if (!home) { home = { parent: panel.parentNode, next: panel.nextSibling }; }
                into.appendChild(panel);
            }
        };
    })();
    //  A node terminal (resource_node.md §1.2): the hub's default interface,
    //  in the interface window. Files (E, a click): each node it opens a
    //  drive, listing what that node shares with the one using it. Its
    //  status (F, a right-click): Storage, Computation, Permissions, and its
    //  own Settings
    function openTerminal(id, tab) {
        var o = state && state.entities.get(id);
        if (!o) { return; }
        //  its drives, read once while it's open
        var drives = function (win, then) {
            if (win.data.drives) { return then(win.data.drives); }
            fetch('/node/terminal.json?thing=' + encodeURIComponent(id), { credentials: 'same-origin' })
                .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
                .then(function (x) {
                    if (ifaceWin.current() !== win) { return; }
                    win.data.drives = x.ok ? x.j.drives : String(x.j.error || 'It can’t be read just now.');
                    then(win.data.drives);
                })
                .catch(function () { win.say('It can’t be read just now; try again.'); });
        };
        var reading = function (into) { into.appendChild(html('p', 'Reading its drives…', 'dim')); };
        var redraw = function (into) { while (into.firstChild) { into.removeChild(into.firstChild); } };
        var nodeName = function (d) { return d.title + (d.own ? ' (yours)' : '') + (d.online ? '' : ' (away)'); };
        var table = function (heads) {
            var t = html('table', undefined, 'iface-table'), head = t.insertRow();
            heads.forEach(function (c) { var th = html('th', c); th.scope = 'col'; head.appendChild(th); });
            return t;
        };
        ifaceWin.open({
            id: id,
            title: o.title || 'Node terminal',
            about: 'A node terminal: each node it opens is a drive. Anyone here may use it; what you see is what each node shares with you.',
            tab: tab || 'files',
            tabs: [
                { key: 'files', label: 'Files', draw: function (into, win) {
                    reading(into);
                    drives(win, function (ds) {
                        if (win.tab !== 'files') { return; }
                        redraw(into);
                        if ('string' === typeof ds) { into.appendChild(html('p', ds)); return; }
                        if (!ds.length) { into.appendChild(html('p', 'It opens no drives yet.')); return; }
                        ds.forEach(function (d) {
                            into.appendChild(html('h4', nodeName(d)));
                            if (d.note) { into.appendChild(html('p', d.note, 'dim')); }
                            else if (!d.files.length) { into.appendChild(html('p', d.library ? 'Nothing in it yet.' : d.own ? 'Nothing on it the hub can open.' : 'Nothing on it is shared with you.', 'dim')); }
                            //  (the library's: nothing copied from it to a node yet)
                            else { into.appendChild(folderTree(d.files, '', win.say, !d.own && !d.library)); }
                        });
                    });
                } },
                { key: 'storage', label: 'Storage', draw: function (into, win) {
                    reading(into);
                    drives(win, function (ds) {
                        if (win.tab !== 'storage') { return; }
                        redraw(into);
                        if ('string' === typeof ds) { into.appendChild(html('p', ds)); return; }
                        var t = table(['Drive', 'Connected', 'Files you may open', 'Their size']);
                        ds.forEach(function (d) {
                            var r = t.insertRow(), size = 0;
                            d.files.forEach(function (f) { size += f.size; });
                            r.insertCell().textContent = nodeName(d);
                            r.insertCell().textContent = d.online ? (d.since ? 'since ' + new Date(d.since).toLocaleString() : 'yes') : 'away';
                            r.insertCell().textContent = d.note ? '—' : String(d.files.length);
                            r.insertCell().textContent = d.note ? '—' : sizeWords(size);
                        });
                        into.appendChild(t);
                        into.appendChild(html('p', 'Uploads, downloads, permissions and limits aren’t counted here yet.', 'dim'));
                    });
                } },
                { key: 'computation', label: 'Computation', draw: function (into, win) {
                    //  what's wired here through the nodes it opens, from the
                    //  live model
                    reading(into);
                    drives(win, function (ds) {
                        if (win.tab !== 'computation') { return; }
                        redraw(into);
                        if ('string' === typeof ds) { into.appendChild(html('p', ds)); return; }
                        var ids = [];
                        ds.forEach(function (d) { ids = ids.concat(d.ids || [d.node]); });
                        var rows = [];
                        state.links.forEach(function (l) { if (l.zone === o.zone && 'terminal' !== l.kind && ids.indexOf(l.node) >= 0) { rows.push(l); } });
                        if (!rows.length) { into.appendChild(html('p', 'Nothing here is driven by its nodes.')); return; }
                        var t = table(['Thing', 'Node', 'Its wire', 'Its program']);
                        rows.forEach(function (l) {
                            var e = state.entities.get(l.from), r = t.insertRow();
                            r.insertCell().textContent = e ? (e.title || nameOf(e) || l.from) : l.from;
                            r.insertCell().textContent = nodeTitle(l.node);
                            r.insertCell().textContent = Busy[l.streaming ? 4 : (l.busy || 0)];
                            r.insertCell().textContent = l.compute ? 'working, ' + (l.rate || 0) + ' steps a minute' : '\u2014';
                        });
                        into.appendChild(t);
                        into.appendChild(html('p', 'Computation time, data moved, permissions and limits aren\u2019t counted here yet.', 'dim'));
                    });
                } },
                { key: 'permissions', label: 'Permissions', draw: function (into) {
                    into.appendChild(html('p', 'Coming: what each node may do and offer in this room, and what the people here may see and use through it.', 'dim'));
                } },
                { key: 'settings', label: 'Settings', draw: function (into) {
                    //  its own panel, as for any thing
                    ifaceWin.lendPanel(into);
                    openObject(id, true);
                } }
            ]
        });
    }
    function updateDeck() {
        var into = shown.words, me = standing(), z = me && state.entities.get(me.place);
        while (into.firstChild) { into.removeChild(into.firstChild); }
        var offers = z ? (z.stations || []).concat(z.screens || []).filter(function (s) { return s.with === shown.deck; }) : [];
        if (!offers.length) { into.appendChild(html('p', 'Their deck offers nothing here just now.')); return; }
        var ul = html('ul');
        offers.forEach(function (s) {
            var line = s.style ? 'A screen, ' + s.name + (s.values && s.values.show ? ': \u201c' + s.values.show + '\u201d' : '') : 'A station, ' + s.name + (s.playing ? ': ' + s.playing : '') + (s.tracks ? ' (' + s.tracks.length + ' tracks of its own)' : '');
            ul.appendChild(html('li', line + ', from ' + s.node.replace(/^leaf:/, '') + '.'));
        });
        into.appendChild(ul);
    }
    var Busy = ['idle', 'a little busy', 'busy', 'very busy', 'streaming'];
    function nodeTitle(n) {
        if ('hub' === n) { return 'The hub'; }
        var e = state && state.entities.get(n);
        return e ? (e.title || e.name || n) : n.replace(/^leaf:/, '');
    }
    function updateIface() {
        var into = shown.words, byNode = new Map();
        while (into.firstChild) { into.removeChild(into.firstChild); }
        state.links.forEach(function (l) {
            //  (a seat's link to its game is no node's)
            if (l.zone !== shown.iface || 'seat' === l.kind) { return; }
            var thing = state.entities.get(l.from);
            var name = thing ? (thing.title || nameOf(thing)) : l.from;
            var line = 'terminal' === l.kind ? name + ' (a node terminal)' : name + ': ' + Busy[l.busy || 0];
            (l.nodes || [l.node]).forEach(function (n) {
                if (!byNode.has(n)) { byNode.set(n, []); }
                byNode.get(n).push(line);
            });
        });
        if (!byNode.size) {
            into.appendChild(html('p', 'No node drives anything here yet.'));
            return;
        }
        byNode.forEach(function (lines, n) {
            into.appendChild(html('h4', nodeTitle(n)));
            var ul = html('ul');
            lines.sort().forEach(function (t) { ul.appendChild(html('li', t)); });
            into.appendChild(ul);
        });
    }
    //  a tool being aimed (10d): the next thing clicked, with its colour or
    //  which way to grow
    var useAim = null;
    function useOn(id) {
        var aim = useAim;
        useAim = null;
        //  the tracer: in one's own view alone, nothing sent
        if (aim && aim.trace) {
            var on = view3d && view3d.trace ? view3d.trace(id) : false;
            var e = state && state.entities.get(id);
            var name = 0 === id.indexOf('iface:') ? 'the node interface' : e ? (e.title || nameOf(e) || e.label || id) : id;
            var line = view3d ? (on ? 'Tracing ' + name + '\u2019s connections.' : 'No longer tracing ' + name + '.') : 'The tracer shows connections in 3D.';
            if (shown && shown.said) { shown.said.textContent = line; }
            setStatus(line);
            return;
        }
        var m = { op: 'use', thing: id.replace(/^built:/, '') };
        if (aim && aim.colour) { m.colour = aim.colour; }
        if (aim && false === aim.grow) { m.grow = false; }
        edit(m, function (r) { if (shown) { shown.said.textContent = String(r.said || ''); } });
        if (state) { draw(); }
    }
    //  Sitting (H43 step c): on |id|'s seat |seat|, or its nearest free
    //  one; walking over first if it's far. What the hub says, said
    function sitOn(id, seat) {
        var m = { op: 'sit', thing: String(id).replace(/^built:/, '') };
        if ('number' === typeof seat) { m.seat = seat; }
        edit(m, sitSaid);
    }
    function standUp() { edit({ op: 'stand' }, sitSaid); }
    function sitSaid(r) {
        var text = String(r.said || '');
        if (shown) { shown.said.textContent = text; }
        setStatus(text);
    }
    //  the seat one sits on, if one sits
    function mySeat() { var me = standing(); return (me && me.seat) || null; }
    //  a thing to sit on: the one stood by, or the nearest with seats here,
    //  within a few steps
    //  A node terminal within reach, the nearest (the hub's "by" counts no
    //  built things but seats one went to), its drives opened
    function useTerminalNear(tab) {
        var me = standing(), zone = shownZone();
        if (!me || !zone) { return false; }
        var at = posAt(me, zone), best = null, far = 2.5;
        state.entities.forEach(function (e) {
            if ('built' !== e.type || e.zone !== zone.id || !e.terminal || !e.at) { return; }
            var d = Math.hypot(e.at.x - at.x, e.at.z - at.z);
            if (d < far) { far = d; best = e; }
        });
        if (best) { openTerminal(best.id, tab); }
        return !!best;
    }
    function seatNear() {
        var me = standing(), zone = shownZone();
        if (!me || !zone) { return null; }
        var by = me.near && state.entities.get(me.near);
        if (by && 'built' === by.type && (by.seats || []).length && !by.heldBy) { return by; }
        var at = posAt(me, zone), best = null, far = 2.5;
        state.entities.forEach(function (e) {
            if ('built' !== e.type || e.zone !== zone.id || !(e.seats || []).length || e.heldBy || !e.at) { return; }
            var d = Math.hypot(e.at.x - at.x, e.at.z - at.z);
            if (d < far) { far = d; best = e; }
        });
        //  a board's room's furniture: by its nearest seat (sat on by name)
        (zone.furniture || []).forEach(function (f) {
            (f.seats || []).forEach(function (s) {
                var d = Math.hypot(s.x - at.x, s.z - at.z);
                if (d < far) { far = d; best = { id: 'furniture:' + f.name }; }
            });
        });
        return best;
    }
    //  a throw being aimed (10b): the next click on the floor throws there
    var throwAim = null, throwCharge = 0;
    svg.addEventListener('keyup', function (e) {
        if (!throwCharge || !bound('throw', e.code)) { return; }
        var strength = Math.min(1, Math.max(0.15, (performance.now() - throwCharge) / 1200));
        throwCharge = 0;
        edit({ op: 'throw', pitch: 25, strength: Math.round(strength * 100) / 100 }, function (r) { setStatus(String(r.said || '')); });
    });
    svg.addEventListener('blur', function () { throwCharge = 0; });
    function throwAt(at) {
        throwAim = null;
        edit({ op: 'throw', at: { x: at.x, z: at.z } }, function (r) { if (shown) { shown.said.textContent = String(r.said || ''); } });
    }
    function closeObject() {
        if (shown && shown.stop) { shown.stop(); }
        shown = null;
        if (panel) { panel.hidden = true; while (panel.firstChild) { panel.removeChild(panel.firstChild); } }
    }
    //  (from its panel, or from a view with no panel open: the 3D set)
    function useAction(o, a, args) {
        if (a.confirm && !window.confirm(a.confirm)) { return; }
        var panel = shown && shown.id === o.id ? shown.said : null;
        if (!ws || 1 !== ws.readyState) {
            if (panel) { panel.textContent = 'Not connected just now; try again.'; } else { setStatus('Not connected just now; try again.'); }
            return;
        }
        if (panel) { panel.textContent = ''; }
        //  for those standing near it: step up to it first
        var mine = standing();
        if ('near' === a.who && mine && mine.near !== o.id && o.zone === mine.place) { send('approach', { near: o.id }); }
        send('use', { object: o.id, action: a.name, args: args });
    }
    function actionOf(o, name) { return (o.actions || []).filter(function (a) { return a.name === name; })[0] || null; }
    //  a form for an action: its arguments, then a button saying it
    var WhoSaid = { here: 'for those in this place', near: 'for those standing near it', owner: 'for its owner',
        handlers: 'for those who look after it', listed: 'for those its owner names' };
    function actionForm(o, a) {
        var f = html('form'), names = Object.keys(a.args || {});
        f.setAttribute('data-action', a.name);
        names.forEach(function (k) {
            var spec = a.args[k], label = html('label', k + ' '), input;
            if ('choice' === spec.kind) {
                input = html('select');
                [''].concat(spec.of || []).forEach(function (w) {
                    var op = html('option', w || '(any)');
                    op.value = w;
                    input.appendChild(op);
                });
            } else {
                input = html('input');
                input.type = 'boolean' === spec.kind ? 'checkbox' : 'number' === spec.kind ? 'number' : 'text';
                if ('number' === spec.kind) { input.min = spec.min; input.max = spec.max; }
                if ('text' === spec.kind) { input.maxLength = spec.maxLength || 200; input.size = Math.min(20, spec.maxLength || 20); }
            }
            input.name = k;
            label.appendChild(input);
            f.appendChild(label);
        });
        var b = html('button', a.label || a.name);
        b.type = 'submit';
        f.appendChild(b);
        //  a chessboard's sides are chosen before the first move (H49)
        if ('chess' === o.kind && ('swap' === a.name || 'random' === a.name) && (o.values || {}).moves > 0) {
            Array.prototype.forEach.call(f.querySelectorAll('button, input, select'), function (x) { x.disabled = true; });
            f.title = 'Sides are chosen before the first move: reset the board to choose again.';
        }
        if (WhoSaid[a.who]) { f.appendChild(html('span', ' ' + WhoSaid[a.who], 'dim')); }
        f.addEventListener('submit', function (e) {
            e.preventDefault();
            var args = {};
            names.forEach(function (k) {
                var input = f.elements[k];
                args[k] = 'checkbox' === input.type ? input.checked : input.value;
            });
            useAction(o, a, args);
            names.forEach(function (k) { if ('text' === f.elements[k].type) { f.elements[k].value = ''; } });
        });
        return f;
    }
    //  The board to play on: a square is a button; pick a piece and then
    //  where it goes (by click, tap or keyboard), or drag it there. Its
    //  move is the action "move", said as e2e4
    function buildBoard() {
        var table = html('table', undefined, 'chessboard'), cells = [];
        var caption = html('caption', '', 'sr');
        table.appendChild(caption);
        for (var r = 0; r < 8; r++) {
            var tr = html('tr'), th = html('th');
            th.scope = 'row';
            tr.appendChild(th);
            for (var f = 0; f < 8; f++) {
                var td = html('td'), b = html('button');
                b.type = 'button';
                td.appendChild(b);
                tr.appendChild(td);
                cells.push({ td: td, b: b, rank: th });
            }
            table.appendChild(tr);
        }
        var foot = html('tr');
        foot.appendChild(html('td'));
        var files = [];
        for (var k = 0; k < 8; k++) { var fh = html('th'); fh.scope = 'col'; foot.appendChild(fh); files.push(fh); }
        table.appendChild(foot);
        //  cells[n] shows square at(n): the board turned, black at the foot
        var at = function (n) { return shown.turned ? 63 - n : n; };
        var buttons = cells.map(function (c) { return c.b; });
        //  where a drag ends: the square under the pointer, if one
        var under = function (e) {
            var over = document.elementFromPoint(e.clientX, e.clientY);
            return buttons.indexOf(over && over.closest ? over.closest('button') : null);
        };
        cells.forEach(function (cell, n) {
            cell.b.addEventListener('pointerdown', function (e) {
                if (0 !== e.button) { return; }
                shown.from = at(n);
                //  a touch holds its first element; let the end land where it's let go
                if (cell.b.hasPointerCapture && cell.b.hasPointerCapture(e.pointerId)) { cell.b.releasePointerCapture(e.pointerId); }
            });
            cell.b.addEventListener('keydown', function (e) {
                if ('Enter' === e.key || ' ' === e.key) { e.preventDefault(); pick(at(n)); }
            });
        });
        table.addEventListener('pointerup', function (e) {
            var from = shown.from, n = under(e);
            shown.from = null;
            if (null === from || n < 0) { return; }
            if (at(n) === from) { pick(from); } else { shown.picked = null; play(from, at(n)); }
        });
        var tools = html('p', '', 'grid-tools'), turn = html('button', 'Turn the board');
        turn.type = 'button';
        turn.addEventListener('click', function () { shown.turned = !shown.turned; updateObject(); });
        tools.appendChild(turn);
        var promo = html('label', ' A pawn reaching the end becomes a ');
        var select = html('select');
        [['q', 'queen'], ['r', 'rook'], ['b', 'bishop'], ['n', 'knight']].forEach(function (x) {
            var op = html('option', x[1]);
            op.value = x[0];
            select.appendChild(op);
        });
        select.addEventListener('change', function () { shown.promote = select.value; });
        promo.appendChild(select);
        tools.appendChild(promo);
        //  in 3D, a held piece's squares lit blue and pink (kept on this
        //  device; off, as in a tournament, only the square it's over)
        var hints = html('label', ' '), hintBox = html('input');
        hintBox.type = 'checkbox';
        hintBox.checked = moveHints;
        hintBox.addEventListener('change', function () { window.hubMap.setMoveHints(hintBox.checked); });
        hints.appendChild(hintBox);
        hints.appendChild(document.createTextNode(' In 3D, show where a held piece may go'));
        tools.appendChild(hints);
        panel.appendChild(table);
        panel.appendChild(tools);
        //  its clocks, if it has them, counting down
        var clocks = html('p', '', 'grid-clocks');
        clocks.hidden = true;
        panel.appendChild(clocks);
        //  the game's moves so far, the latest in view
        var moves = html('p', '', 'grid-moves');
        moves.setAttribute('aria-label', 'The moves');
        panel.appendChild(moves);
        shown.board = { caption: caption, cells: cells, files: files, at: at, moves: moves, clocks: clocks };
    }
    //  a square chosen: a piece to move, or where the one picked goes
    function pick(i) {
        var o = state.entities.get(shown.id), squares = o && gridSquares(o);
        if (!squares || !canAct()) { return; }
        var p = shown.picked;
        if (null === p) {
            if (squares[i]) { shown.picked = i; }
        } else if (p === i) {
            shown.picked = null;
        } else if (squares[i] && isWhite(squares[i]) === isWhite(squares[p])) {
            shown.picked = i;
        } else {
            shown.picked = null;
            play(p, i);
        }
        updateObject();
    }
    //  whether the viewer may act: in the world, where the hub has places
    function canAct() { return !!standing() || !zones().length; }
    function play(from, to) {
        if (playMove(shown.id, from, to)) { updateObject(); }
    }
    //  a move on chessboard |id|, from square to square (by index, rank 8
    //  first), wherever it's played (its panel, the 3D view's set): the
    //  action "move", said as e2e4; whether it was sent
    function playMove(id, from, to) {
        if (!canAct()) { return false; }
        var o = state && state.entities.get(id), squares = o && gridSquares(o), a = o && actionOf(o, 'move');
        var text = squares && moveText(squares, from, to, shown && shown.id === id ? shown.promote : undefined);
        if (!text) { return false; }
        var names = Object.keys((a && a.args) || {});
        if (!a || !names.length) {
            if (shown && shown.id === id) { shown.said.textContent = o.title + " doesn't take moves."; } else { setStatus(o.title + " doesn't take moves."); }
            return false;
        }
        var args = {};
        args[names[0]] = text;
        useAction(o, a, args);
        return true;
    }
    //  a chessboard as a view draws it: its squares (and its FEN), its last
    //  move's two, whose turn, its clocks now in words, its players' names; null for an object that isn't
    //  one (or has no position yet)
    function gridOf(id) {
        var o = state && state.entities.get(id);
        if (!o || !isGrid(o)) { return null; }
        var v = o.values || {};
        return { squares: gridSquares(o), fen: v.board, last: moveSquares(v.lastMove), turn: 'black' === v.turn ? 'black' : 'white', state: v.state || '', clocks: clocksText(v, Date.now()),
            white: 'string' === typeof v.white ? v.white : '', black: 'string' === typeof v.black ? v.black : '' };
    }
    //  The shown board's clocks, as they stand now
    function showClocks() {
        var o = shown && shown.board && state && state.entities.get(shown.id);
        if (!o) { return; }
        var text = clocksText(o.values || {}, Date.now());
        shown.board.clocks.hidden = !text;
        if (shown.board.clocks.textContent !== text) { shown.board.clocks.textContent = text; }
    }
    setInterval(showClocks, 1000);
    //  The panel brought up to date with its object; closed if it's gone
    //  A seat's sitters, and the game it's a player's place at (2026-12-21)
    function seatWords(o) {
        if (!(o.seats || []).length) { return ''; }
        var inst = o.id.replace(/^built:/, ''), who = [];
        state.presence.forEach(function (x) { if (x.seat && x.seat.thing === inst) { var p = state.entities.get(x.person); who.push(p ? (nameOf(p) || p.label) : 'someone'); } });
        var game = o.plays && state.entities.get(o.plays.game);
        return (who.length ? 'Sitting here: ' + who.join(', ') + '.' : 'No one is sitting here.') +
            (o.plays ? ' A player\u2019s seat at ' + (game ? game.title : 'a game') + ', as ' + o.plays.side + ': sitting here before the game starts takes that seat.' : '');
    }
    function updateObject() {
        if (!shown) { return; }
        if (shown.iface) { if (state) { updateIface(); } return; }
        if (shown.deck) { if (state) { updateDeck(); } return; }
        var o = state && state.entities.get(shown.id);
        if (!o) { closeObject(); return; }
        //  a built thing: where it is (or who holds it), and what it is
        shown.words.textContent = 'built' === o.type ? [o.said, o.description || '', seatWords(o)].join(' ').trim() : describe(o);
        var squares = gridSquares(o), board = shown.board;
        if (board && squares) {
            var v = o.values || {};
            if (null === shown.turned) {
                //  black at the foot for someone seated at black alone
                var me = state.entities.get(you), name = me ? String(me.label || '').replace(/^@/, '') : '';
                var seat = function (x) { return 'string' === typeof x ? x.replace(/^@/, '') : ''; };
                shown.turned = !!name && seat(v.black) === name && seat(v.white) !== name;
            }
            //  sides are chosen before the first move: after it, greyed
            var started = 'number' === typeof v.moves && v.moves > 0;
            Array.prototype.forEach.call(shown.forms ? shown.forms.querySelectorAll('form[data-action="swap"], form[data-action="random"]') : [], function (f) {
                Array.prototype.forEach.call(f.querySelectorAll('button, input, select'), function (x) { x.disabled = started; });
                f.title = started ? 'Sides are chosen before the first move: reset the board to choose again.' : '';
            });
            var last = moveSquares(v.lastMove);
            board.caption.textContent = 'The board, ' + ('black' === v.turn ? 'black' : 'white') + ' to move' +
                (v.lastMove ? '; the last move ' + v.lastMove : '');
            board.cells.forEach(function (cell, n) {
                var i = board.at(n), c = squares[i], f = i % 8, r = Math.floor(i / 8);
                cell.td.className = ((f + r) % 2 ? 'd' : 'l') + (last.indexOf(i) >= 0 ? ' last' : '') + (shown.picked === i ? ' picked' : '');
                cell.b.textContent = '';
                if (c) {
                    var span = html('span', PieceGlyphs[c.toLowerCase()] + '︎', isWhite(c) ? 'w' : 'b');
                    span.setAttribute('aria-hidden', 'true');
                    cell.b.appendChild(span);
                }
                cell.b.setAttribute('aria-label', squareSaid(squares, i) + (shown.picked === i ? ', picked' : ''));
                if (0 === n % 8) { cell.rank.textContent = String(8 - Math.floor(i / 8)); }
            });
            board.files.forEach(function (th, n) { th.textContent = squareName(board.at(n)).charAt(0); });
            showClocks();
            var said = movesText(v) + ('string' === typeof v.result ? ' ' + v.result : '');
            if (board.moves.textContent !== said) {
                board.moves.textContent = said;
                board.moves.scrollTop = board.moves.scrollHeight;
            }
        }
        //  what can be done with it is for those in the world (who have
        //  the chat open), as the hub's rules say; others only look
        var inWorld = canAct();
        var tuning = 'radio' === o.player ? stationOf(o) : null;
        var said = JSON.stringify([o.actions || [], inWorld, o.globe && o.orbits ? satHeightsOf(o) : 0, o.carry || null, o.heldBy || null, !!o.away, o.reacts || null, o.tool || null, tuning && [o.on, o.tuned, o.playingSince, tuning.here, radio.on, Object.keys(radio.sites).join(','), o.on && tuning.station && !tuning.station.url && trackNow(o, tuning.station) ? trackNow(o, tuning.station).n : null]]);
        if (said !== shown.actions) {
            shown.actions = said;
            while (shown.forms.firstChild) { shown.forms.removeChild(shown.forms.firstChild); }
            //  a built thing that may be carried (10a): picked up, put down,
            //  or sent home by its keepers (the hub says who may)
            //  a globe with satellites (H50): their heights switched for
            //  everyone there, true or raised
            var orbiting = 'built' === o.type && !!o.globe && !!o.orbits;
            var usable = 'built' === o.type && ('light' === o.kind || orbiting || (o.reacts || []).some(function (x) { return 'used' === x.on; }));
            if (inWorld && usable) {
                var raisedNow = orbiting && 'raised' === satHeightsOf(o);
                var urow = html('div', undefined, 'row'), ub0 = html('button', 'light' === o.kind ? 'Switch' : orbiting ? (raisedNow ? 'True heights' : 'Raise satellites') : 'Use');
                ub0.type = 'button';
                ub0.title = orbiting
                    ? (raisedNow ? 'Put the satellites back at their true heights, for everyone here (you must be near it)' : 'Raise the satellites so low orbits show, for everyone here; geostationary stays where it is (you must be near it)')
                    : 'Use it by hand (you must be near it)';
                ub0.addEventListener('click', function () {
                    edit({ op: 'touch', thing: o.id.replace(/^built:/, '') }, function (r) { if (shown) { shown.said.textContent = String(r.said || ''); } });
                });
                urow.appendChild(ub0);
                shown.forms.appendChild(urow);
            }
            if (inWorld && 'built' === o.type && (o.carry || o.away)) {
                var row = html('div', undefined, 'row'), tid = o.id.replace(/^built:/, '');
                var act = function (label, tip, op) {
                    var b = html('button', label);
                    b.type = 'button';
                    b.title = tip;
                    b.addEventListener('click', function () {
                        edit({ op: op, thing: tid }, function (r) { if (shown) { shown.said.textContent = String(r.said || ''); } });
                    });
                    row.appendChild(b);
                };
                //  a tool held (10d): aimed at a thing, then clicked
                if (o.heldBy === you && o.tool) {
                    var aimAt = function (label, tip, aim) {
                        var ub = html('button', label);
                        ub.type = 'button';
                        ub.title = tip;
                        ub.addEventListener('click', function () {
                            useAim = aim();
                            shown.said.textContent = 'Now click (or tap) the thing.';
                            setStatus('Click the thing.');
                            if (state) { draw(); }
                        });
                        row.appendChild(ub);
                    };
                    if ('paint' === o.tool) {
                        var colours = document.createElement('select');
                        colours.title = 'The colour to paint with';
                        Object.keys(Colours).forEach(function (n) { var op = html('option', n); op.value = n; colours.appendChild(op); });
                        row.appendChild(colours);
                        aimAt('Paint…', 'Then click (or tap) the thing to paint', function () { return { colour: colours.value }; });
                    } else if ('inflate' === o.tool) {
                        aimAt('Grow…', 'Then click (or tap) the thing to make bigger', function () { return { grow: true }; });
                        aimAt('Shrink…', 'Then click (or tap) the thing to make smaller', function () { return { grow: false }; });
                    } else if ('grab' === o.tool) {
                        aimAt('Grab…', 'Then click (or tap) the thing to hold out in front of you; Throw launches it', function () { return {}; });
                    } else if ('trace' === o.tool) {
                        aimAt('Trace…', 'Then click (or tap) a thing, a person or the sphere in the wall: its connections shown, straight, in your view (again: hidden)', function () { return { trace: true }; });
                        var cb = html('button', 'Clear traces');
                        cb.type = 'button';
                        cb.title = 'Hide every connection you traced';
                        cb.addEventListener('click', function () { if (view3d && view3d.untrace) { view3d.untrace(); } shown.said.textContent = 'No longer tracing anything.'; });
                        row.appendChild(cb);
                    }
                }
                if (o.heldBy === you) {
                    act('Put down', 'Put it down where you stand', 'drop');
                    var tb = html('button', 'Throw');
                    tb.type = 'button';
                    tb.title = 'Then click (or tap) where to throw it; or hold T and let go, to throw it the way you face';
                    tb.addEventListener('click', function () {
                        throwAim = tid;
                        shown.said.textContent = 'Now click (or tap) where to throw it.';
                        setStatus('Click where to throw it.');
                    });
                    row.appendChild(tb);
                }
                else if (o.carry && !o.heldBy) { act('Pick up', 'Pick it up (you walk over to it if it’s far); one thing at a time', 'take'); }
                if (o.away) { act('Send home', 'Back where it was built (for its keepers: its place’s owners, whoever made it)', 'home'); }
                shown.forms.appendChild(row);
            }
            if ('built' === o.type && o.screen) {
                //  its screen (rain, or a node's): seen over the view, large
                var vrow = html('div', undefined, 'row'), vb = html('button', 'View screen');
                vb.type = 'button';
                vb.title = 'Its screen over the view, live; Esc or a click closes it';
                vb.addEventListener('click', function () { viewScreen(o.id); });
                vrow.appendChild(vb);
                shown.forms.appendChild(vrow);
            }
            if (tuning) {
                //  a radio (resource_node.md §1.2): what it plays, from whose
                //  node; its power and station, for anyone here; and
                //  listening, each one's own choice, saying where it connects
                var st = tuning.station, from = st ? ('hub' === st.of ? 'the hub' : nodeTitle(st.node) + (st.with ? '’s deck' : '’s node')) : '';
                var tn = o.on && st && !st.url ? trackNow(o, st) : null;
                var line = !o.on
                    ? 'Off. ' + (tuning.here.length ? tuning.here.length + (1 === tuning.here.length ? ' station' : ' stations') + ' on offer here.' : 'No node offers a station here.')
                    : st
                      ? 'Playing ' + st.name + ', from ' + from + (st.playing ? ': ' + st.playing : '') + (false === st.live ? ' (off the air just now)' : '') + '.'
                      : 'On, but no node offers a station here.';
                shown.forms.appendChild(html('p', line));
                if (tn) {
                    //  the track now, credited as its licence asks; to keep, where its station lets
                    var tp = html('p'), t = tn.track;
                    tp.appendChild(document.createTextNode('Now: ' + t.title + ' by ' + t.artist + ' (' + (LicenceNames[t.licence] || t.licence) + ')' + (t.credit ? '. ' + t.credit : '') + ' '));
                    if (t.url) { var src = html('a', 'Its page'); src.href = t.url; src.rel = 'noopener noreferrer'; src.target = '_blank'; tp.appendChild(src); tp.appendChild(document.createTextNode(' ')); }
                    if (st.download) { var dl = html('a', 'Download'); dl.href = trackUrl(st, t) + '?download'; tp.appendChild(dl); }
                    shown.forms.appendChild(tp);
                }
                if (st && st.credit) { shown.forms.appendChild(html('p', st.credit, 'dim')); }
                var rrow = html('div', undefined, 'row'), rid = o.id.replace(/^built:/, '');
                //  listening on this device: an outside station's site sees the
                //  listener (the hub's own tracks don't leave it), so asked first
                var startListening = function () {
                    var hosts = sitesToAsk(tuning.here);
                    if (hosts.length && !window.confirm('Some stations here play straight from ' + hosts.join(', ') + ', which then sees your address, as any web radio does. Listen?')) { return; }
                    hosts.forEach(function (h) { radio.sites[h] = true; });
                    keepSites();
                    listen(true);
                };
                //  hearing it now: listening, and its station one the hub serves or a site one said yes to
                var hearing = radio.on && !(st && st.url && !radio.sites[hostOf(st.url)]);
                var tune = function (label, tip, m, then) {
                    var b = html('button', label);
                    b.type = 'button';
                    b.title = tip;
                    b.addEventListener('click', function () {
                        m.op = 'tune';
                        m.thing = rid;
                        edit(m, function (r) { if (shown) { shown.said.textContent = String(r.said || ''); } });
                        if (then) { then(); }
                    });
                    rrow.appendChild(b);
                };
                if (inWorld) {
                    //  switching it on, one means to hear it too
                    tune(o.on ? 'Switch off' : 'Switch on', 'For the whole room' + (o.on ? '' : '; and you hear it'), { on: !o.on }, o.on || hearing ? null : startListening);
                    tune('Previous', 'The station before, for the whole room', { step: -1 });
                    tune('Next', 'The next station on offer here, for the whole room', { step: 1 });
                }
                var lb = html('button', hearing ? 'Mute (personal)' : 'Listen');
                lb.type = 'button';
                lb.title = hearing ? 'Silence radios on this device only; the room still hears them' : 'Hear the nearest radio playing in the room you’re in, on this device';
                lb.addEventListener('click', function () {
                    if (hearing) { listen(false); } else { startListening(); }
                    updateObject();
                });
                rrow.appendChild(lb);
                shown.forms.appendChild(rrow);
                //  the yeses kept on this device, to take back
                var kept = Object.keys(radio.sites);
                if (kept.length) {
                    var fp = html('p', '', 'dim'), fa = html('a', 'Forget approved stations');
                    fa.href = '#';
                    fa.title = 'Approved on this device: ' + kept.join(', ') + '. You’ll be asked again before they play.';
                    fa.addEventListener('click', function (ev) {
                        ev.preventDefault();
                        radio.sites = {};
                        keepSites();
                        syncRadio();
                        shown.actions = '';
                        updateObject();
                    });
                    fp.appendChild(fa);
                    shown.forms.appendChild(fp);
                }
            }
            if (inWorld && 'built' === o.type && (o.seats || []).length && !o.heldBy) {
                //  a seat (H43 step c): sit on it, or up again
                var srow = html('div', undefined, 'row'), sid = o.id.replace(/^built:/, ''), sat = mySeat();
                var on = !!sat && sat.thing === sid;
                var sb = html('button', on ? 'Stand up' : 'Sit');
                sb.type = 'button';
                sb.title = on ? 'Get up (moving does too)' : 'Sit on its nearest free seat (you walk over to it if it’s far); X, or holding E by it, does too';
                sb.addEventListener('click', function () { if (on) { standUp(); } else { sitOn(sid); } });
                srow.appendChild(sb);
                shown.forms.appendChild(srow);
            }
            if (inWorld) {
                (o.actions || []).forEach(function (a) { shown.forms.appendChild(actionForm(o, a)); });
            } else if ((o.actions || []).length) {
                shown.forms.appendChild(html('p', 'Join the chat to use ' + o.title + ': only those in the world can.', 'dim'));
            }
        }
    }

    //  Whether someone is walking in the place on view (and so drawn there,
    //  not again at a board they are also on)
    function walkingHere(personId) {
        var zone = shownZone(), found = false;
        if (!zone || !zone.layout) { return false; }
        state.presence.forEach(function (x) {
            if (x.person === personId && 'world' === x.source && x.place === zone.id && x.at) { found = true; }
        });
        return found;
    }
    //  The boards in |zone| someone is also on: their names, and where the
    //  map draws each
    function boardsOf(personId, zone) {
        var out = [];
        state.presence.forEach(function (x) {
            if (x.person !== personId || 'world' === x.source || !/^leaf:/.test(x.place)) { return; }
            var s = zone.layout && zone.layout.spots && zone.layout.spots[x.place];
            if (s) { out.push({ name: x.place.slice(5), at: project(zone, s) }); }
        });
        return out;
    }
    //  What someone in the shown place stands near, if anything
    function nearOf(personId) {
        var zone = shownZone(), found = null;
        state.presence.forEach(function (x) {
            if (x.person === personId && 'world' === x.source && zone && x.place === zone.id && x.near) { found = x.near; }
        });
        return found;
    }
    //  What |near| (an id in |zone|) is, in a few words
    function nearName(zone, near) {
        if (/^exit:/.test(near)) {
            var en = near.slice(5), ex = (zone.exits || []).filter(function (e) { return e.name === en; })[0], et = ex && state.entities.get(ex.to);
            return 'the way ' + en + (et ? ' to ' + nameOf(et) : '');
        }
        if (/^gate:/.test(near)) {
            var g = (zone.gates || []).filter(function (e) { return 'gate:' + e.name === near; })[0], gt = g && state.entities.get(g.to);
            return g ? g.title + (gt && g.to !== zone.id ? ' to ' + nameOf(gt) : '') : 'a gate';
        }
        if (/^portal:/.test(near)) {
            var pt = (zone.portals || []).filter(function (e) { return 'portal:' + e.name === near; })[0];
            return pt ? pt.title : 'a portal';
        }
        var by = state.entities.get(near);
        return by ? (by.label || by.title || nameOf(by)) : 'something';
    }
    //  The gate whose front |at| is in, across its width and within a few
    //  metres of its wall, but higher than its opening, if any
    function aboveGate(zone, at) {
        if (!at || !zone.layout) { return null; }
        return (zone.gates || []).filter(function (gt) {
            //  in from its wall, and along it from its middle
            var c = wallSpot(zone, gt.wall, gt.at);
            if (!c) { return false; }
            var off = (c.x - at.x) * c.n.x + (c.z - at.z) * c.n.z;
            var along = (at.x - c.x) * c.t.x + (at.z - c.z) * c.t.z;
            return off >= 0 && off <= 3 && Math.abs(along) <= gt.width / 2 + 1 && (at.y || 0) > gt.height;
        })[0] || null;
    }
    //  Under the map: what one stands by, and, for a way through, how to
    //  go (the use key as bound in Controls)
    var byLine = byId('space-by');
    function showBy() {
        if (!byLine) { return; }
        var mine = state && standing(), zone = shownZone(), near = mine && zone && mine.place === zone.id && mine.near;
        var over = !near && mine && zone && mine.place === zone.id && aboveGate(zone, mine.at);
        if (over) {
            var down = ((controls.keys.down || [])[0] || '').replace(/^Key|^Digit/, '');
            byLine.textContent = 'You’re above ' + over.title + ': its opening is from the floor to ' + over.height + ' m, and you’re at ' +
                (Math.round((mine.at.y || 0) * 10) / 10) + ' m. Go down' + (down ? ' (' + down + ')' : '') + ' to reach it.';
            byLine.hidden = false;
            return;
        }
        if (!near) { byLine.hidden = true; byLine.textContent = ''; return; }
        var key = ((controls.keys.use || [])[0] || '').replace(/^Key|^Digit/, '');
        var how = /^(exit|gate|portal):/.test(near)
            ? '. Press ' + (key || 'your Use key') + ', or your controller’s use button, to go ' + (/^portal:/.test(near) ? 'in' : 'through') + '.'
            : '.';
        byLine.textContent = 'You’re by ' + nearName(zone, near) + how;
        byLine.hidden = false;
    }
    //  A spot in a place (metres from its middle, x east, z south) on the
    //  map: the place fills it, the same scale both ways
    //  Clicks (facing.md, after Minecraft's go and use): a quick click or
    //  tap **goes**, turning one to face what it's on and walking there;
    //  a **held** click or finger (HoldMs, acted on when it lifts, so a
    //  board's window may open), a right-click, or Enter **uses** it: opens
    //  its panel, its board, goes through it, or faces someone
    var HoldMs = 450;
    //  how a globe draws its satellites' heights now: as switched in play,
    //  else as its builders set
    function satHeightsOf(o) { return (o.play && o.play.heights) || o.heights || 'true'; }
    function touchy(e) { return !!e && ('touch' === e.pointerType || 'pen' === e.pointerType); }
    function pressable(node, go, use) {
        var at = 0, used = false;
        node.addEventListener('pointerdown', function () { at = Date.now(); used = false; });
        node.addEventListener('contextmenu', function (e) {
            e.preventDefault();
            e.stopPropagation();
            //  a held finger: used when it lifts (the click)
            if (touchy(e)) { return; }
            used = true;
            use(e);
        });
        node.addEventListener('click', function (e) {
            e.stopPropagation();
            if (used) { used = false; return; }
            if (at && Date.now() - at >= HoldMs) { use(e); } else { go(e); }
        });
        node.addEventListener('keydown', function (e) {
            if ('Enter' === e.key || ' ' === e.key) { e.preventDefault(); e.stopPropagation(); use(e); }
        });
    }
    //  no browser menu on a held finger or a right-click anywhere on the map
    svg.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    //  someone: go walks up to them; use (they've nothing to open) faces them
    function pressPerson(node, id) {
        pressable(node, function () { send('approach', { near: id }); }, function () { send('face', { toward: id }); });
    }
    //  A small point at the edge of a marker (|r| from its middle), the way
    //  it faces (facing.md): degrees clockwise from north, north up
    function pointer(q, r, facing, cls) {
        var a = facing * Math.PI / 180, sx = Math.sin(a), sy = -Math.cos(a);
        var tip = { x: q.x + sx * (r + 6), y: q.y + sy * (r + 6) };
        var bx = q.x + sx * (r + 1), by = q.y + sy * (r + 1);
        var pts = [tip.x, tip.y, bx - sy * 4, by + sx * 4, bx + sy * 4, by - sx * 4].map(function (n) { return Math.round(n * 10) / 10; });
        return el('polygon', { class: 'facing' + (cls || ''), points: pts.slice(0, 2).join(',') + ' ' + pts.slice(2, 4).join(',') + ' ' + pts.slice(4).join(',') });
    }
    //  metres to the map's units: the room fills the map, or in build mode
    //  three quarters of it, so its corner can be dragged out to grow it
    function scaleOf(zone) {
        var l = zone.layout;
        return Math.min(W / l.size.x, H / l.size.z) * (building.on ? 0.75 : 1);
    }
    function project(zone, p) {
        var l = zone.layout, s = scaleOf(zone);
        return { x: W / 2 + p.x * s, y: H / 2 + p.z * s };
    }
    //  Walks, headings and flights by time (build_places_physics.md,
    //  decision 5): where each thing is now, worked out from where it set
    //  off, when (the hub's clock) and how, as the hub does, so every view
    //  draws the same; arriving from elsewhere, it is simply there
    var nearLayer = null, frame = 0, clockOffset = 0;
    function hubNow() { return Date.now() + clockOffset; }
    function physicsOf(zone) { return zone.physics || { mode: 'gravity', g: 9.8, damping: 0.8, height: 10, fly: false }; }
    //  One's own steps drawn at once, before the hub's answer (H53,
    //  web/own_walk.js), and the hub's clock kept steady
    var ownWalk = null, hubClock = null, stepName = Math.random().toString(36).slice(2, 8), stepCount = 0;
    import('/web/own_walk.js').then(function (m) {
        hubClock = new m.HubClock();
        ownWalk = new m.OwnWalk(function (s, when) { return hubPosAt(s, state.entities.get(s.place) || {}, when); });
        if (state) { ownWalk.heard(standing(), hubNow()); }
    }).catch(function () { /* the hub's word alone, as it comes */ });
    var partitions = null;
    import('/web/partition.js').then(function (m) { partitions = m; }).catch(function () { /* the hub stops one at them */ });
    //  a step sent: |dir|, or null for a stop; its name, for the hub to
    //  give back with its answer
    function stepped(dir, run) {
        var id = stepName + ':' + (++stepCount), mine = standing(), zone = mine && state.entities.get(mine.place);
        var ph = zone && zone.physics;
        if (!ownWalk || !partitions || !ph || !ph.walkSpeed || !zone.layout) { return id; }
        var blocks = [];
        state.entities.forEach(function (e) {
            if ('built' === e.type && 'partition' === e.kind && e.zone === zone.id && !e.heldBy) {
                blocks = blocks.concat(partitions.blocksOf({ at: e.at, facing: e.facing || 0, size: e.size || KindSizes.partition, openings: e.openings || [] }));
            }
        });
        ownWalk.sent(id, hubNow(), dir, !!run, {
            size: zone.layout.size, mode: ph.mode, fly: mayFly(), height: ph.height || 10, blocks: blocks, walkSpeed: ph.walkSpeed, maxSpeed: ph.maxSpeed
        });
        walkOn();
        return id;
    }
    function posAt(item, zone, when) {
        if (undefined === when && ownWalk && you === item.person && 'world' === item.source) {
            var p = ownWalk.at(hubNow());
            if (p) { return p; }
        }
        return hubPosAt(item, zone, when);
    }
    //  (|when|: at that time, ms since the epoch, else now)
    function hubPosAt(item, zone, when) {
        var ms = (undefined === when ? hubNow() : when) - (Date.parse(item.since || '') || 0), at = item.at, y0 = at.y || 0;
        if (item.flight && item.flight.length) {
            //  a thing's own physics over the place's (10b: its drag)
            var ph = item.physics ? Object.assign({}, physicsOf(zone), item.physics) : physicsOf(zone), p = item.flight[0];
            item.flight.forEach(function (x) { if (x.t <= ms) { p = x; } });
            var s = Math.max(0, (ms - p.t) / 1000), last = item.flight[item.flight.length - 1];
            var moving = ms < last.t;
            if ('arc' === p.kind) {
                return { x: p.at.x + p.v.x * s, y: Math.max(0, p.at.y + p.v.y * s - ph.g * s * s / 2), z: p.at.z + p.v.z * s, moving: moving };
            }
            if ('glide' === p.kind) {
                var e = (1 - Math.exp(-ph.damping * s)) / ph.damping;
                return { x: p.at.x + p.v.x * e, y: p.at.y + p.v.y * e, z: p.at.z + p.v.z * e, moving: moving };
            }
            return { x: p.at.x, y: p.at.y, z: p.at.z, moving: moving };
        }
        var f = item.from;
        if (f && item.speed > 0) {
            var d = Math.sqrt(Math.pow(at.x - f.x, 2) + Math.pow(y0 - (f.y || 0), 2) + Math.pow(at.z - f.z, 2));
            var t = d > 0 ? Math.max(0, Math.min(1, ms / (1000 * d / item.speed))) : 1;
            return { x: f.x + (at.x - f.x) * t, y: (f.y || 0) + (y0 - (f.y || 0)) * t, z: f.z + (at.z - f.z) * t, moving: t < 1 };
        }
        return { x: at.x, y: y0, z: at.z, moving: false };
    }
    //  Above the floor: a shadow under it, and drawn larger the higher
    function lift(g, q, y, zone) {
        if (!(y > 0.05)) { return 1; }
        g.appendChild(el('ellipse', { class: 'shadow', cx: q.x + 3, cy: q.y + 4, rx: 6, ry: 3 }));
        return 1 + Math.min(1.5, y / Math.max(2, physicsOf(zone).height || 10));
    }
    function heightText(y) { return y > 0.2 ? ' +' + (Math.round(y * 10) / 10) + ' m' : ''; }
    function thingsAt(placeId) {
        var out = [];
        state.entities.forEach(function (e) { if ('thing' === e.type && e.zone === placeId) { out.push(e); } });
        return out;
    }
    //  The altimeter (decision 12): the place's height up the map's right
    //  edge, the floor at the bottom; one's own height a pointer with its
    //  metres, everyone else a dot at theirs. Shown where one may fly, or
    //  while anyone is off the floor
    function drawAltimeter(g, zone, heights, mine) {
        var ph = physicsOf(zone), top = 24, bottom = H - 24, x = W - 10;
        var up = heights.some(function (h) { return Math.abs(h.y) > 0.05; });
        if (!('weightless' === ph.mode || ph.fly || up)) { return; }
        var tall = Math.max(2, ph.height || 10);
        //  a weightless sphere has no floor: down to its bottom, as far
        //  below its middle as its top is above
        var size = zone.layout && zone.layout.size;
        var low = size && /^sphere/.test(size.shape || '') && 'weightless' === ph.mode ? -size.x / 2 : 0;
        var yOf = function (m) { return bottom - (bottom - top) * Math.max(0, Math.min(1, (m - low) / (tall - low))); };
        var a = el('g', { class: 'altimeter', role: 'img', 'aria-label': 'Heights in this place, up to ' + tall + ' m' });
        a.appendChild(el('line', { x1: x, y1: top, x2: x, y2: bottom }));
        a.appendChild(el('text', { x: x - 4, y: top - 6, 'text-anchor': 'end' }, tall + ' m'));
        a.appendChild(el('text', { x: x - 4, y: bottom + 14, 'text-anchor': 'end' }, low ? low + ' m' : 'floor'));
        //  each gate's opening, from the floor to its top: the map, seen
        //  from above, can't show how high one has to be to go through
        (zone.gates || []).forEach(function (gt, i) {
            var gx = x + 5 + i * 5, top2 = yOf(gt.height), says = gt.title + ': its opening is from the floor to ' + gt.height + ' m';
            var band = el('rect', { class: 'opening', x: gx - 1.5, y: top2, width: 3, height: bottom - top2 });
            band.appendChild(el('title', {}, says));
            a.appendChild(band);
            a.appendChild(el('text', { x: x - 4, y: top2 + 4, 'text-anchor': 'end' }, clip(gt.name, 10) + ' ' + gt.height + ' m'));
        });
        heights.forEach(function (h) {
            var y = yOf(h.y);
            if (h.mine) {
                a.appendChild(el('path', { class: 'pointer', d: 'M' + (x - 2) + ' ' + y + ' l-9 -5 v10 z' }));
                a.appendChild(el('text', { class: 'you', x: x - 14, y: y + 4, 'text-anchor': 'end' }, (Math.round(h.y * 10) / 10) + ' m'));
            } else {
                var dot = el('circle', { class: 'other', cx: x, cy: y, r: 3 });
                dot.appendChild(el('title', {}, h.label + ', ' + (Math.round(h.y * 10) / 10) + ' m'));
                a.appendChild(dot);
            }
        });
        g.appendChild(a);
    }
    function presenceOf(personId, placeId) {
        var found = null;
        state.presence.forEach(function (x) {
            if (x.person === personId && 'world' === x.source && x.place === placeId) { found = x; }
        });
        return found;
    }
    //  Everyone in a place the hub lays out, where they stand: mobs, then
    //  people, each a mark and a name; marks still in place are moved apart
    //  only to be drawn, never over one another
    function drawPlaced(zone) {
        var g = el('g', { class: 'near' }), spots = [], moving = false, mine = standing();
        var here = !!(mine && mine.place === zone.id);
        var inside = function (x, y) {
            return { x: Math.max(12, Math.min(W - 130, x)), y: Math.max(16, Math.min(H - 16, y)) };
        };
        var free = function (x, y) {
            var taken = function (q) {
                return spots.some(function (t) { return Math.abs(t.x - q.x) < 120 && Math.abs(t.y - q.y) < 16; });
            };
            for (var col = 0; col < 4; col++) {
                for (var k = 0; k < 21; k++) {
                    var q = inside(x - col * 130, y + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 18);
                    if (!taken(q)) { spots.push(q); return q; }
                }
            }
            return inside(x, y);
        };
        var heights = [], placed = {};
        var where = function (item, label, mineToo) {
            var m = posAt(item, zone), q = project(zone, m);
            moving = moving || m.moving;
            heights.push({ y: m.y, label: label, mine: !!mineToo });
            var p = m.moving || m.y > 0.05 ? inside(q.x, q.y) : free(q.x, q.y);
            p.y3 = m.y;
            return p;
        };
        var byWhat = function (near) {
            if (!near) { return ''; }
            var target = state.entities.get(near);
            return ', by ' + (/^exit:/.test(near) ? 'the way ' + near.slice(5) : target ? (target.label || target.title || nameOf(target)) : 'something');
        };
        mobsAt(zone.id).forEach(function (o) {
            if (!o.at) { return; }
            var q = where(o, o.title), m = el('g', { class: 'mob' });
            placed[o.id] = { q: q, m: posAt(o, zone) };
            var big = lift(m, q, q.y3, zone);
            m.appendChild(el('title', {}, o.note ? describe(o) : o.title + ': ' + o.mob.short));
            var mobIcon = iconOf(o);
            m.appendChild(mobIcon ? iconImage(mobIcon, q.x, q.y, 22 * big) : el('rect', { x: q.x - 6 * big, y: q.y - 6 * big, width: 12 * big, height: 12 * big, rx: 3 }));
            if ('number' === typeof o.facing) { m.appendChild(pointer(q, 7 * big, o.facing, '')); }
            m.appendChild(el('text', { x: q.x + 10, y: q.y + 4 }, clip(o.title, 18) + still(o) + heightText(q.y3)));
            //  one not run here has nothing to do, but its panel says why
            var opens = (o.actions || []).length || o.note;
            if (opens || here) {
                m.setAttribute('tabindex', '0');
                m.setAttribute('role', 'button');
                m.setAttribute('aria-label', o.title);
                //  go: walk up to it (or, out of the world, open it); use:
                //  its panel, or face it when it has none
                pressable(m, function () {
                    if (here) { send('approach', { near: o.id }); } else if (opens) { openObject(o.id); }
                }, function () {
                    if (opens) { openObject(o.id); } else if (here) { send('face', { toward: o.id }); }
                });
            }
            g.appendChild(m);
        });
        peopleAt(zone.id).forEach(function (person) {
            var item = presenceOf(person.id, zone.id);
            if (!item || !item.at) { return; }
            var you_ = person.id === you ? ' you' : '';
            var q = where(item, person.label, !!you_);
            placed[person.id] = { q: q, m: posAt(item, zone) };
            var big = lift(g, q, q.y3, zone);
            var boards = boardsOf(person.id, zone);
            boards.forEach(function (b) {
                g.appendChild(el('line', { class: 'link', x1: q.x, y1: q.y, x2: b.at.x, y2: b.at.y }));
            });
            var says = person.label + byWhat(item.near) + heightText(q.y3) +
                (boards.length ? ', also on ' + boards.map(function (b) { return b.name; }).join(', ') : '');
            if (person.picture && /^\/pictures\/[0-9a-f]{64}$/.test(person.picture.url)) {
                var face = el('image', { class: 'face', href: person.picture.url, x: q.x - 9 * big, y: q.y - 9 * big, width: 18 * big, height: 18 * big, preserveAspectRatio: 'xMidYMid slice' });
                face.appendChild(el('title', {}, says));
                g.appendChild(face);
                g.appendChild(el('circle', { class: 'ring' + you_, cx: q.x, cy: q.y, r: 9 * big }));
            } else if (iconOf(person)) {
                //  no picture of their own: their look's, for the map
                var worn = iconImage(iconOf(person), q.x, q.y, 22 * big);
                worn.appendChild(el('title', {}, says));
                g.appendChild(worn);
                if (you_) { g.appendChild(el('circle', { class: 'ring' + you_, cx: q.x, cy: q.y, r: 12 * big })); }
            } else {
                var dot = el('circle', { class: 'dot' + you_, cx: q.x, cy: q.y, r: 5 * big });
                dot.appendChild(el('title', {}, says));
                g.appendChild(dot);
            }
            //  speaking (voice): a ring round them while they do
            if (voiceSpeaking && voiceSpeaking[person.id]) { g.appendChild(el('circle', { class: 'speaking', cx: q.x, cy: q.y, r: 15 * big })); }
            if ('number' === typeof item.facing) {
                var hasFace = person.picture && /^\/pictures\/[0-9a-f]{64}$/.test(person.picture.url);
                g.appendChild(pointer(q, (hasFace ? 9 : 5) * big, item.facing, you_));
            }
            if (here && !you_) {
                var hit = el('circle', { class: 'step', cx: q.x, cy: q.y, r: 10, fill: 'transparent' });
                hit.appendChild(el('title', {}, 'Click to walk up to ' + person.label + '; hold or right-click to face them'));
                pressPerson(hit, person.id);
                g.appendChild(hit);
            }
            g.appendChild(el('text', { class: 'lbl-person' + (you_ ? ' you' : ''), x: q.x + 12, y: q.y + 4 }, clip(person.label, 18) + (person.drafting ? ' (building)' : '') + heightText(q.y3) + bubbleOf(person.id)));
        });
        //  things builders made (building.ts): a small square, the way it
        //  faces, its title; walked up to or faced as anything else
        state.entities.forEach(function (t) {
            if ('built' !== t.type || t.zone !== zone.id) { return; }
            //  in someone's hands (10a): drawn with them, as they walk
            var by = null;
            if (t.heldBy) {
                state.presence.forEach(function (x) { if (x.person === t.heldBy && 'world' === x.source && x.place === zone.id && x.at) { by = x; } });
            }
            //  thrown (10b): along its flight, as the hub's thrown things are
            var flown = t.flight ? posAt(t, zone) : null;
            if (flown) { moving = moving || flown.moving; }
            //  held out by a grabber (10d): in front of its holder
            var byAt = by ? posAt(by, zone) : null;
            if (byAt && t.grabbed) {
                var gf = (by.facing || 0) * Math.PI / 180;
                byAt = { x: byAt.x + Math.sin(gf) * GrabAhead, z: byAt.z - Math.cos(gf) * GrabAhead };
            }
            var q = byAt ? project(zone, byAt) : project(zone, flown || t.at), b = el('g', { class: 'built' + (t.rough ? ' rough' : '') + (t.draft ? ' draft' : '') + (selected === t.id ? ' sel' : ''), 'data-built': t.id });
            if (dragging && 'thing' === dragging.kind && dragging.id === t.id && dragging.moved) { b.setAttribute('transform', 'translate(' + dragging.dx + ' ' + dragging.dy + ')'); }
            //  its footprint, where its size is set (5b), turned as it faces
            if (by && !t.grabbed) { q = { x: q.x + 7, y: q.y - 7 }; }
            placed[t.id] = { q: q, m: byAt || flown || t.at };
            //  a game it holds (a chessboard on a table) is where it is
            if (t.game && !placed[t.game]) { placed[t.game] = placed[t.id]; }
            //  its colour, and its size as play changed it (10d)
            var tint = (t.play && t.play.colour) || t.colour, scale = (t.play && t.play.scale) || 1;
            //  lit or dark (10e): a light lit unless play put it out
            var lit = t.play && 'boolean' === typeof t.play.glow ? t.play.glow : 'light' === t.kind;
            if (lit) { b.classList.add('glow'); } else if ('light' === t.kind) { b.classList.add('dark'); }
            if (flown) { lift(b, q, flown.y, zone); }
            if ('partition' === t.kind && !by) {
                //  a partition (a wall within the place, web/partition.js): a
                //  bar along its length, gaps at its doorways, its windows
                //  drawn lighter (the wall is there below the sill)
                var ps = t.size || KindSizes.partition, psc = scaleOf(zone), pf = (t.facing || 0) * Math.PI / 180;
                var prx = Math.cos(pf), pry = Math.sin(pf), pax = Math.sin(pf), pay = -Math.cos(pf), pd = Math.max(2, ps.z / 2 * psc);
                var bar = function (a, c, cls) {
                    var pt = function (s, n) { return (q.x + s * psc * prx + n * pd * pax) + ',' + (q.y + s * psc * pry + n * pd * pay); };
                    b.appendChild(el('polygon', { class: cls, points: [pt(a, -1), pt(c, -1), pt(c, 1), pt(a, 1)].join(' ') }));
                };
                var cuts = (t.openings || []).map(function (o) {
                    var sill = o.sill || 0;
                    return [o.at - o.width / 2, o.at + o.width / 2, sill > 0.3 || sill + o.height < 1.8];
                }).sort(function (u, v) { return u[0] - v[0]; });
                var ps0 = -ps.x / 2;
                cuts.forEach(function (c) {
                    if (c[0] > ps0) { bar(ps0, c[0], 'partition'); }
                    if (c[2]) { bar(c[0], c[1], 'partition window'); }
                    ps0 = Math.max(ps0, c[1]);
                });
                if (ps0 < ps.x / 2) { bar(ps0, ps.x / 2, 'partition'); }
            } else if (t.size && !by) {
                var sc = scaleOf(zone) * scale, fa = (t.facing || 0) * Math.PI / 180, w2 = t.size.x / 2 * sc, d2 = t.size.z / 2 * sc;
                var rx = Math.cos(fa), ry = Math.sin(fa), ax = Math.sin(fa), ay = -Math.cos(fa);
                var corner = function (i, j) { return (q.x + i * w2 * rx + j * d2 * ax) + ',' + (q.y + i * w2 * ry + j * d2 * ay); };
                b.appendChild(el('polygon', { class: 'footprint', points: [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)].join(' ') }));
            }
            //  its look's picture for the map, else a small square in its colour
            var builtIcon = iconOf(t);
            var box = builtIcon ? iconImage(builtIcon, q.x, q.y, 20) : el('rect', { x: q.x - 5, y: q.y - 5, width: 10, height: 10 });
            if (tint && !builtIcon) { box.setAttribute('style', 'fill:' + tint); }
            box.appendChild(el('title', {}, t.said));
            b.appendChild(box);
            if ('light' !== t.kind) { b.appendChild(pointer(q, 5, turning && turning.id === t.id ? turning.facing : (t.facing || 0), '')); }
            //  leaning (5b) is set in 3D, its panel or by typing; said here
            b.appendChild(el('text', { x: q.x + 9, y: q.y + 4 }, clip(t.title, 18) + heightText((t.at && t.at.y) || 0) + (t.tilt ? ' (tilted)' : '') + (t.draft ? ' (draft)' : '')));
            if (here && building.on) {
                //  on a touch screen, a target a finger can find (4c)
                if (coarse) { b.appendChild(el('circle', { class: 'grip', cx: q.x, cy: q.y, r: 16 })); }
                buildThing(b, t, zone);
            } else if (here && useAim) {
                //  a tool aimed (10d): this thing
                b.setAttribute('tabindex', '0');
                b.setAttribute('role', 'button');
                b.setAttribute('aria-label', t.title);
                pressable(b, function () { useOn(t.id); }, function () { useOn(t.id); });
            } else if (here && t.terminal) {
                //  a node terminal (resource_node.md §1.2): a click its drives;
                //  held or right-clicked, its status and settings
                b.setAttribute('tabindex', '0');
                b.setAttribute('role', 'button');
                b.setAttribute('aria-label', t.title + ' (a node terminal)');
                pressable(b, function () { openTerminal(t.id, 'files'); }, function () { openTerminal(t.id, 'storage'); });
            } else if (here && (t.carry || t.away || 'light' === t.kind || t.globe || (t.reacts || []).some(function (x) { return 'used' === x.on; }))) {
                //  one that may be carried (10a): its panel, with Pick up;
                //  a globe (H50): its panel, with the Earth laid flat
                b.setAttribute('tabindex', '0');
                b.setAttribute('role', 'button');
                b.setAttribute('aria-label', t.title);
                pressable(b, function () { openObject(t.id); }, function () { openObject(t.id); });
            } else if (here && (t.seats || []).length) {
                //  a seat that stays where it is (H43 step c): a click its
                //  panel; held, right-clicked or Enter, sat on
                b.setAttribute('tabindex', '0');
                b.setAttribute('role', 'button');
                b.setAttribute('aria-label', t.title + ' (hold to sit)');
                pressable(b, function () { openObject(t.id); }, function () { sitOn(t.id); });
            } else if (here) { pressPerson(box, t.id); }
            g.appendChild(b);
            //  the thing selected: a handle on the way it faces, dragged round
            //  to turn it (decision 4: 15° steps, Alt for single degrees)
            if (here && building.on && selected === t.id && 'light' !== t.kind) {
                var f = turning && turning.id === t.id ? turning.facing : (t.facing || 0);
                var a = f * Math.PI / 180, reach = coarse ? 34 : 22, hx = q.x + Math.sin(a) * reach, hy = q.y - Math.cos(a) * reach;
                var turner = el('g', { class: 'turner' });
                turner.appendChild(el('line', { x1: q.x, y1: q.y, x2: hx, y2: hy }));
                var knob = el('circle', { cx: hx, cy: hy, r: coarse ? 13 : 7 });
                knob.appendChild(el('title', {}, 'Drag round to turn it (Alt: by the degree)'));
                turner.appendChild(knob);
                knob.addEventListener('pointerdown', function (e) {
                    if (0 !== e.button) { return; }
                    e.preventDefault();
                    e.stopPropagation();
                    turning = { id: t.id, cx: q.x, cy: q.y, facing: t.facing || 0, from: t.facing || 0 };
                });
                knob.addEventListener('click', function (e) { e.stopPropagation(); });
                g.appendChild(turner);
            }
        });
        //  the place's named spots (features), in build mode: dragged to move
        //  one, clicked to select it
        if (here && building.on) {
            Object.keys(zone.features || {}).forEach(function (name) {
                var fp = zone.features[name], q = project(zone, fp);
                var f = el('g', { class: 'feature' + (selected === 'feature:' + name ? ' sel' : '') });
                var dia = el('path', { d: 'M' + q.x + ' ' + (q.y - 6) + ' l6 6 l-6 6 l-6 -6 z' });
                dia.appendChild(el('title', {}, 'The spot "' + name + '": drag to move it, click to select it'));
                f.appendChild(dia);
                f.appendChild(el('text', { x: q.x + 9, y: q.y + 4 }, clip(name, 20)));
                buildDrag(f, 'feature', name, zone);
                g.appendChild(f);
            });
        }
        //  things the hub threw (a ball): flying, then lying where they land
        thingsAt(zone.id).forEach(function (t) {
            var m = posAt(t, zone), q = project(zone, m), b = el('g', { class: 'thing' });
            moving = moving || m.moving;
            var big = lift(b, q, m.y, zone);
            var ball = el('circle', { cx: q.x, cy: q.y, r: 4 * big });
            ball.appendChild(el('title', {}, 'A ' + t.look + heightText(m.y)));
            b.appendChild(ball);
            g.appendChild(b);
        });
        drawWires(g, zone, placed);
        drawAltimeter(g, zone, heights, mine);
        if (nearLayer && nearLayer.parentNode) { nearLayer.parentNode.removeChild(nearLayer); }
        svg.appendChild(g);
        //  what's being dragged stays under the pointer through a redraw
        if (dragging && dragging.moved && 'size' !== dragging.kind) {
            var dragged = svg.querySelector(dragging.sel);
            if (dragged) { dragged.setAttribute('transform', 'translate(' + dragging.dx + ' ' + dragging.dy + ')'); }
        }
        placeNodeMark();
        nearLayer = g;
        //  while something walks, drawn again each frame
        if (moving) { walkOn(); }
    }
    //  (not while the map is hidden, and beside a view only so often: all
    //  of its marks are made again each time)
    function walkOn() {
        if (frame || !mapSeen()) { return; }
        var next = function () {
            frame = 0;
            var z = state && shownZone();
            if (z && z.layout && nearLayer && nearLayer.parentNode && mapSeen()) { drawPlaced(z); }
        };
        frame = threeD || viewing ? setTimeout(next, BesideMs) : requestAnimationFrame(next);
    }
    //  whether the flat map is on show: always, but beside a view only in
    //  the text panel, where one wants it (placeMap)
    function mapSeen() { return !(threeD || viewing) || (layout.map && layout.text); }
    //  People who stand near something: by it, a name beside each
    function drawNear(zone, at, here) {
        if (zone.layout) { return drawPlaced(zone); }
        var g = el('g', { class: 'near' }), count = {}, placed = {};
        var anchor = function (near, depth) {
            if (at[near]) { return at[near]; }
            if (placed[near]) { return placed[near]; }
            //  near an object: by its board (a mob is placed by itself, not
            //  by its board); near a person: by what they stand near
            var e = state.entities.get(near);
            if (e && 'object' === e.type && !e.mob && at[e.owner]) { return at[e.owner]; }
            if (depth < 3 && nearOf(near)) { return anchor(nearOf(near), depth + 1); }
            return null;
        };
        //  inside the map, leaving room for a name to the right
        var inside = function (x, y) {
            return { x: Math.max(12, Math.min(W - 130, x)), y: Math.max(16, Math.min(H - 16, y)) };
        };
        //  a free spot near (x, y): never over a person or mob already drawn
        //  (a mark and its name, about 120 by 16); a line down or up at a
        //  time, then a column to the left
        var spots = [];
        var free = function (x, y) {
            var taken = function (q) {
                return spots.some(function (t) { return Math.abs(t.x - q.x) < 120 && Math.abs(t.y - q.y) < 16; });
            };
            var p = inside(x, y);
            for (var col = 0; col < 4; col++) {
                for (var k = 0; k < 21; k++) {
                    var step = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 18;
                    var q = inside(x - col * 130, y + step);
                    if (!taken(q)) { spots.push(q); return q; }
                }
            }
            spots.push(p);
            return p;
        };
        //  mobs (build_mobs.md §4): a small box with its name, by what it
        //  stands near, or along the bottom
        //  by a person who is drawn: just beside them, drawn after the
        //  people; by anything else, or a person at the entrance (or one
        //  standing by it in turn), before them, so people can stand by it
        var mobs = mobsAt(zone.id);
        var byDrawn = function (o) {
            var near = o.near && /^person:/.test(o.near) ? nearOf(o.near) : null;
            return !!near && near !== o.id;
        };
        var drawMob = function (o, i) {
            var px, py, a;
            if (byDrawn(o) && placed[o.near]) {
                //  just under the person, its name under theirs
                px = placed[o.near].x;
                py = placed[o.near].y + 18;
                a = null;
            } else {
                a = o.near && !/^person:/.test(o.near) ? anchor(o.near, 0) : null;
            }
            //  as people are: from what it stands by, a step towards the
            //  middle (doors sit at the map's edges); kept within the map
            if (undefined !== px) {
                //  placed by its person, above
            } else if (a) {
                var dx = W / 2 - a.x, dy = H / 2 - a.y, d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
                px = a.x + (dx / d) * (44 + 14 * i) + 14;
                py = a.y + (dy / d) * (44 + 14 * i);
            } else {
                px = W / 2 - 160 + i * 110;
                py = H / 2 + 150;
            }
            var kept = free(px, py);
            px = kept.x;
            py = kept.y;
            placed[o.id] = { x: px, y: py };
            var m = el('g', { class: 'mob' });
            m.appendChild(el('title', {}, o.note ? describe(o) : o.title + ': ' + o.mob.short));
            var nearIcon = iconOf(o);
            m.appendChild(nearIcon ? iconImage(nearIcon, px, py, 22) : el('rect', { x: px - 6, y: py - 6, width: 12, height: 12, rx: 3 }));
            m.appendChild(el('text', { x: px + 10, y: py + 4 }, clip(o.title, 18) + still(o)));
            //  one not run here has nothing to do, but its panel says why
            var opens = (o.actions || []).length || o.note;
            if (opens || here) {
                m.setAttribute('tabindex', '0');
                m.setAttribute('role', 'button');
                m.setAttribute('aria-label', o.title);
                //  go: walk up to it (or, out of the world, open it); use:
                //  its panel, or face it when it has none
                pressable(m, function () {
                    if (here) { send('approach', { near: o.id }); } else if (opens) { openObject(o.id); }
                }, function () {
                    if (opens) { openObject(o.id); } else if (here) { send('face', { toward: o.id }); }
                });
            }
            g.appendChild(m);
        };
        mobs.filter(function (o) { return !byDrawn(o); }).forEach(drawMob);
        //  someone by something not yet placed (a mob drawn after the
        //  people) is tried again once it is; anyone still without a place
        //  gets a spot of their own, never dropped
        var later = [], spare = 0;
        var placePerson = function (person, last) {
            var near = nearOf(person.id);
            //  at the entrance: named under the place's circle instead
            if (!near) { return; }
            var a = anchor(near, 0);
            if (!a && !last) { later.push(person); return; }
            if (!a) {
                a = { x: W / 2 + 70 + (spare % 3) * 90, y: H / 2 + 100 + Math.floor(spare / 3) * 18 };
                spare++;
            }
            var n = count[near] = (count[near] || 0) + 1, px, py;
            var thing = state.entities.get(near) || {};
            var box = /^leaf:/.test(near) || ('object' === thing.type && !thing.mob);
            if (box) {
                //  under a board's box, one to a line
                px = a.x - 60;
                py = a.y + 34 + (n - 1) * 16;
            } else {
                //  towards the middle from what they stand near, spread out
                var dx = 400 - a.x, dy = 250 - a.y, d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
                px = a.x + (dx / d) * (34 + 16 * n) + (n % 2 ? 10 : -10);
                py = a.y + (dy / d) * (34 + 16 * n);
            }
            var kept = free(px, py);
            px = kept.x;
            py = kept.y;
            placed[person.id] = { x: px, y: py };
            var mine = person.id === you ? ' you' : '';
            var nearWorn = iconOf(person);
            var dot = nearWorn ? iconImage(nearWorn, px, py, 20) : el('circle', { class: 'dot' + mine + (here && !mine ? ' step' : ''), cx: px, cy: py, r: 5 });
            if (nearWorn && here && !mine) { dot.classList.add('step'); }
            var target = state.entities.get(near);
            dot.appendChild(el('title', {}, person.label + ', by ' + (/^exit:/.test(near) ? 'the way ' + near.slice(5) : target ? (target.label || target.title || nameOf(target)) : 'something')));
            if (here && !mine) { pressPerson(dot, person.id); }
            g.appendChild(dot);
            g.appendChild(el('text', { class: 'lbl-person' + (mine ? ' you' : ''), x: px + 8, y: py + 4 }, clip(person.label, 18) + bubbleOf(person.id)));
        };
        peopleAt(zone.id).forEach(function (person) { placePerson(person, false); });
        mobs.filter(byDrawn).forEach(drawMob);
        later.forEach(function (person) { placePerson(person, true); });
        svg.appendChild(g);
    }

    //  the mobs in a place
    function mobsAt(zoneId) {
        var out = [];
        state.entities.forEach(function (e) { if ('object' === e.type && e.mob && e.zone === zoneId) { out.push(e); } });
        out.sort(function (a, b) { return a.id < b.id ? -1 : 1; });
        return out;
    }

    //  The places to look at, with how many are in each
    function drawPlaces() {
        var bar = byId('space-places'), z = zones(), shown = shownZone(), mine = standing();
        while (bar.firstChild) { bar.removeChild(bar.firstChild); }
        byId('places-drop').hidden = z.length < 2;
        byId('places-now').textContent = shown ? nameOf(shown) : 'Places';
        z.forEach(function (zone) {
            var n = peopleAt(zone.id).length, b = html('button', nameOf(zone) + (n ? ' (' + n + ')' : ''));
            b.type = 'button';
            b.setAttribute('aria-pressed', shown && shown.id === zone.id ? 'true' : 'false');
            if (mine) { b.title = mine.place === zone.id ? 'You are here' : 'Only to look: the doors take you'; }
            b.addEventListener('click', function () { chosen = zone.id; byId('places-drop').open = false; if (!mine) { draw(); } });
            bar.appendChild(b);
        });
    }

    //  A file's credit, as its licence asks: the work and its licence linked,
    //  https only, and the hub's simplified copy said (a change to the work);
    //  null without one
    function creditLine(what, look) {
        var c = look && look.credit;
        if (!c || 'string' !== typeof c.text) { return null; }
        var line = html('p', '', 'dim');
        line.appendChild(document.createTextNode(what + ': '));
        var link = function (text, url) {
            if ('string' !== typeof url || !/^https:\/\//.test(url)) { return html('span', text); }
            var a = html('a', text);
            a.href = url;
            a.rel = 'noopener nofollow ugc';
            return a;
        };
        var credit = function (c) {
            line.appendChild(link(c.text, c.url));
            if ('string' === typeof c.licence) {
                line.appendChild(document.createTextNode(', '));
                line.appendChild(link(c.licence, c.licenceUrl));
            }
        };
        credit(c);
        if ((look.low && look.low.hub) || look.mid) { line.appendChild(document.createTextNode('; ' + SimplifiedNote)); }
        //  its maker's lighter version's own credit, where it has one
        var lc = look.low && !look.low.hub && look.low.credit;
        if (lc && 'string' === typeof lc.text) {
            line.appendChild(document.createTextNode('; at Low: '));
            credit(lc);
        }
        return line;
    }

    //  The same as text
    function drawList(p) {
        drawPlaces();
        while (list.firstChild) { list.removeChild(list.firstChild); }
        var zone = p.rooms.filter(function (r) { return 'zone' === r.type; })[0];
        if (zone) {
            if (zone.description) { list.appendChild(html('p', zone.description)); }
            //  the room's own model's and sound's credits, as their licences
            //  ask: the work and its licence linked, https only
            [['room', 'Room model'], ['sound', 'Sound']].forEach(function (k) {
                var line = creditLine(k[1], zone.looks && zone.looks[k[0]]);
                if (line) { list.appendChild(line); }
            });
            if (zone.exits.length) {
                list.appendChild(html('p', 'Ways out: ' + zone.exits.map(function (x) {
                    var to = state.entities.get(x.to);
                    return x.name + (to ? ' (' + nameOf(to) + ')' : '');
                }).join(', '), 'dim'));
                //  each door's model's credit (a board's door): in the Debug
                //  view only; /look NAME gives it otherwise
                if ('debug' === detail3d) {
                    zone.exits.forEach(function (x) {
                        var line = creditLine('The door ' + x.name, x.model);
                        if (line) { list.appendChild(line); }
                    });
                    (zone.furniture || []).forEach(function (f) {
                        var line = creditLine('The ' + f.name, f.model);
                        if (line) { list.appendChild(line); }
                    });
                }
            }
        }
        var all = p.rooms.concat(p.leaves.filter(function (l) { return l.online; }), p.leaves.filter(function (l) { return !l.online; }));
        if (!all.length) { list.appendChild(html('p', 'No systems on this hub yet.', 'dim')); }
        all.forEach(function (place) {
            var people = peopleAt(place.id);
            var h = html('h3', nameOf(place) + ' ');
            h.appendChild(html('span', 'zone' === place.type ? (standing() && standing().place === place.id ? 'you are here' : '') : 'room' === place.type ? 'chat' : place.online ? 'online' : 'offline', 'dim'));
            if (canOpen(place)) {
                var b = html('button', 'Open');
                b.type = 'button';
                b.addEventListener('click', function () { openBoard(place); });
                h.appendChild(b);
            } else if (('room' === place.type || 'zone' === place.type) && !standing()) {
                var a = html('a', 'zone' === place.type ? 'Step in (join the chat)' : 'Join');
                a.href = '/space/chat';
                //  beside the chat, joining is done there
                a.addEventListener('click', function (e) {
                    if (window.hubSpace && window.hubSpace.joinChat()) { e.preventDefault(); }
                });
                h.appendChild(document.createTextNode(' · '));
                h.appendChild(a);
            }
            list.appendChild(h);
            var line = html('p', people.length ? '' : 'Nobody here.', people.length ? '' : 'dim');
            people.forEach(function (x, i) {
                if (i) { line.appendChild(document.createTextNode(', ')); }
                var near = 'zone' === place.type && nearOf(x.id), by = near && state.entities.get(near);
                var where = near ? ' (by ' + nearName(place, near) + ')' : '';
                if (x.id === you || !window.hubWho) { line.appendChild(document.createTextNode(x.label + where)); return; }
                var b = html('button', x.label, 'who');
                b.type = 'button';
                b.title = 'Mute or report';
                b.addEventListener('click', function () { window.hubWho.show(x.id, x.label); });
                line.appendChild(b);
                if (where) { line.appendChild(document.createTextNode(where)); }
            });
            list.appendChild(line);
            if ('zone' === place.type) {
                mobsAt(place.id).forEach(function (o) {
                    var by = o.near && state.entities.get(o.near);
                    var mob = html('p', o.mob.short + (o.near ? ' (by ' + nearName(place, o.near) + ')' : ''), 'objects');
                    if ((o.actions || []).length && standing()) {
                        var use = html('button', o.title);
                        use.type = 'button';
                        use.addEventListener('click', function () { openObject(o.id); });
                        mob.appendChild(document.createTextNode(' '));
                        mob.appendChild(use);
                    }
                    list.appendChild(mob);
                    //  its own model's credit (a board's mob's look): in
                    //  the Debug view only; /look NAME gives it otherwise
                    var made = 'debug' === detail3d && creditLine(o.title + ', its model', o.model);
                    if (made) { list.appendChild(made); }
                });
            }
            var objects = objectsOf(place.id);
            if (objects.length) {
                var ol = html('p', '', 'objects');
                objects.forEach(function (o, i) {
                    if (i) { ol.appendChild(document.createTextNode(' · ')); }
                    var page = pageOf(o);
                    var a = html(page ? 'a' : 'span', describe(o), o.stale || o.note ? 'dim' : '');
                    if (page) { a.href = page; }
                    ol.appendChild(a);
                });
                list.appendChild(ol);
            }
        });
        //  the global channels, heard from any place
        var channels = [];
        state.entities.forEach(function (e) { if ('room' === e.type && zone) { channels.push(e.title ? e.title + ' (' + e.name + ')' : e.name); } });
        if (channels.length) { list.appendChild(html('p', 'Channels, heard from anywhere: ' + channels.join(', '), 'dim')); }
    }
    byId('units').value = units;
    byId('units').addEventListener('change', function (e) {
        units = 'f' === e.target.value ? 'f' : 'c';
        try { localStorage.setItem('hub-units', units); } catch (err) { /* kept for this page only */ }
        if (state) { draw(); }
    });

    //  ── Controls (build_places_physics.md, decisions 11 and 13): one set
    //  of actions, bound from keys and any controller or joystick, several
    //  at once. Keys move one while the map has focus; a change of way or
    //  speed is one message, holding sends nothing more
    var Actions = ['forward', 'back', 'left', 'right', 'up', 'down', 'run', 'jump', 'use', 'configure', 'turnLeft', 'turnRight', 'sit', 'talk', 'labels', 'mic', 'chat',
        'fullscreen', 'firstPerson', 'throw', 'wheel', 'neutral', 'happy', 'sad', 'angry', 'surprised', 'relaxed'];
    var KeyDefaults = { forward: ['KeyW', 'ArrowUp'], back: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
        up: ['Space'], down: ['KeyC'], run: ['ShiftLeft', 'ShiftRight'], jump: ['Space'], use: ['KeyE'], configure: ['KeyF'], turnLeft: ['Comma'], turnRight: ['Period'], sit: ['KeyX'], talk: ['KeyZ'], labels: ['KeyL'],
        mic: ['KeyM'], chat: ['KeyY', 'Enter'], fullscreen: ['KeyV'], firstPerson: ['KeyP'], throw: ['KeyT'], wheel: ['KeyR'], neutral: ['Digit0'], happy: ['Digit1'], sad: ['Digit2'], angry: ['Digit3'],
        surprised: ['Digit4'], relaxed: ['Digit5'] };
    var Presets = {
        //  a standard controller (Xbox, PlayStation): the browser's own layout
        controller: { moveX: { axis: 0 }, moveY: { axis: 1 }, turn: { axis: 2 }, up: { button: 7 }, down: { button: 6 }, jump: { button: 0 }, use: { button: 2 }, configure: { button: 3 }, run: { button: 10 } },
        //  a flight stick: roll and pitch move, the throttle sets the speed
        flight: { moveX: { axis: 0 }, moveY: { axis: 1 }, throttle: { axis: 2, invert: true }, up: { button: 4 }, down: { button: 5 }, jump: { button: 1 }, use: { button: 2 } }
    };
    var controls = { keys: KeyDefaults, pads: {}, preset: 'controller', dead: 0.15 };
    try {
        fetch('/me/controls.json', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (c) {
            if (c && c.keys) { controls = c; }
        }).catch(function () {});
    } catch (err) { /* no controls saved: the defaults */ }
    var pressed = {}, padWas = {}, sentKey = 'stop';
    //  an action saved controls don't name yet (turning, added later) has
    //  its default keys
    function bound(action, code) { return (controls.keys[action] || KeyDefaults[action] || []).indexOf(code) >= 0; }
    function keyAction(code) {
        for (var i = 0; i < Actions.length; i++) { if (bound(Actions[i], code)) { return true; } }
        return false;
    }
    function inWorld() { return !!(state && standing()); }
    function mayFly() {
        var z = shownZone(), ph = z && physicsOf(z);
        return !!(ph && ('weightless' === ph.mode || ph.fly));
    }
    //  a controller's binding for |action|: its layout, a saved one for its
    //  name, or the preset
    function padBinding(pad, action) {
        var mine = controls.pads && controls.pads[pad.id];
        var set = Presets[('standard' === pad.mapping ? 'controller' : controls.preset) || 'controller'] || Presets.controller;
        return (mine && mine[action]) || set[action];
    }
    function axisOf(pad, b) {
        if (!b || 'number' !== typeof b.axis) { return 0; }
        var v = pad.axes[b.axis] || 0;
        if (b.invert) { v = -v; }
        var dead = 'number' === typeof b.dead ? b.dead : controls.dead;
        if (Math.abs(v) < dead) { return 0; }
        return Math.max(-1, Math.min(1, v * ('number' === typeof b.sens ? b.sens : 1)));
    }
    function buttonOf(pad, b) {
        if (!b) { return false; }
        if ('number' === typeof b.button) { var x = pad.buttons[b.button]; return !!(x && (x.pressed || x.value > 0.5)); }
        if ('number' === typeof b.axis) { return axisOf(pad, b) > 0.5; }
        return false;
    }
    //  Controllers count only while this page's window has focus: browsers
    //  show a controller to every visible page, so two windows side by
    //  side (two accounts) would both move at a push of the stick
    function pads() {
        if (!document.hasFocus()) { return []; }
        var list = navigator.getGamepads ? navigator.getGamepads() : [];
        var out = [];
        for (var i = 0; i < list.length; i++) { if (list[i] && list[i].connected) { out.push(list[i]); } }
        return out;
    }
    //  The way all the inputs together say, and whether running
    function wanted() {
        var k = function (a) { return Object.keys(pressed).some(function (c) { return pressed[c] && bound(a, c); }) ? 1 : 0; };
        var fly = mayFly();
        var v = { x: k('right') - k('left'), y: fly ? k('up') - k('down') : 0, z: k('back') - k('forward'), run: !!k('run') };
        pads().forEach(function (pad) {
            var x = axisOf(pad, padBinding(pad, 'moveX')), z = axisOf(pad, padBinding(pad, 'moveY'));
            var t = padBinding(pad, 'throttle');
            var share = t ? (axisOf(pad, t) + 1) / 2 : 1;
            v.x += x * share;
            v.z += z * share;
            if (fly) { v.y += (buttonOf(pad, padBinding(pad, 'up')) ? 1 : 0) - (buttonOf(pad, padBinding(pad, 'down')) ? 1 : 0); }
            v.run = v.run || buttonOf(pad, padBinding(pad, 'run'));
        });
        var len = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
        if (len > 1) { v.x /= len; v.y /= len; v.z /= len; }
        return v;
    }
    //  Sent only when the way or speed, rounded as the hub rounds them,
    //  changes, and at most one in SteerMs (the latest kept), well under
    //  what the hub takes in a second (live.ts, MaxMovesPerSecond)
    var SteerMs = 100, HeadSteps = 64, steerAt = 0, steerTimer = null;
    function steer() {
        if (!inWorld()) { return; }
        var wait = steerAt + SteerMs - Date.now();
        if (wait > 0) {
            if (!steerTimer) { steerTimer = setTimeout(function () { steerTimer = null; steer(); }, wait); }
            return;
        }
        var v = turned(wanted());
        //  the way in HeadSteps, the speed in quarters (own_walk.js)
        var across = Math.sqrt(v.x * v.x + v.z * v.z), size = Math.min(1, Math.sqrt(across * across + v.y * v.y));
        var part = 2 * Math.PI / HeadSteps, share = Math.ceil(size * 4 - 0.02) / 4;
        var way = Math.round(Math.atan2(v.z, v.x) / part) * part, rise = Math.round(Math.atan2(v.y, across) / part) * part;
        var q = function (n) { return Math.round(n * share * 1000) / 1000; };
        //  the 3D view has a forward of its own: one faces it while moving
        //  any way (strafing, backing) (facing.md); not while building, when
        //  its camera goes round the room (one faces the way one walks)
        var facing = null === viewYaw || (building && building.on) ? null : roundFace(viewYaw * 180 / Math.PI);
        var moving = Math.abs(v.x) + Math.abs(v.y) + Math.abs(v.z) >= 0.1;
        var to = { x: q(Math.cos(rise) * Math.cos(way)), y: q(Math.sin(rise)), z: q(Math.cos(rise) * Math.sin(way)) };
        var key = moving ? [to.x, to.y, to.z, v.run, facing].join(',') : 'stop';
        if (key === sentKey) {
            if (!moving && null !== facing) { sendFace(facing); }
            return;
        }
        //  not connected just now: nothing is sent, so nothing is marked sent
        if (!ws || 1 !== ws.readyState) { return; }
        sentKey = key;
        steerAt = Date.now();
        if (!moving) {
            send('stop', { step: stepped(null) });
            if (null !== facing) { sendFace(facing); }
            return;
        }
        var head = { x: to.x, y: to.y, z: to.z, run: v.run };
        if (null !== facing) { head.facing = facing; faceSent = facing; }
        head.step = stepped({ x: head.x, y: head.y, z: head.z }, head.run);
        send('head', head);
    }

    //  ── Facing (facing.md): the way one faces, turned on the spot with
    //  the turn keys or a controller's turn axis (on the map), or by the 3D
    //  view's own turning; sent as one of FaceSteps ways, only when that
    //  changes, at most one in SteerMs (the latest kept)
    var FaceSteps = 32, TurnDegPerSecond = 126;
    var faceSent = null, faceAt = 0, faceTimer = null, faceWant = null, turnLoop = 0, turnLast = 0, mapFacing = null;
    function roundFace(d) { var s = 360 / FaceSteps; return Math.round(Math.round((((d % 360) + 360) % 360) / s) * s) % 360; }
    function sendFace(deg) {
        if (!inWorld()) { return; }
        var f = roundFace(deg), mine = standing();
        faceWant = f;
        if (mine && mine.facing === f) { faceSent = f; return; }
        if (f === faceSent && Date.now() - faceAt < 1000) { return; }
        var wait = faceAt + SteerMs - Date.now();
        if (wait > 0) {
            if (!faceTimer) { faceTimer = setTimeout(function () { faceTimer = null; if (null !== faceWant) { sendFace(faceWant); } }, wait); }
            return;
        }
        if (!ws || 1 !== ws.readyState) { return; }
        faceSent = f;
        faceAt = Date.now();
        send('face', { facing: f });
    }
    //  how hard one turns now, right positive: the turn keys, and (on the
    //  map; the 3D view reads its own stick) a controller's turn axis
    function keyTurn() {
        var k = function (a) { return Object.keys(pressed).some(function (c) { return pressed[c] && bound(a, c); }) ? 1 : 0; };
        return k('turnRight') - k('turnLeft');
    }
    function turnNow() {
        var t = keyTurn();
        if (null === viewYaw) {
            pads().forEach(function (pad) { t += axisOf(pad, padBinding(pad, 'turn')); });
        }
        return Math.max(-1, Math.min(1, t));
    }
    //  on the map: turning while a turn key or the axis is held, each frame
    function turnFrame(now) {
        turnLoop = 0;
        var t = null === viewYaw ? turnNow() : 0;
        if (!t || !inWorld()) { mapFacing = null; return; }
        var mine = standing();
        if (null === mapFacing) { mapFacing = mine && 'number' === typeof mine.facing ? mine.facing : 0; turnLast = now; }
        mapFacing = (mapFacing + t * TurnDegPerSecond * Math.min(0.1, (now - turnLast) / 1000) + 360) % 360;
        turnLast = now;
        sendFace(mapFacing);
        turnLoop = requestAnimationFrame(turnFrame);
    }
    function turnStart() { if (!turnLoop && null === viewYaw) { turnLoop = requestAnimationFrame(turnFrame); } }
    function act(action) {
        if (!inWorld()) { return; }
        if ('jump' === action) {
            var v = turned(wanted()), moving = Math.abs(v.x) + Math.abs(v.z) > 0.1;
            send('jump', moving ? { x: v.x, y: 0, z: v.z } : {});
        } else if ('use' === action && viewAim && viewAim('use')) {
            //  what the pointer is on, within reach (the 3D view's)
        } else if ('configure' === action && viewAim && viewAim('configure')) {
            //  its status and settings, likewise
        } else if ('use' === action) {
            //  through the door, gate or portal one stands by (a gate is gone
            //  through by its name, as a click on it does)
            var mine = standing(), near = mine && mine.near;
            if (near && /^exit:/.test(near)) { send('go', { exit: near.slice(5) }); }
            else if (near && /^gate:/.test(near)) { send('go', { exit: near.slice(5) }); }
            else if (near && /^portal:/.test(near)) {
                var z = shownZone(), x = z && (z.portals || []).filter(function (p) { return 'portal:' + p.name === near; })[0];
                if (x) { enterPortal(x, true); }
            } else if (near && viewUse && viewUse(near)) {
                //  the view's own use of it (the 3D view: a chessboard looked
                //  at, H49)
            } else if (near) {
                //  what one stands by (facing.md): a board opens, a mob or
                //  object its panel, as a held click would
                var by = state.entities.get(near);
                if (by && 'leaf' === by.type && canOpen(by)) { openBoard(by); }
                else if (by && 'object' === by.type) { openObject(by.id); }
                //  a node terminal: its drives
                else if (by && 'built' === by.type && by.terminal) { openTerminal(by.id, 'files'); }
                //  a seat (H43 step c): one that stays put is sat on; one
                //  that may be carried, its panel (held E sits: keyDown)
                else if (by && 'built' === by.type && (by.seats || []).length && !by.heldBy) {
                    if (by.carry) { openObject(by.id); } else { sitOn(by.id); }
                }
                else { useTerminalNear(); }
            } else { useTerminalNear(); }
        } else if ('configure' === action) {
            //  the secondary use (the owner's, 2026-12-21): the status and
            //  settings of what one stands by, in its panel
            var mine2 = standing(), near2 = mine2 && mine2.near, it = near2 && state.entities.get(near2);
            //  (a thing holding a game: the game's, H49)
            if (it && 'built' === it.type && it.game && state.entities.get(it.game)) { openObject(it.game); }
            else if (it && ('object' === it.type || 'built' === it.type)) { openObject(it.id, 'configure'); }
            else if (it && 'leaf' === it.type && canOpen(it)) { openBoard(it); }
            else if (!useTerminalNear('storage')) { setStatus('Walk up to something first to see its status and settings.'); }
        } else if ('sit' === action) {
            //  sitting down, or up again (H43 step c)
            if (mySeat()) { standUp(); return; }
            var seat = seatNear();
            if (seat) { sitOn(seat.id); } else { setStatus('There’s nothing to sit on near you.'); }
        }
    }
    //  E held by a seat that may be carried: sat on once held HoldMs; let
    //  go sooner, its panel
    var useHeld = null;
    svg.setAttribute('tabindex', '0');
    svg.setAttribute('aria-label', 'The map. While it has focus, move with the keys you chose in Controls (W A S D or the arrows by default), < and > to turn where you stand, Space to jump, E to go through a door or gate, L to show labels: all, nearby, people only or none, M for your mic, Y or Enter to the chat, Escape for the Menu.');
    function keyDown(e) {
        //  Shift and F1 to F6: no face, then the five, as VRChat's gesture keys
        var fkey = /^F([1-6])$/.exec(e.code);
        if (fkey && e.shiftKey && inWorld() && !e.ctrlKey && !e.metaKey && !e.altKey) {
            e.preventDefault();
            if (!e.repeat) { express({ face: FaceList[Number(fkey[1]) - 1][0] }); }
            return;
        }
        if (!inWorld() || e.ctrlKey || e.metaKey || e.altKey || !keyAction(e.code)) { return; }
        e.preventDefault();
        if (!e.repeat) {
            //  Space: up where one may fly, else a jump
            if (bound('jump', e.code) && !(mayFly() && bound('up', e.code))) { act('jump'); }
            if (bound('sit', e.code)) { act('sit'); }
            if (bound('configure', e.code)) { act('configure'); }
            if (bound('labels', e.code)) { nextLabels(); }
            if (bound('talk', e.code)) { talkHeld(true); }
            if (bound('mic', e.code) && voice && !micBtn.hidden) { micBtn.click(); }
            if (bound('wheel', e.code)) { openWheel(e.target); return; }
            for (var fi = 0; fi < FaceList.length; fi++) {
                if (bound(FaceList[fi][0], e.code)) { express({ face: FaceList[fi][0] }); }
            }
            //  to the chat's box (not Enter while building: that places
            //  what's picked)
            if (bound('chat', e.code) && !('Enter' === e.code && building.on)) {
                var box = byId('chat-text');
                if (box && !box.disabled) { box.focus(); return; }
            }
            var movable = bound('use', e.code) && !mySeat() && seatNear();
            var mine0 = standing();
            if (movable && movable.carry && mine0 && mine0.near === movable.id) {
                if (useHeld) { clearTimeout(useHeld.timer); }
                useHeld = { code: e.code, id: movable.id, timer: setTimeout(function () { useHeld = null; sitOn(movable.id); }, HoldMs) };
            } else if (bound('use', e.code)) { act('use'); }
        }
        pressed[e.code] = true;
        steer();
        if (keyTurn()) { turnStart(); }
    }
    //  the keys on |el| while it has focus, but those |skip| says (the 3D
    //  view turns with the arrows)
    function keysOn(el, skip) {
        el.addEventListener('keydown', function (e) { if (e.target === el && !(skip && skip(e.code))) { keyDown(e); } });
        el.addEventListener('keyup', function (e) {
            if (useHeld && useHeld.code === e.code) { clearTimeout(useHeld.timer); var id = useHeld.id; useHeld = null; openObject(id); }
            if (bound('talk', e.code)) { talkHeld(false); }
            if (pressed[e.code]) { delete pressed[e.code]; steer(); }
        });
        el.addEventListener('blur', function () { pressed = {}; steer(); talkHeld(false); });
    }
    keysOn(svg, null);
    //  The world's frame (mapPane): full screen is the whole of it, the
    //  bar, the view and the text panel together; the browser's own where
    //  it has it for a part of the page, else the frame over the whole
    //  window. The text panel beside the view or over it (the HUD), and the
    //  map beside the 3D view, as one chose (kept on this device)
    var stage = byId('map-stage'), world = byId('world'), fullBtn = byId('world-full');
    var layout = { text: true, map: true, hud: false };
    try {
        var keptLayout = JSON.parse(localStorage.getItem('hub-world-layout') || '{}');
        ['text', 'map', 'hud'].forEach(function (k) { if ('boolean' === typeof keptLayout[k]) { layout[k] = keptLayout[k]; } });
    } catch (err) { /* as it starts */ }
    function showLayout() {
        world.classList.toggle('no-text', !layout.text);
        showModes();
        byId('show-text').checked = layout.text;
        byId('show-map').checked = layout.map;
        byId('show-hud').checked = layout.hud;
        byId('show-labels').value = labelsMode;
        byId('label-size').value = labelSize;
        byId('show-hud').disabled = !layout.text;
        placeMap();
    }
    byId('show-labels').addEventListener('change', function () { setLabels(this.value, false); });
    byId('label-size').addEventListener('change', function () {
        labelSize = this.value;
        try { localStorage.setItem('hub-label-size', labelSize); } catch (e) { /* this page only */ }
    });
    //  in 3D, the map in the text panel, where one wants it
    function placeMap() {
        //  the map beside the 3D view, or a view someone made (H42), as it is
        var aside = threeD || viewing;
        var side = byId('side-map'), there = aside && layout.map && layout.text;
        if (there && svg.parentNode !== side) { side.appendChild(svg); }
        if (!aside && svg.parentNode !== stage) { stage.insertBefore(svg, buildPanel); }
        side.hidden = !there;
        //  (the 2D stage, with nothing in it, out of the 3D view's way)
        stage.hidden = !!aside;
        if (state) { draw(); }
    }
    ['text', 'map', 'hud'].forEach(function (k) {
        byId('show-' + k).addEventListener('change', function (e) {
            layout[k] = e.target.checked;
            try { localStorage.setItem('hub-world-layout', JSON.stringify(layout)); } catch (err) { /* this page only */ }
            showLayout();
        });
    });
    function isFull() { return document.fullscreenElement === world || world.classList.contains('full'); }
    //  The HUD over the view where there's room for it: a wide screen, or
    //  full screen on a phone (its view is too short otherwise). On a
    //  narrow screen, the text panel under the view flows with the page,
    //  unless it is in a box of its own (full screen, the HUD)
    var narrow = window.matchMedia ? window.matchMedia('(max-width: 60rem)') : null;
    function showModes() {
        var hud = layout.text && layout.hud && (isFull() || !(narrow && narrow.matches));
        world.classList.toggle('hud', hud);
        world.classList.toggle('flow', !isFull() && !hud);
    }
    if (narrow && narrow.addEventListener) { narrow.addEventListener('change', showModes); }
    function fullChanged() {
        var full = isFull();
        showModes();
        fullBtn.textContent = full ? 'Exit full screen' : 'Full screen';
        fullBtn.title = full ? 'Exit full screen (V or Esc)' : 'Full screen (V)';
        fullBtn.setAttribute('aria-pressed', full ? 'true' : 'false');
    }
    function toggleFull() {
        if (document.fullscreenElement === world) {
            if (document.exitFullscreen) { document.exitFullscreen(); }
        } else if (world.classList.contains('full')) {
            world.classList.remove('full');
        } else if (world.requestFullscreen && document.fullscreenEnabled !== false) {
            world.requestFullscreen().catch(function () { world.classList.add('full'); fullChanged(); });
        } else {
            world.classList.add('full');
        }
        fullChanged();
        byId('world-menu').open = false;
        focusView();
    }
    fullBtn.addEventListener('click', toggleFull);
    document.addEventListener('fullscreenchange', fullChanged);
    //  a menu closes on a click or tap elsewhere, and on Escape
    document.addEventListener('click', function (e) {
        world.querySelectorAll('details.drop[open]').forEach(function (d) { if (!d.contains(e.target)) { d.open = false; } });
    });
    world.addEventListener('keydown', function (e) {
        if ('Escape' !== e.key) { return; }
        var open = world.querySelector('details.drop[open]');
        if (open) { e.preventDefault(); e.stopPropagation(); open.open = false; open.querySelector('summary').focus(); return; }
        //  in build mode, a step back each time (H44 step 4): the tool
        //  picked, then the thing selected, then build mode itself; not
        //  while typing, nor what a question's own Escape took
        var t = e.target;
        if (e.defaultPrevented || (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) { return; }
        //  nothing to back out of, on the view itself: the Menu, as VRChat's
        //  and Resonite's open theirs (the owner's, 2026-12-18)
        if (!building.on) {
            if (t && (t === svg || t.tagName === 'CANVAS') && !world.classList.contains('full') && !document.fullscreenElement) {
                var menu = byId('world-menu');
                e.preventDefault();
                menu.open = true;
                var first = menu.querySelector('.drop-body input, .drop-body select, .drop-body button');
                if (first) { first.focus(); }
            }
            return;
        }
        e.preventDefault();
        if (armed) { armed = null; showBuild(); setStatus('Tool put down.'); return; }
        if (selected) { select(null); return; }
        edit({ op: 'mode', on: false });
    });
    svg.addEventListener('keydown', function (e) {
        if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) { return; }
        //  in build mode with something to add picked, Enter on the map
        //  places it where one stands, for those not using a pointer (H44
        //  step 4)
        if ('Enter' === e.key && e.target === svg && building.on && armed && 'paint' !== armed && 'resize' !== armed) {
            var zoneNow = shownZone(), me = standing();
            if (zoneNow && me && me.at && me.place === zoneNow.id) {
                e.preventDefault();
                var p = posAt(me, zoneNow);
                buildAt({ x: p.x, z: p.z });
                return;
            }
        }
        //  the throw key held on the map (2D): let go, thrown the way one
        //  faces, a little up, the harder the longer held (as in 3D)
        if (bound('throw', e.code) && inWorld() && !building.on) { throwCharge = performance.now(); }
        if (bound('fullscreen', e.code) || ('Escape' === e.code && world.classList.contains('full'))) {
            e.preventDefault();
            toggleFull();
        }
    });
    //  Build mode (build_building.md §8.2): the hub says whether one is in
    //  it and where edits go (space.building); the map shows it (an orange
    //  border, a bar) and sends structured edits (space.edit)
    var buildBtn = byId('build-btn'), buildBar = byId('build-bar'), buildPanel = byId('build-panel');
    //  the thing panel's sections open, by name, kept as it is redrawn
    var buildOpen = { 'Name and words': true, Look: true };
    var buildShownOn = false, building = { on: false }, buildAvail = null, statusZone = null, kinds = [], armed = null, selected = null, surfacesOpen = false, uploadOpen = false, uploadBox = null, gatesOpen = false, gatesBox = null, gateTo = '';
    //  a builder's own look, uploaded (looks step d): a form made once, kept
    //  while the bar is redrawn
    function makeUploadBox() {
        var box = html('section', undefined, 'upload build-room');
        box.setAttribute('aria-label', 'Upload a look');
        box.hidden = true;
        var row = function (label, input) {
            var l = html('label', label + ' ');
            l.appendChild(input);
            box.appendChild(l);
            return input;
        };
        var file = document.createElement('input');
        file.type = 'file';
        file.accept = '.glb,.png,.jpg,.jpeg';
        row('File', file);
        var forSel = document.createElement('select');
        [['decoration', 'a thing (any kind)'], ['seat', 'a seat'], ['sign', 'a sign'], ['light', 'a light'], ['tool', 'a tool'], ['floor', 'a floor (a picture)'], ['wall', 'walls (a picture)']].forEach(function (x) {
            var op = html('option', x[1]);
            op.value = x[0];
            forSel.appendChild(op);
        });
        row('For', forSel);
        var text = function (label, tip, max) {
            var i = document.createElement('input');
            i.type = 'text';
            i.maxLength = max;
            i.placeholder = tip;
            return row(label, i);
        };
        var name = text('Name', 'armchair, oak: an old name or a new one', 40);
        var words = text('In words', 'a deep red armchair', 120);
        var credit = text('Whose', 'who made it: you, or its maker', 200);
        var link = text('From', 'https://… where it comes from (if not yours)', 300);
        var licence = document.createElement('select');
        [['CC0-1.0', 'CC0: no rights kept'], ['CC-BY-4.0', 'CC BY 4.0: credit kept'], ['CC-BY-SA-4.0', 'CC BY-SA 4.0: credit, shared alike'], ['hub-only', 'all rights kept; shown on this hub only']].forEach(function (x) {
            var op = html('option', x[1]);
            op.value = x[0];
            licence.appendChild(op);
        });
        row('Licence', licence);
        var room = html('p', '', 'dim');
        box.appendChild(room);
        box.appendChild(html('p', 'Upload only what is yours to share, or what its licence lets you share; say whose it is.', 'dim'));
        var send = html('button', 'Upload');
        send.type = 'button';
        send.addEventListener('click', function () {
            var f = file.files && file.files[0];
            if (!f || !name.value.trim() || !words.value.trim() || !credit.value.trim()) {
                lastSaid = { text: 'Choose a file, and give it a name, its words and whose it is.', ok: false, at: Date.now() };
                showBuild();
                return;
            }
            var q = new URLSearchParams({ name: name.value.trim(), words: words.value.trim(), for: forSel.value, credit: credit.value.trim(), licence: licence.value });
            if (link.value.trim()) { q.set('url', link.value.trim()); }
            send.disabled = true;
            fetch('/space/library/upload?' + q.toString(), { method: 'POST', body: f, credentials: 'same-origin', headers: { 'Content-Type': f.type || 'application/octet-stream' } })
                .then(function (r) { return r.json(); })
                .then(function (r) {
                    lastSaid = { text: r.ok ? r.said : (r.error || 'That upload failed.'), ok: !!r.ok, at: Date.now() };
                    if (r.ok) { file.value = ''; uploadOpen = false; }
                    showBuild();
                })
                .catch(function () { lastSaid = { text: 'That upload failed: the hub didn’t answer.', ok: false, at: Date.now() }; showBuild(); })
                .then(function () { send.disabled = false; });
        });
        box.appendChild(send);
        box.room = room;
        return box;
    }
    var editRefs = {}, editSeq = 0, dragging = null, turning = null, lastSaid = null;
    //  a touch screen: larger handles (4c)
    var coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    var Grid = 0.25;
    function edit(fields, then) {
        var ref = 'm' + (++editSeq);
        if (then) { editRefs[ref] = then; }
        var m = { version: 1, ref: ref };
        for (var k in fields) { m[k] = fields[k]; }
        send('edit', m);
    }
    //  where edits would go here: asked on entering each place, for the button
    function askStatus(zone) {
        if (!zone || statusZone === zone.id) { return; }
        statusZone = zone.id;
        edit({ op: 'status' }, function (r) { buildAvail = r.build || null; showBuild(); });
    }
    //  what opens from the bar (Floor & walls, Upload a look) goes under
    //  the view, by the thing's panel, not in the bar itself
    var surfBox = null;
    function underView(box) {
        if (box.nextSibling !== buildPanel && buildPanel.parentNode) { buildPanel.parentNode.insertBefore(box, buildPanel); }
        return box;
    }
    function showBuild() { keepingFocus(showBuildNow); }
    function showBuildNow() {
        var z = state && shownZone(), mine = state && standing();
        var here = !!(z && z.layout && mine && mine.place === z.id);
        buildBtn.hidden = !here || building.on || !buildAvail;
        buildBtn.disabled = !!(buildAvail && 'full' === buildAvail.mode);
        buildBtn.title = buildAvail && 'full' === buildAvail.mode ? buildAvail.why || 'No room to build now' : 'Build here: place, move and change things';
        stage.classList.toggle('building', !!building.on);
        buildBar.hidden = !building.on;
        //  focus follows the mode (H44 step 4): into the bar on coming in,
        //  back to Build on leaving, unless it is somewhere else on purpose
        if (!!building.on !== buildShownOn) {
            buildShownOn = !!building.on;
            var f = document.activeElement, lost = !f || f === document.body;
            if (building.on && (lost || f === buildBtn)) {
                //  the bar's tools are drawn after this: the first of Add,
                //  once they are
                setTimeout(function () {
                    var g = document.activeElement;
                    if (g && g !== document.body && g !== buildBtn) { return; }
                    var first = buildBar.querySelector('#build-kinds button:not([disabled])') || buildBar.querySelector('button:not([hidden]):not([disabled])');
                    if (first) { first.focus({ preventScroll: true }); }
                }, 0);
            } else if (!building.on && (lost || buildBar.contains(f) || buildPanel.contains(f))) {
                if (!buildBtn.hidden) { buildBtn.focus({ preventScroll: true }); } else { focusView(); }
            }
        }
        if (view3d && view3d.showBuild) { view3d.showBuild(); }
        if (!building.on) {
            armed = null; selected = null; buildPanel.hidden = true; surfacesOpen = false; uploadOpen = false;
            if (surfBox) { surfBox.hidden = true; }
            if (uploadBox) { uploadBox.hidden = true; }
            gatesOpen = false;
            if (gatesBox) { gatesBox.hidden = true; }
            if (asking) { endAsk(); }
            return;
        }
        //  with a tool picked, what to do next, where it will be seen
        //  (the last answer, for a while; a refusal until the next step)
        var recent = lastSaid && !armed && (!lastSaid.ok || Date.now() - lastSaid.at < 8000) ? lastSaid : null;
        var saidEl = byId('build-said');
        saidEl.textContent = 'paint' === armed ? 'Now tap (or click) each thing to paint it ' + brush + '.'
            : 'resize' === armed ? 'Now tap (or click) a thing to make it bigger; Shift-click, smaller.'
            : 'feature' === armed ? 'Now tap (or click) the spot on the floor to name it, or press Enter on the map to name where you stand.'
            : 'dig' === armed ? 'Now tap (or click) the floor by the wall where the new door goes.'
            : armed ? 'Now tap (or click) the floor where the ' + armedName() + ' goes, or press Enter on the map to put it where you stand.'
            : recent ? recent.text
            : building.said || '';
        saidEl.className = 'said' + (recent && !recent.ok ? ' refused' : '');
        var open = 'draft' === building.mode && building.drafting;
        byId('build-publish').hidden = !(open && building.mayPublish);
        byId('build-discard').hidden = !(open && !building.lead);
        var share = byId('build-share');
        share.hidden = !(open && !building.lead);
        share.title = 'Who sees your draft' + ((building.shared || []).length ? ' (now ' + building.shared.join(', ') + ')' : ' (now only you)');
        var team = byId('build-team');
        team.hidden = !(open && !building.lead);
        team.title = 'Who builds in your draft with you' + (building.mayPublish ? '' : ': add one of the place’s builders, who can publish it');
        var clash = byId('build-conflicts');
        clash.hidden = !(open && building.clashes);
        clash.textContent = 'Conflicts (' + (building.clashes || 0) + ')';
        var tools = byId('build-tools');
        while (tools.firstChild) { tools.removeChild(tools.firstChild); }
        if ('full' !== building.mode && building.mode) {
            [['feature', 'Name a spot', 'Name a spot on the floor (the fireplace, the stage), for things and people to be by'],
             ['dig', 'New exit', 'Dig a new place beyond a wall: click the wall where its door goes'],
             ['paint', 'Paint', 'Paint things their own colour: pick a colour, then click each thing'],
             ['resize', 'Resize', 'Click a thing to make it a quarter bigger (Shift: smaller)']].forEach(function (x) {
                var b = html('button', x[1]);
                b.type = 'button';
                b.title = x[2];
                b.setAttribute('aria-pressed', armed === x[0] ? 'true' : 'false');
                b.addEventListener('click', function () {
                    armed = armed === x[0] ? null : x[0];
                    lastSaid = null;
                    showBuild();
                    if (armed) { setStatus('feature' === armed ? 'Click the spot to name.' : 'dig' === armed ? 'Click the wall where the new door goes.' : 'Click a thing.'); }
                    focusView();
                });
                tools.appendChild(b);
            });
            //  a builder's own look (looks step d), where the hub takes them
            if (building.uploads) {
                var ub = html('button', 'Upload a look');
                ub.type = 'button';
                ub.title = 'Upload a model for things, or a picture for floors and walls: yours to use at once' + (building.uploads.review ? ', everyone’s once a curator reviews it' : '');
                ub.setAttribute('aria-pressed', uploadOpen ? 'true' : 'false');
                ub.addEventListener('click', function () { uploadOpen = !uploadOpen; showBuild(); });
                tools.appendChild(ub);
            }
            if (!uploadBox) { uploadBox = makeUploadBox(); }
            underView(uploadBox);
            uploadBox.hidden = !(uploadOpen && building.uploads);
            if (building.uploads) {
                var u = building.uploads;
                uploadBox.room.textContent = (u.used / 1048576).toFixed(1) + ' of ' + Math.round(u.quota / 1048576) + ' MB used. ' + (u.review ? 'Yours to use at once; everyone’s once a curator reviews it. ' : 'In the library for everyone at once. ');
                var yours = html('a', 'Your uploads');
                yours.href = '/space/library';
                uploadBox.room.appendChild(yours);
            }
            //  the place's floor and walls from the library (looks step c)
            var pictures = (building.library || []).filter(function (l) { return 'picture' === l.kind; });
            var scenes = (building.library || []).filter(function (l) { return 'model' === l.kind; });
            if (pictures.length) {
                var sb = html('button', 'Floor & walls');
                sb.type = 'button';
                sb.title = 'Choose this place’s floor and walls from the hub’s library';
                sb.setAttribute('aria-pressed', surfacesOpen ? 'true' : 'false');
                sb.addEventListener('click', function () { surfacesOpen = !surfacesOpen; showBuild(); });
                tools.appendChild(sb);
            }
            if (!surfBox) {
                surfBox = html('section', undefined, 'build-room');
                surfBox.setAttribute('aria-label', 'Floor, walls and sky');
            }
            underView(surfBox);
            while (surfBox.firstChild) { surfBox.removeChild(surfBox.firstChild); }
            surfBox.hidden = !(surfacesOpen && pictures.length);
            if (surfacesOpen && pictures.length) {
                var zone = shownZone();
                surfBox.appendChild(html('h3', 'This place’s floor, walls and sky'));
                [['floor', 'floor', 'Floor'], ['walls', 'wall', 'Walls'], ['scene', 'room', 'Scene']].forEach(function (x) {
                    //  (a scene: a model in place of both, so nothing to
                    //  choose where the library has none)
                    var lib = ('scene' === x[0] ? scenes : pictures).filter(function (l) { return (l.suits || []).indexOf(x[1]) >= 0; });
                    var cur = zone && zone[x[0]];
                    if ('scene' === x[0] && !lib.length && !cur) { return; }
                    var wrap = html('label', x[2] + ' ', 'surface');
                    var nameSel = document.createElement('select');
                    nameSel.title = 'scene' === x[0] ? 'A model of the whole place, in place of its floor and walls' : 'The ' + x[0] + ' by name';
                    [['', 'scene' === x[0] ? 'none' : 'the hub’s']].concat(lib.map(function (l) { return [l.name, l.name]; })).forEach(function (o) {
                        var op = html('option', o[1]);
                        op.value = o[0];
                        if (o[0] === (cur ? cur.name : '')) { op.selected = true; }
                        nameSel.appendChild(op);
                    });
                    var nSel = document.createElement('select');
                    nSel.title = 'Which ' + x[0];
                    var fill = function () {
                        while (nSel.firstChild) { nSel.removeChild(nSel.firstChild); }
                        var l = lib.filter(function (e) { return e.name === nameSel.value; })[0];
                        nSel.hidden = !l;
                        (l ? l.variants : []).forEach(function (v) {
                            var op = html('option', v.n + ': ' + v.words + (v.mine ? ' (yours, waiting for review)' : ''));
                            op.value = String(v.n);
                            if (cur && cur.name === l.name ? cur.n === v.n : l.default === v.n) { op.selected = true; }
                            nSel.appendChild(op);
                        });
                    };
                    fill();
                    var send = function () {
                        edit(nameSel.value ? { op: 'surface', surface: x[0], look: nameSel.value, variant: Number(nSel.value) } : { op: 'surface', surface: x[0], look: 'none' });
                    };
                    nameSel.addEventListener('change', function () { fill(); send(); });
                    nSel.addEventListener('change', send);
                    wrap.appendChild(nameSel);
                    wrap.appendChild(nSel);
                    surfBox.appendChild(wrap);
                });
                //  the colour behind the place in 3D, above its walls
                var skyWrap = html('label', 'Sky ', 'surface');
                var skyPick = document.createElement('input');
                skyPick.type = 'color';
                skyPick.title = 'The colour behind this place in 3D, seen above its walls';
                skyPick.value = zone && zone.sky && '#' === zone.sky.charAt(0) ? zone.sky : '#000000';
                skyPick.addEventListener('change', function () { edit({ op: 'surface', surface: 'sky', colour: skyPick.value }); });
                skyWrap.appendChild(skyPick);
                //  the real stars (H50)
                if (!zone || 'stars' !== zone.sky) {
                    var skyStars = html('button', 'stars');
                    skyStars.type = 'button';
                    skyStars.title = 'The night sky’s real stars, as they stand round the Earth';
                    skyStars.addEventListener('click', function () { edit({ op: 'surface', surface: 'sky', colour: 'stars' }); });
                    skyWrap.appendChild(skyStars);
                }
                if (zone && zone.sky) {
                    var skyNone = html('button', 'none');
                    skyNone.type = 'button';
                    skyNone.title = 'No sky of its own: each viewer’s background';
                    skyNone.addEventListener('click', function () { edit({ op: 'surface', surface: 'sky', colour: 'none' }); });
                    skyWrap.appendChild(skyNone);
                }
                surfBox.appendChild(skyWrap);
                //  the place's grid in 3D: the floor's lines, the walls'
                //  edges, a sphere's lines (/grid on|off)
                var gridWrap = html('label', '', 'surface');
                var gridBox = document.createElement('input');
                gridBox.type = 'checkbox';
                gridBox.checked = !zone || false !== zone.grid;
                gridBox.title = 'The lines drawn in this place in 3D: the floor’s grid, the walls’ edges, a sphere’s lines';
                gridBox.addEventListener('change', function () { edit({ op: 'surface', surface: 'grid', colour: gridBox.checked ? 'on' : 'off' }); });
                gridWrap.appendChild(gridBox);
                gridWrap.appendChild(document.createTextNode(' Grid'));
                surfBox.appendChild(gridWrap);
                //  the walls' faint see-through colour (/tint on|off)
                var tintWrap = html('label', '', 'surface');
                var tintBox = document.createElement('input');
                tintBox.type = 'checkbox';
                tintBox.checked = !zone || false !== zone.tint;
                tintBox.title = 'The faint see-through colour of this place’s walls in 3D (a sphere’s, all round one)';
                tintBox.addEventListener('change', function () { edit({ op: 'surface', surface: 'tint', colour: tintBox.checked ? 'on' : 'off' }); });
                tintWrap.appendChild(tintBox);
                tintWrap.appendChild(document.createTextNode(' Wall tint'));
                surfBox.appendChild(tintWrap);
                //  the place's shape: four walls, an octagon's eight, or round
                //  with four or eight
                var shapeWrap = html('label', 'Shape ', 'surface');
                var shapeSel = document.createElement('select');
                shapeSel.title = 'The shape of the place’s walls: an octagon’s corners cut at 45°, eight walls, north, northeast, east and so on round; a round place a circle (an oval if not square), its wall in four arcs as a rectangle’s or eight as an octagon’s';
                var nowShape = (zone && zone.layout && zone.layout.size.shape) || 'rectangle';
                [['rectangle', 'a rectangle'], ['octagon', 'an octagon'], ['round', 'round, four walls'], ['round8', 'round, eight walls'], ['sphere', 'a sphere, four walls'], ['sphere8', 'a sphere, eight walls']].forEach(function (s) {
                    var op = html('option', s[1]);
                    op.value = s[0];
                    if (s[0] === nowShape) { op.selected = true; }
                    shapeSel.appendChild(op);
                });
                shapeSel.addEventListener('change', function () { edit({ op: 'size', shape: shapeSel.value }); });
                shapeWrap.appendChild(shapeSel);
                surfBox.appendChild(shapeWrap);
                //  where people come in, and the way they face (/start here)
                var startWrap = html('span', '', 'surface');
                var startHere = html('button', 'People arrive here');
                startHere.type = 'button';
                startHere.title = 'People who come into this place by no door or gate appear where you stand, facing the way you face';
                startHere.addEventListener('click', function () { edit({ op: 'start' }); });
                startWrap.appendChild(startHere);
                if (zone && zone.start) {
                    var startNone = html('button', 'near the middle');
                    startNone.type = 'button';
                    startNone.title = 'No arrival spot of its own: people appear near the middle';
                    startNone.addEventListener('click', function () { edit({ op: 'start', remove: true }); });
                    startWrap.appendChild(startNone);
                }
                surfBox.appendChild(startWrap);
                //  boards with no spot of their own stand here (/dynamic on|off)
                var dynWrap = html('label', '', 'surface');
                var dynBox = document.createElement('input');
                dynBox.type = 'checkbox';
                dynBox.checked = !!(zone && zone.dynamic);
                dynBox.title = 'Dynamic: boards with no spot of their own stand here, scattered, till an admin fixes each somewhere (admins only)';
                dynBox.addEventListener('change', function () { edit({ op: 'dynamic', on: dynBox.checked }); });
                dynWrap.appendChild(dynBox);
                dynWrap.appendChild(document.createTextNode(' New boards appear here'));
                surfBox.appendChild(dynWrap);
                var sclose = html('button', 'Close', 'small');
                sclose.type = 'button';
                sclose.addEventListener('click', function () { surfacesOpen = false; showBuild(); focusView(); });
                surfBox.appendChild(sclose);
            }
            showGatesBox(tools);
            //  the brush's colour (10d)
            if ('paint' === armed) {
                var pick = document.createElement('select');
                pick.title = 'The colour to paint with';
                Object.keys(Colours).forEach(function (n) {
                    var op = html('option', n);
                    op.value = n;
                    if (n === brush) { op.selected = true; }
                    pick.appendChild(op);
                });
                pick.addEventListener('change', function () { brush = pick.value; });
                tools.appendChild(pick);
            }
        }
        var box = byId('build-kinds'), gear = byId('build-gear');
        while (box.firstChild) { box.removeChild(box.firstChild); }
        while (gear.firstChild) { gear.removeChild(gear.firstChild); }
        byId('build-gear-group').hidden = true;
        if ('full' !== building.mode && building.mode) {
            //  the kinds, then the kits (5c), each named size its own
            var palette = [];
            kinds.forEach(function (k) {
                //  tools (10d): each its own button
                if ('tool' === k) {
                    [['paint', 'paint gun'], ['inflate', 'inflator'], ['grab', 'grabber']].forEach(function (x) {
                        palette.push(['tool:' + x[0], x[1], 'Place a ' + x[1] + ' (a tool anyone may pick up): then click where it goes', '']);
                    });
                    return;
                }
                palette.push([k, k, 'Place a ' + k + ': then click where it goes', '']);
            });
            (building.kits || []).forEach(function (k) {
                var tip = ' (a kit, a ' + k.kind + (k.draft ? ', in your draft' : '') + '): then click where it goes';
                palette.push(['kit:' + k.id, k.name, 'Place a ' + k.name + tip, 'kit']);
                (k.sizes || []).forEach(function (s) {
                    palette.push(['kit:' + k.id + ':' + s, k.name + ' (' + s + ')', 'Place a ' + s + ' ' + k.name + tip, 'kit']);
                });
            });
            palette.forEach(function (x) {
                var b = html('button', x[1].charAt(0).toUpperCase() + x[1].slice(1), x[3] || undefined);
                b.type = 'button';
                b.setAttribute('aria-pressed', armed === x[0] ? 'true' : 'false');
                b.title = x[2];
                b.addEventListener('click', function () {
                    armed = armed === x[0] ? null : x[0];
                    lastSaid = null;
                    showBuild();
                    if (armed) { setStatus('Click the floor where the ' + armedName() + ' goes.'); }
                    focusView();
                });
                //  tools anyone may pick up, apart from the things to add
                if (0 === x[0].indexOf('tool:')) { gear.appendChild(b); byId('build-gear-group').hidden = false; } else { box.appendChild(b); }
            });
        }
    }
    //  Gates (gates.ts): whether one may make and change them here (they
    //  join two places for everyone, so never in a draft alone)
    function mayGate() { return 'live' === building.mode || !!building.mayPublish; }
    //  the bar's Gates: those here, one to another place, and those waiting
    //  for a yes
    function showGatesBox(tools) {
        var zone = shownZone(), asks = building.asks || [], waiting = asks.filter(function (a) { return !a.mine; }).length;
        if (!gatesBox) {
            gatesBox = html('section', undefined, 'build-room');
            gatesBox.setAttribute('aria-label', 'Gates');
        }
        underView(gatesBox);
        while (gatesBox.firstChild) { gatesBox.removeChild(gatesBox.firstChild); }
        gatesBox.hidden = true;
        if (!zone || (!mayGate() && !asks.length)) { return; }
        var gb = html('button', 'Gates' + (waiting ? ' (' + waiting + ' waiting)' : ''));
        gb.type = 'button';
        gb.title = 'Openings to other places: make one, choose one to change, and say yes or no to those asked for';
        gb.setAttribute('aria-pressed', gatesOpen ? 'true' : 'false');
        gb.addEventListener('click', function () { gatesOpen = !gatesOpen; showBuild(); });
        tools.appendChild(gb);
        gatesBox.hidden = !gatesOpen;
        if (!gatesOpen) { return; }
        var press = function (words, title, fn, into) {
            var b = html('button', words, 'small');
            b.type = 'button';
            b.title = title;
            b.addEventListener('click', fn);
            into.appendChild(b);
        };
        gatesBox.appendChild(html('h3', 'Gates'));
        asks.forEach(function (a) {
            var line = html('p', (a.mine ? 'You asked for ' : a.who + ' asks for ') + a.title + ' from ' + a.from + ' to ' + a.to + (a.mine ? ': waiting for its owners. ' : '. '));
            if (a.mine) {
                press('Take it back', 'Stop asking for it', function () { edit({ op: 'gates', which: 'refuse', thing: a.id }); }, line);
            } else {
                press('Accept', 'Make it: its side in ' + a.to + ' is then yours to move and change', function () { edit({ op: 'gates', which: 'accept', thing: a.id }); }, line);
                line.appendChild(document.createTextNode(' '));
                press('Refuse', 'Say no: nothing is made', function () { edit({ op: 'gates', which: 'refuse', thing: a.id }); }, line);
            }
            gatesBox.appendChild(line);
        });
        if (mayGate()) {
            var here = html('p', (zone.gates || []).length ? 'Here: ' : 'None here yet.');
            (zone.gates || []).forEach(function (g) {
                var to = state.entities.get(g.to);
                press(g.title + ' to ' + (to ? nameOf(to) : g.name), 'Choose it, to move, size or change', function () { select('gate:' + g.name); }, here);
                here.appendChild(document.createTextNode(' '));
            });
            gatesBox.appendChild(here);
            var wrap = html('label', 'A new one to ', 'surface'), sel = document.createElement('select'), places = [];
            state.entities.forEach(function (e) { if ('zone' === e.type && !e.owner && e.id !== zone.id) { places.push(e); } });
            places.sort(function (a, b) { return nameOf(a).localeCompare(nameOf(b)); }).forEach(function (e) {
                var op = html('option', nameOf(e));
                op.value = e.id;
                if (e.id === gateTo) { op.selected = true; }
                sel.appendChild(op);
            });
            sel.addEventListener('change', function () { gateTo = sel.value; });
            wrap.appendChild(sel);
            press('Make', 'On the wall nearest you, with its other side there. Where you don’t build in that place, its owners are asked first', function () {
                if (!sel.value) { return; }
                gateTo = sel.value;
                var had = (zone.gates || []).map(function (g) { return g.name; });
                edit({ op: 'gate', to: sel.value.replace(/^zone:/, '') }, function (r) {
                    //  the one just made, chosen
                    if (!r.ok || 'build.gate.asked' === r.code) { return; }
                    setTimeout(function () {
                        var z = state && shownZone(), made = ((z && z.gates) || []).filter(function (g) { return had.indexOf(g.name) < 0; })[0];
                        if (made) { select('gate:' + made.name); }
                    }, 300);
                });
            }, wrap);
            if (places.length) { gatesBox.appendChild(wrap); }
        }
        press('Close', 'Close this', function () { gatesOpen = false; showBuild(); focusView(); }, gatesBox);
    }
    //  The panel of a gate chosen: this side of it, each change made at once
    function gatePanel(name) {
        var zone = state && shownZone(), g = ((zone && zone.gates) || []).filter(function (x) { return x.name === name; })[0];
        if (!g || !mayGate()) { buildPanel.hidden = true; return; }
        buildPanel.hidden = false;
        var to = state.entities.get(g.to), fill = g.fill || {}, there = to ? nameOf(to) : 'elsewhere';
        var change = function (fields) {
            var m = { op: 'gate', name: name };
            for (var k in fields) { m[k] = fields[k]; }
            edit(m);
        };
        var put = function (words, node, title) {
            var l = html('label', words + ' ', 'surface gate');
            node.title = title;
            l.appendChild(node);
            buildPanel.appendChild(l);
            return node;
        };
        var pick = function (options, now) {
            var s = document.createElement('select');
            options.forEach(function (o) {
                var op = html('option', o[1]);
                op.value = o[0];
                if (o[0] === now) { op.selected = true; }
                s.appendChild(op);
            });
            return s;
        };
        var number = function (value, step, min, max) {
            var i = document.createElement('input');
            i.type = 'number';
            i.step = String(step);
            i.min = String(min);
            i.max = String(max);
            i.value = String(value);
            return i;
        };
        //  a library name, then its variant
        var fromLibrary = function (words, first, kind, now, title, send) {
            var lib = (building.library || []).filter(function (l) { return kind === l.kind; });
            var names = pick(first.concat(lib.map(function (l) { return [l.name, l.name]; })), now ? now.name || now : first[0][0]);
            var ns = document.createElement('select');
            ns.title = 'Which one';
            var refill = function () {
                while (ns.firstChild) { ns.removeChild(ns.firstChild); }
                var l = lib.filter(function (e) { return e.name === names.value; })[0];
                ns.hidden = !l || l.variants.length < 2;
                (l ? l.variants : []).forEach(function (v) {
                    var op = html('option', v.n + ': ' + v.words);
                    op.value = String(v.n);
                    if (now && now.name === l.name ? now.n === v.n : l.default === v.n) { op.selected = true; }
                    ns.appendChild(op);
                });
            };
            refill();
            names.addEventListener('change', function () { refill(); send(names.value, ns.value); });
            ns.addEventListener('change', function () { send(names.value, ns.value); });
            put(words, names, title).parentNode.appendChild(ns);
        };
        buildPanel.appendChild(html('h3', g.title + ' to ' + there));
        buildPanel.appendChild(html('p', 'This side of it: its other side, in ' + there + ', has a look and a place of its own. Drag it along the walls to move it.'));
        var title = document.createElement('input');
        title.maxLength = 60;
        title.value = g.title;
        put('In words', title, 'What people read it is: a neon arch').addEventListener('change', function () { if (title.value.trim()) { change({ title: title.value.trim() }); } });
        var wide = put('Wide, in metres', number(g.width, 0.1, 0.5, 10), 'How wide its opening is');
        var high = put('High, in metres', number(g.height, 0.1, 1, 200), 'How high its opening is');
        [wide, high].forEach(function (i) { i.addEventListener('change', function () { if (Number(wide.value) > 0 && Number(high.value) > 0) { change({ width: Number(wide.value), height: Number(high.value) }); } }); });
        fromLibrary('Frame', [['none', 'none: a plain ring']], 'model', g.frame, 'A model round the opening: a door, an arch, a portal', function (n, v) {
            change('none' === n ? { look: 'none' } : { look: n, variant: Number(v) });
        });
        if (g.frame) {
            var inset = put('Set back into the wall, in metres', number(undefined === g.inset ? '' : g.inset, 0.1, 0, 20), 'How far the frame goes back into its wall: what is behind the wall is seen through the opening, as through a hole. Empty: as the frame was made');
            inset.placeholder = 'its own';
            inset.addEventListener('change', function () { if ('' !== inset.value) { change({ inset: Math.max(0, Number(inset.value) || 0) }); } });
        }
        var round = put('Shape', pick((undefined === g.round ? [['', g.frame ? 'as its frame is' : 'as usual']] : []).concat([['on', 'round'], ['off', 'square']]), undefined === g.round ? '' : g.round ? 'on' : 'off'), 'The opening’s shape');
        round.addEventListener('change', function () { if (round.value) { change({ round: 'on' === round.value }); } });
        var filled = fill.picture || fill.effect || (0 === fill.opacity && !fill.colour ? 'none' : Object.keys(fill).length ? 'plain' : 'usual');
        fromLibrary('In the opening', [['usual', 'as usual'], ['none', 'nothing'], ['plain', 'a plain colour'], ['swirl', 'a swirl'], ['ripple', 'ripples'], ['mist', 'mist'], ['stars', 'stars rushing by']], 'picture', filled, 'What fills the opening, over the wall or the place seen through it', function (n, v) {
            change(v ? { fill: n, variant: Number(v) } : { fill: n });
        });
        var colour = document.createElement('input');
        colour.type = 'color';
        colour.value = fill.colour || '#40c0ff';
        put('Its colour', colour, 'The colour of what fills it; a picture is tinted').addEventListener('change', function () { change({ colour: colour.value }); });
        var solid = document.createElement('input');
        solid.type = 'range';
        solid.min = '0';
        solid.max = '100';
        solid.step = '5';
        solid.value = String('number' === typeof fill.opacity ? Math.round(fill.opacity * 100) : fill.picture || fill.effect ? (g.see ? 50 : 90) : fill.colour ? (g.see ? 25 : 50) : g.see ? 0 : 20);
        put('Clear to solid', solid, 'How solid what fills it is').addEventListener('change', function () { change({ opacity: Number(solid.value) }); });
        if (fill.picture) {
            var moves = put('The picture', pick([['still', 'stays still'], ['drift', 'drifts by'], ['spin', 'turns round']], fill.moves || 'still'), 'How the picture moves');
            moves.addEventListener('change', function () { change({ moves: moves.value }); });
        }
        var seen = put('Beyond it', pick([['shut', 'not seen until one goes through'], ['see', 'seen through it'], ['window', 'seen, but not gone through (a window)']], false === g.pass ? 'window' : g.see ? 'see' : 'shut'), 'The same from both sides, so it’s for someone who builds in both places');
        seen.addEventListener('change', function () { change({ see: 'shut' !== seen.value, pass: 'window' !== seen.value }); });
        var row = html('div', undefined, 'row');
        [['Remove', 'Take away both sides of it (Undo brings them back)', function () { change({ remove: true }); select(null); }], ['Close', 'Close this panel', function () { select(null); }]].forEach(function (x) {
            var b = html('button', x[0]);
            b.type = 'button';
            b.title = x[1];
            b.addEventListener('click', x[2]);
            row.appendChild(b);
        });
        buildPanel.appendChild(row);
    }
    //  what's picked to place, as people say it: a kind, or a kit (at a size)
    function armedName() {
        if (armed && 0 === armed.indexOf('tool:')) { return { paint: 'paint gun', inflate: 'inflator', grab: 'grabber' }[armed.slice(5)] || 'tool'; }
        if (!armed || 0 !== armed.indexOf('kit:')) { return armed; }
        var p = armed.split(':'), k = (building.kits || []).filter(function (x) { return x.id === p[1]; })[0];
        return (p[2] ? p[2] + ' ' : '') + (k ? k.name : 'kit');
    }
    buildBtn.addEventListener('click', function () { edit({ op: 'mode', on: true }); });
    byId('build-done').addEventListener('click', function () { edit({ op: 'mode', on: false }); });
    byId('build-undo').addEventListener('click', function () { edit({ op: 'undo' }); });
    byId('build-publish').addEventListener('click', function () { edit({ op: 'publish' }); });
    //  A question in the bar: the names asked for, in fields a phone's
    //  keyboard doesn't correct (a pop-up's would), inside the map's frame
    //  so it shows in full screen too; |done| with what was given, unless
    //  cancelled
    var asking = null;
    function ask(label, fields, done) {
        var form = byId('build-ask'), box = byId('build-ask-fields');
        byId('build-ask-label').textContent = label;
        while (box.firstChild) { box.removeChild(box.firstChild); }
        var inputs = fields.map(function (f) {
            var i = document.createElement('input');
            i.type = 'text';
            i.value = f.value || '';
            i.placeholder = f.placeholder || '';
            i.maxLength = f.max || 60;
            i.setAttribute('aria-label', f.placeholder || label);
            i.setAttribute('autocomplete', 'off');
            i.setAttribute('autocorrect', 'off');
            i.setAttribute('autocapitalize', 'off');
            i.spellcheck = false;
            box.appendChild(i);
            return i;
        });
        asking = { done: done, inputs: inputs };
        buildBar.classList.add('asking');
        form.hidden = false;
        //  once the tap that asked is over (its own focus on the map lands
        //  after this), so what's typed goes into the field, not the keys
        inputs[0].focus();
        setTimeout(function () { if (asking && document.activeElement !== inputs[0] && inputs.indexOf(document.activeElement) < 0) { inputs[0].focus(); } }, 60);
    }
    function endAsk() {
        asking = null;
        buildBar.classList.remove('asking');
        byId('build-ask').hidden = true;
    }
    byId('build-ask').addEventListener('submit', function (e) {
        e.preventDefault();
        var a = asking;
        endAsk();
        focusView();
        if (a) { a.done(a.inputs.map(function (i) { return i.value.trim(); })); }
    });
    byId('build-ask-cancel').addEventListener('click', function () { endAsk(); focusView(); });
    byId('build-ask').addEventListener('keydown', function (e) { if ('Escape' === e.key) { e.preventDefault(); endAsk(); focusView(); } });
    //  keys and taps back to the view one is building in
    function focusView() { if (threeD && view3d && view3d.focus) { view3d.focus(); } else { svg.focus(); } }
    function setsFrom(text) {
        var words = text.split(/[\s,]+/).filter(Boolean);
        return 1 === words.length && 'none' === words[0].toLowerCase() ? [] : words;
    }
    byId('build-share').addEventListener('click', function () {
        ask('Share your draft with:', [{ value: (building.shared || []).join(' '), placeholder: '@handles or groups, or none', max: 500 }], function (v) {
            edit({ op: 'share', sets: setsFrom(v[0]) });
        });
    });
    byId('build-team').addEventListener('click', function () {
        ask('Build this draft with (a builder here can publish it):', [{ placeholder: '@handles or groups, or none', max: 500 }], function (v) {
            edit({ op: 'team', sets: setsFrom(v[0]) });
        });
    });
    byId('build-conflicts').addEventListener('click', showConflicts);
    //  The draft's clashes with changes made since it began, each with its
    //  ways to settle it, in the panel
    function showConflicts() {
        edit({ op: 'conflicts' }, function (r) {
            selected = null;
            while (buildPanel.firstChild) { buildPanel.removeChild(buildPanel.firstChild); }
            var list = r.clashes || [];
            if (!list.length) { buildPanel.hidden = true; return; }
            buildPanel.hidden = false;
            buildPanel.appendChild(html('p', 'Your draft and changes made since disagree on these. Settle each, then Publish:', 'dim'));
            list.forEach(function (c) {
                var item = html('div');
                item.appendChild(html('p', c.name));
                item.appendChild(html('p', 'Yours: ' + c.mine, 'dim'));
                item.appendChild(html('p', 'Now: ' + c.theirs, 'dim'));
                var row = html('div', undefined, 'row');
                var keep = function (which, label, tip) {
                    var b = html('button', label);
                    b.type = 'button';
                    b.title = tip;
                    b.addEventListener('click', function () { edit({ op: 'keep', which: which, name: c.name }, function () { showConflicts(); }); });
                    row.appendChild(b);
                };
                keep('mine', 'Keep mine', 'Yours goes in when published (the other is kept in the history)');
                keep('theirs', 'Keep theirs', 'Drop your change to it');
                if (c.thing) { keep('both', 'Keep both', 'Yours goes in as a copy beside theirs'); }
                item.appendChild(row);
                buildPanel.appendChild(item);
            });
        });
    }
    byId('build-discard').addEventListener('click', function () {
        if (window.confirm('Discard your draft of this place? What you changed in it goes.')) { edit({ op: 'discard' }); }
    });
    //  a point on the map, in metres from the place's middle; on the grid
    //  unless Alt is held
    function floorAt(e, zone, fine) {
        var m = svg.getScreenCTM();
        if (!m) { return null; }
        var q = svg.createSVGPoint();
        q.x = e.clientX;
        q.y = e.clientY;
        q = q.matrixTransform(m.inverse());
        var l = zone.layout, s = scaleOf(zone);
        var snap = function (v) { return fine ? Math.round(v * 100) / 100 : Math.round(v / Grid) * Grid; };
        return { x: snap((q.x - W / 2) / s), z: snap((q.y - H / 2) / s), sx: q.x, sy: q.y };
    }
    //  a click on the floor in build mode: the kind picked goes there
    function buildFloor(e, zone) {
        if (!armed) { select(null); return; }
        var at = floorAt(e, zone, e.altKey);
        if (at) { buildAt(at); }
    }
    //  ... at a point on the floor (metres from the middle), from the map
    //  or the 3D view
    function buildAt(at) {
        if (!armed || 'paint' === armed || 'resize' === armed) { select(null); return; }
        var kind = armed;
        armed = null;
        showBuild();
        if ('feature' === kind) {
            ask('Name this spot:', [{ placeholder: 'as people will say it: the fireplace' }], function (v) {
                if (v[0]) { edit({ op: 'feature', name: v[0], at: { x: at.x, z: at.z } }); }
            });
            return;
        }
        if ('dig' === kind) {
            ask('New exit:', [{ placeholder: 'the way out: east, upstairs', max: 24 }, { placeholder: 'the place beyond: The Reading Room' }], function (v) {
                if (v[0] && v[1]) { edit({ op: 'dig', exit: v[0], title: v[1], at: { x: at.x, z: at.z } }); }
            });
            return;
        }
        var made = function (r) {
            if (r.ok && r.ids && r.ids[0]) { select('built:' + r.ids[0]); }
        };
        if (0 === kind.indexOf('tool:')) {
            edit({ op: 'make', kind: 'tool', tool: kind.slice(5), at: { x: at.x, z: at.z }, facing: 0 }, made);
            return;
        }
        if (0 === kind.indexOf('kit:')) {
            var p = kind.split(':'), m = { op: 'make', kit: p[1], at: { x: at.x, z: at.z }, facing: 0 };
            if (p[2]) { m.sized = p[2]; }
            edit(m, made);
            return;
        }
        edit({ op: 'make', kind: kind, at: { x: at.x, z: at.z }, facing: 0 }, made);
    }
    //  a built thing in build mode: dragged to move it, clicked to select it
    function buildThing(node, t, zone) {
        node.addEventListener('pointerdown', function (e) {
            if (0 !== e.button) { return; }
            e.preventDefault();
            e.stopPropagation();
            dragging = { kind: 'thing', id: t.id, sel: '[data-built="' + t.id + '"]', zone: zone, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, moved: false, fine: e.altKey };
            svg.focus();
        });
        node.addEventListener('click', function (e) { e.stopPropagation(); });
        //  from the keyboard (H44 step 4): Enter or Space selects it, its
        //  panel then changing it as a click would
        node.setAttribute('tabindex', '0');
        node.setAttribute('role', 'button');
        node.setAttribute('aria-label', t.title + (selected === t.id ? ' (selected)' : ''));
        node.addEventListener('keydown', function (e) {
            if ('Enter' !== e.key && ' ' !== e.key) { return; }
            e.preventDefault();
            e.stopPropagation();
            select(t.id);
            //  then into its panel, which says what it is
            setTimeout(function () { if (!buildPanel.hidden) { buildPanel.setAttribute('tabindex', '-1'); buildPanel.focus({ preventScroll: false }); } }, 0);
        });
    }
    //  a door, a named spot or the room's corner, dragged in build mode
    function buildDrag(node, kind, name, zone) {
        node.setAttribute('data-' + kind, name);
        node.addEventListener('pointerdown', function (e) {
            if (0 !== e.button) { return; }
            e.preventDefault();
            e.stopPropagation();
            dragging = { kind: kind, name: name, sel: '[data-' + kind + '="' + name + '"]', zone: zone, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, moved: false, fine: e.altKey, t0: Date.now() };
            svg.focus();
        });
        node.addEventListener('click', function (e) { e.stopPropagation(); });
        //  a door held (or right-clicked) is gone through, as outside build mode
        if ('door' === kind || 'gate' === kind) {
            node.addEventListener('contextmenu', function (e) {
                e.preventDefault();
                e.stopPropagation();
                if (touchy(e)) { return; }
                dragging = null;
                send('go', { exit: name });
            });
        }
    }
    function dragTo(e) {
        if (turning) {
            var m0 = svg.getScreenCTM();
            if (!m0) { return; }
            var pt = svg.createSVGPoint();
            pt.x = e.clientX;
            pt.y = e.clientY;
            pt = pt.matrixTransform(m0.inverse());
            var deg = Math.atan2(pt.x - turning.cx, -(pt.y - turning.cy)) * 180 / Math.PI;
            deg = ((e.altKey ? Math.round(deg) : Math.round(deg / 15) * 15) % 360 + 360) % 360;
            if (deg !== turning.facing) { turning.facing = deg; draw(); }
            return;
        }
        if (!dragging) { return; }
        var m = svg.getScreenCTM();
        var k = m ? 1 / m.a : 1;
        dragging.dx = (e.clientX - dragging.x0) * k;
        dragging.dy = (e.clientY - dragging.y0) * k;
        dragging.fine = e.altKey;
        if (Math.abs(e.clientX - dragging.x0) + Math.abs(e.clientY - dragging.y0) > 4) { dragging.moved = true; }
        if ('size' === dragging.kind) {
            //  the room's new outline, about its middle
            var c = floorAt(e, dragging.zone, true), pv = svg.querySelector('.size-preview');
            if (c && pv) {
                var hw = Math.abs(c.sx - W / 2), hh = Math.abs(c.sy - H / 2);
                pv.setAttribute('x', W / 2 - hw); pv.setAttribute('y', H / 2 - hh);
                pv.setAttribute('width', 2 * hw); pv.setAttribute('height', 2 * hh);
            }
            return;
        }
        var g = svg.querySelector(dragging.sel);
        if (g && dragging.moved) { g.setAttribute('transform', 'translate(' + dragging.dx + ' ' + dragging.dy + ')'); }
    }
    function dragEnd(e) {
        if (turning) {
            var tn = turning;
            turning = null;
            if (tn.facing !== tn.from) { edit({ op: 'move', thing: tn.id.replace(/^built:/, ''), facing: tn.facing }); } else { draw(); }
            return;
        }
        if (!dragging) { return; }
        var d = dragging;
        dragging = null;
        var where = d.moved ? floorAt(e, d.zone, d.fine) : null;
        if ('door' === d.kind) {
            if (where) { edit({ op: 'door', name: d.name, at: { x: where.x, z: where.z } }); return; }
            //  held without moving: through it
            if (Date.now() - d.t0 >= HoldMs) { send('go', { exit: d.name }); return; }
            draw();
            return;
        }
        if ('gate' === d.kind) {
            if (where) { select('gate:' + d.name); edit({ op: 'gate', name: d.name, at: { x: where.x, z: where.z } }, function (r) { if (!r.ok) { draw(); } }); return; }
            if (Date.now() - d.t0 >= HoldMs) { send('go', { exit: d.name }); return; }
            select('gate:' + d.name);
            return;
        }
        if ('feature' === d.kind) {
            if (where) { edit({ op: 'feature', name: d.name, at: { x: where.x, z: where.z } }); } else { select('feature:' + d.name); }
            return;
        }
        if ('size' === d.kind) {
            //  to the half metre (Alt: the cm), about the middle
            var half = function (v) { return d.fine ? Math.round(v * 200) / 100 : Math.max(1, Math.round(v * 4) / 2); };
            if (where) { edit({ op: 'size', x: half(Math.abs(where.x)), z: half(Math.abs(where.z)) }); } else { draw(); }
            return;
        }
        if (!d.moved) { select(d.id); return; }
        var at = where;
        if (!at) { draw(); return; }
        select(d.id);
        //  the hub's answer moves it (or, refused, it's drawn back), at the
        //  height it was
        var was = state && state.entities.get(d.id), y = was && was.at && was.at.y;
        edit({ op: 'move', thing: d.id.replace(/^built:/, ''), at: y ? { x: at.x, y: y, z: at.z } : { x: at.x, z: at.z } });
    }
    //  A tap on the floor in build mode, taken on the map itself (which a
    //  redraw never replaces, as it does the floor between a finger going
    //  down and coming up): a tap builds, a hold (or right-click) walks there
    var floorDown = null;
    //  the floor, or the map around the room (a tap by a wall from outside
    //  it: the hub keeps what's placed inside the walls)
    function onFloor(t) { return t === svg || !!(t && t.classList && t.classList.contains('floor')); }
    svg.addEventListener('pointerdown', function (e) {
        floorDown = building.on && onFloor(e.target) && 0 === e.button ? { x: e.clientX, y: e.clientY, t: Date.now() } : null;
    });
    //  a piece let go of anywhere but on its board
    document.addEventListener('pointerup', function () { if (shown) { shown.from = null; } });
    svg.addEventListener('pointerup', function (e) {
        var d = floorDown;
        floorDown = null;
        var zone = state && shownZone();
        if (!d || !building.on || !zone || !zone.layout || Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 12) { return; }
        if (!touchy(e)) { svg.focus(); }
        if (Date.now() - d.t >= HoldMs) { walkHere(e, zone); } else { buildFloor(e, zone); }
    });
    svg.addEventListener('contextmenu', function (e) {
        var zone = state && shownZone();
        if (!building.on || !zone || !zone.layout || !onFloor(e.target)) { return; }
        //  (a finger held long on Android: walked here, and not a tap too)
        floorDown = null;
        walkHere(e, zone);
    });
    function walkHere(e, zone) {
        var at = floorAt(e, zone, true);
        if (at) { send('walk', { x: Math.round(at.x * 10) / 10, z: Math.round(at.z * 10) / 10 }); }
    }
    window.addEventListener('pointermove', dragTo);
    window.addEventListener('pointerup', dragEnd);
    window.addEventListener('pointercancel', function () { if (dragging || turning) { dragging = null; turning = null; draw(); } });
    //  The thing selected: marked on the map, and its panel
    //  the bar's paint brush and resizer (10d): a thing clicked is painted or
    //  resized, its own colour and size, not chosen
    var brush = 'red', shiftHeld = false;
    window.addEventListener('keydown', function (e) { shiftHeld = e.shiftKey; });
    window.addEventListener('keyup', function (e) { shiftHeld = e.shiftKey; });
    window.addEventListener('pointerdown', function (e) { shiftHeld = e.shiftKey; }, true);
    function select(id) {
        if (id && 0 === id.indexOf('built:') && ('paint' === armed || 'resize' === armed) && building.on) {
            var thing = state && state.entities.get(id), tid = id.replace(/^built:/, '');
            if ('paint' === armed) {
                edit({ op: 'facts', thing: tid, colour: brush });
            } else if (thing) {
                var b0 = thing.size || KindSizes[thing.kind] || KindSizes.decoration, k = shiftHeld ? 0.8 : 1.25;
                var r2 = function (v) { return Math.round(v * k * 100) / 100; };
                edit({ op: 'facts', thing: tid, size: { x: r2(b0.x), y: r2(b0.y), z: r2(b0.z) } });
            }
            return;
        }
        var was = selected;
        selected = id;
        fillPanel();
        if (state) { draw(); }
        //  a thing newly picked: its panel brought into sight where it opened
        //  below the screen's edge (under the 2D map), only as far as needed
        if (id && id !== was) {
            requestAnimationFrame(function () {
                if (buildPanel.hidden) { return; }
                var r = buildPanel.getBoundingClientRect(), vh = window.innerHeight;
                if (r.top > vh - 80 || r.bottom > vh + 40) {
                    buildPanel.scrollIntoView({ block: r.height > vh * 0.8 ? 'start' : 'nearest', behavior: 'smooth' });
                }
            });
        }
    }
    function fillPanel() {
        var t = selected && state && state.entities.get(selected);
        while (buildPanel.firstChild) { buildPanel.removeChild(buildPanel.firstChild); }
        if (selected && 0 === selected.indexOf('feature:') && building.on) {
            var fname = selected.slice(8);
            buildPanel.hidden = false;
            buildPanel.appendChild(html('p', 'The spot "' + fname + '": things and people can be by it. Drag it to move it.'));
            var frow = html('div', undefined, 'row');
            var rn = html('button', 'Rename');
            rn.type = 'button';
            rn.addEventListener('click', function () {
                var z = state && shownZone(), was = z && z.features && z.features[fname];
                ask('Rename the spot "' + fname + '" to:', [{ value: fname }], function (v) {
                    if (!v[0] || v[0] === fname || !was) { return; }
                    //  the new name where the old one was, then the old one gone
                    edit({ op: 'feature', name: v[0], at: { x: was.x, z: was.z } }, function (r) {
                        if (r.ok) {
                            edit({ op: 'feature', name: fname, remove: true });
                            select(null);
                        }
                    });
                });
            });
            frow.appendChild(rn);
            var rm = html('button', 'Remove');
            rm.type = 'button';
            rm.addEventListener('click', function () { edit({ op: 'feature', name: fname, remove: true }); select(null); });
            var cl = html('button', 'Close');
            cl.type = 'button';
            cl.addEventListener('click', function () { select(null); });
            frow.appendChild(rm);
            frow.appendChild(cl);
            buildPanel.appendChild(frow);
            return;
        }
        if (selected && 0 === selected.indexOf('gate:') && building.on) { gatePanel(selected.slice(5)); return; }
        if (!t || !building.on) { buildPanel.hidden = true; return; }
        buildPanel.hidden = false;
        var id = t.id.replace(/^built:/, '');
        var field = function (label, value, max, long) {
            var l = html('label', label + ' ');
            var f = document.createElement(long ? 'textarea' : 'input');
            f.value = value || '';
            f.maxLength = max;
            if (long) { f.rows = 2; }
            l.appendChild(f);
            buildPanel.appendChild(l);
            return f;
        };
        buildPanel.appendChild(html('h3', t.title || t.kind));
        buildPanel.appendChild(html('p', t.kind + (t.kit ? ', from the kit "' + t.kit + '"' + (t.sized ? ' (' + t.sized + ')' : '') : '') + (t.rough ? ' (placed roughly: drag it to place it exactly)' : '') + (t.draft ? ' in the draft' : ''), 'dim'));
        var title = field('Name', t.title, 60, false);
        var about = field('Description', t.description, 1000, true);
        var text = 'sign' === t.kind ? field('What it reads', t.text, 280, true) : null;
        //  its height above the floor (4b), set here or in 3D
        var hl = html('label', 'Height above the floor, in metres ');
        var height = document.createElement('input');
        height.type = 'number';
        height.min = '0';
        height.step = '0.25';
        height.value = String((t.at && t.at.y) || 0);
        hl.appendChild(height);
        buildPanel.appendChild(hl);
        //  its facts and lean (5b): set here, by the handles in 3D, or typed
        var numbers = function (title, fields) {
            var line = html('div', undefined, 'trio'), named = title.replace(/[:,]?\s*$/, '');
            line.setAttribute('role', 'group');
            line.setAttribute('aria-label', named);
            line.appendChild(html('span', title));
            var out = fields.map(function (f) {
                var l = html('label', f[0]);
                var i = document.createElement('input');
                //  a field with no words of its own is named by its line
                if (!f[0]) { i.setAttribute('aria-label', named); }
                i.type = 'number';
                i.step = String(f[2]);
                i.value = String(f[1]);
                l.appendChild(i);
                line.appendChild(l);
                return i;
            });
            buildPanel.appendChild(line);
            return out;
        };
        var box0 = t.size || KindSizes[t.kind] || KindSizes.decoration;
        var sizes = numbers('Size, metres:', [['wide', box0.x, 0.05], ['high', box0.y, 0.05], ['deep', box0.z, 0.05]]);
        var tilt0 = t.tilt || { forward: 0, side: 0 };
        var leans = numbers('Leans, degrees:', [['forward', tilt0.forward, 15], ['to its right', tilt0.side, 15]]);
        var fronts = numbers('Its look’s front, degrees round:', [['', t.front || 0, 15]]);
        //  its own physics (10b): blank, the place's
        var phys0 = [t.weight, t.bounce, t.drag];
        var phys = numbers('Physics:', [['weight, kg', undefined === t.weight ? '' : t.weight, 0.1], ['bounce (0–0.9)', undefined === t.bounce ? '' : t.bounce, 0.1], ['drag', undefined === t.drag ? '' : t.drag, 0.1]]);
        //  how it flies (10e): a paper plane lifts and drifts
        var fly = numbers('Flight:', [['lift (0–0.95)', t.lift || 0, 0.05], ['drift (0–3)', t.drift || 0, 0.1]]);
        //  how far one sitting on its seats may turn (all its seats; 45 each
        //  way when none is set; 180 both ways is all the way round)
        var turning0 = ((t.seats || [])[0] || {}).turning || [-45, 45];
        var seatTurns = (t.seats || []).length ? numbers('Sitters may turn, degrees:', [['to the left (0–180)', -turning0[0], 15], ['to the right (0–180)', turning0[1], 15]]) : null;
        //  its reactions (10e): when this, that
        var reacts = (t.reacts || []).slice();
        var rbox = html('div', undefined, 'reacts');
        rbox.appendChild(html('span', 'Reactions:'));
        var WhenSaid = { thrown: 'thrown', landed: 'landed', taken: 'picked up', dropped: 'put down', used: 'used', painted: 'painted' };
        var DoSaid = { colour: 'turns', glow: 'light', grow: 'grows', shrink: 'shrinks', say: 'says' };
        reacts.forEach(function (x, n) {
            var line = html('div', 'when ' + WhenSaid[x.on] + ', ' + DoSaid[x.do] + (x.value ? ' ' + x.value : ''));
            var rm = html('button', '×');
            rm.type = 'button';
            rm.title = 'Take this reaction away';
            rm.setAttribute('aria-label', 'Take away: when ' + WhenSaid[x.on] + ', ' + DoSaid[x.do] + (x.value ? ' ' + x.value : ''));
            //  (focus let go, so the panel shows the change when it comes)
            rm.addEventListener('click', function () { rm.blur(); edit({ op: 'facts', thing: id, reacts: reacts.filter(function (_, k) { return k !== n; }) }); });
            line.appendChild(rm);
            rbox.appendChild(line);
        });
        if (reacts.length < 8) {
            var add = html('div');
            var sel = function (pairs, named) {
                var s = document.createElement('select');
                s.setAttribute('aria-label', named);
                pairs.forEach(function (p) { var op = html('option', p[1]); op.value = p[0]; s.appendChild(op); });
                add.appendChild(s);
                return s;
            };
            add.appendChild(html('span', 'when '));
            var onSel = sel(Object.keys(WhenSaid).map(function (k) { return [k, WhenSaid[k]]; }), 'A new reaction: when');
            var doSel = sel([['colour', 'turn a colour'], ['glow', 'light'], ['grow', 'grow'], ['shrink', 'shrink'], ['say', 'say']], 'it does');
            var val = document.createElement('input');
            val.setAttribute('aria-label', 'with (a colour, on or off, or a line to say)');
            val.placeholder = 'red, random, next · on, off, toggle · a line';
            val.maxLength = 140;
            add.appendChild(val);
            var ab = html('button', 'Add');
            ab.type = 'button';
            ab.setAttribute('aria-label', 'Add this reaction');
            ab.addEventListener('click', function () {
                var v = val.value.trim() || ('glow' === doSel.value ? 'toggle' : 'colour' === doSel.value ? 'next' : '');
                var one = { on: onSel.value, do: doSel.value };
                if (v && 'grow' !== doSel.value && 'shrink' !== doSel.value) { one.value = v; }
                ab.blur();
                edit({ op: 'facts', thing: id, reacts: reacts.concat([one]) });
            });
            add.appendChild(ab);
            rbox.appendChild(add);
        }
        buildPanel.appendChild(rbox);
        //  who may pick it up and where it may be taken (10a)
        var choice = function (label, now, options) {
            var l = html('label', label + ' ');
            var s = document.createElement('select');
            options.forEach(function (o) {
                var op = html('option', o[1]);
                op.value = o[0];
                if (o[0] === now) { op.selected = true; }
                s.appendChild(op);
            });
            l.appendChild(s);
            buildPanel.appendChild(l);
            return s;
        };
        //  its look from the library, or a built-in shape (looks step c)
        var lib = (building.library || []).filter(function (l) { return 'picture' !== l.kind && ((l.suits || []).indexOf(t.kind) >= 0 || 'decoration' === t.kind); });
        var look0 = t.look ? t.look.name : '';
        var lookSel = choice('Look', look0, [['', 'its kind’s']].concat(lib.map(function (l) { return [l.name, l.name]; })).concat(look0 && !lib.some(function (l) { return l.name === look0; }) ? [[look0, look0]] : []));
        var variantSel = document.createElement('select');
        variantSel.title = 'Which of its kind';
        variantSel.setAttribute('aria-label', 'Which of its kind');
        var fillVariants = function () {
            while (variantSel.firstChild) { variantSel.removeChild(variantSel.firstChild); }
            var l = lib.filter(function (x) { return x.name === lookSel.value; })[0];
            variantSel.hidden = !l;
            (l ? l.variants : []).forEach(function (v) {
                var op = html('option', v.n + ': ' + v.words + (v.mine ? ' (yours, waiting for review)' : ''));
                op.value = String(v.n);
                if (t.look && t.look.name === l.name ? t.look.n === v.n : l.default === v.n) { op.selected = true; }
                variantSel.appendChild(op);
            });
        };
        lookSel.parentNode.appendChild(variantSel);
        lookSel.addEventListener('change', fillVariants);
        fillVariants();
        //  when it wakes, where its model does (wake, awake and sleep clips)
        var wakesSel = choice('Wakes, if its model does', t.wakes || 'near', [['near', 'as someone comes near'], ['room', 'while anyone is in the room']]);
        //  a game on its top (H49): a board's chessboard, drawn at the
        //  thing's size (on a table, real; on a floor pad, giant) and played
        //  by those standing by it
        var games = objectsOf(null).filter(isGrid).map(function (o) {
            var board = state.entities.get(o.owner);
            return [o.id, o.title + (board ? ' (' + nameOf(board) + ')' : '')];
        });
        if (t.game && !games.some(function (g) { return g[0] === t.game; })) { games.push([t.game, 'a game not shown here now']); }
        var gameSel = games.length || t.game ? choice('Holds a game', t.game || '', [['', 'none']].concat(games)) : null;
        //  a globe (H50): drawn as the Earth, turning with the real time
        //  and lit by the real sun, in the thing's size
        var globeSel = choice('A globe', t.globe || '', [['', 'none'], ['earth', 'the Earth, as it is now']]);
        //  how its satellites' heights are drawn when nobody has switched
        //  them (anyone may, by using it, for everyone there)
        var heightsSel = choice('Satellite heights', t.heights || 'true', [['true', 'true to scale'], ['raised', 'raised, so low orbits show']]);
        //  which of the hub's satellite groups it shows (H50 step 3): all
        //  when none are ticked off
        var satGroups = [['stations', 'stations'], ['gps-ops', 'GPS'], ['weather', 'weather'], ['geo', 'geostationary'], ['starlink', 'Starlink']];
        var satShown = Array.isArray(t.satellites) ? t.satellites : null;
        var satBox = html('div', undefined, 'row');
        satBox.appendChild(document.createTextNode('Satellites '));
        var satTicks = satGroups.map(function (g) {
            var l = html('label', '');
            var box = document.createElement('input');
            box.type = 'checkbox';
            box.value = g[0];
            box.checked = !satShown || satShown.indexOf(g[0]) >= 0;
            l.appendChild(box);
            l.appendChild(document.createTextNode(' ' + g[1] + ' '));
            satBox.appendChild(l);
            return box;
        });
        satBox.title = 'Which satellites this globe shows, of those the hub follows';
        var inputSel = choice('Data input', t.node || '', [['', 'not connected'], ['hub', 'the hub (its orbit feed)']]);
        inputSel.title = 'Where its satellites come from: connect it to a source that offers them (for now the hub)';
        //  a seat as a player's place at a game, and its side (2026-12-21):
        //  sitting in it before the game starts takes that side's seat
        var plays0 = t.plays || null;
        var playsGames = games.slice();
        if (plays0 && !playsGames.some(function (g) { return g[0] === plays0.game; })) { playsGames.push([plays0.game, 'a game not shown here now']); }
        var playsSel = (t.seats || []).length && (playsGames.length || plays0) ? choice('A player\u2019s seat at', plays0 ? plays0.game : '', [['', 'no game']].concat(playsGames)) : null;
        var playsSide = playsSel ? choice('As', plays0 ? plays0.side : 'white', [['white', 'white'], ['black', 'black']]) : null;
        var shapeSel = choice('Shape', t.shape || '', [['', 'its kind’s'], ['ball', 'ball'], ['box', 'box'], ['cylinder', 'cylinder'], ['rod', 'rod (lying)'], ['cone', 'cone'], ['dart', 'dart']]);
        //  its own colour, and what play may change of it (10d)
        var colour0 = '';
        Object.keys(Colours).forEach(function (n) { if (Colours[n] === t.colour) { colour0 = n; } });
        var ownColour = choice('Colour', colour0 || (t.colour ? 'custom' : ''), [['', 'its own (none set)']].concat(Object.keys(Colours).map(function (n) { return [n, n]; })).concat(t.colour && !colour0 ? [['custom', t.colour]] : []));
        var ch0 = t.changes || {};
        var paintBy = choice('Painted in play by', ch0.colour || 'none', [['none', 'no one'], ['own', 'this place’s builders'], ['any', 'anyone']]);
        var sizeBy = choice('Resized in play by', ch0.size || 'none', [['none', 'no one'], ['own', 'this place’s builders'], ['any', 'anyone']]);
        var carry0 = t.carry || { by: 'none', leaves: 'home' };
        var leaves0 = Array.isArray(carry0.leaves) ? 'list' : carry0.leaves;
        var carryBy = choice('Picked up by', carry0.by, [['none', 'no one'], ['own', 'this place’s builders'], ['any', 'anyone']]);
        var carryTo = choice('Taken', leaves0, [['home', 'only about its own place'], ['hub', 'anywhere in the hub’s places'], ['any', 'anywhere that takes it']].concat('list' === leaves0 ? [['list', 'to the places typed (/carry)']] : []));
        var seats = t.seats || [], holds = t.holds || [];
        var counts = html('p', (seats.length ? seats.length + (1 === seats.length ? ' seat' : ' seats') : 'No seats') + ', ' + (holds.length ? holds.length + (1 === holds.length ? ' hand hold' : ' hand holds') : 'no hand holds') + (seats.length + holds.length ? ' (drag them in 3D)' : '') + '.', 'dim');
        //  In sections, each opening and closing (as left, while it's
        //  redrawn), and a footer kept in sight: Save, Close, and Remove
        //  apart from them
        var section = function (name, parts) {
            var d = html('details', undefined, 'bsec');
            d.appendChild(html('summary', name));
            d.open = !!buildOpen[name];
            d.addEventListener('toggle', function () { buildOpen[name] = d.open; });
            parts.forEach(function (x) { if (x) { d.appendChild(x); } });
            buildPanel.appendChild(d);
            return d;
        };
        var labelOf = function (f) { return f && f.parentNode; };
        var lineOf = function (fs) { return fs && fs[0] && fs[0].parentNode.parentNode; };
        var row = html('div', undefined, 'foot');
        var button = function (label, tip, fn, into, kind) {
            var b = html('button', label, kind || 'small');
            b.type = 'button';
            b.title = tip;
            b.addEventListener('click', fn);
            (into || row).appendChild(b);
            return b;
        };
        var placeRow = html('div', undefined, 'row'), seatRow = html('div', undefined, 'row'), kitRow = html('div', undefined, 'row');
        section('Name and words', [labelOf(title), labelOf(about), labelOf(text)]);
        section('Look', [labelOf(lookSel), labelOf(shapeSel), labelOf(ownColour), labelOf(wakesSel), labelOf(gameSel), labelOf(globeSel), labelOf(heightsSel), satBox]);
        //  a globe's data input (H50): where its satellites come from, not
        //  connected till someone connects it (the hub alone offers them
        //  for now)
        if (t.globe) { section('Wiring', [labelOf(inputSel)]); }
        section('Size and place', [hl, lineOf(sizes), lineOf(leans), lineOf(fronts), placeRow]);
        //  a partition's doorways and windows (web/partition.js): each its
        //  place along it (metres from its middle, + to its right), width,
        //  height and sill; added and taken away at once, changed on Save
        var openRows = [];
        if ('partition' === t.kind) {
            var opens0 = t.openings || [], obox = html('div', undefined, 'reacts'), oadd = html('div', undefined, 'row');
            obox.appendChild(html('p', opens0.length ? 'Along it from its middle, + towards its right (east when it faces north). A doorway is on the floor and 1.8 m tall or more; anything else is a window.' : 'No doorways or windows yet.', 'dim'));
            var opensWith = function (list) { edit({ op: 'facts', thing: id, openings: list }); };
            opens0.forEach(function (o, n) {
                var door = (o.sill || 0) <= 0.3 && (o.sill || 0) + o.height >= 1.8;
                var fs = numbers((door ? 'Doorway ' : 'Window ') + (n + 1) + ':', [['at', o.at, 0.1], ['wide', o.width, 0.1], ['high', o.height, 0.1], ['sill', o.sill || 0, 0.1]]);
                openRows.push(fs);
                var line = lineOf(fs);
                button('Take away', 'Take this one away', function () { opensWith(opens0.filter(function (_, k) { return k !== n; })); }, line);
                obox.appendChild(line);
            });
            button('Add a doorway', 'A doorway in its middle, 1 m wide and 2.1 m high: then set where and how big', function () { opensWith(opens0.concat([{ at: 0, width: 1, height: 2.1, sill: 0 }])); }, oadd);
            button('Add a window', 'A window in its middle, 1.2 m square, its sill 0.9 m up', function () { opensWith(opens0.concat([{ at: 0, width: 1.2, height: 1.2, sill: 0.9 }])); }, oadd);
            section('Openings', [obox, oadd]);
        }
        section('Physics and flight', [lineOf(phys), lineOf(fly)]);
        section('Seats and hand holds', [lineOf(seatTurns), counts, seatRow, labelOf(playsSel), labelOf(playsSide)]);
        section('Reactions', [rbox]);
        section('Who may change it', [labelOf(paintBy), labelOf(sizeBy), labelOf(carryBy), labelOf(carryTo)]);
        section('Kit', [kitRow]);
        button('Save', 'Save what you changed in every section', function () {
            var f = { op: 'set', thing: id };
            if (title.value.trim() && title.value !== t.title) { f.title = title.value.trim(); }
            if (about.value !== (t.description || '')) { f.description = about.value; }
            if (text && text.value !== (t.text || '')) { f.text = text.value; }
            if (f.title || undefined !== f.description || undefined !== f.text) { edit(f); }
            var y = parseFloat(height.value);
            if (isFinite(y) && Math.abs(y - ((t.at && t.at.y) || 0)) > 0.001) {
                edit({ op: 'move', thing: id, at: { x: t.at.x, y: Math.max(0, y), z: t.at.z } });
            }
            var sz = sizes.map(function (i) { return parseFloat(i.value); });
            if (sz.every(function (v) { return isFinite(v) && v > 0; }) && (sz[0] !== box0.x || sz[1] !== box0.y || sz[2] !== box0.z)) {
                edit({ op: 'facts', thing: id, size: { x: sz[0], y: sz[1], z: sz[2] } });
            }
            var fr = parseFloat(fronts[0].value);
            if (isFinite(fr) && fr !== (t.front || 0)) { edit({ op: 'facts', thing: id, front: fr }); }
            var tl = leans.map(function (i) { return parseFloat(i.value) || 0; });
            if (tl[0] !== tilt0.forward || tl[1] !== tilt0.side) { edit({ op: 'move', thing: id, tilt: { forward: tl[0], side: tl[1] } }); }
            var pf = { op: 'facts', thing: id }, pk = ['weight', 'bounce', 'drag'], pchanged = false;
            phys.forEach(function (input, i) {
                var v = parseFloat(input.value);
                if (isFinite(v) && v !== phys0[i]) { pf[pk[i]] = v; pchanged = true; }
            });
            if (pchanged) { edit(pf); }
            var fl = fly.map(function (i) { return parseFloat(i.value) || 0; });
            if (fl[0] !== (t.lift || 0) || fl[1] !== (t.drift || 0)) { edit({ op: 'facts', thing: id, lift: fl[0], drift: fl[1] }); }
            if (seatTurns) {
                var tn = seatTurns.map(function (i) { return Math.max(0, Math.min(180, Math.round(parseFloat(i.value) || 0))); });
                var allSame = (t.seats || []).every(function (a) { var w = a.turning || [-45, 45]; return w[0] === -tn[0] && w[1] === tn[1]; });
                if (!allSame) { edit({ op: 'facts', thing: id, seats: (t.seats || []).map(function (a) { var b = {}; Object.keys(a).forEach(function (k) { b[k] = a[k]; }); b.turning = [tn[0] ? -tn[0] : 0, tn[1]]; return b; }) }); }
            }
            if (wakesSel.value !== (t.wakes || 'near')) { edit({ op: 'facts', thing: id, wakes: wakesSel.value }); }
            //  a partition's openings as their rows now say
            if (openRows.length) {
                var opensNow = openRows.map(function (fs) { return { at: +fs[0].value || 0, width: +fs[1].value || 1, height: +fs[2].value || 2.1, sill: +fs[3].value || 0 }; });
                if (JSON.stringify(opensNow) !== JSON.stringify((t.openings || []).map(function (o) { return { at: o.at, width: o.width, height: o.height, sill: o.sill || 0 }; }))) { edit({ op: 'facts', thing: id, openings: opensNow }); }
            }
            if (gameSel && gameSel.value !== (t.game || '')) { edit({ op: 'facts', thing: id, game: gameSel.value || 'none' }); }
            if (globeSel.value !== (t.globe || '')) { edit({ op: 'facts', thing: id, globe: globeSel.value || 'none' }); }
            if (heightsSel.value !== (t.heights || 'true')) { edit({ op: 'facts', thing: id, heights: heightsSel.value }); }
            if (t.globe && inputSel.value !== (t.node || '')) { edit({ op: 'facts', thing: id, node: inputSel.value || 'none' }); }
            var satNow = satTicks.filter(function (b) { return b.checked; }).map(function (b) { return b.value; });
            var satWas = satGroups.map(function (g) { return g[0]; }).filter(function (g) { return !satShown || satShown.indexOf(g) >= 0; });
            if (satNow.join(' ') !== satWas.join(' ')) {
                var satWords = { 'gps-ops': 'gps' };
                edit({ op: 'facts', thing: id, satellites: satNow.length === satGroups.length ? 'all' : satNow.length ? satNow.map(function (g) { return satWords[g] || g; }).join(' ') : 'none' });
            }
            if (playsSel && (playsSel.value !== (plays0 ? plays0.game : '') || (playsSel.value && playsSide.value !== (plays0 ? plays0.side : '')))) {
                edit(playsSel.value ? { op: 'facts', thing: id, plays: playsSel.value, playsAs: playsSide.value } : { op: 'facts', thing: id, plays: 'none' });
            }
            if ('custom' !== ownColour.value && ownColour.value !== colour0) { edit({ op: 'facts', thing: id, colour: ownColour.value }); }
            //  its look or shape (looks step c)
            var vn = parseInt(variantSel.value, 10);
            if (lookSel.value !== look0 || (lookSel.value && t.look && vn !== t.look.n)) {
                edit(lookSel.value ? { op: 'facts', thing: id, look: lookSel.value, variant: vn } : { op: 'facts', thing: id, look: 'none' });
            } else if (shapeSel.value !== (t.shape || '')) {
                edit({ op: 'facts', thing: id, shape: shapeSel.value || 'none' });
            }
            if (paintBy.value !== (ch0.colour || 'none') || sizeBy.value !== (ch0.size || 'none')) {
                edit({ op: 'facts', thing: id, changes: { colour: paintBy.value, size: sizeBy.value } });
            }
            if (carryBy.value !== carry0.by || carryTo.value !== leaves0) {
                edit({ op: 'facts', thing: id, carry: { by: carryBy.value, leaves: 'list' === carryTo.value ? carry0.leaves : carryTo.value } });
            }
        }, row, 'primary small');
        //  seats and hand holds (5b): added in the middle of its box, then
        //  dragged into place in 3D
        if ('seat' === t.kind && seats.length < MaxAnchors) {
            button('Add a seat', 'A place to sit on it, then drag it in 3D', function () {
                edit({ op: 'facts', thing: id, seats: seats.concat([{ at: { x: 0, y: Math.min(0.45, box0.y), z: 0 }, facing: 0 }]) });
            }, seatRow);
        }
        if (holds.length < MaxAnchors) {
            button('Add a hand hold', 'Where a hand holds it, then drag it in 3D', function () {
                edit({ op: 'facts', thing: id, holds: holds.concat([{ at: { x: 0, y: Math.round(box0.y * 60) / 100, z: Math.round(box0.z * 50) / 100 } }]) });
            }, seatRow);
        }
        if (seats.length) { button('No seats', 'Take its seats away', function () { edit({ op: 'facts', thing: id, seats: [] }); }, seatRow); }
        if (holds.length) { button('No hand holds', 'Take its hand holds away', function () { edit({ op: 'facts', thing: id, holds: [] }); }, seatRow); }
        if ('light' !== t.kind) {
            button('⟲ Turn', 'Turn it 15° to the left', function () { edit({ op: 'move', thing: id, facing: ((t.facing || 0) + 345) % 360 }); }, placeRow);
            button('Turn ⟳', 'Turn it 15° to the right', function () { edit({ op: 'move', thing: id, facing: ((t.facing || 0) + 15) % 360 }); }, placeRow);
        }
        //  kits (5c): this one saved to make more like it, or its kit made
        //  like it
        if (t.kit) {
            button('Update the kit', 'Make the kit "' + t.kit + '" like this one: everything made from it follows, but for what each changed itself', function () {
                edit({ op: 'kit', name: t.kit, thing: id });
            }, kitRow);
        } else {
            button('Make a kit of this', 'Save it as a kit, to make more like it (from the bar, or /make NAME)', function () {
                ask('Name the kit:', [{ value: String(t.title || '').toLowerCase(), placeholder: 'as people will make it: armchair', max: 40 }], function (v) {
                    if (v[0]) { edit({ op: 'kit', name: v[0], thing: id }); }
                });
            }, kitRow);
        }
        button('Close', 'Deselect it', function () { select(null); });
        button('Remove', 'Take it away (Undo brings it back)', function () { edit({ op: 'remove', thing: id }); select(null); }, row, 'danger small');
        buildPanel.appendChild(row);
    }
    function heard(message) {
        if (/\.edited$/.test(message.$type)) {
            var then = editRefs[message.ref];
            delete editRefs[message.ref];
            //  status is asked quietly; every other answer is said
            if ('build.status.owner' !== message.code && 'build.status.builder' !== message.code && 'build.status.not' !== message.code) {
                //  (while building, the bar says it: once)
                if (!building.on) { setStatus(clip(String(message.said || ''), 200)); }
                //  and in the bar, where a builder is looking (on a phone the
                //  status line is off the screen): a refusal never silent
                if (building.on) { lastSaid = { text: clip(String(message.said || ''), 300), ok: !!message.ok, at: Date.now() }; showBuild(); }
            }
            if (then) { then(message); }
            if (!message.ok && state) { draw(); }
            return true;
        }
        if (/\.building$/.test(message.$type)) {
            var was = !!building.on;
            building = message;
            if (building.on) { buildAvail = building.mode ? { mode: building.mode, why: building.why } : null; }
            //  the status line short while the bar says the rest
            if (was !== !!building.on) { setStatus(building.on ? 'Building' : 'Live'); }
            if (!building.on) { statusZone = null; }
            showBuild();
            if (selected || !building.on) { fillPanel(); }
            if (state) { draw(); }
            return true;
        }
        if (/\.editing$/.test(message.$type)) {
            kinds = (message.kinds || []).filter(function (k) { return 'string' === typeof k; });
            return true;
        }
        return false;
    }
    //  Controllers: looked at each frame while one is connected
    var padLoop = 0;
    function padFrame() {
        padLoop = 0;
        var list = pads();
        //  none, or the window lost focus: a stop, if the stick was moving
        //  one, and the loop waits for focus or a controller again
        if (!list.length) { padWas = {}; steer(); return; }
        list.forEach(function (pad) {
            ['jump', 'use', 'configure'].forEach(function (a) {
                var on = buttonOf(pad, padBinding(pad, a)), k = pad.index + ':' + a;
                if (on && !padWas[k]) { act(a); }
                padWas[k] = on;
            });
        });
        steer();
        if (turnNow()) { turnStart(); }
        padLoop = requestAnimationFrame(padFrame);
    }
    function padStart() { if (!padLoop) { padLoop = requestAnimationFrame(padFrame); } }
    window.addEventListener('gamepadconnected', padStart);
    //  back to this window: its controllers count again
    window.addEventListener('focus', function () {
        var list = navigator.getGamepads ? navigator.getGamepads() : [];
        for (var i = 0; i < list.length; i++) { if (list[i] && list[i].connected) { padStart(); return; } }
    });

    function connect() {
        retryTimer = null;
        if (stopped) { return; }
        var started = false;
        //  the space protocol's version this map speaks (build_versioned_interfaces.md)
        ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/space/live?protocol=' + encodeURIComponent('space=' + SpaceVersion));
        ws.onmessage = function (e) {
            var message;
            try { message = JSON.parse(e.data); } catch (err) { return; }
            if (!message || 1 !== message.version) { return; }
            if (!started) { setStatus('Live'); }
            started = true;
            retries = 0;
            apply(message);
        };
        ws.onclose = function (e) {
            ws = null;
            if (4403 === e.code) {
                stopped = true;
                ended = true;
                setStatus(/^blocked by /.test(e.reason || '')
                    ? 'You were ' + e.reason + '. Reload the page to see why.'
                    : 'You are no longer in the common space. Reload the page to try again.');
                return;
            }
            retries = started ? 1 : retries + 1;
            var wait = Math.min(30, Math.pow(2, retries));
            setStatus('Reconnecting in ' + wait + ' s…');
            retryTimer = setTimeout(connect, wait * 1000);
        };
    }
    //  for the page beside the chat, which can pop the map out into its own
    //  window and back (space_page.ts)
    function stop() {
        stopped = true;
        clearTimeout(retryTimer);
        retryTimer = null;
        if (ws) {
            var old = ws;
            ws = null;
            old.onclose = null;
            old.close();
        }
        setStatus('Stopped');
    }
    function start() {
        if (!stopped || ended) { return; }
        stopped = false;
        retries = 0;
        setStatus('Connecting…');
        connect();
    }
    window.hubPanes = window.hubPanes || {};
    window.hubPanes.map = { start: start, stop: stop };
    //  ── The 3D view (build_3d_view.md) ──────────────────────────────
    //  It draws from this page's state and moves by its messages: one
    //  stream, the list and the "you're by" line kept under it. Forward is
    //  where its camera looks (decision 3): steering is turned by its yaw,
    //  radians clockwise from north, before it is sent
    var viewYaw = null, threeD = false, view3d = null, drawn = [], viewUse = null, viewAim = null, moveHints = true;
    try { moveHints = 'off' !== localStorage.getItem('hub-move-hints'); } catch (err) { /* on */ }
    function turned(v) {
        if (null === viewYaw) { return v; }
        var c = Math.cos(viewYaw), s = Math.sin(viewYaw);
        return { x: c * v.x - s * v.z, y: v.y, z: s * v.x + c * v.z, run: v.run };
    }
    window.hubMap = {
        state: function () { return state; },
        you: function () { return you; },
        zone: function () { return state ? shownZone() : null; },
        standing: function () { return state ? standing() : null; },
        here: function () { var z = state && shownZone(), m = state && standing(); return !!(z && m && m.place === z.id); },
        peopleAt: peopleAt, mobsAt: mobsAt, thingsAt: thingsAt, objectsOf: objectsOf,
        emblemOf: emblemOf, describe: describe, nameOf: nameOf, posAt: posAt, physicsOf: physicsOf,
        //  a satellite picked in a view (H50 step 3): on the world map too
        showSatellite: showSatellite,
        presenceOf: presenceOf, walkingHere: walkingHere, canOpen: canOpen, gridOf: gridOf,
        send: send, playMove: playMove,
        openBoard: function (leaf) { if (canOpen(leaf)) { openBoard(leaf); } },
        openObject: openObject,
        openIface: openIface,
        openDeck: openDeck,
        enterPortal: function (name) {
            var z = shownZone(), x = z && (z.portals || []).filter(function (p) { return p.name === name; })[0];
            if (x) { enterPortal(x, window.hubMap.here()); }
        },
        onDraw: function (fn) {
            drawn.push(fn);
            return function () { drawn = drawn.filter(function (x) { return x !== fn; }); };
        },
        //  the view's own use of what one stands by (E): |fn|(id) says
        //  whether it took it
        onUse: function (fn) { viewUse = fn; },
        //  |fn(how)|: the view using what's under the pointer (or the middle
        //  of the view, in first person), if it's within reach, as a click
        //  ('use') or a right-click ('configure') would; whether it did. E
        //  and F ask it first, then go by what one stands by
        onAim: function (fn) { viewAim = fn; },
        //  whether a held chess piece shows where it may go (kept on this
        //  device)
        moveHints: function () { return moveHints; },
        setMoveHints: function (on) { moveHints = !!on; try { localStorage.setItem('hub-move-hints', moveHints ? 'on' : 'off'); } catch (err) { /* kept for now */ } },
        //  |quiet|: the view turning with what the hub said, not sent back
        setYaw: function (r, quiet) { viewYaw = r; if (!quiet) { steer(); } },
        keysOn: keysOn,
        //  whether |code| is one of |action|'s keys, as the person chose
        bound: bound,
        //  how long a press is held to use what it's on, not go to it
        holdMs: HoldMs,
        //  the turn keys, for the 3D view's own turning (facing.md)
        keyTurn: keyTurn,
        controls: function () { return controls; },
        inWorld: inWorld,
        //  building in 3D (build_building.md §9): the same build mode, bar
        //  and panel; the view sends its edits through here
        building: function () { return building; },
        armed: function () { return armed; },
        selected: function () { return selected; },
        select: function (id) { select(id); },
        edit: edit,
        buildAt: function (at) { buildAt(at); },
        walkTo: function (at) { send('walk', { x: Math.round(at.x * 10) / 10, z: Math.round(at.z * 10) / 10 }); },
        detail: function () { return detail3d; },
        labels: function () { return labelsMode; },
        labelSize: function () { return labelSize; },
        wires: function () { return wires3d; },
        backdrop: function () { return backdrop3d; },
        //  who's speaking now (voice), by their person's id, for the 3D view
        speaking: function () { return voiceSpeaking || {}; },
        //  faces and emoji shown now, by person id: a Map of { face | emoji,
        //  at, until } (ms)
        expressions: function () { return expressions; },
        //  their mouths' shapes now (build_voice.md step 6), by DID: a Map
        mouths: function () { return voice && voice.mouths ? voice.mouths() : null; },
        setBackdrop: function (b) { backdrop3d = b; try { localStorage.setItem('hub-backdrop-3d', b); } catch (e) { /* this page only */ } },
        setWires: setWires,
        setDetail: setDetail,
        detailFound: detailFound,
        foundSlow: foundSlow,
        //  the hub's clock now, ms (decision 5): a globe turned to it (H50)
        hubNow: hubNow,
        throwAim: function () { return throwAim; },
        throwAt: throwAt,
        useAim: function () { return useAim; },
        useOn: useOn,
        sitOn: sitOn,
        mySeat: mySeat,
        coarse: coarse,
        //  each kind's size box, for things with none of their own (5b)
        kindSizes: KindSizes,
        //  full screen is the world's frame, not the view alone
        isFull: isFull,
        toggleFull: toggleFull,
    };
    var switchBox = byId('space-switch'), box3d = byId('space-3d');
    //  shown where there are places to draw, and the browser draws WebGL
    var webgl = (function () {
        try { var c = document.createElement('canvas'); return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl'))); }
        catch (err) { return false; }
    })();
    function showSwitch() {
        var z = state && shownZone();
        switchBox.hidden = !(webgl && z && z.layout);
    }
    function pressedOf(three) {
        byId('view-2d').setAttribute('aria-pressed', three ? 'false' : 'true');
        byId('view-3d').setAttribute('aria-pressed', three ? 'true' : 'false');
    }
    function to3d() {
        if (threeD) { return; }
        leaveView();
        threeD = true;
        pressedOf(true);
        if (!layout.map) { svg.setAttribute('hidden', ''); }
        placeMap();
        showBuild();
        box3d.hidden = false;
        byId('menu-2d').hidden = true;
        try { localStorage.setItem('hub-world-view', '3d'); } catch (err) { /* this page only */ }
        //  the 3D view given the view API alone (web/view_api.js, H42 step
        //  1), not the whole of window.hubMap
        Promise.all([import('/web/space_3d.js'), import('/web/view_api.js')]).then(function (ms) {
            var m = ms[0];
            if (!threeD) { return; }
            view3d = m.start(box3d, ms[1].viewApi(window.hubMap));
            //  build mode's bar and panel, in the 3D view's frame
            if (view3d.adopt) { view3d.adopt(buildBar, buildPanel); }
            //  the view's own buttons and help in the menu, off the view
            if (view3d.tools) { byId('menu-tools').appendChild(view3d.tools); byId('menu-3d').hidden = false; }
            if (view3d.help) { byId('menu-help-3d').appendChild(view3d.help); }
            showBuild();
        }).catch(function () {
            setStatus('The 3D view could not load; showing the map.');
            to2d();
        });
    }
    function to2d() {
        leaveView();
        if (view3d) {
            //  build mode's parts back where they were
            stage.insertBefore(buildBar, stage.firstChild);
            stage.appendChild(buildPanel);
            if (surfBox) { underView(surfBox); }
            if (gatesBox) { underView(gatesBox); }
            if (uploadBox) { underView(uploadBox); }
            view3d.stop();
            view3d = null;
            //  what it does with E goes with it
            viewUse = null;
            viewAim = null;
        }
        byId('menu-tools').textContent = '';
        byId('menu-help-3d').textContent = '';
        byId('menu-3d').hidden = true;
        byId('menu-2d').hidden = false;
        threeD = false;
        placeMap();
        viewYaw = null;
        drawn = [];
        pressedOf(false);
        box3d.hidden = true;
        try { localStorage.setItem('hub-world-view', '2d'); } catch (err) { /* this page only */ }
        if (state) { draw(); }
        steer();
    }
    byId('view-3d').addEventListener('click', to3d);
    byId('view-2d').addEventListener('click', to2d);

    //  ── Views others made (H42 step 2, build_view_host.md): the hub's own
    //  and those one is trying, each run in a sandboxed frame by
    //  web/view_frame.js, given the view API as messages and nothing else
    var boxView = byId('space-view'), viewsMenu = byId('views-menu'), viewFrame = null, viewing = false;
    var ActWords = { move: 'move you', use: 'use things', carry: 'carry and throw things', build: 'build' };
    function viewSaid(text) { byId('views-said').textContent = text; }
    //  a view's page theme (decision 6): the page's controls in its colours
    //  while it's in use, unless one keeps one's own; checked by the hub as
    //  people's themes are (view_packages.ts viewTheme)
    var themeStyle = null;
    function keepOwnTheme() { try { return '1' === localStorage.getItem('hub-view-own-theme'); } catch (err) { return false; } }
    byId('view-own-theme').checked = keepOwnTheme();
    byId('view-own-theme').addEventListener('change', function (e) {
        try { localStorage.setItem('hub-view-own-theme', e.target.checked ? '1' : '0'); } catch (err) { /* this page only */ }
        if (e.target.checked) { viewTheme(null); } else if (viewFrame) { viewTheme(viewFrame.listing); }
    });
    function viewTheme(listing) {
        if (themeStyle) { themeStyle.remove(); themeStyle = null; }
        if (listing && listing.themeCss && !keepOwnTheme()) {
            themeStyle = document.createElement('style');
            themeStyle.id = 'view-theme';
            themeStyle.textContent = listing.themeCss;
            document.head.appendChild(themeStyle);
        }
    }
    function leaveView() {
        if (!viewing) { return; }
        viewTheme(null);
        if (viewFrame) { viewFrame.stop(); }
        viewFrame = null;
        viewing = false;
        boxView.hidden = true;
        byId('view-other').setAttribute('aria-pressed', 'false');
    }
    function toView(listing) {
        if (threeD) { to2d(); }
        leaveView();
        viewing = true;
        if (!layout.map) { svg.setAttribute('hidden', ''); }
        placeMap();
        boxView.hidden = false;
        byId('view-2d').setAttribute('aria-pressed', 'false');
        byId('view-3d').setAttribute('aria-pressed', 'false');
        byId('view-other').setAttribute('aria-pressed', 'true');
        closeViews();
        import('/web/view_frame.js').then(function (m) {
            if (!viewing) { return; }
            viewFrame = m.startFrame(boxView, window.hubMap, listing, { told: setStatus });
            viewTheme(listing);
        }).catch(function () {
            setStatus('That view could not load; showing the map.');
            to2d();
        });
    }
    function listingLine(v) {
        var li = html('li'), b = html('button', v.name), acts = (v.acts || []).map(function (a) { return ActWords[a] || a; });
        b.type = 'button';
        b.addEventListener('click', function () { toView(v); });
        li.appendChild(b);
        li.appendChild(html('div', (v.words || '') + ('tried' === v.source ? ' (you\u2019re trying it)' : ''), 'dim'));
        li.appendChild(html('div', acts.length ? 'It can ' + acts.join(', ') + '.' : 'It only shows; it can\u2019t do anything as you.', 'dim view-acts'));
        if (v.themeCss) { li.appendChild(html('div', 'It brings a page theme of its own.', 'dim view-acts')); }
        return li;
    }
    function openViews() {
        viewsMenu.hidden = false;
        byId('view-other').setAttribute('aria-expanded', 'true');
        var list = byId('views-list');
        list.textContent = '';
        viewSaid('');
        fetch('/views.json', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (got) {
            (got.views || []).forEach(function (v) { list.appendChild(listingLine(v)); });
            if (!(got.views || []).length) { viewSaid('No views here yet.'); }
        }).catch(function () { viewSaid('The list of views could not load.'); });
    }
    function closeViews() {
        viewsMenu.hidden = true;
        byId('view-other').setAttribute('aria-expanded', 'false');
    }
    byId('view-other').addEventListener('click', function () { if (viewsMenu.hidden) { openViews(); } else { closeViews(); } });
    byId('view-file').addEventListener('change', function (e) {
        var file = e.target.files && e.target.files[0];
        if (!file) { return; }
        viewSaid('Reading ' + file.name + '\u2026');
        fetch('/view/try', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/zip' }, body: file })
            .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
            .then(function (r) {
                e.target.value = '';
                if (!r.ok) { viewSaid(r.j.error || 'That view could not be taken.'); return; }
                var acts = (r.j.acts || []).map(function (a) { return ActWords[a] || a; });
                //  what it may do, said before it runs (decision 3)
                if (window.confirm('Try "' + r.j.name + '"? ' + (acts.length ? 'It says it will ' + acts.join(', ') + '.' : 'It only shows; it can\u2019t do anything as you.') + ' It sees what you see here, and nothing else.')) {
                    toView(r.j);
                } else {
                    viewSaid('Not tried. It\u2019s in the list for a few hours if you change your mind.');
                }
            })
            .catch(function () { viewSaid('That view could not be sent.'); });
    });
    showLayout();

    //  ── Voice in places (build_voice.md §2a, voice/space_voice.js): the
    //  room of the place one stands in, heard from where each speaker
    //  stands; the mic off till pressed. Shown where the hub has voice and
    //  one is in the world
    var voiceBar = byId('voice-bar'), voiceBtn = byId('voice-on'), micBtn = byId('voice-mic'), voiceSaid = byId('voice-said');
    var voice = null, voicePlace = null, voiceSpeaking = {}, voiceTold = false, voiceNaming = false;
    function voiceSay(text) { voiceSaid.textContent = text; }
    //  How joining goes (space_voice.js tell): joining, on (the mic and
    //  the Talk key shown only now), or failed: Voice not pressed, why in
    //  red, and Try again
    var voiceRetry = byId('voice-retry'), voiceTalk = byId('voice-talk');
    function voiceState(st) {
        voiceBar.dataset.state = st || '';
        voiceRetry.hidden = 'failed' !== st;
        voiceSaid.classList.toggle('bad', 'failed' === st);
        micBtn.hidden = 'on' !== st;
        var key = (controls.keys.talk || KeyDefaults.talk || [])[0];
        voiceTalk.hidden = 'on' !== st || !key;
        if (key) { voiceTalk.textContent = 'or hold ' + key.replace(/^Key/, '').replace(/^Digit/, '') + ' to talk'; }
        if ('joining' === st && !voiceSaid.textContent) { voiceSay('Joining…'); }
        if ('on' === st && 'Joining…' === voiceSaid.textContent) { voiceSay(''); }
    }
    function voiceFailed() {
        var why = voiceSaid.textContent || 'Voice did not start.';
        voiceOff();
        voiceSay(why);
        voiceState('failed');
    }
    voiceRetry.addEventListener('click', function () { voiceOn(); });
    //  a pass into the room of the place one stands in, from the hub
    function voicePass() {
        return fetch('/space/voice/pass', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: '' })
            .then(function (r) { return r.json().then(function (j) { if (!r.ok) { throw new Error(j.error || 'Voice is not available right now.'); } return j; }); });
    }
    //  where one hears from: the 3D view's camera, else one's own spot,
    //  facing the way one faces (degrees clockwise from north, -z)
    function voiceEars() {
        if (view3d && view3d.ears) { var e = view3d.ears(); if (e) { return e; } }
        var mine = standing(), zone = mine && state.entities.get(mine.place);
        if (!mine || !mine.at || !zone) { return null; }
        var p = posAt(mine, zone), f = (mine.facing || 0) * Math.PI / 180;
        return { x: p.x, y: (p.y || 0) + 1.6, z: p.z, ahead: { x: Math.sin(f), y: 0, z: -Math.cos(f) } };
    }
    //  a speaker's spot, where they stand in one's own place
    function voiceWhere(did) {
        var mine = standing(), found = null;
        if (!mine) { return null; }
        state.presence.forEach(function (p) { if (p.person === 'person:' + did && 'world' === p.source && p.place === mine.place && p.at) { found = p; } });
        var zone = found && state.entities.get(found.place);
        return found && zone ? posAt(found, zone) : null;
    }
    //  who's speaking, in the bar's line: each name (but one's own) a
    //  button opening the mute and report panel, so a noisy speaker is
    //  muted in one press more (build_voice.md §2f). False: nobody
    function voiceNames(dids) {
        var found = dids.map(function (d) { var e = state && state.entities.get('person:' + d); return e ? { id: 'person:' + d, label: e.label } : null; }).filter(Boolean);
        if (!found.length) { return false; }
        voiceSaid.textContent = '';
        found.forEach(function (x, i) {
            if (i) { voiceSaid.appendChild(document.createTextNode(', ')); }
            if (x.id === you || !window.hubWho) { voiceSaid.appendChild(document.createTextNode(x.label)); return; }
            var b = html('button', x.label, 'who');
            b.type = 'button';
            b.title = 'Mute or report';
            b.addEventListener('click', function () { window.hubWho.show(x.id, x.label); });
            voiceSaid.appendChild(b);
        });
        voiceSaid.appendChild(document.createTextNode(1 === found.length ? ' is speaking' : ' are speaking'));
        return true;
    }
    //  their sound (or all of them) muted from the panel: not heard from
    //  now on (asked once voice is on: the panel's script loads after this)
    var voiceHushing = false;
    function voiceHearMutes() {
        if (voiceHushing || !window.hubWho) { return; }
        voiceHushing = true;
        window.hubWho.onMute(function (person, how) {
            if (voice && 0 === person.indexOf('person:did:')) { voice.hush(person.slice(7), 'off' !== how); }
            if (state) { draw(); }
        });
        //  their volume, heard at once while the slider moves
        if (window.hubWho.onVolume) {
            window.hubWho.onVolume(function (person, v) {
                if (voice && 0 === person.indexOf('person:did:')) { voice.level(person.slice(7), v); }
            });
        }
    }
    //  ── Spoken lines (build_voice.md §2b, voice/space_words.js): while the
    //  mic is on, what one says is written down in this browser and said in
    //  the place's chat as one's own ("says aloud, …"); where it isn't
    //  written down, text readers are told one is speaking
    var micWords = null;
    function voiceSend(body) {
        return fetch('/space/voice/said', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body })
            .then(function (r) { if (409 === r.status) { return r.json().then(function (j) { voiceSay(j.error || ''); }); } });
    }
    //  (voice/mic_words.js, shared with the listening page)
    function voiceMic(track, context, w) {
        if (!micWords && (!track || !w)) { return; }
        (micWords ? Promise.resolve(micWords) : import('/voice/mic_words.js').then(function (m) {
            if (!voice) { return null; }
            micWords = micWords || new m.MicWords({
                said: function (text) { return voiceSend('text=' + encodeURIComponent(text)); },
                unwritten: function () { return voiceSend('unwritten=yes'); },
                say: voiceSay,
            });
            return micWords;
        })).then(function (mw) { if (mw && voice) { mw.mic(track, context, w); } }).catch(function () {
            voiceSay("Your words can't be written down here.");
        });
    }
    //  ── Typed lines spoken (build_voice.md §2e, voice/speak_lines.js): a
    //  line someone types here, as the hub sends it, spoken from where they
    //  stand while voice is on
    var speakLines = null;
    function voiceLine(message) {
        if (!voice) { return; }
        (speakLines ? Promise.resolve(speakLines) : import('/voice/speak_lines.js').then(function (m) {
            speakLines = speakLines || new m.SpeakLines({ voice: function () { return voice; }, say: voiceSay });
            return speakLines;
        })).then(function (s) { if (voice) { s.line(message); } }).catch(function () {});
    }
    function voiceOff() {
        if (speakLines) { speakLines.stop(); speakLines = null; }
        if (micWords) { micWords.stop(); micWords = null; }
        //  let go first: stopping tells the page nobody's speaking, which
        //  draws, which mustn't find voice still on and stop it again
        var was = voice;
        voice = null;
        if (was) { was.stop(); }
        voicePlace = null;
        voiceSpeaking = {};
        voiceBtn.setAttribute('aria-pressed', 'false');
        micBtn.setAttribute('aria-pressed', 'false');
        voiceSay('');
        voiceState('');
        if (state) { draw(); }
    }
    function voiceOn() {
        voiceHearMutes();
        voiceBtn.setAttribute('aria-pressed', 'true');
        voiceSay('');
        voiceState('joining');
        if (!voiceTold) {
            voiceTold = true;
            voiceSay('Others in this place hear you while your mic is on. Nothing is recorded.');
        }
        import('/voice/space_voice.js').then(function (m) {
            if ('true' !== voiceBtn.getAttribute('aria-pressed')) { return; }
            voice = new m.SpaceVoice({
                pass: voicePass,
                ears: voiceEars,
                where: voiceWhere,
                speaking: function (dids) {
                    voiceSpeaking = {};
                    dids.forEach(function (d) { voiceSpeaking['person:' + d] = true; });
                    //  who's speaking, in the bar's line; the notice and any
                    //  trouble stay until someone speaks
                    if (voiceNames(dids)) { voiceNaming = true; } else if (voiceNaming) { voiceSay(''); voiceNaming = false; }
                    if (state) { draw(); }
                },
                say: voiceSay,
                state: function (st) { if ('failed' === st) { voiceFailed(); } else { voiceState(st); } },
                mic: voiceMic,
                //  on in another page or tab (the listening page, say): off here
                elsewhere: voiceOff,
                //  one's sound off here (§2f): the mic off, and why; null, over
                silenced: function (text) {
                    micBtn.setAttribute('aria-pressed', 'false');
                    micBtn.disabled = !!text;
                    if (text) { voiceSay(text); }
                },
            });
            voicePlace = (standing() || {}).place || null;
            return voice.start();
        }).catch(function () {
            voiceSay('Voice could not load.');
            voiceFailed();
        });
    }
    //  ── The people panel (build_voice.md §2f, moderation_page.ts): everyone
    //  in one's place, each opening their card, speaking marked
    var peopleHere = byId('people-here'), peopleList = byId('people-list');
    function drawPeople() {
        var mine = state && standing(), zone = mine && state.entities.get(mine.place);
        if (!peopleHere || !window.hubPeople || !mine || !zone) { if (peopleHere) { peopleHere.hidden = true; } return; }
        var people = peopleAt(zone.id).filter(function (person) { var x = presenceOf(person.id, zone.id); return x && x.at; }).map(function (person) {
            var x = presenceOf(person.id, zone.id), did = person.id.slice(7);
            var boards = boardsOf(person.id, zone).map(function (b) { return b.name; });
            var sub = [x.near ? 'by ' + nearName(zone, x.near) : '', boards.length ? 'also on ' + boards.join(', ') : ''].filter(Boolean).join(' · ');
            var pic = person.picture && person.picture.url;
            return {
                id: person.id, label: person.label, picture: pic || iconOf(person), sub: 'In ' + nameOf(zone) + (sub ? ' · ' + sub : ''),
                speaking: !!(voiceSpeaking && voiceSpeaking[person.id]), you: person.id === you,
                hushed: !!(voice && voice.hushed && voice.hushed.has(did)),
            };
        });
        peopleHere.hidden = !people.length;
        window.hubPeople.render(peopleList, people);
        tellComings(zone.id, people);
    }
    //  Who came in and who left, said to a screen reader (H44 step 4): the
    //  room list is redrawn on every change, so it isn't read out itself;
    //  nothing said on coming into a place, only changes while there
    //  ── Faces and emoji (build_avatars.md, faces and the wheel): shown
    //  for a few seconds to those here, by the keys (Shift and F1 to F6, 0
    //  to 5), or the wheel (R, or the Menu); a face on a look that has it,
    //  else as an emoji, which is also how the 2D map shows them
    var FaceList = [['neutral', '😐', 'No face'], ['happy', '😊', 'Happy'], ['sad', '😢', 'Sad'], ['angry', '😠', 'Angry'], ['surprised', '😮', 'Surprised'], ['relaxed', '😌', 'Relaxed']];
    var EmojiList = ['👍', '👋', '❤️', '😂', '😮', '😢', '😠', '🎉', '❓', '❗', '💤', '🤔'];
    var ShowMs = 5000, expressions = new Map(), wheel = byId('face-wheel'), wheelFrom = null;
    function faceOf(name) { for (var i = 0; i < FaceList.length; i++) { if (FaceList[i][0] === name) { return FaceList[i]; } } return null; }
    function bubbleOf(id) {
        var e = expressions.get(id);
        if (!e || Date.now() > e.until) { return ''; }
        return ' ' + (e.emoji || (faceOf(e.face) || [])[1] || '');
    }
    function express(fields) { send('express', fields); }
    function expressed(m) {
        if ('string' !== typeof m.person) { return; }
        var now = Date.now();
        if ('neutral' === m.face) { expressions.delete(m.person); }
        else if (faceOf(m.face) || (m.emoji && EmojiList.indexOf(m.emoji) >= 0)) {
            expressions.set(m.person, { face: m.face || null, emoji: m.emoji || null, at: now, until: now + ShowMs });
            //  said, for those reading by a screen reader
            var who = state && state.entities.get(m.person), f = faceOf(m.face);
            if (comings) { comings.textContent = (m.person === you ? 'You' : (who && who.label) || 'Someone') + ': ' + (f ? f[2].toLowerCase() : m.emoji) + '.'; }
            setTimeout(function () { if (!threeD && state) { draw(); } }, ShowMs + 50);
        }
        if (!threeD && state) { draw(); }
    }
    //  The wheel: the faces round the middle, the emoji round them
    function buildWheel() {
        if (wheel.firstChild) { return; }
        var middle = document.createElement('span');
        middle.className = 'hub';
        middle.textContent = 'Faces and emoji (R)';
        wheel.appendChild(middle);
        var ring = function (list, r, make) {
            list.forEach(function (x, i) {
                var a = (i / list.length) * Math.PI * 2 - Math.PI / 2, b = document.createElement('button');
                b.type = 'button';
                b.setAttribute('role', 'menuitem');
                b.style.left = (50 + r * Math.cos(a)) + '%';
                b.style.top = (50 + r * Math.sin(a)) + '%';
                make(b, x);
                wheel.appendChild(b);
            });
        };
        ring(FaceList, 21, function (b, f) {
            b.textContent = f[1];
            b.setAttribute('aria-label', f[2]);
            b.title = f[2];
            b.addEventListener('click', function () { express({ face: f[0] }); closeWheel(); });
        });
        ring(EmojiList, 41, function (b, em) {
            b.textContent = em;
            b.setAttribute('aria-label', 'Emoji ' + em);
            b.addEventListener('click', function () { express({ emoji: em }); closeWheel(); });
        });
        wheel.addEventListener('keydown', function (e) {
            var items = [].slice.call(wheel.querySelectorAll('button')), at = items.indexOf(document.activeElement);
            if ('Escape' === e.key || (bound('wheel', e.code) && !e.repeat)) { e.preventDefault(); e.stopPropagation(); closeWheel(); return; }
            var step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
            if (step) { e.preventDefault(); items[(at + step + items.length) % items.length].focus(); }
        });
    }
    function openWheel(from) {
        if (!inWorld()) { return; }
        buildWheel();
        wheelFrom = from || null;
        wheel.hidden = false;
        wheel.querySelector('button').focus();
    }
    function closeWheel() {
        if (wheel.hidden) { return; }
        wheel.hidden = true;
        if (wheelFrom && wheelFrom.focus) { wheelFrom.focus(); }
        wheelFrom = null;
    }
    document.addEventListener('click', function (e) { if (!wheel.hidden && !wheel.contains(e.target) && e.target !== byId('face-open')) { closeWheel(); } });
    byId('map-wires').addEventListener('click', function () { setWires(!wires3d); });
    byId('map-debug').addEventListener('click', function () {
        if ('debug' === detail3d) { setDetail(detailBefore); } else { detailBefore = detail3d; setDetail('debug'); }
    });
    mapTools();
    byId('face-open').addEventListener('click', function () { byId('world-menu').open = false; openWheel(threeD ? document.querySelector('#space-3d canvas') : svg); });

    var comingsAt = null, comingsWho = new Map(), comings = byId('space-news');
    function tellComings(place, people) {
        var now = new Map();
        people.forEach(function (x) { if (!x.you) { now.set(x.id, x.label); } });
        if (comings && place === comingsAt) {
            var said = [];
            now.forEach(function (label, id) { if (!comingsWho.has(id)) { said.push(label + ' came in.'); } });
            comingsWho.forEach(function (label, id) { if (!now.has(id)) { said.push(label + ' left.'); } });
            if (said.length) { comings.textContent = said.join(' '); }
        }
        comingsAt = place;
        comingsWho = now;
    }
    //  after each change: shown while one stands in the world, and into the
    //  next place's room on moving on
    function syncVoice() {
        if (!voiceBar || !voiceBar.dataset.voice) { return; }
        var mine = state && standing();
        voiceBar.hidden = !mine;
        if (!mine) { if (voice) { voiceOff(); } syncPlaceSound(null); return; }
        syncPlaceSound(state.entities.get(mine.place));
        if (voice && mine.place !== voicePlace) { voicePlace = mine.place; voice.follow(); }
    }
    //  ── A place's own sound (build_voice.md §2f): voices lowered or off
    //  there, as its owners set it, shown above the people and taken up by
    //  voice at once; and, for those with the say, the Room sound control
    var placeSoundLine = byId('place-sound'), roomSound = byId('room-sound'), roomSoundFor = null, soundShown = '';
    function placeSoundText(s) {
        var until = s.until ? ' until ' + String(s.until).slice(11, 16) + ' UTC' : '';
        return s.off ? 'Voices are off here: text only for now' + until + ' (set by ' + s.by + ').'
            : 'Voices are lowered here to ' + s.volume + '%' + until + ' (set by ' + s.by + ').';
    }
    function syncPlaceSound(zone) {
        var s = zone && zone.sound;
        var text = s ? placeSoundText(s) : '';
        placeSoundLine.hidden = !text;
        placeSoundLine.textContent = text;
        if (s && s.off && voice) { voiceOff(); voiceSay(text); }
        if (voice) { voice.placeVolume(s && !s.off ? s.volume / 100 : 1); }
        voiceBtn.disabled = !!(s && s.off);
        //  whether one may change it: asked once a place
        var place = zone ? zone.id : null;
        if (place !== roomSoundFor) {
            roomSoundFor = place;
            roomSound.hidden = true;
            if (place) {
                fetch('/space/place/sound?place=' + encodeURIComponent(zone.name), { credentials: 'same-origin' })
                    .then(function (r) { return r.ok ? r.json() : null; })
                    .then(function (j) { if (j && roomSoundFor === place) { roomSound.hidden = !j.may; } }, function () {});
            }
        }
        var key = s ? s.volume + '/' + s.off : '';
        if (key !== soundShown && roomSoundCtl) {
            soundShown = key;
            roomSoundCtl.show(s);
        }
    }
    //  the shared control (room_sound.ts), for the place one stands in
    var roomSoundCtl = roomSound && roomSoundControl('', function (fields) {
        var zone = roomSoundFor && state.entities.get(roomSoundFor);
        if (!zone) { return 'Stand in a place first.'; }
        return fetch('/space/place/sound', { method: 'POST', credentials: 'same-origin', body: new URLSearchParams(Object.assign({ place: zone.name }, fields)) })
            .then(function (r) { return r.json().then(function (j) { return r.ok ? j.said : (j.error || 'That did not work.'); }); });
    });
    if (roomSoundCtl) { byId('room-sound-ctl').appendChild(roomSoundCtl.el); }
    voiceBtn.addEventListener('click', function () {
        if ('true' === voiceBtn.getAttribute('aria-pressed')) { voiceOff(); } else { voiceOn(); }
    });
    //  the Talk key (Z by default, in Controls): the mic on while it's held,
    //  where voice is on and the mic was off; off again when let go
    var talking = false;
    function talkHeld(down) {
        if (down && voice && !talking && 'true' !== micBtn.getAttribute('aria-pressed')) {
            talking = true;
            micBtn.setAttribute('aria-pressed', 'true');
            voice.setMic(true).then(function (now) { if (!now) { talking = false; micBtn.setAttribute('aria-pressed', 'false'); } });
        } else if (!down && talking) {
            talking = false;
            micBtn.setAttribute('aria-pressed', 'false');
            if (voice) { voice.setMic(false); }
        }
    }
    micBtn.addEventListener('click', function () {
        if (!voice) { return; }
        var on = 'true' !== micBtn.getAttribute('aria-pressed');
        voice.setMic(on).then(function (now) { micBtn.setAttribute('aria-pressed', now ? 'true' : 'false'); });
    });
    try { if (webgl && '3d' === localStorage.getItem('hub-world-view')) { to3d(); } } catch (err) { /* the map */ }

    connect();
    loadNodes();
    //  every 20 seconds while the page is in view, and on coming back to it
    setInterval(function () { if (!document.hidden) { loadNodes(); } }, 20000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) { loadNodes(); } });
})();
`;
