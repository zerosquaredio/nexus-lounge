//  A page's own script, from its files in web/pages/: those files one after
//  another, sent as one, after what the hub knows and they need (|given|,
//  their |hubGiven|). Not modules: each is one function, run at once, or
//  declares what the next one uses. In a scope of their own, as a page may
//  have several of these.

import { readFileSync } from 'node:fs';

export function pageScript(files: readonly string[], given: Record<string, unknown> | null = null): string {
    return [
        '(function () {\n',
        ...(given ? [`var hubGiven = ${JSON.stringify(given)};\n`] : []),
        ...files.map(f => readFileSync(new URL(`../web/pages/${f}`, import.meta.url), 'utf8')),
        '})();\n',
    ].join('');
}
