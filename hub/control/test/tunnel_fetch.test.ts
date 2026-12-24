//  Files and questions through a leaf's tunnel: how long the other end may
//  be silent, and longer where it was asked to hold the question

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { makeConfig } from '../src/config.ts';
import { NodeFiles } from '../src/node_files.ts';
import { WatchWaitMs } from '../src/node_file_watch.ts';
import { Registry } from '../src/registry.ts';
import { throughTunnel } from '../src/tunnel_fetch.ts';

describe('asking through a tunnel', () => {
    let server: Server;
    let get: ReturnType<typeof throughTunnel>;

    before(async () => {
        //  answers after 400 ms, as a node holding a question does
        server = createServer((_req, res) => setTimeout(() => res.end('{}'), 400));
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        const config = makeConfig({ domain: 'hub.test', tunnel: { vhostHttpPort: (server.address() as AddressInfo).port } });
        get = throughTunnel(config, { protocol: 'node', who: 'the node', silentMs: 100 });
    });

    after(() => {
        server.closeAllConnections();
        server.close();
    });

    it('gives up on one silent too long', async () => {
        await assert.rejects(get('anasnode', '/x', 100), /no answer in time/);
    });

    it('waits as long again as it asked the other end to hold the question', async () => {
        assert.equal((await get('anasnode', '/x', 100, 2000)).toString(), '{}');
    });
});

describe('questions a node holds', () => {
    it('are waited for as long as the node was asked to hold them', async t => {
        const held: [string, number | undefined][] = [];
        const config = makeConfig({ domain: 'hub.test' });
        const registry = new Registry(':memory:', config.registration);
        const dir = mkdtempSync(join(tmpdir(), 'hub-held-'));
        t.after(() => rmSync(dir, { recursive: true, force: true }));
        const files = new NodeFiles({
            config,
            registry,
            dir,
            fetch: async (_node, path, _max, heldMs) => {
                held.push([path.split('?')[0]!, heldMs]);
                return Buffer.from('{}');
            },
        });
        await files.watchFiles('anasnode', 3, WatchWaitMs);
        await files.watchScreens('anasnode', 3, null, 7000);
        assert.deepEqual(held, [
            ['/xrpc/nexus.cyberspace.node.watchFiles', WatchWaitMs],
            ['/xrpc/nexus.cyberspace.node.watchScreens', 7000],
        ]);
    });
});
