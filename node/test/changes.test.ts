import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { checkOutput } from '../../hub/control/test/lexicon_check.ts';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeConfig } from '../src/config.ts';
import { Files } from '../src/files.ts';
import { createNodeServer, listedFiles } from '../src/server.ts';
import { BurstMs, FolderWatch, ListChanges, QuietMs } from '../src/changes.ts';

const Owner = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';

describe("telling the hub a node's list changed (watchFiles, 1.6)", () => {
    it('raises seq only when the list itself differs, and answers a held question at once when it does', async () => {
        let list: unknown[] = [{ path: 'art/a.png', sha256: 'a' }];
        const changes = new ListChanges(() => list);
        changes.check();
        assert.equal(changes.seq, 1);
        //  looked at again, nothing different: nothing said
        changes.check();
        assert.equal(changes.seq, 1);
        //  asked about an older seq: answered at once
        assert.equal(await changes.after(0, 10_000), 1);
        //  asked about the present one: held until it changes
        const held = changes.after(1, 10_000);
        list = [...list, { path: 'art/b.png', sha256: 'b' }];
        changes.check();
        assert.equal(await held, 2);
        //  or until the wait is up
        const started = Date.now();
        assert.equal(await changes.after(2, 50), 2);
        assert.ok(Date.now() - started >= 40);
    });

    it('gathers a burst of changes into one look, once quiet, but never later than a burst\'s longest', () => {
        let now = 0;
        let looks = 0;
        const timers: { at: number; fn: () => void }[] = [];
        const real = { set: globalThis.setTimeout, clear: globalThis.clearTimeout };
        //  a clock of our own, so the test needn't wait
        globalThis.setTimeout = ((fn: () => void, ms: number) => {
            const t = { at: now + ms, fn };
            timers.push(t);
            return { unref() {}, t } as never;
        }) as never;
        globalThis.clearTimeout = ((h: { t?: unknown } | undefined) => {
            const i = timers.indexOf(h?.t as never);
            if (i >= 0) {
                timers.splice(i, 1);
            }
        }) as never;
        const run = (until: number) => {
            for (;;) {
                timers.sort((a, b) => a.at - b.at);
                const next = timers[0];
                if (!next || next.at > until) {
                    now = until;
                    return;
                }
                timers.shift();
                now = next.at;
                next.fn();
            }
        };
        try {
            const w = new FolderWatch(() => looks++, () => now);
            //  a hundred files copied in over two seconds: one look, once quiet
            for (let i = 0; i < 100; i++) {
                run(i * 20);
                w.poke();
            }
            run(1980 + QuietMs - 1);
            assert.equal(looks, 0);
            run(1980 + QuietMs);
            assert.equal(looks, 1);
            //  a copy that goes on and on: looked at by BurstMs after it began, and then again after
            const began = now;
            for (let t = 0; t < BurstMs + 10_000; t += 1000) {
                run(began + t);
                w.poke();
            }
            assert.equal(looks, 2);
            run(now + QuietMs);
            assert.equal(looks, 3);
        } finally {
            globalThis.setTimeout = real.set;
            globalThis.clearTimeout = real.clear;
        }
    });

    describe('through the server', () => {
        let dir: string;
        let server: Server;
        let port: number;
        let files: Files;
        let changes: ListChanges;
        before(async () => {
            dir = mkdtempSync(join(tmpdir(), 'node-changes-'));
            writeFileSync(join(dir, 'a.txt'), 'a');
            const config = makeConfig({ name: 'anasnode', domain: 'hub.test', owner: Owner, port: 1, folders: [{ name: 'art', path: dir }] });
            files = new Files(config.folders);
            await files.scan();
            changes = new ListChanges(() => listedFiles(config, files, null, null));
            changes.check();
            server = createNodeServer({ ...config, port: 0 }, files, () => {}, null, null, null, null, changes);
            await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
            port = (server.address() as AddressInfo).port;
        });
        after(() => {
            server.close();
            rmSync(dir, { recursive: true, force: true });
        });
        const get = (path: string): Promise<{ status: number; body: unknown }> =>
            new Promise((resolve, reject) => {
                request({ host: '127.0.0.1', port, path, headers: { Host: 'anasnode.hub.test' }, agent: false }, res => {
                    const chunks: Buffer[] = [];
                    res.on('data', c => chunks.push(c));
                    res.on('end', () => resolve({ status: res.statusCode ?? 0, body: JSON.parse(Buffer.concat(chunks).toString() || 'null') }));
                })
                    .on('error', reject)
                    .end();
            });

        it('answers watchFiles by its XRPC name, holding the question until a file is added', async () => {
            const first = await get('/xrpc/nexus.cyberspace.node.watchFiles?since=-1&wait=0');
            assert.equal(first.status, 200);
            checkOutput('nexus.cyberspace.node.watchFiles', first.body);
            const seq = (first.body as { seq: number }).seq;
            const held = get(`/xrpc/nexus.cyberspace.node.watchFiles?since=${seq}&wait=5000`);
            writeFileSync(join(dir, 'b.txt'), 'b');
            await files.scan();
            changes.check();
            const answer = await held;
            assert.equal((answer.body as { seq: number }).seq, seq + 1);
            assert.equal((answer.body as { node: string }).node, 'anasnode');
        });
    });
});
