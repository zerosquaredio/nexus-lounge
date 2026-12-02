import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { Usage } from '../src/cli.ts';

//  docs/admin/hubctl.md lists every command hubctl help does
describe('the hubctl reference', () => {
    it('has every command in hubctl help', () => {
        const doc = readFileSync(new URL('../../../docs/admin/hubctl.md', import.meta.url), 'utf8');
        const commands = Usage.split('\n')
            //  a command's line: two spaces, then lower-case words
            .filter(l => /^ {2}[a-z]/.test(l))
            .map(l => {
                const words: string[] = [];
                //  (its description, if on the same line, after a wide gap)
                for (const w of l.trim().split(/ {2,}/)[0]!.split(' ')) {
                    //  up to its first argument, option or choice
                    if (!/^[a-z][a-z-]*$/.test(w)) {
                        break;
                    }
                    words.push(w);
                }
                return words.join(' ');
            })
            //  a description that wraps onto a line of its own starts lower
            //  case too, but is indented further
            .filter(Boolean);
        assert.ok(commands.length > 60, `${commands.length} commands`);
        const missing = commands.filter(c => !doc.includes(`hubctl ${c}`));
        assert.deepEqual(missing, []);
    });
});
