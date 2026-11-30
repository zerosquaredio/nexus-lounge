//  A fishing pond people cast into: a live object program for the
//  Cyberspace Framework hub, and the first of a type its board defines
//  itself (build_board_types.md), fishing.type.json, rather than one of
//  the framework's shared types.
//
//  One action, `cast`. Each cast catches a fish, a boot or nothing, drawn
//  from the time and who cast; the fish are biting at dawn and dusk (UTC),
//  when fewer casts come up empty. It counts the fish caught, says the
//  last catch and who made it, and keeps the biggest. It runs only when
//  someone acts, and once when the hub takes it, for its first values.

import { parse, quote, Value } from './json';

@external('cyberspace', 'input_len')
declare function input_len(): i32;
@external('cyberspace', 'input_read')
declare function input_read(ptr: usize): void;
@external('cyberspace', 'values')
declare function host_values(ptr: usize, len: i32): void;
@external('cyberspace', 'keep')
declare function host_keep(ptr: usize, len: i32): void;
@external('cyberspace', 'refuse')
declare function host_refuse(ptr: usize, len: i32): void;
@external('cyberspace', 'log')
declare function host_log(ptr: usize, len: i32): void;

function setValues(json: string): void {
    const b = String.UTF8.encode(json);
    host_values(changetype<usize>(b), b.byteLength);
}
function keep(json: string): void {
    const b = String.UTF8.encode(json);
    host_keep(changetype<usize>(b), b.byteLength);
}
function refuse(why: string): void {
    const b = String.UTF8.encode(why);
    host_refuse(changetype<usize>(b), b.byteLength);
}
function log(line: string): void {
    const b = String.UTF8.encode(line);
    host_log(changetype<usize>(b), b.byteLength);
}

function str(v: Value | null): string {
    return v != null && v.isStr() ? v.str : '';
}
function num(v: Value | null): f64 {
    return v != null && v.isNum() ? v.num : 0;
}

//  FNV-1a over a string, for drawing a catch
function hash(s: string, seed: u32): u32 {
    let h: u32 = 2166136261 ^ seed;
    for (let i = 0; i < s.length; i++) {
        h ^= <u32>s.charCodeAt(i);
        h *= 16777619;
    }
    return h;
}
//  a share, 0 to just under 1, from a hash
function share(h: u32): f64 {
    return <f64>h / 4294967296.0;
}

//  what the pond holds, the weight each runs to (kg), and how often each
//  comes up of the casts that catch something
const Catches: string[] = ['trout', 'perch', 'pike', 'carp', 'eel', 'boot'];
const Least: f64[] = [0.3, 0.1, 1.0, 1.0, 0.5, 0.4];
const Most: f64[] = [3.0, 1.5, 12.0, 15.0, 4.0, 0.9];
const Odds: f64[] = [0.3, 0.3, 0.12, 0.12, 0.08, 0.08];

//  the hour of an ISO time, or -1
function hourOf(iso: string): i32 {
    if (iso.length < 13 || iso.charCodeAt(10) != 0x54) return -1;
    const a = iso.charCodeAt(11) - 0x30;
    const b = iso.charCodeAt(12) - 0x30;
    return a >= 0 && a <= 9 && b >= 0 && b <= 9 ? a * 10 + b : -1;
}
//  dawn and dusk, by the hub's clock
function biting(iso: string): bool {
    const h = hourOf(iso);
    return (h >= 5 && h < 8) || (h >= 17 && h < 20);
}
//  to a tenth of a kilogram
function tenth(x: f64): f64 {
    return Math.round(x * 10) / 10;
}

export function step(): void {
    const len = input_len();
    const buf = new ArrayBuffer(len);
    input_read(changetype<usize>(buf));
    const all = parse(String.UTF8.decode(buf));
    if (all == null) {
        log('the input is not JSON');
        return;
    }
    const time = str(all.get('time'));
    const state = all.get('state');
    const action = all.get('action');

    let caught = <i64>Math.max(0, Math.min(1e9, Math.trunc(num(state != null ? state.get('caught') : null))));
    let biggest = num(state != null ? state.get('biggest') : null);
    let biggestBy = state != null ? str(state.get('biggestBy')) : '';
    let last = state != null ? str(state.get('last')) : '';
    let lastWeight = num(state != null ? state.get('lastWeight') : null);
    let lastBy = state != null ? str(state.get('lastBy')) : '';
    let lastAt = state != null ? str(state.get('lastAt')) : '';

    if (action != null) {
        if (str(action.get('name')) != 'cast') {
            refuse("The pond doesn't know how to do that.");
            return;
        }
        const by = action.get('by');
        const who = by != null ? str(by.get('label')) : 'someone';
        const id = by != null ? str(by.get('id')) : '';
        const draw = share(hash(time + '|' + id, <u32>caught));
        //  fewer empty casts while they're biting
        const empty: f64 = biting(time) ? 0.2 : 0.5;
        last = 'nothing';
        lastWeight = 0;
        if (draw >= empty) {
            //  which, by the odds, from the rest of the draw
            let at = (draw - empty) / (1 - empty);
            let i = 0;
            while (i < Catches.length - 1 && at >= Odds[i]) {
                at -= Odds[i];
                i++;
            }
            last = Catches[i];
            const size = share(hash(time + '|' + id + '|size', <u32>caught));
            lastWeight = tenth(Least[i] + (Most[i] - Least[i]) * size * size);
            if (last != 'boot') {
                caught++;
                if (lastWeight > biggest) {
                    biggest = lastWeight;
                    biggestBy = who;
                }
            }
        }
        lastBy = who;
        lastAt = time;
        log(who + (last == 'nothing' ? ' catches nothing' : ' catches a ' + last + ' (' + lastWeight.toString() + ' kg)'));
    }

    let values = '{"caught":' + caught.toString() + ',"biting":' + (biting(time) ? 'true' : 'false');
    if (last.length > 0) {
        values += ',"last":' + quote(last) + ',"lastBy":' + quote(lastBy);
        if (last != 'nothing') values += ',"lastWeight":' + lastWeight.toString();
    }
    if (lastAt.length > 0) values += ',"lastAt":' + quote(lastAt);
    if (biggest > 0) values += ',"biggest":' + biggest.toString() + ',"biggestBy":' + quote(biggestBy);
    setValues(values + '}');
    keep(
        '{"caught":' +
            caught.toString() +
            ',"biggest":' +
            biggest.toString() +
            ',"biggestBy":' +
            quote(biggestBy) +
            ',"last":' +
            quote(last) +
            ',"lastWeight":' +
            lastWeight.toString() +
            ',"lastBy":' +
            quote(lastBy) +
            ',"lastAt":' +
            quote(lastAt) +
            '}'
    );
}
