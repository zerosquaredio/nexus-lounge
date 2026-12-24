//  Copies sent to a node (resource_node.md §5.5): into its inbox alone,
//  fetched from the hub by the link it made, checked, never overwriting
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeConfig } from '../src/config.ts';
import { Inbox, safeName } from '../src/inbox.ts';
import type { Reply } from '../src/net.ts';

const Owner = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const Token = 'a'.repeat(32);

describe("a node's inbox", () => {
    it('takes a copy sent to it into its inbox, checked, beside a note of where it came from; never overwriting', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'inbox-'));
        try {
            const body = Buffer.from('a song, say');
            const sha256 = createHash('sha256').update(body).digest('hex');
            const asked: string[] = [];
            const config = makeConfig({ name: 'anasnode', domain: 'hub.test', owner: Owner, folders: [{ name: 'got', path: dir }], inbox: 'got' });
            const inbox = new Inbox(config, {
                get: async (url: URL): Promise<Reply> => {
                    asked.push(url.href);
                    return { status: 200, location: null, type: '', body };
                },
            });
            const d = { token: Token, sha256, size: body.length, name: '../../song.ogg', from: 'hubnode', owner: 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb', path: 'radio/song.ogg' };
            const first = await inbox.receive(d);
            assert.deepEqual(asked, [`https://hub.test/node/deliver/${Token}?node=anasnode`]);
            assert.equal(first, join(dir, 'hubnode', 'song.ogg'));
            assert.deepEqual(readFileSync(first), body);
            assert.match(readFileSync(first + '.from.txt', 'utf8'), /from the node hubnode, owned by did:plc:b+\nwhere it was radio\/song\.ogg/);
            const second = await inbox.receive(d);
            assert.equal(second, join(dir, 'hubnode', 'song (2).ogg'));
            //  not what was offered: not kept
            await assert.rejects(inbox.receive({ ...d, sha256: 'b'.repeat(64) }), /not the file offered/);
            assert.ok(!existsSync(join(dir, 'hubnode', 'song (3).ogg')));
            //  too large, a bad token, or no inbox at all
            assert.match(inbox.refuse({ ...d, size: 65 * 1024 * 1024 }) ?? '', /larger than this node takes/);
            assert.equal(inbox.refuse({ ...d, token: 'short' }), 'not a delivery');
            assert.match(new Inbox(makeConfig({ name: 'anasnode', domain: 'hub.test', owner: Owner, folders: [{ name: 'got', path: dir }] })).refuse(d) ?? '', /has no inbox/);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('keeps names plain', () => {
        assert.deepEqual([safeName('../x/.hidden'), safeName('a\\b\\c.ogg'), safeName('Song: one?.ogg'), safeName('')], ['hidden', 'c.ogg', 'Song_ one_.ogg', 'file']);
        assert.throws(() => makeConfig({ name: 'anasnode', domain: 'hub.test', owner: Owner, folders: [{ name: 'got', path: tmpdir() }], inbox: 'elsewhere' }), /inbox is one of the node's folders/);
    });
});
