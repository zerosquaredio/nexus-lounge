//  The pages' scripts are each one function, its helpers declared inside
//  it. A variable named as one of them replaces it when the line runs, and
//  everything that calls it then fails (the map's words(), replaced by the
//  spoken lines' own words = null, stopped rooms being drawn). So no
//  script's variable may share a name with one of its functions.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ChatScript } from '../src/chat_page.ts';
import { ListenScript } from '../src/listen_page.ts';
import { MapScript } from '../src/map_page.ts';
import { WhoScript } from '../src/moderation_page.ts';
import { PlacesScript } from '../src/places_page.ts';

//  The script's own functions and variables, at its top level (four spaces in)
function names(script: string): { functions: Set<string>; variables: Set<string> } {
    const functions = new Set([...script.matchAll(/^ {4}function (\w+)\(/gm)].map(m => m[1]!));
    const variables = new Set<string>();
    for (const m of script.matchAll(/^ {4}var ([^;]+);/gm)) {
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
    for (const [name, script] of [
        ['map', MapScript],
        ['chat', ChatScript],
        ['listening page', ListenScript],
        ['people panel', WhoScript],
        ['your places and everyone', PlacesScript],
    ] as const) {
        it(`names no variable in the ${name}'s script as one of its functions`, () => {
            const { functions, variables } = names(script);
            assert.ok(functions.size > 3 && variables.size > 3, 'read');
            assert.deepEqual([...functions].filter(f => variables.has(f)), []);
        });
    }

    it('would have caught the map losing words()', () => {
        const { functions, variables } = names('(function () {\n    function words(k) { return k; }\n    var a = 1, words = null, b = { words: 2 };\n    function x() {}\n    function y() {}\n    function z() {}\n    var c, d, e;\n})();');
        assert.deepEqual([...functions].filter(f => variables.has(f)), ['words']);
    });
});
