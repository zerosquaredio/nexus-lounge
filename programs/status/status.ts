//  Whether a web page answers: a live object program for the Cyberspace
//  Framework hub, of the shared `status` type (build_value_types.md §2.1).
//
//  Its input is the page, { "url": "https://example.org/" }, on a site its
//  manifest names (and the hub running it allows). Each update takes two
//  steps. The first asks the hub to fetch the page; the next turns the
//  reply into the object's values: "Up" (good) for any answer below 400,
//  "Down: HTTP 503" (bad) for an error, "No answer" (bad) when there was
//  none in time. It keeps how things stood and since when, so `since` is
//  when that last changed.

import { Kind, parse, quote, Value } from './json';

@external('cyberspace', 'input_len')
declare function input_len(): i32;
@external('cyberspace', 'input_read')
declare function input_read(ptr: usize): void;
@external('cyberspace', 'fetch')
declare function host_fetch(ptr: usize, len: i32): i32;
@external('cyberspace', 'values')
declare function host_values(ptr: usize, len: i32): void;
@external('cyberspace', 'keep')
declare function host_keep(ptr: usize, len: i32): void;
@external('cyberspace', 'log')
declare function host_log(ptr: usize, len: i32): void;

function fetch(url: string): i32 {
    const b = String.UTF8.encode(url);
    return host_fetch(changetype<usize>(b), b.byteLength);
}
function setValues(json: string): void {
    const b = String.UTF8.encode(json);
    host_values(changetype<usize>(b), b.byteLength);
}
function keep(json: string): void {
    const b = String.UTF8.encode(json);
    host_keep(changetype<usize>(b), b.byteLength);
}
function log(line: string): void {
    const b = String.UTF8.encode(line);
    host_log(changetype<usize>(b), b.byteLength);
}

function num(v: Value | null): f64 {
    return v != null && v.isNum() ? v.num : NaN;
}
function str(v: Value | null): string {
    return v != null && v.isStr() ? v.str : '';
}

//  What the program remembers between steps
class State {
    url: string = ''; //     the page it checks
    state: string = ''; //   'good', 'bad', 'neutral', or '' before the first
    since: string = ''; //   when |state| began
    pending: bool = false; // whether the last step asked for the page

    static from(v: Value | null): State {
        const s = new State();
        if (v == null) return s;
        s.url = str(v.get('url'));
        s.state = str(v.get('state'));
        s.since = str(v.get('since'));
        const p = v.get('pending');
        s.pending = p != null && p.kind == Kind.Bool && p.bool;
        return s;
    }

    json(): string {
        return (
            '{"url":' + quote(this.url) + ',"state":' + quote(this.state) + ',"since":' + quote(this.since) +
            ',"pending":' + (this.pending ? 'true' : 'false') + '}'
        );
    }
}

//  The values for how things stand now, |since| moving only when the state
//  changes
function report(s: State, text: string, state: string, now: string): void {
    if (s.state != state || s.since.length == 0) {
        s.state = state;
        s.since = now;
    }
    setValues('{"text":' + quote(text) + ',"state":' + quote(state) + ',"since":' + quote(s.since) + '}');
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
    const input = all.get('input');
    const now = str(all.get('time'));
    const s = State.from(all.get('state'));
    const replies = all.get('replies');
    const reply = replies != null ? replies.at(0) : null;

    const url = input != null ? str(input.get('url')).trim() : '';
    if (!url.startsWith('https://') || url.length > 500) {
        log('the input names no page: give { "url": "https://…" }');
        return;
    }
    //  a new page: forget how the old one stood
    if (url != s.url) {
        s.url = url;
        s.state = '';
        s.since = '';
        s.pending = false;
    }

    //  the reply to what the last step asked for
    if (s.pending && reply != null) {
        s.pending = false;
        const status = num(reply.get('status'));
        if (isNaN(status) || status <= 0) {
            report(s, 'No answer', 'bad', now);
        } else if (status < 400) {
            report(s, 'Up', 'good', now);
        } else {
            report(s, 'Down: HTTP ' + (<i32>status).toString(), 'bad', now);
        }
        keep(s.json());
        return;
    }

    //  a new update: ask for the page
    if (fetch(url) >= 0) {
        s.pending = true;
    } else {
        s.pending = false;
        log('the hub refused to fetch ' + url + ': its site must be in the manifest and allowed by the hub');
        report(s, 'Not allowed to check this site', 'neutral', now);
    }
    keep(s.json());
}
