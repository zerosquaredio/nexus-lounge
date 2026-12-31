//  The paint gun's colours on the page (web/pages/map_paint.js): what's typed
//  read as a colour, mixing and back, and the ones used last.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createContext, runInContext } from 'node:vm';

function page(kept: Record<string, string> = {}) {
    const c = createContext({
        Colours: { red: '#d33b3b', blue: '#3b7dd8' },
        localStorage: { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => void (kept[k] = v) },
        document: { addEventListener() {} },
    });
    runInContext(readFileSync(new URL('../web/pages/map_paint.js', import.meta.url), 'utf8'), c);
    return { kept, run: (code: string) => JSON.parse(runInContext(`JSON.stringify(${code}) ?? 'null'`, c)) };
}

test('a colour typed: by name, by code, or by its red, green and blue', () => {
    const { run } = page();
    for (const [typed, want] of [
        ['Red', '#d33b3b'],
        [' #D33B3B ', '#d33b3b'],
        ['d33b3b', '#d33b3b'],
        ['#fa0', '#ffaa00'],
        ['211, 59, 59', '#d33b3b'],
        ['211 59 59', '#d33b3b'],
        ['rgb(0,10,255)', '#000aff'],
        ['256, 0, 0', null],
        ['1, 2', null],
        ['plaid', null],
        ['constructor', null],
        ['', null],
    ]) {
        assert.equal(run(`paintRead(${JSON.stringify(typed)})`), want, String(typed));
    }
});

test('a colour mixed by hue, fullness and light comes back the same', () => {
    const { run } = page();
    for (const c of ['#000000', '#ffffff', '#808080', '#ff0000', '#00ff00', '#0000ff', '#d33b3b', '#3b7dd8', '#123456', '#fe01fd']) {
        assert.equal(run(`paintOfHsv(paintHsv('${c}'))`), c);
    }
});

test('the ten used last, newest first, each once; nothing broken by what else is kept there', () => {
    const { run, kept } = page();
    assert.deepEqual(run('paintsUsed()'), []);
    for (let i = 0; i < 12; i++) {
        run(`paintUsed('#0000${String(i).padStart(2, '0')}')`);
    }
    run("paintUsed('#000005')");
    const used = run('paintsUsed()');
    assert.deepEqual([used.length, used[0], used[1], new Set(used).size], [10, '#000005', '#000011', 10]);
    for (const bad of ['{', '{}', '["red", 5, null, "#123456"]']) {
        kept['hub-paint-colours'] = bad;
        assert.deepEqual(run('paintsUsed()'), bad.startsWith('[') ? ['#123456'] : []);
    }
});
