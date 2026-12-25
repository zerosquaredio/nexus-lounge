//  The pages' scripts are each one function, its helpers declared inside
//  it. A variable named as one of them replaces it when the line runs, and
//  everything that calls it then fails (the map's words(), replaced by the
//  spoken lines' own words = null, stopped rooms being drawn). So no
//  script's variable may share a name with one of its functions.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ChatScript } from '../src/chat_page.ts';
import { ListenScript } from '../src/listen_page.ts';
import { MapFiles, MapScript } from '../src/map_page.ts';
import { WhoScript } from '../src/moderation_page.ts';
import { PlacesScript } from '../src/places_page.ts';
import { NodeUploadScript } from '../src/node_upload.ts';

//  The names scripts use that nothing declares: a script stops there when
//  it runs (a portal's window, waiting on a variable since taken out). As
//  the TypeScript compiler finds them, by script
function unknownNames(scripts: Record<string, string>): string[] {
    const dir = mkdtempSync(join(tmpdir(), 'page-names-'));
    try {
        const files = Object.entries(scripts).map(([name, script]) => {
            writeFileSync(join(dir, `${name}.js`), script);
            return `${name}.js`;
        });
        writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify({ compilerOptions: { allowJs: true, checkJs: true, noEmit: true, strict: false, types: [], moduleDetection: 'force', module: 'esnext', target: 'es2022', lib: ['es2022', 'dom', 'dom.iterable'] }, files }));
        const tsc = fileURLToPath(new URL('../node_modules/typescript/bin/tsc', import.meta.url));
        const out = spawnSync(process.execPath, [tsc, '-p', dir, '--pretty', 'false'], { encoding: 'utf8', cwd: dir });
        assert.equal(out.error, undefined);
        //  2304, 2552, 18004: cannot find a name (did you mean; as a shorthand)
        return out.stdout.split(/\r?\n/).filter(l => /error TS(2304|2552|18004):/.test(l));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

//  a page's own file, without what goes before it
const own = (...names: string[]) => names.map(n => readFileSync(new URL(`../web/pages/${n}.js`, import.meta.url), 'utf8')).join('');

//  The script's own functions and variables, at its top level (|within|: the
//  spaces it starts with, four inside its own function)
function names(script: string, within = 4): { functions: Set<string>; variables: Set<string> } {
    const functions = new Set([...script.matchAll(new RegExp(`^ {${within}}function (\\w+)\\(`, 'gm'))].map(m => m[1]!));
    const variables = new Set<string>();
    for (const m of script.matchAll(new RegExp(`^ {${within}}var ([^;]+);`, 'gm'))) {
        //  what's inside brackets (objects, calls) isn't a name being declared
        let flat = m[1]!;
        for (let before = ''; before !== flat; ) {
            before = flat;
            flat = flat.replace(/\([^()]*\)|\{[^{}]*\}|\[[^[\]]*\]/g, '');
        }
        for (const part of flat.split(',')) {
            const n = /^\s*(\w+)/.exec(part);
            if (n) {
                variables.add(n[1]!);
            }
        }
    }
    return { functions, variables };
}

describe("the pages' scripts", () => {
    for (const [name, script, within] of [
        ['map', own(...MapFiles.map(f => f.replace('.js', ''))), 0],
        ['chat', own('chat')],
        ['listening page', own('listen')],
        ['people panel', own('who')],
        ['your places and everyone', own('places')],
    ] as [string, string, number?][]) {
        it(`names no variable in the ${name}'s script as one of its functions`, () => {
            const { functions, variables } = names(script, within);
            assert.ok(functions.size > 3 && variables.size > 3, 'read');
            assert.deepEqual([...functions].filter(f => variables.has(f)), []);
        });
    }

    it('uses no name that nothing declares', () => {
        assert.deepEqual(unknownNames({ map: MapScript, chat: ChatScript, listen: ListenScript, who: WhoScript, places: PlacesScript, nodeUpload: NodeUploadScript }), []);
        assert.equal(unknownNames({ broken: '(function () { var a = gone[1]; })();' }).length, 1, 'would have caught it');
    });

    it('would have caught the map losing words()', () => {
        const { functions, variables } = names('(function () {\n    function words(k) { return k; }\n    var a = 1, words = null, b = { words: 2 };\n    function x() {}\n    function y() {}\n    function z() {}\n    var c, d, e;\n})();');
        assert.deepEqual([...functions].filter(f => variables.has(f)), ['words']);
    });
});
