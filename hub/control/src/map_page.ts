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

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Colours, GrabAhead, KindSizes, MaxAnchors } from './building_ops.ts';
import { SimplifiedNote } from './levels.ts';
import { scriptsVersion } from './model_files.ts';
import { Protocols } from './protocols.ts';
import { pageScript } from './page_script.ts';
import { RoomSoundCss } from './room_sound.ts';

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
.page-new { position: absolute; z-index: 20; top: 2.6rem; left: 50%; transform: translateX(-50%); width: max-content; max-width: calc(100% - 1rem); box-sizing: border-box; display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: var(--s2); margin: 0; padding: var(--s2) var(--s3); border: 1px solid var(--line); border-radius: .5rem; background: var(--bg); }
.page-new[hidden] { display: none; }
.world-main { display: grid; grid-template-columns: minmax(0, 1fr) var(--side); gap: var(--s3); align-items: start; position: relative; }
.world.no-text .world-main { grid-template-columns: minmax(0, 1fr); }
.world.no-text .world-side { display: none; }
.world-view { min-width: 0; position: relative; }
.build-bar button[aria-disabled=true], .build-panel button[aria-disabled=true] { opacity: .5; }
.face-wheel { position: absolute; z-index: 40; left: 50%; top: 50%; width: 0; height: 0; font-size: 1rem; }
.face-wheel[hidden] { display: none; }
.face-wheel button { position: absolute; width: 2.4em; height: 2.4em; margin: -1.2em 0 0 -1.2em; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--fg); font-size: 1em; line-height: 1; outline: none; }
.face-wheel button svg { position: absolute; overflow: visible; width: 1em; height: 1em; pointer-events: none; }
.face-wheel button path { pointer-events: auto; cursor: pointer; fill: color-mix(in srgb, var(--bg) 82%, transparent); stroke: var(--edge, var(--dim)); stroke-width: 1.5px; vector-effect: non-scaling-stroke; transition: transform .08s; }
.face-wheel button:hover path, .face-wheel button:focus-visible path { fill: var(--surface); stroke-width: 3px; transform: scale(1.07); }
.face-wheel button:focus-visible path { stroke: var(--accent); }
.face-wheel button .icon { position: relative; font-size: 1.5em; pointer-events: none; }
.face-wheel button .words { position: absolute; width: max-content; max-width: 7em; padding: .15em .4em; border-radius: .4em; font-size: .8em; line-height: 1.15; overflow-wrap: anywhere; background: color-mix(in srgb, var(--bg) 92%, transparent); }
.face-wheel button .words small { display: block; font-size: .85em; color: var(--dim); }
.face-wheel button.makes { --edge: var(--ok); }
.face-wheel button.moves { --edge: var(--caution); }
.face-wheel button.danger { --edge: var(--danger); }
.face-wheel button[aria-disabled=true] .icon, .face-wheel button[aria-disabled=true] .words { opacity: .55; }
.face-wheel button[aria-disabled=true] { --edge: var(--line); }
.face-wheel .hub { position: absolute; transform: translate(-50%, -50%); display: flex; flex-direction: column; align-items: center; justify-content: center; box-sizing: border-box; border-radius: 50%; padding: .5em; overflow: hidden; font-size: .75em; line-height: 1.15; text-align: center; color: var(--fg); background: color-mix(in srgb, var(--bg) 82%, transparent); border: 1px solid var(--line); pointer-events: none; }
.face-wheel .hub .swatch { width: 3.4em; height: 3.4em; margin-bottom: .3em; border-radius: 50%; border: 2px solid var(--fg); }
.face-wheel .hub b { font-size: 1.9em; font-weight: normal; line-height: 1.1; }
.face-wheel button.filled:hover path, .face-wheel button.filled:focus-visible path { stroke: var(--fg); }
.paint-box { position: absolute; z-index: 41; box-sizing: border-box; max-height: calc(100% - 8px); overflow: auto; padding: .5rem; display: flex; flex-direction: column; gap: .4rem; background: var(--bg); color: var(--fg); border: 1px solid var(--line); border-radius: .5rem; }
.paint-box .swatch { flex: none; width: 5rem; height: 2.2rem; padding: 0; border: 1px solid var(--line); border-radius: .35rem; }
.paint-box .swatch:hover, .paint-box .swatch:focus-visible { outline: 2px solid var(--fg); }
.paint-box.textures { display: grid; grid-template-columns: repeat(auto-fill, 4rem); width: 23rem; max-width: calc(100% - 8px); }
.paint-box.textures .swatch { width: 4rem; height: 4rem; }
.paint-box.textures button:not(.swatch) { grid-column: 1 / -1; }
.paint-box.mixer { width: 15rem; max-width: calc(100% - 8px); }
.paint-box .square { position: relative; flex: none; height: 9rem; border-radius: .35rem; cursor: crosshair; touch-action: none; background: linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, var(--hue)); }
.paint-box .dot { position: absolute; width: .9rem; height: .9rem; box-sizing: border-box; transform: translate(-50%, -50%); border: 2px solid #fff; border-radius: 50%; box-shadow: 0 0 0 1px #000; pointer-events: none; }
.paint-box .hue { width: 100%; height: 1.2rem; margin: 0; appearance: none; border-radius: .35rem; background: linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00); }
.paint-box .row { display: flex; gap: .4rem; align-items: center; }
.paint-box .row input { flex: 1; min-width: 0; font-family: monospace; }
.paint-box .pair { display: flex; border: 1px solid var(--line); border-radius: .35rem; overflow: hidden; }
.paint-box .pair span { width: 1.8rem; height: 1.8rem; }
.paint-box .why { margin: 0; font-size: .85rem; color: var(--caution); }
.paint-box .why:empty { display: none; }
@media (prefers-reduced-motion: reduce) { .face-wheel button path { transition: none; } }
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
/* on a phone (web/pages/map_drawer.js): the view has the whole page, the
   bar and the text panel in a drawer with a tab to pull */
.drawer[hidden], .drawer-panel[hidden] { display: none; }
.world.drawn:fullscreen, .world.drawn.full { padding: 0; }
.world.drawn .world-main { display: flex; }
.world.drawn .world-view { flex: 1 1 0; }
.world.drawn .space-3d, .world.drawn .space-3d .stage { margin: 0; border: 0; }
.world.drawn .space-3d .view, .world.drawn .map-stage .map { border: 0; border-radius: 0; }
.world.drawn .space-3d canvas:focus { outline: none; }
.world.drawn > .place-sound { position: absolute; z-index: 5; top: 0; left: 0; right: 0; margin: 0; background: var(--bg); }
.world.drawn { --deep: 42vh; --deep: 42dvh; --wide: min(24rem, 44vw); }
.world.drawn.windowed { padding-bottom: var(--deep); }
.world.windowed .drawer-panel, .world.windowed .drawer-tab { background: var(--bg); }
.drawer { --under: 0px; --edge: color-mix(in srgb, var(--fg) 25%, transparent); position: absolute; z-index: 35; left: 0; right: 0; bottom: var(--under); display: flex; flex-direction: column; align-items: center; pointer-events: none; }
.drawer > * { pointer-events: auto; background: color-mix(in srgb, var(--bg) 88%, transparent); border: 1px solid var(--edge); box-sizing: border-box; }
.drawer-tab { display: flex; align-items: center; justify-content: center; gap: var(--s2); position: relative; width: 8.5rem; height: 2.25rem; margin: 0 0 max(.6rem, env(safe-area-inset-bottom)); padding: 0; border-radius: 1.2rem; color: var(--fg); touch-action: none; }
.drawer-tab:hover:not(:disabled) { background: var(--bg); }
.drawer:not(.open) .drawer-tab { background: color-mix(in srgb, var(--bg) 65%, transparent); }
.drawer-tab::before { content: ""; position: absolute; inset: -.6rem; }
.drawer-tab .pull { width: 2.4rem; height: .25rem; border-radius: .2rem; background: var(--fg); opacity: .7; }
.drawer-tab .new { min-width: 1.3rem; padding: 0 .35rem; box-sizing: border-box; border-radius: .7rem; font-size: var(--t-xs); line-height: 1.3rem; background: var(--accent); color: var(--on-accent); }
.drawer-tab .new[hidden] { display: none; }
.drawer.open .drawer-tab { height: 1.6rem; margin: 0; border-bottom: 0; border-radius: 1rem 1rem 0 0; }
.drawer-panel { width: 100%; height: var(--deep); display: flex; flex-direction: column; gap: var(--s2); padding: var(--s2) var(--s3) max(var(--s2), env(safe-area-inset-bottom)); border-width: 1px 0 0; border-radius: 1rem 1rem 0 0; }
.drawer-head { flex: none; display: flex; align-items: center; gap: var(--s2); }
.drawer-parts { flex: 1 1 0; min-width: 0; display: flex; gap: var(--s1); }
.drawer-pin { flex: none; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: .1rem; min-width: 2.75rem; min-height: 2.75rem; margin: 0; font-size: var(--t-xs); line-height: 1; color: var(--dim); cursor: pointer; }
.drawer-pin input { margin: 0; vertical-align: 0; }
.drawer-parts button { font-size: var(--t-sm); flex: 1 1 0; min-width: 0; min-height: 2.75rem; padding: 0 .2rem; border-color: transparent; color: var(--fg); background: color-mix(in srgb, var(--fg) 8%, transparent); }
.drawer-parts button[hidden] { display: none; }
.drawer-parts button[aria-selected=true] { background: var(--accent); color: var(--on-accent); }
.drawer-body { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; overflow-y: auto; overscroll-behavior: contain; }
.world.drawn .drawer .world-bar, .world.drawn .drawer .world-side, .drawer .world-side > *, .drawer:not([data-part=controls]) .drawer-body > .top { display: none; }
.drawer .drawer-body > .top { flex: none; display: block; margin: var(--s3) 0 0; padding: var(--s3) 0 0; border-top: 1px solid var(--line); text-align: left; }
.drawer .drawer-body > .top nav { text-align: left; }
.world.drawn .drawer .world-side { position: static; width: auto; height: auto; min-height: 0; flex: 1 1 0; padding: 0; border: 0; background: none; }
.world.drawn .drawer:not([data-part=controls]) .world-side { display: flex; }
.drawer[data-part=chat] .world-side > .pane { display: flex; min-height: 0; }
.drawer .chat-join .hint, .drawer .menu-checks { display: none; }
.drawer .chat-log { background: transparent; }
.world.drawn .drawer[data-part=map] .side-map { display: flex; flex: 1 1 0; min-height: 0; }
.world.drawn .drawer .side-map .map { flex: 1 1 0; min-width: 0; height: 100%; max-height: none; margin: 0 3rem; border: 0; overflow: visible; }
.world.drawn .drawer[data-part=here] .side-place { display: block; flex: 1 1 0; max-height: none; }
.world.drawn .drawer[data-part=controls] .world-bar { display: flex; padding: 0; }
.drawer .world-bar button { min-height: 2.5rem; }
.drawer .world-menu { flex: 1 1 100%; margin: 0; }
.drawer .world-menu > summary { display: none; }
.drawer .drop > .drop-body { position: static; max-width: none; max-height: none; padding: 0; border: 0; background: none; box-shadow: none; }
@media (orientation: landscape) {
  .drawer { left: auto; top: 0; flex-direction: row; }
  .drawer-tab { flex-direction: column; width: 2.25rem; height: 7.5rem; margin: 0 max(.6rem, env(safe-area-inset-right)) 0 0; }
  .drawer-tab .pull { width: .25rem; height: 2.4rem; }
  .drawer.open .drawer-tab { width: 1.6rem; height: 7.5rem; margin: 0; border-bottom: 1px solid var(--edge); border-right: 0; border-radius: 1rem 0 0 1rem; }
  .world.drawn.windowed { padding-bottom: 0; padding-right: var(--wide); }
  .drawer-panel { width: var(--wide); height: 100%; padding: var(--s2) max(var(--s3), env(safe-area-inset-right)) var(--s2) var(--s3); border-width: 0 0 0 1px; border-radius: 1rem 0 0 1rem; }
}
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
.map rect.solid { fill: var(--fg); fill-opacity: .18; stroke: var(--line); stroke-width: 1; pointer-events: none; }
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
.build-panel .fits > label, .build-panel .filebox > label { display: flex; align-items: center; gap: var(--s2); margin: var(--s1) 0; }
.build-panel .fits > label > button { white-space: nowrap; margin-left: auto; }
.build-panel .fits > label > button + input { margin-left: 0 !important; }
.build-panel .fits > label > select, .build-panel .fits > label > input, .build-panel .filebox > label > select, .build-panel .filebox > label > input[type=file] { width: 11rem; max-width: 60%; margin-left: auto; }
.build-panel .filebox > label[hidden] { display: none; }
.build-panel .filebox > label > input[type=checkbox] { margin-left: auto; }
.build-panel .tints { display: flex; flex-wrap: wrap; gap: var(--s1) var(--s3); align-items: center; margin: var(--s2) 0; }
.build-panel .tints > span:first-child { flex-basis: 100%; }
.build-panel .tint { display: inline-flex; align-items: center; gap: var(--s1); }
.build-panel .tint input[type=color] { width: 2.4rem; min-width: 2.4rem; height: 1.8rem; padding: 2px; }
.build-panel .tint input.unset { opacity: 0.35; }
.build-panel ul.parts { list-style: none; margin: var(--s1) 0; padding: 0; max-height: 11rem; overflow-y: auto; }
.build-panel ul.parts li { display: flex; gap: var(--s1); align-items: center; margin: 1px 0; }
.build-panel ul.parts .part { flex: 1; min-width: 0; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.build-panel ul.parts .part[aria-pressed=true] { font-weight: 600; }
.build-panel ul.parts .part.changed::after { content: ' (changed)'; font-weight: 400; opacity: .75; }
.build-panel ul.parts .hidden-part .part { opacity: .5; }
.build-panel ul.tree { max-height: 16rem; }
.build-panel ul.tree button:not(:hover):not(:focus-visible):not([aria-pressed=true]) { border-color: transparent; background: none; }
.build-panel ul.tree .more { flex: none; width: 1.6rem; padding: 0; text-align: center; }
.build-panel ul.tree .more:disabled { visibility: hidden; }
.build-panel ul.tree .of-model .part { font-style: italic; opacity: .85; }
.build-panel ul.tree .empty .part::before { content: '⛶ '; }
.build-panel ul.tree li.over { outline: 2px solid var(--build); outline-offset: -2px; border-radius: 4px; }
.build-panel .treebox .alone { display: none; margin: var(--s1) 0; padding: var(--s1) var(--s2); border: 1px dashed var(--build); border-radius: 4px; }
.build-panel .treebox.taking .alone { display: block; }
.build-panel .treebox .alone.over { background: var(--build); color: var(--bg); }
.build-room ul.removed { list-style: none; margin: var(--s1) 0; padding: 0; max-height: 14rem; overflow-y: auto; }
.build-room ul.removed li { display: flex; flex-wrap: wrap; gap: var(--s1) var(--s3); align-items: center; margin: var(--s1) 0; }
.build-panel .treebox input { width: 100%; box-sizing: border-box; }
.build-panel .path { display: flex; flex-wrap: wrap; align-items: center; gap: .1rem .3rem; }
.build-panel .path [aria-current] { font-weight: 600; }
.build-panel .part-one { border-left: 3px solid var(--accent); padding-left: var(--s2); margin: var(--s2) 0; }
.build-panel .part-one .trio { gap: .3rem .45rem; }
.build-panel .part-one .trio input { width: 5em; }
.build-panel .material { border-top: 1px solid var(--line); margin-top: var(--s2); padding-top: var(--s1); }
.build-panel .material > label { display: flex; align-items: center; gap: var(--s2); }
.build-panel .material > label > select, .build-panel .material > label > input { width: 11rem; max-width: 60%; margin-left: auto; }
.build-panel .material input[type=color] { width: 2.8rem; height: 1.8rem; padding: 2px; }
.build-panel .material input.unset { opacity: 0.35; }
.build-panel .material output { width: 2.4rem; text-align: right; }
.build-panel .foot { position: sticky; bottom: 0; display: flex; flex-wrap: wrap; gap: var(--s2); margin: var(--s2) calc(-1 * var(--s3)) 0; padding: var(--s2) var(--s3); background: var(--surface); border-top: 1px solid var(--line); }
.build-panel .foot .danger { margin-left: auto; }
.build-panel label { display: block; margin: .2rem 0; }
.build-panel input, .build-panel textarea { width: 100%; box-sizing: border-box; font: inherit; }
.build-panel .gate input[type=number], .build-panel .gate input[type=color] { width: 6em; }
.build-panel .gate input[type=range] { width: 14em; }
.build-panel .row { display: flex; flex-wrap: wrap; gap: .4rem; margin-top: .3rem; }
.build-panel ul.picked { list-style: none; display: flex; flex-wrap: wrap; gap: .3rem .5rem; margin: .4rem 0; padding: 0; max-height: 9rem; overflow: auto; }
.build-panel ul.picked li { border: 1px solid var(--line); border-radius: 4px; padding: .1rem .2rem .1rem .5rem; }
.build-panel .trio { display: flex; flex-wrap: wrap; gap: .3rem .6rem; align-items: center; margin: .2rem 0; }
.build-panel .trio label { display: inline-flex; gap: .3rem; align-items: center; margin: 0; }
.build-panel .trio input { width: 5.5em; }
.build-panel table.all { width: 100%; border-collapse: collapse; font-size: var(--t-xs); }
.build-panel table.all th { text-align: left; font-weight: 400; color: var(--dim); padding: .1rem .6rem .1rem 0; vertical-align: top; white-space: nowrap; }
.build-panel table.all td { overflow-wrap: anywhere; user-select: text; }
.space-3d .stood { position: absolute; inset: 0; z-index: 0; isolation: isolate; overflow: hidden; pointer-events: none; }
.space-3d .stood .stands { position: absolute; left: 0; top: 0; z-index: 1; width: 23rem; box-sizing: border-box; transform-origin: 0 0; display: flex; flex-direction: column; pointer-events: auto; background: var(--surface); border: 1px solid var(--line); border-radius: 12px; box-shadow: 0 4px 24px rgba(0, 0, 0, .5); overflow: hidden; }
.space-3d .stood .stands:focus { outline: 2px solid var(--accent); outline-offset: -2px; }
.space-3d .stood .stands.held { border-color: var(--build); cursor: grabbing; user-select: none; }
.space-3d .stood .top { display: flex; align-items: center; gap: var(--s1); padding: var(--s1) var(--s2) var(--s1) var(--s3); border-bottom: 1px solid var(--line); cursor: grab; touch-action: none; user-select: none; }
.space-3d .stood .top h3 { flex: 1 1 auto; margin: 0; font-size: var(--t-md); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.space-3d .stood .top button { flex: none; margin: 0; width: 1.8rem; height: 1.8rem; padding: 0; border-radius: 50%; line-height: 1; }
.space-3d .stood .top .pin[aria-pressed="true"] { background: var(--build); border-color: var(--build); }
.space-3d .stood .top .cross { font-size: 1.1rem; }
.space-3d .stood .build-panel, .world:fullscreen .space-3d .stood .build-panel, .world.full .space-3d .stood .build-panel { flex: 0 1 auto; min-height: 0; max-height: none; margin: 0; border-left: 0; overflow-y: auto; overscroll-behavior: contain; }
.space-3d .stood .build-panel > h3 { display: none; }
.space-3d .stood .build-panel > h3 + p { margin: 0 0 var(--s2); }
.space-3d .stood i { position: absolute; left: 0; top: 0; height: 0; border-top: 2px dashed var(--build); opacity: .8; transform-origin: 0 0; }
.space-3d .stood i[hidden] { display: none; }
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
.space-3d .fps { position: absolute; top: .3rem; right: .5rem; padding: .1rem .4rem; border-radius: .3rem; font-size: 1rem; font-variant-numeric: tabular-nums; color: #e6edf3; background: rgba(0, 0, 0, .6); pointer-events: none; }
.space-3d .fps:empty { display: none; }
.space-3d .bench { position: absolute; left: .5rem; right: .5rem; bottom: .5rem; max-height: 80%; overflow: auto; padding: .5rem; background: var(--bg); opacity: .95; border-radius: 4px; }
.space-3d .bench pre { margin: 0 0 .4rem; font-size: .75rem; white-space: pre; overflow-x: auto; }
.space-3d .by { position: absolute; left: .5rem; bottom: .3rem; margin: 0; padding: .1rem .4rem; font-size: .85rem; background: var(--bg); opacity: .85; }
/* (on a phone held upright, above the drawer's tab) */
@media (orientation: portrait) { .world.drawn:not(.windowed) .space-3d .by { bottom: calc(max(.6rem, env(safe-area-inset-bottom)) + 2.6rem); max-width: calc(100% - 1rem); box-sizing: border-box; } }
/* a game at an arcade's terminal (web/arcade_play.js), over the whole page */
.game-view { position: fixed; inset: 0; z-index: 90; display: flex; flex-direction: column; background: #000; }
/* (hidden, not gone: its frame keeps its size, and the game its place) */
.game-view.away { visibility: hidden; pointer-events: none; }
.game-bar { display: flex; justify-content: space-between; align-items: center; gap: var(--s2); padding: 2px var(--s2); font-size: .85rem; color: var(--fg); background: var(--bg); }
.game-view .game-frame { flex: 1 1 0; min-height: 0; width: 100%; border: 0; display: block; }
.game-view .game-watched { flex: 1 1 0; min-height: 0; width: 100%; object-fit: contain; display: block; background: #000; }
.game-still { display: block; width: min(100%, 480px); aspect-ratio: 16 / 9; object-fit: cover; border: 1px solid var(--line); }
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
<button type="button" id="map-debug" aria-pressed="false" title="The Debug view, in 2D and 3D: the wires, each named, who made each model, and in 3D each thing's box and name in place of its model">Debug</button>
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
<div id="menu-2d"><h3>The map</h3><div class="menu-tools"><button type="button" id="map-wires" aria-pressed="false" title="Show the room's connections: each thing a node drives wired to the room's node interface, in its node's colour, and players' chairs to their game in gold (always shown at Debug)">Wires</button></div></div>
<div id="menu-3d" hidden><h3>The 3D view</h3><div id="menu-tools" class="menu-tools"></div></div>
<details id="room-sound" class="room-sound" hidden><summary>Room sound</summary>
<div id="room-sound-ctl"></div></details>
<details class="menu-help"><summary>How to move</summary><div id="menu-help-3d"></div>${MapHint}${opts.help ?? ''}</details>
${opts.menu ?? ''}</div></details>
</div>
<p id="place-sound" class="place-sound warn" role="status" hidden></p>
<div class="world-main">
<div class="world-view">
<div id="page-new" class="page-new" role="status" hidden></div>
<div id="map-stage" class="map-stage">
<div id="build-bar" class="build-bar" hidden><p class="said" id="build-said" role="status"></p>
<div class="build-groups">
<span class="bgroup" role="group" aria-labelledby="bg-add"><span class="blabel" id="bg-add">Add</span><span id="build-kinds" class="tools"></span></span>
<span class="bgroup" id="build-gear-group" role="group" aria-labelledby="bg-gear" hidden><span class="blabel" id="bg-gear">Tools</span><span id="build-gear" class="tools"></span></span>
<span class="bgroup" role="group" aria-labelledby="bg-change"><span class="blabel" id="bg-change">Change</span><span id="build-tools" class="tools"></span></span>
<span class="bgroup bend"><button type="button" id="build-undo">Undo</button><button type="button" id="build-redo">Redo</button><button type="button" id="build-conflicts" hidden>Conflicts</button>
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
<div id="drawer" class="drawer" hidden>
<button type="button" id="drawer-tab" class="drawer-tab" aria-expanded="false" aria-controls="drawer-panel"><span class="pull"></span><span id="drawer-new" class="new" hidden></span></button>
<div id="drawer-panel" class="drawer-panel" hidden>
<div class="drawer-head"><div class="drawer-parts" role="tablist" aria-label="The panel">
<button type="button" role="tab" aria-controls="drawer-body" data-part="chat">Chat</button>
<button type="button" role="tab" aria-controls="drawer-body" data-part="map">Map</button>
<button type="button" role="tab" aria-controls="drawer-body" data-part="here">Here</button>
<button type="button" role="tab" aria-controls="drawer-body" data-part="controls">Controls</button></div>
<label class="drawer-pin" title="Keep the panel open, the view in the space that's left"><input type="checkbox" id="drawer-pin"> Window</label></div>
<div id="drawer-body" class="drawer-body" role="tabpanel" aria-label="The part chosen"></div>
</div>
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

//  the map's own files, in the order they are run (web/pages/map.js)
export const MapFiles = [
    'map.js', 'map_state.js', 'map_draw.js', 'map_panels.js', 'map_place.js',
    'map_drawer.js', 'map_move.js', 'map_build.js', 'map_model.js', 'map_tree.js', 'map_under.js', 'map_stood.js', 'map_inspect.js', 'map_typing.js', 'map_paint.js', 'map_update.js', 'map_live.js', 'map_voice.js',
];
const mapScript = (pageVersion: string) => pageScript(['room_sound.js', ...MapFiles], {
    pageVersion,
    spaceVersion: Protocols.space.version,
    simplifiedNote: SimplifiedNote,
    kindSizes: KindSizes,
    maxAnchors: MaxAnchors,
    colours: Colours,
    grabAhead: GrabAhead,
});
//  What the hub has of the map's page: its scripts, those the views run, and
//  this file (its frame and styles). A page open across an update asks for it
//  on connecting again, and says so if it's another (map_update.js)
export const PageVersionPath = '/space/page-version';
export const PageVersion = createHash('sha256')
    .update(scriptsVersion())
    .update(mapScript(''))
    .update(readFileSync(new URL(import.meta.url)))
    .digest('hex')
    .slice(0, 16);
export const MapScript = mapScript(PageVersion);
