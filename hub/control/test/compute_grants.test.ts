//  What boards may run, set by the admin (src/compute_grants.ts;
//  build_compute_grants.md): over hub.json's settings, read again by the
//  hub, what waits noted, and the hubctl commands.

import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BoardObjects } from '../src/board_objects.ts';
import { run } from '../src/cli.ts';
import { ComputeGrants, configGrants } from '../src/compute_grants.ts';
import { Registry } from '../src/registry.ts';
import type { Bbs } from '../src/registry.ts';
import { draftConfig } from './helpers.ts';

const A = 'a'.repeat(64);
const B = 'b'.repeat(64);
const Day = 24 * 60 * 60 * 1000;

describe("the admin's settings for live objects", () => {
    let registry: Registry;
    let clock: number;
    const compute = (more: Record<string, unknown> = {}) =>
        draftConfig({
            compute: {
                enabled: true,
                owners: ['test2'],
                programs: [A],
                boardTypes: { test2: 'free' },
                ...more,
            },
        }).compute;
    const store = (more: Record<string, unknown> = {}) =>
        new ComputeGrants(registry.db, compute(more), () => clock);

    beforeEach(() => {
        registry = new Registry(':memory:', draftConfig().registration);
        clock = Date.parse('2026-11-30T12:00:00Z');
    });
    afterEach(() => registry.close());

    it("are hub.json's until the admin sets a board's, which then win either way, until reset", () => {
        const g = store();
        assert.equal(g.objectsFor('test2'), true);
        assert.equal(g.objectsFor('coolbbs'), false);
        assert.equal(g.typesFor('test2'), 'free');
        assert.equal(g.typesFor('coolbbs'), 'none');
        g.setBoard('coolbbs', { objects: true, types: 'approve' });
        g.setBoard('test2', { objects: false });
        assert.equal(g.objectsFor('coolbbs'), true);
        assert.equal(g.typesFor('coolbbs'), 'approve');
        assert.equal(g.objectsFor('test2'), false, 'turned off, though hub.json lists it');
        assert.equal(g.typesFor('test2'), 'free', 'not set here: hub.json');
        //  another store reads the same, as the hub does from hubctl's
        assert.equal(store().objectsFor('coolbbs'), true);
        assert.equal(g.resetBoard('test2'), true);
        assert.equal(g.objectsFor('test2'), true);
        assert.equal(g.resetBoard('test2'), false);
        assert.throws(() => g.setBoard('Not A Name', { objects: true }), /Not a BBS name/);
        assert.throws(() => g.setBoard('coolbbs', { types: 'loose' as never }), /none, approve or free/);
    });

    it("approves programs and types beside hub.json's, and won't take back hub.json's", () => {
        const g = store();
        assert.equal(g.programApproved(A), true, 'hub.json');
        assert.equal(g.programApproved(B), false);
        g.approve('program', B, 'checked its source');
        g.approve('type', B);
        assert.equal(g.programApproved(B), true);
        assert.equal(g.typeApproved(B), true);
        assert.equal(g.unapprove('program', B), true);
        assert.equal(g.programApproved(B), false);
        assert.throws(() => g.unapprove('program', A), /approved in hub.json/);
        assert.throws(() => g.approve('program', 'abc'), /Not a SHA-256/);
        //  each change in the moderation log
        const actions = (
            registry.db.prepare('SELECT action FROM moderation_log ORDER BY id').all() as { action: string }[]
        ).map(r => r.action);
        assert.deepEqual(actions, [
            'compute-approve-program',
            'compute-approve-type',
            'compute-unapprove-program',
        ]);
    });

    it('says, when read again, whether more is let in, so the boards are read again at once', () => {
        const hub = store();
        const admin = store();
        assert.deepEqual(hub.refresh(), { changed: false, more: false });
        admin.setBoard('coolbbs', { objects: false });
        assert.deepEqual(hub.refresh(), { changed: true, more: false }, 'less let in');
        admin.setBoard('coolbbs', { objects: true });
        assert.deepEqual(hub.refresh(), { changed: true, more: true });
        admin.setBoard('coolbbs', { types: 'approve' });
        assert.deepEqual(hub.refresh(), { changed: true, more: true }, 'a mode loosened');
        admin.approve('type', B);
        assert.deepEqual(hub.refresh(), { changed: true, more: true });
        assert.deepEqual(hub.refresh(), { changed: false, more: false });
    });

    it('keeps what waits for the admin, until approved or not named for a week', () => {
        const g = store();
        g.note({ kind: 'program', sha256: B, bbs: 'coolbbs', did: 'did:plc:cool', name: 'Pond' });
        clock += Day;
        g.note({ kind: 'program', sha256: B, bbs: 'coolbbs', did: 'did:plc:cool', name: 'The pond' });
        g.note({ kind: 'type', sha256: B, bbs: 'coolbbs', did: 'did:plc:cool', name: '' });
        const [p, t] = g.waiting();
        assert.equal(p!.name, 'The pond');
        assert.equal(p!.firstSeen, '2026-11-30T12:00:00.000Z');
        assert.equal(p!.lastSeen, '2026-12-01T12:00:00.000Z');
        assert.equal(t!.kind, 'type');
        g.approve('program', B);
        assert.deepEqual(
            g.waiting().map(w => w.kind),
            ['type']
        );
        clock += 8 * Day;
        assert.deepEqual(g.waiting(), [], 'not named for over a week');
    });

    it("are hub.json's alone where the hub has no database", () => {
        const g = configGrants(compute());
        assert.equal(g.objectsFor('test2'), true);
        assert.equal(g.typesFor('coolbbs'), 'none');
        assert.equal(g.programApproved(A), true);
    });
});

describe('the hub, with the admin approving a program', () => {
    it('notes a program waiting, and takes it once approved', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'grants-'));
        const registry = new Registry(':memory:', draftConfig().registration);
        try {
            const Weather = join(import.meta.dirname, '..', '..', '..', 'programs', 'weather');
            const wasm = readFileSync(join(Weather, 'weather.wasm'));
            const source = readFileSync(join(Weather, 'weather.ts'));
            const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
            const Program = sha(wasm);
            const Did = 'did:plc:cool';
            const Prefix = 'nexus.cyberspace.dev';
            const blob = (b: Buffer, type: string) => ({
                $type: 'blob',
                ref: { $link: `cid-${sha(b).slice(0, 16)}` },
                mimeType: type,
                size: b.length,
            });
            const blobs = new Map([
                [`cid-${Program.slice(0, 16)}`, wasm],
                [`cid-${sha(source).slice(0, 16)}`, source],
            ]);
            const at = {
                async listRecords() {
                    return [
                        {
                            rkey: 'berlin',
                            cid: 'bafy1',
                            value: {
                                title: 'Weather in Berlin',
                                program: {
                                    sha256: Program,
                                    uri: `at://${Did}/${Prefix}.asset.item/${Program}`,
                                },
                                input: {},
                                interval: 600,
                            },
                        },
                    ];
                },
                async getRecord() {
                    return {
                        cid: 'bafyp',
                        value: {
                            name: 'Weather',
                            kind: 'program',
                            licence: { id: 'BSD-2-Clause' },
                            manifest: { fetch: ['api.open-meteo.com'], values: 'weather' },
                            versions: [
                                {
                                    form: 'program',
                                    file: {
                                        sha256: Program,
                                        size: wasm.length,
                                        mediaType: 'application/wasm',
                                    },
                                    blob: blob(wasm, 'application/wasm'),
                                },
                                {
                                    form: 'source',
                                    file: {
                                        sha256: sha(source),
                                        size: source.length,
                                        mediaType: 'text/plain',
                                    },
                                    blob: blob(source, 'text/plain'),
                                },
                            ],
                        },
                    };
                },
                async getBlob(_did: string, cid: string) {
                    return blobs.get(cid)!;
                },
            };
            const config = draftConfig({
                site: { publicUrl: 'https://hub.example', signingKey: 'k' },
                compute: { enabled: true, owners: ['coolbbs'], programs: [] },
            });
            const grants = new ComputeGrants(registry.db, config.compute);
            const o = new BoardObjects(
                {
                    config,
                    list: () => [{ name: 'coolbbs', state: 'active', connected: true, bbsDid: Did } as Bbs],
                    at: at as never,
                    linked: () => true,
                    grants,
                },
                dir
            );
            await o.refresh();
            assert.deepEqual(o.objects(), []);
            assert.deepEqual(
                grants.waiting().map(w => [w.kind, w.sha256, w.bbs, w.name]),
                [['program', Program, 'coolbbs', 'Weather in Berlin']]
            );
            new ComputeGrants(registry.db, config.compute).approve('program', Program);
            assert.equal(grants.refresh().more, true);
            await o.retry();
            assert.deepEqual(
                o.objects().map(x => x.rkey),
                ['berlin']
            );
        } finally {
            registry.close();
            rmSync(dir, { recursive: true, force: true });
        }
    });
});

describe('hubctl compute', () => {
    let dir: string;
    let configFile: string;
    let out: string[];
    const log = console.log;
    const cli = (...args: string[]) => run(['--config', configFile, ...args]);

    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'hub-compute-'));
        configFile = join(dir, 'hub.json');
        writeFileSync(
            configFile,
            JSON.stringify({
                domain: 'hub.test',
                database: join(dir, 'hub.db'),
                compute: { enabled: true, owners: ['test2'], programs: [A], boardTypes: { test2: 'free' } },
            })
        );
        out = [];
        console.log = (...args: unknown[]) => void out.push(args.join(' '));
    });
    afterEach(() => {
        console.log = log;
        rmSync(dir, { recursive: true, force: true });
    });

    it('sets a board, lists the settings and where each comes from, and resets', async () => {
        await cli('compute', 'board', 'coolbbs', '--objects', 'on', '--types', 'approve', '--note', 'trial');
        assert.match(out.at(-1)!, /coolbbs: objects on, own types approve/);
        out = [];
        await cli('compute');
        assert.ok(
            out.includes('  coolbbs  objects on (hubctl), own types approve (hubctl); trial'),
            out.join('\n')
        );
        assert.ok(out.includes(`  ${A}  (hub.json)`), out.join('\n'));
        await cli('compute', 'board', 'coolbbs', '--reset');
        assert.match(out.at(-1)!, /back to what hub.json says/);
        await assert.rejects(cli('compute', 'board', 'coolbbs', '--objects', 'maybe'), /on or off/);
        await assert.rejects(cli('compute', 'board', 'coolbbs'), /Say what to set/);
    });

    it('lists what waits, and approves by the start of a hash', async () => {
        const registry = new Registry(join(dir, 'hub.db'), draftConfig().registration);
        new ComputeGrants(registry.db, draftConfig().compute).note({
            kind: 'type',
            sha256: B,
            bbs: 'coolbbs',
            did: 'did:plc:cool',
            name: 'Pond',
        });
        registry.close();
        await cli('compute', 'waiting');
        assert.match(out.join('\n'), new RegExp(`type  ${B}  Pond\\n  named by coolbbs's objects`));
        await assert.rejects(cli('compute', 'approve', 'type', 'bbbb'), /12 or more digits/);
        await cli('compute', 'approve', 'type', B.slice(0, 12), '--note', 'looks fine');
        assert.match(out.at(-1)!, new RegExp(`Approved the type ${B}`));
        //  the moderation log says which admin did it
        const check = new Registry(join(dir, 'hub.db'), draftConfig().registration);
        const last = check.db.prepare('SELECT action, actor FROM moderation_log ORDER BY id DESC LIMIT 1').get() as {
            action: string;
            actor: string;
        };
        check.close();
        assert.equal(last.action, 'compute-approve-type');
        assert.match(last.actor, /^hubctl:\S+$/);
        out = [];
        await cli('compute', 'waiting');
        assert.match(out.join('\n'), /Nothing waits/);
        await cli('compute', 'unapprove', 'type', B);
        assert.match(out.at(-1)!, /No longer approved/);
        await assert.rejects(cli('compute', 'unapprove', 'program', A), /approved in hub.json/);
    });
});
