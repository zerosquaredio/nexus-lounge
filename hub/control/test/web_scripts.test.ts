//  The browser's scripts aren't compiled, so a name left out of an import
//  shows only when the view fails to start: every class one makes is
//  checked to be its own, imported, or the browser's.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const Web = new URL('../web/', import.meta.url);
//  classes the browser has and node hasn't
const Browser = new Set(['Audio', 'AudioContext', 'FileReader', 'Image', 'IntersectionObserver', 'MutationObserver', 'OffscreenCanvas', 'ResizeObserver', 'WebSocket', 'Worker', 'XMLHttpRequest', 'DOMParser', 'MediaStream', 'AudioWorkletNode', 'XRRigidTransform']);

describe("the browser's scripts", () => {
    for (const file of readdirSync(Web).filter(f => f.endsWith('.js'))) {
        it(`${file} makes nothing it hasn't imported`, () => {
            const code = readFileSync(new URL(file, Web), 'utf8')
                .replace(/^\s*\/\/.*$/gm, '')
                .replace(/'(?:[^'\\\n]|\\.)*'/g, "''");
            const known = new Set([...code.matchAll(/import\s*\{([^}]*)\}/g)].flatMap(m => m[1]!.split(',').map(n => n.trim().split(' as ').pop()!)));
            //  (and from one imported while running)
            for (const m of code.matchAll(/const\s*\{([^}]*)\}\s*=\s*await import\(/g)) {
                m[1]!.split(',').forEach(n => known.add(n.trim()));
            }
            for (const m of code.matchAll(/\b(?:class|const|let|var|function)\s+([A-Z]\w*)/g)) {
                known.add(m[1]!);
            }
            const missing = [...new Set([...code.matchAll(/\bnew ([A-Z]\w*)/g)].map(m => m[1]!))].filter(n => !known.has(n) && !Browser.has(n) && !(n in globalThis));
            assert.deepEqual(missing, []);
        });
    }
});
