//  A person's controls (build_places_physics.md, decisions 11 and 13): the
//  keys and controller inputs bound to the map's actions, kept on their
//  profile (schema 30) so they follow them to another device. The map's
//  script reads them from /me/controls.json; the Controls page sets them,
//  assigning by doing. Everything a browser sends is checked here.

import { HubError } from './errors.ts';
import { objOrNull as obj } from './input.ts';

export const KeyActions = ['forward', 'back', 'left', 'right', 'up', 'down', 'run', 'jump', 'use', 'configure', 'turnLeft', 'turnRight', 'sit', 'talk', 'labels', 'mic', 'chat',
    'fullscreen', 'firstPerson', 'fly', 'throw', 'wheel', 'neutral', 'happy', 'sad', 'angry', 'surprised', 'relaxed'] as const;
//  a controller's: its stick (or a flight stick's roll and pitch) and
//  throttle as axes, and the rest as buttons (or an axis past half way)
export const PadActions = ['moveX', 'moveY', 'turn', 'throttle', 'up', 'down', 'run', 'jump', 'use', 'configure'] as const;
export const Presets = ['controller', 'flight'] as const;

export interface PadBinding {
    axis?: number;
    button?: number;
    invert?: boolean;
    dead?: number;
    sens?: number;
}

export interface Controls {
    keys: Record<string, string[]>;
    //  by a controller's name (the Gamepad API's id), its own bindings
    pads: Record<string, Record<string, PadBinding>>;
    //  what an unknown controller (no standard layout) starts from
    preset: (typeof Presets)[number];
    dead: number;
}

export const DefaultControls: Readonly<Controls> = {
    keys: {
        forward: ['KeyW', 'ArrowUp'],
        back: ['KeyS', 'ArrowDown'],
        left: ['KeyA', 'ArrowLeft'],
        right: ['KeyD', 'ArrowRight'],
        up: ['Space'],
        down: ['KeyC'],
        run: ['ShiftLeft', 'ShiftRight'],
        jump: ['Space'],
        use: ['KeyE'],
        //  the secondary use (the owner's, 2026-12-21): what one stands by,
        //  its status and settings in a window (a right-click's, in 3D)
        configure: ['KeyF'],
        //  turning on the spot (facing.md): < and >, as VRChat's (the
        //  owner's, 2026-12-18: R is the face wheel's, as VRChat's menu)
        turnLeft: ['Comma'],
        turnRight: ['Period'],
        //  sitting on what's near, or up again (H43 step c)
        sit: ['KeyX'],
        //  held, the mic on while voice is (build_voice.md §2a)
        talk: ['KeyZ'],
        //  the labels in the views: All, Nearby, People only, Off, in turn
        labels: ['KeyL'],
        //  the mic on or off, while voice is (Resonite's M)
        mic: ['KeyM'],
        //  to the chat's text box (VRChat's Y)
        chat: ['KeyY', 'Enter'],
        //  the view's own (the owner's, 2026-12-21): full screen (either
        //  view), and in 3D first person and a throw (held: the longer, the
        //  harder)
        fullscreen: ['KeyV'],
        firstPerson: ['KeyP'],
        //  while building in 3D: the view flies by itself, or is one's own
        fly: ['KeyG'],
        throw: ['KeyT'],
        //  faces and emoji (build_avatars.md): the wheel, as VRChat's menu
        //  on R, and the faces by number (Shift and F1 to F6 as well, fixed)
        wheel: ['KeyR'],
        neutral: ['Digit0'],
        happy: ['Digit1'],
        sad: ['Digit2'],
        angry: ['Digit3'],
        surprised: ['Digit4'],
        relaxed: ['Digit5'],
    },
    pads: {},
    preset: 'controller',
    dead: 0.15,
};

const MaxKeys = 4;
const MaxPads = 4;
//  so that, URL-encoded, it fits the site's 8 KB form
export const MaxControlsBytes = 3000;
//  KeyboardEvent.code: letters, digits and names, as browsers give them
const CodeRe = /^[A-Za-z0-9]{1,24}$/;

//  |raw|, a person's controls as JSON text, checked; throws a HubError
//  saying what's wrong
export function controlsOf(raw: string): Controls {
    const bad = (why: string) => new HubError('bad-controls', `Those controls can't be kept: ${why}`);
    if (Buffer.byteLength(raw) > MaxControlsBytes) {
        throw bad('too long');
    }
    let v: unknown;
    try {
        v = JSON.parse(raw);
    } catch {
        throw bad("they aren't JSON");
    }
    const c = obj(v);
    if (!c) {
        throw bad('not an object');
    }
    const keysIn = obj(c.keys);
    if (!keysIn) {
        throw bad('no keys');
    }
    const keys: Record<string, string[]> = {};
    for (const action of KeyActions) {
        const list = keysIn[action];
        if (undefined === list) {
            //  an action added since they were saved: its default keys,
            //  but those they've given another action (filled in below)
            continue;
        }
        if (!Array.isArray(list) || list.length > MaxKeys || !list.every(k => 'string' === typeof k && CodeRe.test(k))) {
            throw bad(`${action} takes up to ${MaxKeys} keys`);
        }
        keys[action] = [...new Set(list as string[])];
    }
    const taken = new Set(Object.values(keys).flat());
    for (const action of KeyActions) {
        keys[action] ??= (DefaultControls.keys[action] ?? []).filter(k => !taken.has(k));
    }
    const pads: Controls['pads'] = {};
    const padsIn = obj(c.pads ?? {});
    if (!padsIn || Object.keys(padsIn).length > MaxPads) {
        throw bad(`up to ${MaxPads} controllers`);
    }
    for (const [id, bindings] of Object.entries(padsIn)) {
        const b = obj(bindings);
        if (!b || id.length > 120 || /[\u0000-\u001f]/.test(id)) {
            throw bad("a controller's name or bindings");
        }
        const out: Record<string, PadBinding> = {};
        for (const [action, raw] of Object.entries(b)) {
            const x = obj(raw);
            if (!(PadActions as readonly string[]).includes(action) || !x) {
                throw bad(`"${action.slice(0, 20)}" isn't a controller's action`);
            }
            const whole = (n: unknown) => 'number' === typeof n && Number.isInteger(n) && n >= 0 && n < 64;
            const binding: PadBinding = {};
            if (undefined !== x.axis) {
                if (!whole(x.axis)) {
                    throw bad('an axis is 0 to 63');
                }
                binding.axis = x.axis as number;
            }
            if (undefined !== x.button) {
                if (!whole(x.button)) {
                    throw bad('a button is 0 to 63');
                }
                binding.button = x.button as number;
            }
            if ((undefined === binding.axis) === (undefined === binding.button)) {
                throw bad('each action is one axis or one button');
            }
            if (undefined !== x.invert) {
                binding.invert = true === x.invert;
            }
            for (const [k, lo, hi] of [
                ['dead', 0, 0.9],
                ['sens', 0.1, 5],
            ] as const) {
                const n = x[k];
                if (undefined !== n) {
                    if ('number' !== typeof n || !Number.isFinite(n) || n < lo || n > hi) {
                        throw bad(`${k} is from ${lo} to ${hi}`);
                    }
                    binding[k] = n;
                }
            }
            out[action] = binding;
        }
        pads[id] = out;
    }
    const preset = undefined === c.preset ? 'controller' : c.preset;
    if (!(Presets as readonly unknown[]).includes(preset)) {
        throw bad('the preset is controller or flight');
    }
    const dead = undefined === c.dead ? DefaultControls.dead : c.dead;
    if ('number' !== typeof dead || !Number.isFinite(dead) || dead < 0 || dead > 0.9) {
        throw bad('the dead zone is from 0 to 0.9');
    }
    return { keys, pads, preset: preset as Controls['preset'], dead };
}
