//  The protocol lexicons (lexicons/, a copy of the vision repo's:
//  scripts/sync_lexicons.sh), for tests to check real calls and messages
//  against, so the code and the published schemas can't drift apart
//  (build_versioned_interfaces.md decision 10).

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { Lexicons } from '@atproto/lexicon';

const root = join(import.meta.dirname, '..', 'lexicons');

function load(): Lexicons {
    const lex = new Lexicons();
    const walk = (dir: string): void => {
        for (const e of readdirSync(dir, { withFileTypes: true })) {
            if (e.isDirectory()) {
                walk(join(dir, e.name));
            } else if (e.name.endsWith('.json')) {
                lex.add(JSON.parse(readFileSync(join(dir, e.name), 'utf8')));
            }
        }
    };
    walk(root);
    return lex;
}

export const lexicons = load();

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

//  A call's input, output or parameters, as its lexicon says
export function checkInput(nsid: string, value: unknown): void {
    try {
        lexicons.assertValidXrpcInput(nsid, value);
    } catch (e) {
        assert.fail(`${nsid} input: ${message(e)}`);
    }
}

export function checkOutput(nsid: string, value: unknown): void {
    try {
        lexicons.assertValidXrpcOutput(nsid, value);
    } catch (e) {
        assert.fail(`${nsid} output: ${message(e)}`);
    }
}

export function checkParams(nsid: string, value: Record<string, unknown>): void {
    try {
        lexicons.assertValidXrpcParams(nsid, value);
    } catch (e) {
        assert.fail(`${nsid} parameters: ${message(e)}`);
    }
}

//  An object against a definition ("nexus.cyberspace.space.defs#person",
//  or a message's lexicon id for its main)
export function checkDef(uri: string, value: unknown): void {
    const r = lexicons.validate(uri, value);
    if (!r.success) {
        assert.fail(`${uri}: ${r.error.message}`);
    }
}

//  A live model message, by its $type's last part, and each entity in it
//  as its type's definition too
export function checkSpace(text: string): void {
    const m = JSON.parse(text) as { $type: string; entities?: unknown[]; put?: { entities?: unknown[] } };
    const kind = m.$type.split('.').pop()!;
    checkDef(`nexus.cyberspace.space.${kind}`, m);
    for (const e of [...(m.entities ?? []), ...(m.put?.entities ?? [])] as { type: string }[]) {
        checkDef(`nexus.cyberspace.space.defs#${e.type}`, e);
    }
}

//  A record, as its lexicon says
export function checkRecord(nsid: string, value: unknown): void {
    try {
        lexicons.assertValidRecord(nsid, value);
    } catch (e) {
        assert.fail(`${nsid} record: ${message(e)}`);
    }
}
