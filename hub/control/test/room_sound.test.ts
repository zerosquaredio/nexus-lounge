import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MapScript, mapPane } from '../src/map_page.ts';
import { PlacesScript, placesBody } from '../src/places_page.ts';
import { RoomSoundCss } from '../src/room_sound.ts';

const RoomSoundJs = readFileSync(new URL('../web/pages/room_sound.js', import.meta.url), 'utf8');

describe('the room-sound control (H44, ui_audit.md voice bar item 3)', () => {
    it('is one control, on the map’s Menu and on All places alike', () => {
        assert.doesNotThrow(() => new Function(RoomSoundJs));
        assert.match(RoomSoundJs, /function roomSoundControl\(name, send\)/);
        for (const script of [MapScript, PlacesScript]) {
            assert.ok(script.includes(RoomSoundJs), 'carried in the script');
            assert.match(script, /roomSoundControl\(/);
        }
        const pane = mapPane('');
        assert.match(pane, /<details id="room-sound" class="room-sound" hidden><summary>Room sound<\/summary>\n<div id="room-sound-ctl"><\/div><\/details>/);
        assert.ok(pane.includes(RoomSoundCss));
        assert.ok(placesBody(false, '').includes(RoomSoundCss));
        //  the old forms gone
        assert.doesNotMatch(pane, /room-sound-volume|room-sound-form/);
        assert.doesNotMatch(PlacesScript, /'As it is'|'Set its sound'/);
        //  says what it does: set for everyone, back to normal
        assert.match(RoomSoundJs, /'Set for everyone here'/);
        assert.match(RoomSoundJs, /'Back to normal'/);
    });
});

describe("the 2D map's words on a small screen (H44, ui_audit.md item 5)", () => {
    it('scales them by the map’s own scale, within limits', () => {
        const pane = mapPane('');
        assert.match(pane, /\.map text \{ fill: var\(--fg\); font: calc\(13px \* var\(--mt, 1\)\)/);
        assert.doesNotMatch(pane, /\.map [^{\n]*text[^{\n]*\{[^}\n]*font-size: \d+px/, 'every size in the map scaled');
        assert.match(MapScript, /Math\.min\(2\.6, Math\.max\(1, 0\.95 \* W \/ w\)\)/);
    });
});
