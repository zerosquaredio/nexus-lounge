//  A person's controls (controls.ts), and the Controls page's routes

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { controlsOf, DefaultControls } from '../src/controls.ts';
import { ControlsScript } from '../src/controls_page.ts';
import { Profiles } from '../src/profiles.ts';
import { testRegistry } from './helpers.ts';

const Ana = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';

describe("a person's controls", () => {
    it('are checked whole: keys, controllers by name, the preset and dead zone', () => {
        const c = controlsOf(
            JSON.stringify({
                keys: { forward: ['KeyI', 'KeyI'], back: [], jump: ['Space'] },
                pads: { 'Thrustmaster T.16000M': { moveX: { axis: 0 }, throttle: { axis: 3, invert: true, dead: 0.05 }, jump: { button: 1 } } },
                preset: 'flight',
                dead: 0.2,
            })
        );
        assert.deepEqual(c.keys.forward, ['KeyI'], 'once each');
        assert.deepEqual(c.keys.back, [], 'unbound');
        //  an action they were saved without (added since): its defaults
        assert.deepEqual(c.keys.turnLeft, ['Comma']);
        assert.deepEqual(c.keys.right, ['KeyD', 'ArrowRight']);
        assert.deepEqual(c.pads['Thrustmaster T.16000M']!.throttle, { axis: 3, invert: true, dead: 0.05 });
        assert.equal(c.preset, 'flight');
        const bad = (v: unknown) => assert.throws(() => controlsOf(JSON.stringify(v)), { code: 'bad-controls' });
        bad({});
        bad({ keys: { forward: ['Key W'] } });
        bad({ keys: { forward: ['a', 'b', 'c', 'd', 'e'] } });
        bad({ keys: {}, pads: { x: { fly: { axis: 0 } } } });
        bad({ keys: {}, pads: { x: { jump: { axis: 0, button: 1 } } } });
        bad({ keys: {}, pads: { x: { jump: { button: 99 } } } });
        bad({ keys: {}, pads: { x: { moveX: { axis: 0, sens: 50 } } } });
        bad({ keys: {}, preset: 'wheel' });
        bad({ keys: {}, dead: 2 });
        assert.throws(() => controlsOf('not json'), /aren't JSON/);
        assert.throws(() => controlsOf(JSON.stringify({ keys: {}, pads: { [`x${'y'.repeat(100)}`]: {} } }).padEnd(4000)), /too long/);
    });

    it('are kept on the profile, the defaults until saved and after a reset', () => {
        const registry = testRegistry();
        const profiles = new Profiles(registry.db);
        profiles.signedIn({ did: Ana, handle: 'ana.example' });
        assert.deepEqual(profiles.controls(Ana), DefaultControls);
        profiles.setControls(Ana, JSON.stringify({ keys: { jump: ['KeyJ'] }, preset: 'flight' }));
        assert.deepEqual(profiles.controls(Ana).keys.jump, ['KeyJ']);
        assert.equal(profiles.controls(Ana).preset, 'flight');
        assert.throws(() => profiles.setControls(Ana, '{"keys": 3}'), { code: 'bad-controls' });
        assert.deepEqual(profiles.controls(Ana).keys.jump, ['KeyJ'], 'unchanged by a bad save');
        profiles.setControls(Ana, null);
        assert.deepEqual(profiles.controls(Ana), DefaultControls);
    });

    it('L cycles the labels, for those whose saved controls came before it too', () => {
        assert.deepEqual(DefaultControls.keys.labels, ['KeyL']);
        const saved = { keys: { ...DefaultControls.keys }, pads: {}, preset: 'controller', dead: 0.15 } as Record<string, unknown>;
        delete (saved.keys as Record<string, unknown>).labels;
        assert.deepEqual(controlsOf(JSON.stringify(saved)).keys.labels, ['KeyL']);
        assert.match(ControlsScript, /labels: 'Labels: all, nearby, people only, or none, in turn'/);
    });

    it('takes keys as VRChat and Resonite do, where a browser allows, never giving an added action a key already in use (2026-12-18)', () => {
        const k = DefaultControls.keys;
        assert.deepEqual([k.turnLeft, k.turnRight, k.mic, k.chat], [['Comma'], ['Period'], ['KeyM'], ['KeyY', 'Enter']]);
        //  every default key bound once, but Space (up where one flies, else a jump)
        const all = Object.values(k).flat();
        assert.deepEqual(all.filter((c, i) => all.indexOf(c) !== i), ['Space']);
        //  saved before mic and chat came, with M and Y given to moving: kept theirs, and the added ones get what's free
        const saved = { keys: { ...k, forward: ['KeyY'], back: ['KeyM'] }, pads: {}, preset: 'controller', dead: 0.15 } as Record<string, unknown>;
        delete (saved.keys as Record<string, unknown>).mic;
        delete (saved.keys as Record<string, unknown>).chat;
        const c = controlsOf(JSON.stringify(saved));
        assert.deepEqual([c.keys.forward, c.keys.mic, c.keys.chat], [['KeyY'], [], ['Enter']]);
        assert.match(ControlsScript, /Comma: '< \(comma\)', Period: '> \(full stop\)'/);
    });

    it("has a page script that parses", () => {
        assert.doesNotThrow(() => new Function(ControlsScript));
    });
});
