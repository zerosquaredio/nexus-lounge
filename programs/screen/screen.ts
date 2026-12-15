//  A screen's program, run on a resource node (resource_node.md §1.2): the
//  first program a node runs itself. Each step it chooses which of the
//  node's words everyone in the room sees next, the same for all of them,
//  and does some work to show for it: it counts primes a little further,
//  its count shown on the screen's status line. Its fuel is what the
//  wire's pulses show.
//
//  Its input: { "words": [ ... ] }. It keeps where it is in the words and
//  in its count, so both go on across restarts. It asks to run again in a
//  few seconds.

import { parse, quote, Value } from './json';

@external('cyberspace', 'input_len')
declare function input_len(): i32;
@external('cyberspace', 'input_read')
declare function input_read(ptr: usize): void;
@external('cyberspace', 'values')
declare function host_values(ptr: usize, len: i32): void;
@external('cyberspace', 'keep')
declare function host_keep(ptr: usize, len: i32): void;
@external('cyberspace', 'wake')
declare function host_wake(seconds: i32): void;

function send(json: string, to: i32): void {
    const b = String.UTF8.encode(json);
    if (to == 0) host_values(changetype<usize>(b), b.byteLength);
    else host_keep(changetype<usize>(b), b.byteLength);
}

function num(v: Value | null, d: f64): f64 {
    return v != null && v.isNum() ? v.num : d;
}

//  how many numbers each step looks at, and how often it runs
const Chunk: i64 = 4000;
const Every: i32 = 6;
//  where it starts again: each step costs more as the numbers grow, and
//  near here one would run past its fuel
const Furthest: i64 = 10_000_000;

function isPrime(n: i64): bool {
    if (n < 2) return false;
    if (n % 2 == 0) return n == 2;
    for (let d: i64 = 3; d * d <= n; d += 2) {
        if (n % d == 0) return false;
    }
    return true;
}

export function step(): void {
    const len = input_len();
    const buf = new ArrayBuffer(len);
    input_read(changetype<usize>(buf));
    const all = parse(String.UTF8.decode(buf));
    if (all == null) return;
    const input = all.get('input');
    const state = all.get('state');
    const words = input != null ? input.get('words') : null;
    const n = words != null && words.items != null ? words.items!.length : 0;

    let at = <i32>num(state != null ? state.get('at') : null, -1);
    let upTo = <i64>num(state != null ? state.get('upTo') : null, 1);
    let found = <i64>num(state != null ? state.get('found') : null, 0);
    if (upTo >= Furthest) {
        upTo = 1;
        found = 0;
    }
    //  the work: the next numbers looked at
    const end = upTo + Chunk;
    for (let k = upTo + 1; k <= end; k++) {
        if (isPrime(k)) found++;
    }
    upTo = end;

    //  the next word, for everyone
    let show = '';
    if (n > 0) {
        at = (at + 1) % n;
        const w = words!.at(at);
        show = w != null && w.isStr() ? w.str : '';
    }
    send('{"show":' + quote(show) + ',"line":' + quote('PRIMES FOUND: ' + found.toString() + ' TO ' + upTo.toString()) + '}', 0);
    send('{"at":' + at.toString() + ',"upTo":' + upTo.toString() + ',"found":' + found.toString() + '}', 1);
    host_wake(Every);
}
