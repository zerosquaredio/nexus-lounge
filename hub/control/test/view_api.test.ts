//  The view API (build_view_host.md, H42 step 1): what a view of the world
//  may ask of its page, written down in one place; the hub's own 3D view
//  given that alone, and using nothing else

import { MapScript } from '../src/map_page.ts';
import { TakesMs } from '../src/world.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
// @ts-expect-error: a browser script, plain JavaScript without types
import { Covers, takenAt } from '../web/space_taken.js';
// @ts-expect-error: a browser script, plain JavaScript without types
import { ViewApiVersion as Version, ViewCallNames as Names, viewApi as api0 } from '../web/view_api.js';

const ViewApiVersion = Version as string;
const ViewCallNames = Names as string[];
const viewApi = api0 as (page: Record<string, unknown>) => Record<string, unknown>;

import { HostScripts, ViewerScripts } from '../src/model_files.ts';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('the view API', () => {
    it('is everything the 3D view asks of its page, and nothing it doesn\'t', () => {
        //  the view and its parts (space_*.js), each part's |v| being the view
        const view = ViewerScripts.filter(n => n.startsWith('space_'))
            .map(n => read(`../web/${n}`))
            .filter(t => /class View3D |constructor\(v\) \{/.test(t))
            .join('\n');
        //  as this.map (or view.map) in the view, and as map where it arrives
        //  by that name: start() and the view's constructor
        const between = (from: string, end: string) => view.slice(view.indexOf(from), view.indexOf(end, view.indexOf(from)));
        const start = between('export function start(box, map)', '\n}\n');
        const made = between('constructor(box, map) {', '\n    }\n');
        const used = new Set(
            [...view.matchAll(/\b(?:this|view|this\.v)\.map\.(\w+)/g), ...start.matchAll(/(?<![.\w$])map\.(\w+)/g), ...made.matchAll(/(?<![.\w$])map\.(\w+)/g)].map(m => m[1]!)
        );
        const missing = [...used].filter(n => !ViewCallNames.includes(n));
        assert.deepEqual(missing, [], 'the 3D view asks for calls the API lacks');
        const unused = ViewCallNames.filter(n => !used.has(n));
        assert.deepEqual(unused, [], 'the API has calls no view uses');
        //  the page's object reaches the view only by its constructor, kept as this.map
        assert.match(start, /new View3D\(box, map\)/);
        assert.doesNotMatch(view, /window\.hubMap/, 'the 3D view reaches past the API');
    });

    it('is given to the 3D view by the map page, which has every call', () => {
        const page = MapScript;
        assert.match(page, /m\.start\(box3d, ms\[1\]\.viewApi\(window\.hubMap\)\)/);
        const api = page.slice(page.indexOf('window.hubMap = {'), page.indexOf('var switchBox', page.indexOf('window.hubMap = {')));
        for (const name of ViewCallNames) {
            assert.match(api, new RegExp(`\\b${name}:`), `the map page lacks ${name}`);
        }
    });

    it('gives a view the API\'s calls alone, its values read as they are now, and leaves out what the page lacks', () => {
        let seen = 1;
        const page: Record<string, unknown> = {
            state: () => ({ entities: new Map() }),
            zone() {
                return this === page ? 'bound' : 'unbound';
            },
            coarse: false,
            holdMs: 450,
            //  the page's own, not the API's: not given
            controls: () => 'secret',
            inWorld: () => true,
            send: (kind: string) => (seen = kind.length),
        };
        const api = viewApi(page);
        assert.equal(api.version, ViewApiVersion);
        assert.ok(Object.isFrozen(api));
        assert.equal((api.zone as () => string)(), 'bound');
        (api.send as (k: string) => void)('walk');
        assert.equal(seen, 4);
        assert.equal(api.controls, undefined);
        assert.equal(api.inWorld, undefined);
        //  left out where the page hasn't it, so a view can tell
        assert.equal('isFull' in api, false);
        //  a value, read when asked
        assert.equal(api.coarse, false);
        page.coarse = true;
        assert.equal(api.coarse, true);
        assert.deepEqual(
            Object.keys(api).sort(),
            ['coarse', 'holdMs', 'send', 'state', 'version', 'zone']
        );
    });

    it("hosts others' views only as written: sandboxed without its own origin, fetching only the hub's files, keeping only a view's settings", () => {
        const host = read('../web/view_frame.js');
        const code = host.split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
        assert.match(code, /frame\.setAttribute\('sandbox', 'allow-scripts allow-pointer-lock'\);/);
        assert.doesNotMatch(code, /allow-same-origin|allow-top-navigation|allow-popups|allow-forms|allow-modals/);
        assert.match(code, /frame\.setAttribute\('allow', 'fullscreen; xr-spatial-tracking; gamepad'\);/);
        //  what an act is, is its kind: a $type in its body is dropped (it
        //  won over the kind checked, and a view that only moves could build)
        assert.match(code, /const \{ \$type: _, \.\.\.body \} = /);
        assert.match(MapScript, /if \('\$type' !== k\) \{ m\[k\] = fields\[k\]; \}/);
        //  one fetch, of a hub file by hash, checked first
        assert.equal([...code.matchAll(/\bfetch\s*\(/g)].length, 1);
        assert.match(code, /const AssetRe = \/\^\\\/\(\?:assets\|node\\\/files\)\\\/\[0-9a-f\]\{64\}\$\/;/);
        assert.match(code, /if \('string' !== typeof url \|\| !AssetRe\.test\(url\)\) \{/);
        //  storage: a view's own settings, under its hash, and no more than allowed
        assert.deepEqual([...code.matchAll(/localStorage\.(\w+)\(([^,)]*)/g)].map(m => `${m[1]}(${m[2]})`), ['getItem(key)', 'setItem(key)']);
        assert.match(code, /const key = 'hub-view-saved:' \+ listing\.hash;/);
        assert.match(code, /if \(text\.length <= MostSaved\)/);
        //  acts checked against what its manifest declared, before the page sends them
        assert.match(code, /if \(!act \|\| !acts\.has\(act\)\) \{\s*post\(\{ type: 'refused'/);
    });

    it('are few, and the arcade\'s hold a game to its own frame: sandboxed, no page of the hub\'s, its saves small', () => {
        assert.deepEqual(HostScripts, ['view_frame.js', 'arcade_play.js', 'arcade_watch.js', 'screens_room.js']);
        const play = readFileSync(new URL('../web/arcade_play.js', import.meta.url), 'utf8');
        assert.match(play, /frame\.setAttribute\('sandbox', 'allow-scripts allow-pointer-lock'\);/);
        assert.doesNotMatch(play, /allow-same-origin|allow-top-navigation|allow-popups|innerHTML/);
        assert.match(play, /if \(kept\.length \+ \(text\?\.length \?\? 0\) <= 64 \* 1024\)/);
        //  it calls the hub's arcade, and nothing else
        assert.deepEqual([...new Set([...play.matchAll(/(?:post|sendBeacon)\('([^']+)'/g)].map(m => m[1]))].sort(), ['/space/arcade/keep', '/space/arcade/play', '/space/arcade/stop', '/space/arcade/story']);
        const room = readFileSync(new URL('../web/screens_room.js', import.meta.url), 'utf8');
        assert.doesNotMatch(room, /\bfetch\s*\(|localStorage|publishTrack|createElement/);
        //  watching one is a picture alone: it calls and runs nothing
        const watch = readFileSync(new URL('../web/arcade_watch.js', import.meta.url), 'utf8');
        assert.doesNotMatch(watch, /\bfetch\s*\(|localStorage|publishTrack|iframe|innerHTML|import\s*\(/);
    });
});

describe('being taken somewhere by a thing, as its taker sees it (space_taken.js)', () => {
    it('covers the view, stays covered till one is there, then opens; and gives it up if one never is', () => {
        assert.deepEqual(takenAt(0, null), { share: 0, hole: 0 });
        assert.ok(Covers * 1000 < TakesMs, 'covered before the hub moves one');
        assert.deepEqual(takenAt(2, null), { share: 1, hole: 0 });
        assert.deepEqual(takenAt(2, 0), { share: 1, hole: 0 });
        assert.ok(takenAt(2, 0.6)!.hole > 0.3);
        assert.equal(takenAt(2, 2), null);
        assert.ok(takenAt(5, null)!.hole > 0, 'opening again');
        assert.equal(takenAt(60, null), null);
    });
});
