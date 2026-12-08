//  A small robot cat, the robot dog's program with a cat's words (the
//  board manifest walkthrough, build_board_manifest.md step 9). The dog's:
//  A small robot dog: the first mob (build_mobs.md §6), a live object
//  program for the Cyberspace Framework hub that moves about the places.
//
//  It wanders its rooms now and then, and naps when nobody is about. It
//  greets someone arriving, comes when called (from its room, or from the
//  next one: it trots over, a room at a time), sits when someone standing
//  by it pets it, and fetches a ball thrown for it (a ball that exists
//  only in its own state: it lands near the far side of the room from
//  whoever threw it, the dog runs to it, and on its next run runs it back
//  to them). Its keeper may set it following them, or tell it to stay.
//
//  It asks the hub to move it (move) and says what it does (emote); the
//  hub decides whether it may, so a move refused is simply not made, and
//  the next run sees where it really is.

import { Kind, parse, quote, Value } from './json';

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
@external('cyberspace', 'wake')
declare function host_wake(seconds: i32): void;
@external('cyberspace', 'move')
declare function host_move(ptr: usize, len: i32): void;
@external('cyberspace', 'emote')
declare function host_emote(ptr: usize, len: i32): void;
@external('cyberspace', 'log')
declare function host_log(ptr: usize, len: i32): void;

function send(f: (ptr: usize, len: i32) => void, s: string): void {
    const b = String.UTF8.encode(s);
    f(changetype<usize>(b), b.byteLength);
}
function setValues(json: string): void {
    send(host_values, json);
}
function keep(json: string): void {
    send(host_keep, json);
}
function refuse(why: string): void {
    send(host_refuse, why);
}
function move(json: string): void {
    send(host_move, json);
}
function emote(text: string): void {
    send(host_emote, text);
}
function log(line: string): void {
    send(host_log, line);
}

function str(v: Value | null): string {
    return v != null && v.isStr() ? v.str : '';
}
function truth(v: Value | null): bool {
    return v != null && v.kind == Kind.Bool && v.bool;
}

//  FNV-1a over a string, for its choices: the same moment and the same
//  people always choose the same
function hash(s: string, seed: u32): u32 {
    let h: u32 = 2166136261 ^ seed;
    for (let i = 0; i < s.length; i++) {
        h ^= <u32>s.charCodeAt(i);
        h *= 16777619;
    }
    return h;
}
function pick(n: i32, s: string, seed: u32): i32 {
    return n <= 0 ? 0 : <i32>(hash(s, seed) % <u32>n);
}

//  what it is doing, and how it feels
let doing = 'idle';
let mood = 'happy';
let since = '';
let following = false;
//  a thrown ball: where it lies, who threw it, and their name
let ball = '';
let thrower = '';
let throwerName = '';
//  who called it from another room, their name, the place they called
//  from, and how many runs it has gone looking
let caller = '';
let callerName = '';
let callerPlace = '';
let callTries = 0;
//  the most runs it looks for someone who called before giving up
const MaxCallTries = 6;

function restore(state: Value | null): void {
    if (state == null) return;
    const d = str(state.get('doing'));
    if (d.length > 0) doing = d;
    const m = str(state.get('mood'));
    if (m.length > 0) mood = m;
    since = str(state.get('since'));
    following = truth(state.get('following'));
    ball = str(state.get('ball'));
    thrower = str(state.get('thrower'));
    throwerName = str(state.get('throwerName'));
    caller = str(state.get('caller'));
    callerName = str(state.get('callerName'));
    callerPlace = str(state.get('callerPlace'));
    const tries = state.get('callTries');
    callTries = tries != null && tries.isNum() ? <i32>tries.num : 0;
}

function forgetCall(): void {
    caller = '';
    callerName = '';
    callerPlace = '';
    callTries = 0;
}

//  The exit of its place that leads to |place|, or ''
function wayTo(place: string, names: string[], tos: string[]): string {
    for (let i = 0; i < tos.length; i++) if (tos[i] == place) return names[i];
    return '';
}

function become(what: string, time: string): void {
    if (what != doing) {
        doing = what;
        since = time;
    }
}

//  The people in its place, by id and name
function people(world: Value | null, ids: string[], names: string[]): void {
    if (world == null) return;
    const here = world.get('here');
    if (here == null) return;
    for (let i = 0; ; i++) {
        const h = here.at(i);
        if (h == null) break;
        if (str(h.get('kind')) == 'person') {
            ids.push(str(h.get('id')));
            names.push(str(h.get('name')));
        }
    }
}

//  The exits of its place: their names, and where each leads
function exits(world: Value | null, names: string[], tos: string[]): void {
    if (world == null) return;
    const place = world.get('place');
    const list = place != null ? place.get('exits') : null;
    if (list == null) return;
    for (let i = 0; ; i++) {
        const e = list.at(i);
        if (e == null) break;
        names.push(str(e.get('name')));
        tos.push(str(e.get('to')));
    }
}

function approach(id: string): void {
    move('{"approach":' + quote(id) + '}');
}

//  A number in the place's frame, to a tenth of a metre
function metres(n: f64): string {
    return (Math.round(n * 10) / 10).toString();
}

//  [x, z] from the hub (metres from the middle, east and south), or none
function pair(v: Value | null, out: f64[]): bool {
    if (v == null) return false;
    const x = v.at(0);
    const z = v.at(1);
    if (x == null || z == null || !x.isNum() || !z.isNum()) return false;
    out[0] = x.num;
    out[1] = z.num;
    return true;
}

//  Where someone in its place stands, by id, if the hub said
function spotOf(world: Value | null, id: string, out: f64[]): bool {
    if (world == null) return false;
    const here = world.get('here');
    if (here == null) return false;
    for (let i = 0; ; i++) {
        const h = here.at(i);
        if (h == null) return false;
        if (str(h.get('id')) == id) return pair(h.get('at'), out);
    }
    return false;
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
    const action = all.get('action');
    const world = all.get('world');
    restore(all.get('state'));
    if (since.length == 0) since = time;

    const ids: string[] = [];
    const names: string[] = [];
    people(world, ids, names);
    const near = world != null ? str(world.get('near')) : '';
    const exitNames: string[] = [];
    const exitTos: string[] = [];
    exits(world, exitNames, exitTos);

    let wakeIn: i32 = ids.length > 0 ? 15 + pick(45, time, 1) : 180 + pick(120, time, 2);

    if (action != null) {
        const name = str(action.get('name'));
        const by = action.get('by');
        const byId = by != null ? str(by.get('id')) : '';
        const byName = by != null ? str(by.get('label')) : 'someone';
        //  where they called from (the hub says, for a mob)
        const byPlace = by != null ? str(by.get('place')) : '';
        let here = false;
        for (let i = 0; i < ids.length; i++) if (ids[i] == byId) here = true;
        if (name == 'pet') {
            //  they came to it: it stays, and sits
            become('sitting', time);
            mood = 'happy';
            emote('sits and curls its tail round its paws for ' + byName + '.');
        } else if (name == 'call') {
            mood = 'happy';
            if (here) {
                forgetCall();
                become('idle', time);
                approach(byId);
                emote('pads over to ' + byName + ', tail high.');
            } else {
                const way = wayTo(byPlace, exitNames, exitTos);
                if (way.length > 0) {
                    caller = byId;
                    callerName = byName;
                    callerPlace = byPlace;
                    callTries = 0;
                    become('wandering', time);
                    move('{"go":' + quote(way) + '}');
                    emote('twitches its ears and slinks off ' + (way == 'up' || way == 'down' ? way : 'to the ' + way) + '.');
                    wakeIn = 5;
                } else {
                    emote("twitches its ears, but can't tell where the call came from.");
                }
            }
        } else if (name == 'throw') {
            //  it lands near the far side of the room from the thrower (from
            //  the dog, if the hub doesn't say where they are): straight
            //  across the middle, a little to one side
            const size: f64[] = [30, 20];
            const place = world != null ? world.get('place') : null;
            if (place != null) pair(place.get('size'), size);
            const from: f64[] = [0, 0];
            if (!spotOf(world, byId, from) && world != null) pair(world.get('at'), from);
            let ux = -from[0];
            let uz = -from[1];
            let d = Math.sqrt(ux * ux + uz * uz);
            if (d < 1) {
                //  from the middle: any way at all
                const a = (<f64>pick(16, time + '|' + byId, 9) * Math.PI) / 8;
                ux = Math.cos(a);
                uz = Math.sin(a);
                d = 1;
            }
            ux /= d;
            uz /= d;
            //  out to four fifths of the way to the walls
            const hx = size[0] * 0.4;
            const hz = size[1] * 0.4;
            const reach = Math.min(Math.abs(ux) > 0.01 ? hx / Math.abs(ux) : 1e9, Math.abs(uz) > 0.01 ? hz / Math.abs(uz) : 1e9);
            const aside = <f64>(pick(5, time + '|' + byId, 3) - 2);
            const x = Math.max(-hx, Math.min(hx, ux * reach - uz * aside));
            const z = Math.max(-hz, Math.min(hz, uz * reach + ux * aside));
            ball = metres(x) + ',' + metres(z);
            thrower = byId;
            throwerName = byName;
            become('fetching', time);
            mood = 'happy';
            //  the hub throws it from the thrower's hand, and the dog runs
            //  to where everyone sees it land (build_places_physics.md)
            move('{"throw":{"from":' + quote(byId) + ',"to":[' + ball + ']},"fetch":true}');
            emote('pounces after the ball, batting it along.');
            wakeIn = 8;
        } else if (name == 'follow') {
            following = true;
            become('following', time);
            move('{"follow":true}');
            emote('winds round ' + byName + "'s ankles and follows.");
        } else if (name == 'stay') {
            following = false;
            become('idle', time);
            move('{"follow":false}');
            emote('settles down where it is, for now.');
        } else {
            refuse("The robot cat doesn't know that trick.");
            return;
        }
    } else if (world == null) {
        //  out of the world: it waits
        become('sleeping', time);
    } else if (ball.length > 0) {
        //  it has the ball: back to whoever threw it, if they're still here
        let there = false;
        for (let i = 0; i < ids.length; i++) if (ids[i] == thrower) there = true;
        if (there) {
            move('{"approach":' + quote(thrower) + ',"pace":"run"}');
            emote('saunters back to ' + throwerName + ' and leaves the ball at their feet.');
            become('sitting', time);
        } else {
            become('idle', time);
        }
        ball = '';
        thrower = '';
        throwerName = '';
    } else if (caller.length > 0) {
        //  going to whoever called it: up to them once there, else on its
        //  way (a room a minute, as the hub allows), until it gives up
        let there = false;
        for (let i = 0; i < ids.length; i++) if (ids[i] == caller) there = true;
        const placeOf = world.get('place');
        const at = placeOf != null ? str(placeOf.get('id')) : '';
        if (there) {
            approach(caller);
            emote('pads up to ' + callerName + ', tail high.');
            become('idle', time);
            forgetCall();
        } else if (callTries >= MaxCallTries || at == callerPlace) {
            //  gone by the time it got there, or it never found the way
            become('idle', time);
            forgetCall();
        } else {
            const way = wayTo(callerPlace, exitNames, exitTos);
            if (way.length > 0) move('{"go":' + quote(way) + '}');
            callTries++;
            wakeIn = 30;
        }
    } else if (following) {
        //  after its keeper, one room at a time
        const keeper = world.get('keeper');
        const place = keeper != null ? str(keeper.get('place')) : '';
        const placeOf = world.get('place');
        const here = placeOf != null ? str(placeOf.get('id')) : '';
        if (place.length > 0 && place != here) {
            for (let i = 0; i < exitTos.length; i++) {
                if (exitTos[i] == place) {
                    move('{"go":' + quote(exitNames[i]) + '}');
                    break;
                }
            }
        }
        become('following', time);
        wakeIn = 20;
    } else if (ids.length > 0) {
        //  someone about: a greeting for someone it isn't by, now and then
        let byPerson = false;
        for (let i = 0; i < ids.length; i++) if (ids[i] == near) byPerson = true;
        if (!byPerson) {
            const who = pick(ids.length, time, 4);
            approach(ids[who]);
            emote('blinks slowly at ' + names[who] + '.');
            become('idle', time);
            mood = 'happy';
        } else if (pick(4, time, 5) == 0 && exitNames.length > 0) {
            move('{"approach":' + quote('exit:' + exitNames[pick(exitNames.length, time, 6)]) + '}');
            emote('sniffs around the doorway.');
            mood = 'curious';
            become('wandering', time);
        }
    } else {
        //  nobody about: a wander, or a nap
        if (pick(3, time, 7) == 0 && exitNames.length > 0) {
            move('{"go":' + quote(exitNames[pick(exitNames.length, time, 8)]) + '}');
            become('wandering', time);
            mood = 'curious';
        } else {
            become('sleeping', time);
            mood = 'sleepy';
        }
    }

    setValues('{"doing":' + quote(doing) + ',"mood":' + quote(mood) + ',"since":' + quote(since) + '}');
    keep(
        '{"doing":' +
            quote(doing) +
            ',"mood":' +
            quote(mood) +
            ',"since":' +
            quote(since) +
            ',"following":' +
            (following ? 'true' : 'false') +
            ',"ball":' +
            quote(ball) +
            ',"thrower":' +
            quote(thrower) +
            ',"throwerName":' +
            quote(throwerName) +
            ',"caller":' +
            quote(caller) +
            ',"callerName":' +
            quote(callerName) +
            ',"callerPlace":' +
            quote(callerPlace) +
            ',"callTries":' +
            callTries.toString() +
            '}'
    );
    host_wake(wakeIn);
}
