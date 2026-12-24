//  One control for a place's own sound (build_voice.md §2f; ui_audit.md,
//  the voice bar's item 3): everyone's voices there at a volume, or off
//  (text only), for how long; the same on the map's Menu and on All places.
//  Pages put RoomSoundCss in their style, and web/pages/room_sound.js before
//  their script, which then has roomSoundControl(name, send).

export const RoomSoundCss = `.room-sound-ctl p { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s1) var(--s2); margin: var(--s1) 0; }
.room-sound-ctl label { display: inline-flex; align-items: center; gap: var(--s1); margin: 0; }
.room-sound-ctl input[type=range] { width: 9rem; }
.room-sound-ctl output { min-width: 3.5em; color: var(--dim); }
.room-sound-ctl button { margin: 0; }
.room-sound-ctl .said:empty { display: none; }`;
