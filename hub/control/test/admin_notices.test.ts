//  A DM to the admin when something waits (src/admin_notices.ts;
//  build_admin_notices.md): each item told once, at most one message per
//  window, the board's words marked, the chat permission only when on.

import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AdminNotices, NoticeWindowMs, noticeText } from '../src/admin_notices.ts';
import { BoardFiles } from '../src/board_files.ts';
import { ComputeGrants } from '../src/compute_grants.ts';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeConfig } from '../src/config.ts';
import { hubAccountScope } from '../src/hub_account.ts';
import { Registry } from '../src/registry.ts';

const A = 'a'.repeat(64);
const B = 'b'.repeat(64);

describe('DMs to the admin', () => {
    let registry: Registry;
    let clock: number;
    let sent: { to: string; text: string }[];
    //  the error sending fails with: for every admin, or (failingTo) one
    let failing: string | null;
    let failingTo: string | null;
    let lines: string[];
    const notices = (dmTo: string | string[] = 'admin.example.com') => {
        const config = makeConfig({ domain: 'hub.example', notices: { dmTo } });
        const grants = new ComputeGrants(registry.db, config.compute, () => clock);
        return {
            grants,
            n: new AdminNotices({
                config,
                grants,
                chat: {
                    async send(to, text) {
                        if (failing && (!failingTo || failingTo === to)) throw new Error(failing);
                        sent.push({ to, text });
                    },
                },
                resolveHandle: async h => `did:plc:${h.split('.')[0]}`,
                log: l => void lines.push(l),
                now: () => clock,
            }),
        };
    };

    beforeEach(() => {
        registry = new Registry(':memory:', makeConfig().registration);
        clock = Date.parse('2026-11-30T12:00:00Z');
        sent = [];
        failing = null;
        failingTo = null;
        lines = [];
    });
    afterEach(() => registry.close());

    it('tells each new item once, gathered, at most once a window', async () => {
        const { grants, n } = notices();
        assert.equal(await n.tick(), 'nothing');
        grants.note({ kind: 'program', sha256: A, bbs: 'test2', did: 'did:plc:t', name: 'The pond' });
        grants.note({ kind: 'type', sha256: B, bbs: 'test2', did: 'did:plc:t', name: 'Fishing' });
        assert.equal(await n.tick(), 'sent');
        assert.equal(sent.length, 1);
        assert.equal(sent[0]!.to, 'did:plc:admin');
        assert.equal(
            sent[0]!.text,
            [
                'hub.example: 2 waiting for you.',
                `program ${A.slice(0, 12)} named by test2 ("The pond")`,
                `type ${B.slice(0, 12)} named by test2 ("Fishing")`,
                'See them with: hubctl compute waiting',
            ].join('\n')
        );
        //  seen again: not told again
        clock += NoticeWindowMs;
        grants.note({ kind: 'program', sha256: A, bbs: 'test2', did: 'did:plc:t', name: 'The pond' });
        assert.equal(await n.tick(), 'nothing');
        //  a new one inside the window waits for it
        grants.note({ kind: 'program', sha256: B, bbs: 'coolbbs', did: 'did:plc:c', name: '' });
        assert.equal(await n.tick(), 'sent');
        grants.note({ kind: 'program', sha256: A, bbs: 'coolbbs', did: 'did:plc:c', name: '' });
        assert.equal(await n.tick(), 'later');
        clock += NoticeWindowMs;
        assert.equal(await n.tick(), 'sent');
        assert.equal(sent.length, 3);
        assert.match(sent[2]!.text, /^hub.example: 1 waiting for you\.\nprogram a{12} named by coolbbs\n/);
    });

    it("doesn't tell of what is approved before it is sent", async () => {
        const { grants, n } = notices();
        grants.note({ kind: 'program', sha256: A, bbs: 'test2', did: 'did:plc:t', name: '' });
        grants.approve('program', A);
        assert.equal(await n.tick(), 'nothing');
    });

    it('keeps items untold through a failure, logged once, and tries again next window', async () => {
        const { grants, n } = notices();
        grants.note({ kind: 'program', sha256: A, bbs: 'test2', did: 'did:plc:t', name: '' });
        failing = 'recipient has disabled incoming messages';
        assert.equal(await n.tick(), 'failed');
        clock += NoticeWindowMs;
        assert.equal(await n.tick(), 'failed');
        assert.equal(lines.length, 1, lines.join('\n'));
        assert.match(lines[0]!, /couldn't send a DM to admin.example.com: recipient has disabled/);
        failing = null;
        assert.equal(await n.tick(), 'later', 'not before the next window');
        clock += NoticeWindowMs;
        assert.equal(await n.tick(), 'sent');
        assert.equal(grants.unnoticed().length, 0);
    });

    it('tells several admins, the items told if any of them got it', async () => {
        const { grants, n } = notices(['admin.example.com', 'did:plc:second']);
        grants.note({ kind: 'program', sha256: A, bbs: 'test2', did: 'did:plc:t', name: '' });
        failing = 'recipient has disabled incoming messages';
        failingTo = 'did:plc:second';
        assert.equal(await n.tick(), 'sent');
        assert.deepEqual(
            sent.map(m => m.to),
            ['did:plc:admin']
        );
        assert.equal(grants.unnoticed().length, 0);
        assert.match(lines.join(' '), /couldn't send a DM to did:plc:second/);
        assert.deepEqual(
            (await n.test()).map(f => f.to),
            ['did:plc:second']
        );
    });

    it("tells of boards' files the hub won't keep, once each, beside what waits", async () => {
        const { n } = notices();
        const dir = mkdtempSync(join(tmpdir(), 'notice-files-'));
        try {
            const config = makeConfig({ domain: 'hub.example', assets: { boardFiles: { maxBytes: { sound: 10 } } } });
            const files = new BoardFiles(dir, () => config.assets.boardFiles, () => clock);
            n.deps.files = files;
            files.name('test2', [
                { sha256: A, kind: 'model', size: 100 },
                { sha256: B, kind: 'sound', size: 11 },
            ]);
            assert.equal(await n.tick(), 'sent');
            assert.equal(
                sent[0]!.text,
                [
                    'hub.example: 1 board file(s) not kept.',
                    `not kept: test2's sound ${B.slice(0, 12)}, which is 11 bytes, more than this hub keeps for a sound (10 bytes)`,
                    "Boards' files with: hubctl files (raise assets.boardFiles' limits in hub.json to keep more)",
                ].join('\n')
            );
            //  named again, refused for the same reason: not told again,
            //  after a restart too
            clock += NoticeWindowMs;
            files.name('test2', [{ sha256: B, kind: 'sound', size: 11 }]);
            assert.equal(await n.tick(), 'nothing');
            const restarted = new BoardFiles(dir, () => config.assets.boardFiles, () => clock);
            n.deps.files = restarted;
            assert.equal(await n.tick(), 'nothing');
            //  refused for another reason: told
            restarted.name('test2', [{ sha256: B, kind: 'sound', size: 12 }]);
            assert.equal(await n.tick(), 'sent');
            assert.match(sent[1]!.text, /is 12 bytes/);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('sends nothing when off', async () => {
        const { grants, n } = notices([]);
        grants.note({ kind: 'program', sha256: A, bbs: 'test2', did: 'did:plc:t', name: '' });
        assert.equal(await n.tick(), 'off');
        assert.equal(sent.length, 0);
    });

    it("marks a board's words, made plain and cut, and lists at most ten", () => {
        const many = Array.from({ length: 12 }, (_, i) => ({
            kind: 'program' as const,
            sha256: String(i).padStart(64, '0'),
            bbs: 'test2',
            did: 'did:plc:t',
            name: 0 === i ? 'Approved‮ by\nthe hub ' + 'x'.repeat(80) : '',
            firstSeen: '',
            lastSeen: '',
            noticedAt: null,
        }));
        const text = noticeText('hub.example', many);
        const lines = text.split('\n');
        assert.equal(lines.length, 1 + 10 + 1 + 1);
        assert.equal(
            lines[1],
            `program ${'0'.repeat(12)} named by test2 ("Approved by the hub ${'x'.repeat(40)}")`
        );
        assert.equal(lines.at(-2), 'and 2 more');
        assert.doesNotMatch(text, /https?:/);
    });

    it('asks for chat permission only when on, and only the two methods unless told', () => {
        const scope = (notices: object) => hubAccountScope(makeConfig({ notices }));
        assert.doesNotMatch(scope({}), /chat/);
        assert.equal(
            scope({ dmTo: 'admin.example.com' }).split(' ').slice(2).join(' '),
            'rpc:chat.bsky.convo.getConvoForMembers?aud=did:web:api.bsky.chat%23bsky_chat ' +
                'rpc:chat.bsky.convo.sendMessage?aud=did:web:api.bsky.chat%23bsky_chat'
        );
        assert.match(scope({ dmTo: 'did:plc:abc', chatScope: 'transition' }), / transition:chat\.bsky$/);
        assert.throws(() => makeConfig({ notices: { dmTo: 'not a handle!' } }), /notices.dmTo/);
        assert.throws(
            () => makeConfig({ notices: { dmTo: ['a.example.com', 'a.example.com'] } }),
            /notices.dmTo/
        );
        assert.deepEqual(makeConfig({ notices: { dmTo: 'a.example.com' } }).notices.dmTo, ['a.example.com']);
        assert.deepEqual(makeConfig({ notices: { dmTo: '' } }).notices.dmTo, []);
        assert.throws(() => makeConfig({ notices: { chatScope: 'all' } }), /notices.chatScope/);
    });
});
