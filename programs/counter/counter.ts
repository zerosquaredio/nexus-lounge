//  A counter people add to: a live object program for the Cyberspace
//  Framework hub, of the shared `counter` type (build_value_types.md §2.1),
//  and the first with actions (build_object_actions.md §2): `add` (an
//  amount, 1 if none is given) and `reset`.
//
//  It runs only when someone acts, and once when the hub takes it, for its
//  first values. Its input may name it and its unit:
//  { "label": "Visitors", "unit": "people" }. It keeps its count, so the
//  count holds between actions and across the hub's restarts. It refuses
//  to count past a billion either way, and to reset what is already 0, as
//  a program's own rules, which the hub can't know.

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

//  the furthest it counts either way
const Most: i64 = 1_000_000_000;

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
    const state = all.get('state');
    const action = all.get('action');

    let count: i64 = 0;
    const kept = state != null ? state.get('count') : null;
    if (kept != null && kept.isNum() && Math.abs(kept.num) <= <f64>Most) {
        count = <i64>kept.num;
    }

    if (action != null) {
        const name = str(action.get('name'));
        const args = action.get('args');
        if (name == 'add') {
            const amount = args != null ? args.get('amount') : null;
            const by: i64 = amount != null && amount.isNum() ? <i64>Math.trunc(amount.num) : 1;
            const next = count + by;
            if (next > Most || next < -Most) {
                refuse("The counter can't count that far.");
                return;
            }
            count = next;
        } else if (name == 'reset') {
            if (count == 0) {
                refuse('The counter is at 0 already.');
                return;
            }
            count = 0;
        } else {
            refuse("The counter doesn't know how to do that.");
            return;
        }
        const by = action.get('by');
        log(name + ' by ' + (by != null ? str(by.get('label')) : 'someone') + ': ' + count.toString());
    }

    let values = '{"value":' + count.toString();
    const label = input != null ? str(input.get('label')) : '';
    const unit = input != null ? str(input.get('unit')) : '';
    if (label.length > 0) values += ',"label":' + quote(label);
    if (unit.length > 0) values += ',"unit":' + quote(unit);
    setValues(values + '}');
    keep('{"count":' + count.toString() + '}');
}
