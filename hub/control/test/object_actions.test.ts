//  Actions on live objects (build_object_actions.md, stage 1): a manifest's
//  actions and the hub's checks of their arguments (src/object_actions.ts);
//  the framework's counter program (programs/counter), the first with
//  actions; the scheduler running an object only on actions, one at a time,
//  keeping nothing of what its program refuses (src/live_objects.ts); and
//  the live model's checks of who may act (src/live.ts).

import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BoardObjects, programRecordOf } from '../src/board_objects.ts';
import type { Chat } from '../src/chat.ts';
import { Live } from '../src/live.ts';
import { LiveObjects, type ObjectEntity } from '../src/live_objects.ts';
import { actionsOf, checkArgs, sayLine, type ActionSpec } from '../src/object_actions.ts';
import { checkValues } from '../src/object_types.ts';
import { Presence } from '../src/presence.ts';
import { Profiles } from '../src/profiles.ts';
import { runStep, type StepResult } from '../src/program.ts';
import { Registry, type Bbs } from '../src/registry.ts';
import { buildSource } from '../src/source_check.ts';
import { SignIn } from '../src/signin.ts';
import { createSite } from '../src/site.ts';
import { checkProgram } from '../src/wasm_meter.ts';
import type { AddressInfo } from 'node:net';
import { World } from '../src/world.ts';
import { OtherSysopDid, SysopDid, draftConfig } from './helpers.ts';

const Prefix = 'nexus.cyberspace.dev';
const Dir = join(import.meta.dirname, '..', '..', '..', 'programs', 'counter');
const wasm = readFileSync(join(Dir, 'counter.wasm'));
const source = readFileSync(join(Dir, 'counter.ts'));
const jsonSource = readFileSync(join(Dir, 'json.ts'));
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const Program = sha(wasm);
const Did = 'did:plc:cool';
const Time = '2026-11-29T12:00:00.000Z';
const Ana = { id: 'person:did:plc:ana', label: '@ana.example' };

const Actions = [
    { name: 'add', label: 'Add', args: { amount: { kind: 'number', min: -100, max: 100 } }, who: 'near' },
    { name: 'reset', label: 'Reset', who: 'near', confirm: 'Back to 0?' },
];

describe("a manifest's actions", () => {
    it('takes those it can, each named once, with arguments of known kinds', () => {
        assert.deepEqual(actionsOf(undefined), []);
        assert.deepEqual(actionsOf(Actions), [
            {
                name: 'add',
                label: 'Add',
                args: { amount: { kind: 'number', min: -100, max: 100 } },
                who: 'near',
            },
            { name: 'reset', label: 'Reset', args: {}, who: 'near', confirm: 'Back to 0?' },
        ]);
        //  a label is plain text, its name if none
        assert.equal(actionsOf([{ name: 'go', label: 'Go‮ now\n', who: 'anyone' }])![0]!.label, 'Go now');
        assert.equal(actionsOf([{ name: 'go', who: 'anyone' }])![0]!.label, 'go');
        const choice = actionsOf([
            { name: 'sit', who: 'here', args: { side: { kind: 'choice', of: ['white', 'black'] } } },
        ]);
        assert.deepEqual(choice![0]!.args.side, { kind: 'choice', of: ['white', 'black'] });
    });

    it("refuses a manifest whose actions it can't take", () => {
        for (const bad of [
            'add',
            [{ name: 'Add', who: 'near' }],
            [{ name: 'add', who: 'everyone' }],
            [{ name: 'add' }],
            [
                { name: 'add', who: 'near' },
                { name: 'add', who: 'owner' },
            ],
            [{ name: 'add', who: 'near', args: { n: { kind: 'number', min: 5, max: 1 } } }],
            [{ name: 'add', who: 'near', args: { n: { kind: 'number', min: 0 } } }],
            [{ name: 'add', who: 'near', args: { n: { kind: 'text', maxLength: 201 } } }],
            [{ name: 'add', who: 'near', args: { n: { kind: 'choice', of: [] } } }],
            [{ name: 'add', who: 'near', args: { n: { kind: 'picture' } } }],
            [{ name: 'add', who: 'near', args: { 'a b': { kind: 'boolean' } } }],
            [
                {
                    name: 'add',
                    who: 'near',
                    args: Object.fromEntries([...'abcdefghi'].map(k => [k, { kind: 'boolean' }])),
                },
            ],
            Array.from({ length: 17 }, (_, i) => ({ name: `a${i}`, who: 'near' })),
        ]) {
            assert.equal(actionsOf(bad), null, JSON.stringify(bad));
        }
    });

    it('checks arguments: drops those not declared, refuses those that do not fit', () => {
        const [add] = actionsOf(Actions)!;
        assert.deepEqual(checkArgs(add!, { amount: 5, extra: 'x' }), { args: { amount: 5 } });
        assert.deepEqual(checkArgs(add!, { amount: '-7' }), { args: { amount: -7 } }, 'from a command');
        assert.deepEqual(checkArgs(add!, {}), { args: {} });
        assert.deepEqual(checkArgs(add!, null), { args: {} });
        assert.deepEqual(checkArgs(add!, { amount: 101 }), {
            refused: '"amount" must be a number from -100 to 100.',
        });
        assert.ok('refused' in checkArgs(add!, { amount: 'lots' }));
        const [all] = actionsOf([
            {
                name: 'say',
                who: 'anyone',
                args: {
                    text: { kind: 'text', maxLength: 10 },
                    side: { kind: 'choice', of: ['white', 'black'] },
                    loud: { kind: 'boolean' },
                },
            },
        ])!;
        assert.deepEqual(checkArgs(all!, { text: ' hi\u0000there', side: 'White', loud: 'yes' }), {
            args: { text: 'hi there', side: 'white', loud: true },
        });
        assert.ok('refused' in checkArgs(all!, { text: 'x'.repeat(11) }));
        assert.ok('refused' in checkArgs(all!, { side: 'red' }));
        assert.ok('refused' in checkArgs(all!, { loud: 'maybe' }));
    });

    it("is read with a program's record, which isn't taken if its actions aren't", () => {
        const record = programRecord();
        assert.deepEqual(programRecordOf(Program, record)!.actions, actionsOf(Actions));
        const bad = { ...record, manifest: { ...record.manifest, actions: [{ name: 'add' }] } };
        assert.equal(programRecordOf(Program, bad), null);
    });
});

const blob = (b: Buffer, type: string) => ({
    $type: 'blob',
    ref: { $link: `cid-${sha(b).slice(0, 16)}` },
    mimeType: type,
    size: b.length,
});
function programRecord() {
    return {
        $type: `${Prefix}.asset.item`,
        name: 'Counter',
        kind: 'program',
        licence: { id: 'BSD-2-Clause' },
        credit: { author: 'Cyberspace Framework' },
        description: { short: 'A counter people add to' },
        manifest: { fetch: [], values: 'counter', actions: Actions },
        versions: [
            {
                form: 'program',
                file: { sha256: Program, size: wasm.length, mediaType: 'application/wasm' },
                blob: blob(wasm, 'application/wasm'),
            },
            ...[
                ['counter.ts', source],
                ['json.ts', jsonSource],
            ].map(([name, b]) => ({
                form: 'source',
                name,
                file: { sha256: sha(b as Buffer), size: (b as Buffer).length, mediaType: 'text/plain' },
                blob: blob(b as Buffer, 'text/plain'),
            })),
        ],
    };
}

describe('the counter program', () => {
    const program = checkProgram(wasm);
    async function step(action: unknown, state: unknown = null, input: unknown = { label: 'Visitors' }) {
        const r = await runStep(
            program,
            { input, state, replies: [], time: Time, ...(action ? { action } : {}) } as never,
            { allowedHosts: [] }
        );
        assert.equal(r.ok, true, JSON.stringify(r));
        return r as Extract<StepResult, { ok: true }>;
    }
    const act = (name: string, args: Record<string, unknown> = {}) => ({ name, args, by: Ana });

    it('is the module its source builds, importing refuse', async () => {
        assert.equal(Program, '7d22e72a6d8813e2267b133d7c8930a81baa155298f9a33fcebee4f9ec62d406');
        assert.deepEqual([...program.imports].sort(), [
            'input_len',
            'input_read',
            'keep',
            'log',
            'refuse',
            'values',
        ]);
        const answer = await buildSource(
            {
                compiler: 'assemblyscript@0.28.20',
                entry: 'counter.ts',
                options: [
                    '-O3',
                    '--runtime',
                    'stub',
                    '--use',
                    'abort=',
                    '--maximumMemory',
                    '16',
                    '--exportStart',
                    '_initialize',
                ],
            },
            [
                { name: 'counter.ts', text: source.toString('utf8') },
                { name: 'json.ts', text: jsonSource.toString('utf8') },
            ]
        );
        assert.ok('module' in answer, 'error' in answer ? answer.error : '');
        assert.equal(sha(Buffer.from(answer.module)), Program);
    });

    it('starts at 0, adds, and resets, keeping its count', async () => {
        const first = await step(null);
        assert.deepEqual(first.values, { value: 0, label: 'Visitors' });
        assert.deepEqual(first.keep, { count: 0 });
        const one = await step(act('add'), first.keep);
        assert.deepEqual(one.values, { value: 1, label: 'Visitors' });
        assert.deepEqual(
            checkValues('counter', one.values!, Date.parse(Time)),
            one.values,
            'within its type'
        );
        assert.deepEqual(one.log, ['add by @ana.example: 1']);
        const six = await step(act('add', { amount: 5 }), one.keep);
        assert.deepEqual(six.keep, { count: 6 });
        const down = await step(act('add', { amount: -10 }), six.keep);
        assert.equal(down.values?.value, -4);
        const zero = await step(act('reset'), down.keep);
        assert.deepEqual(zero.values, { value: 0, label: 'Visitors' });
        assert.equal(zero.refused, null);
    });

    it('refuses by its own rules, setting nothing', async () => {
        const again = await step(act('reset'), { count: 0 });
        assert.equal(again.refused, 'The counter is at 0 already.');
        assert.equal(again.values, null);
        const far = await step(act('add', { amount: 1 }), { count: 1_000_000_000 });
        assert.equal(far.refused, "The counter can't count that far.");
        const odd = await step(act('dance'), { count: 2 });
        assert.equal(odd.refused, "The counter doesn't know how to do that.");
    });
});

describe('running an object on actions', () => {
    let dir: string;
    let now: number;
    let objects: BoardObjects;
    let running: LiveObjects;
    let interval: number | undefined;

    const make = async () => {
        const config = draftConfig({
            site: { publicUrl: 'https://hub.test', signingKey: 'k' },
            database: ':memory:',
            compute: { enabled: true, owners: ['coolbbs'], programs: [Program], fetch: [] },
        });
        objects = new BoardObjects(
            {
                config,
                list: () => [{ name: 'coolbbs', state: 'active', connected: true, bbsDid: Did } as Bbs],
                at: {
                    listRecords: async () => [
                        {
                            rkey: 'visitors',
                            cid: 'bafy1',
                            value: {
                                title: 'Visitors',
                                program: {
                                    sha256: Program,
                                    uri: `at://${Did}/${Prefix}.asset.item/${Program}`,
                                },
                                input: { label: 'Visitors' },
                                ...(undefined === interval ? {} : { interval }),
                            },
                        },
                    ],
                    getRecord: async () => ({ cid: 'bafyprogram', value: programRecord() }),
                    getBlob: async (_d: string, cid: string) =>
                        cid === blob(wasm, '').ref.$link
                            ? wasm
                            : cid === blob(source, '').ref.$link
                              ? source
                              : jsonSource,
                } as never,
                linked: () => true,
            },
            join(dir, 'objects')
        );
        await objects.refresh();
        running = new LiveObjects(
            { config, objects, fetch: async () => ({ status: 0, body: Buffer.alloc(0) }), now: () => now },
            join(dir, 'running')
        );
    };
    const object = () => objects.objects()[0]!;

    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'object-actions-'));
        now = Date.parse(Time);
        interval = undefined;
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it('runs once for its first values, then only when someone acts, and is never stale', async () => {
        await make();
        const o = object();
        assert.equal(o.timed, false);
        assert.equal(running.timed(o), false);
        await running.tick();
        const [e] = running.entities();
        assert.deepEqual(e!.values, { value: 0, label: 'Visitors' });
        assert.deepEqual(e!.actions, actionsOf(Actions));
        now += 7 * 24 * 3600 * 1000;
        await running.tick();
        assert.equal(running.states.get('coolbbs/visitors')!.updatedAt, Date.parse(Time), 'no timer run');
        assert.equal(running.entities()[0]!.stale, false);
        assert.equal(running.byId(e!.id), o);
        assert.equal(running.byId('object:did:plc:cool/other'), null);
    });

    it('with an interval as well, it also runs on its timer', async () => {
        interval = 600;
        await make();
        assert.equal(object().timed, undefined);
        assert.equal(running.timed(object()), true);
    });

    it("does what is asked, keeps nothing of what's refused, and one action a second", async () => {
        await make();
        await running.tick();
        assert.equal(await running.use(object(), 'add', { amount: 3 }, Ana), null);
        assert.equal(running.entities()[0]!.values.value, 3);
        //  too soon after the last
        assert.equal(await running.use(object(), 'add', {}, Ana), 'Visitors is busy. Try again in a moment.');
        now += 1000;
        assert.equal(await running.use(object(), 'reset', {}, Ana), null);
        now += 1000;
        assert.equal(await running.use(object(), 'reset', {}, Ana), 'The counter is at 0 already.');
        assert.deepEqual(running.states.get('coolbbs/visitors')!.keep, { count: 0 });
        assert.equal(running.entities()[0]!.values.value, 0);
    });

    it('is used from its page: a form for each action, asking first where it says, as its owner', async () => {
        await make();
        await running.tick();
        const config = draftConfig({
            domain: 'hub.test',
            database: ':memory:',
            site: { publicUrl: 'https://hub.test', signingKey: 'k' },
            space: { enabled: true, join: 'anyone', live: { enabled: true } },
            compute: { enabled: true, owners: ['coolbbs'], programs: [Program], fetch: [] },
        });
        const registry = new Registry(':memory:', config.registration);
        registry.add('coolbbs', SysopDid, null, { web: 8080, ws: 8810 });
        registry.proxyOpened('coolbbs', 'web', null);
        const signin = new SignIn(registry.db, config);
        const site = createSite({ config, registry, signin, liveObjects: running, now: () => now });
        await new Promise<void>(done => site.listen(0, '127.0.0.1', done));
        const origin = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
        const owner = signin.createSession({ did: SysopDid, handle: 'sysop.example' });
        const other = signin.createSession({ did: OtherSysopDid, handle: 'ben.example' });
        const post = (session: string | null, fields: Record<string, string>) =>
            fetch(`${origin}/objects/coolbbs/visitors/use`, {
                method: 'POST',
                redirect: 'manual',
                headers: {
                    origin: 'https://hub.test',
                    'content-type': 'application/x-www-form-urlencoded',
                    ...(session ? { cookie: `hub_session=${session}` } : {}),
                },
                body: new URLSearchParams(fields).toString(),
            });
        try {
            //  signed out: the actions and who may, no forms
            const page = await (await fetch(`${origin}/objects/coolbbs/visitors`)).text();
            assert.match(page, /<h2>Use it<\/h2>/);
            assert.match(
                page,
                /<strong>Add<\/strong> <span class="dim">For anyone standing near Visitors\.<\/span>/
            );
            assert.match(page, /It changes when someone uses it\./);
            assert.ok(!page.includes('action="/objects/coolbbs/visitors/use"'));
            assert.equal((await post(null, { action: 'add' })).status, 401);
            //  signed in: forms
            const mine = await (
                await fetch(`${origin}/objects/coolbbs/visitors`, {
                    headers: { cookie: `hub_session=${owner}` },
                })
            ).text();
            assert.match(mine, /<form method="post" action="\/objects\/coolbbs\/visitors\/use">/);
            assert.match(
                mine,
                /<input type="number" id="a-add-amount" name="arg\.amount" min="-100" max="100" step="any">/
            );
            //  someone else, not near it
            const refused = await post(other, { action: 'add', 'arg.amount': '2' });
            assert.equal(refused.status, 409);
            assert.match(await refused.text(), /Only someone near Visitors can do that/);
            //  its owner may
            const done = await post(owner, { action: 'add', 'arg.amount': '2' });
            assert.equal(done.status, 303);
            assert.equal(done.headers.get('location'), '/objects/coolbbs/visitors');
            assert.equal(running.entities()[0]!.values.value, 2);
            //  a reset asks first
            now += 1000;
            const ask = await post(owner, { action: 'reset' });
            assert.equal(ask.status, 200);
            const question = await ask.text();
            assert.match(question, /<p>Back to 0\?<\/p>/);
            assert.match(question, /<input type="hidden" name="confirmed" value="yes">/);
            assert.equal(running.entities()[0]!.values.value, 2, 'not yet');
            assert.equal((await post(owner, { action: 'reset', confirmed: 'yes' })).status, 303);
            assert.equal(running.entities()[0]!.values.value, 0);
            //  from somewhere else: refused
            const elsewhere = await fetch(`${origin}/objects/coolbbs/visitors/use`, {
                method: 'POST',
                headers: { origin: 'https://evil.test', cookie: `hub_session=${owner}` },
                body: 'action=add',
            });
            assert.equal(elsewhere.status, 403);
        } finally {
            site.closeAllConnections();
            await new Promise(done => site.close(done));
        }
    });

    it('runs actions one at a time, in order, each from what the last kept', async () => {
        await make();
        await running.tick();
        const asked = [1, 2, 3].map(n => {
            const r = running.use(object(), 'add', { amount: n }, Ana);
            now += 1000;
            return r;
        });
        assert.deepEqual(await Promise.all(asked), [null, null, null]);
        assert.deepEqual(running.states.get('coolbbs/visitors')!.keep, { count: 6 });
    });
});

describe('who may act on an object', () => {
    //  (|built|: things builders made, as the live model has them)
    function setup(compute: Record<string, unknown> = {}, built: { id: string; zone: string; game?: string }[] = []) {
        const config = draftConfig({
            compute,
            domain: 'hub.test',
            database: ':memory:',
            site: { publicUrl: 'https://hub.test' },
            space: {
                enabled: true,
                join: 'anyone',
                chat: { enabled: true },
                live: { enabled: true },
                places: [
                    {
                        id: 'entry',
                        title: 'The Entryway',
                        exits: [{ name: 'north', to: 'garden', back: 'south' }],
                    },
                    { id: 'garden', title: 'The Garden' },
                ],
            },
        });
        const registry = new Registry(':memory:', config.registration);
        registry.add('coolbbs', SysopDid, null, { web: 8080, ws: 8810 });
        registry.proxyOpened('coolbbs', 'web', null);
        const profiles = new Profiles(registry.db);
        const presence = new Presence(registry, config, profiles);
        profiles.signedIn({ did: OtherSysopDid, handle: 'ben.example' });
        const world = new World(config);
        world.later = (_ms, fn) => fn();
        const acted: unknown[] = [];
        const actions: ActionSpec[] = actionsOf([
            ...Actions,
            { name: 'look', who: 'anyone' },
            { name: 'wave', who: 'here', say: '{by} waves at {object}' },
            { name: 'wind', who: 'owner' },
        ])!;
        const entity = {
            id: `object:${Did}/visitors`,
            type: 'object',
            owner: 'leaf:coolbbs',
            title: 'Visitors',
            zone: null,
            actions,
        } as unknown as ObjectEntity;
        const live = new Live(
            {
                config,
                registry,
                presence,
                profiles,
                chat: { present: () => [] } as unknown as Chat,
                world,
                objects: () => [entity],
                built: () => built as never,
                act: async (object, action, args, by) => {
                    acted.push({ object, action, args, by });
                    return null;
                },
            },
            { sessionValid: () => true }
        );
        return { live, world, acted, entity, presence };
    }

    //  a viewer of the live stream, by their DID, and what it was sent
    function viewerOf(did: string) {
        const sent: Record<string, unknown>[] = [];
        const viewer = {
            you: `person:${did}`,
            did,
            bbs: null,
            actor: did,
            allowed: () => true,
            why: () => '',
            muter: did,
            view: { entities: [], presence: [], groups: [], links: [] },
            peer: {
                send: (t: string) => sent.push(JSON.parse(t) as Record<string, unknown>),
                backlog: () => 0,
            },
            at: null,
            atSince: '',
            acted: 0,
            said: [],
        };
        return { viewer, sent };
    }

    it("says what was done in the object's place, to those there who didn't mute who did it", async () => {
        const { live, world, entity, presence } = setup();
        const ben = OtherSysopDid;
        const watcher = 'did:plc:watcher';
        const elsewhere = 'did:plc:elsewhere';
        const muting = 'did:plc:muting';
        const views = [ben, watcher, elsewhere, muting].map(viewerOf);
        views.forEach(v => live.viewers.add(v.viewer as never));
        world.enter(ben);
        world.enter(watcher);
        world.enter(muting);
        world.enter(elsewhere);
        world.go(elsewhere, 'north');
        presence.moderation.mute(muting, `person:${ben}`, '@ben.example');
        assert.equal(await live.use(ben, live.actorOf(ben), entity.id, 'wave', {}), null);
        const lines = views.map(v => v.sent.filter(m => /\.acted$/.test(String(m.$type))));
        assert.deepEqual(lines[0], [
            {
                $type: 'nexus.cyberspace.dev.space.acted',
                version: 1,
                seq: live.seq,
                object: entity.id,
                by: `person:${ben}`,
                text: '@ben.example waves at Visitors',
            },
        ]);
        assert.equal(lines[1]!.length, 1, 'someone else in the place');
        assert.equal(lines[2]!.length, 0, 'someone elsewhere');
        assert.equal(lines[3]!.length, 0, 'someone who muted them');
        //  an action without a line says nothing
        assert.equal(await live.use(ben, live.actorOf(ben), entity.id, 'look', {}), null);
        assert.equal(views[1]!.sent.filter(m => /\.acted$/.test(String(m.$type))).length, 1);
    });

    it('holds each person, and the objects of each board, to so many actions a minute', async () => {
        let clock = Date.parse('2026-11-29T12:00:00Z');
        const { live, world, entity } = setup({ perPerson: { actions: 3 }, perOwner: { actions: 5 } });
        live.now = () => clock;
        world.enter(OtherSysopDid);
        world.enter(SysopDid);
        const use = (did: string) => live.use(did, live.actorOf(did), entity.id, 'look', {});
        for (let i = 0; i < 3; i++) {
            assert.equal(await use(OtherSysopDid), null);
        }
        assert.equal(await use(OtherSysopDid), "You're doing that too often: try again in a minute.");
        assert.equal(await use(SysopDid), null);
        assert.equal(await use(SysopDid), null);
        assert.equal(await use(SysopDid), 'Visitors and the objects beside it are busy: try again in a minute.');
        //  a minute on, both may again
        clock += 61_000;
        assert.equal(await use(OtherSysopDid), null);
        assert.equal(await use(SysopDid), null);
    });

    it('checks the object, its action, who may, and its arguments, before its program runs', async () => {
        const { live, world, acted, entity } = setup();
        const ben = OtherSysopDid;
        const by = live.actorOf(ben);
        assert.deepEqual(by, { id: `person:${ben}`, label: '@ben.example' });
        const use = (name: string, args: unknown = {}, object = entity.id) =>
            live.use(ben, by, object, name, args);

        //  only those in the world act on what is in it
        assert.equal(await use('look'), "You're not in the world: open the chat to step in first.");
        world.enter(ben);
        assert.equal(await use('add', {}, 'object:did:plc:cool/none'), "There's nothing like that here.");
        assert.equal(await use('dance'), 'Visitors can\'t do "dance".');
        assert.equal(await use('look'), null, 'anyone may');
        assert.equal(await use('wind'), 'Only the owner of Visitors can do that.');

        //  the object stands in the entryway, where its board is
        assert.equal(await use('wave'), null);
        assert.match((await use('add'))!, /^Only someone near/);
        assert.equal(world.approach(ben, entity.id, new Set([entity.id])), null);
        assert.equal(await use('add', { amount: 1000 }), '"amount" must be a number from -100 to 100.');
        assert.equal(await use('add', { amount: '2', other: 1 }), null);
        assert.deepEqual(acted.at(-1), { object: entity.id, action: 'add', args: { amount: 2 }, by });
        //  elsewhere, not near it
        world.go(ben, 'north');
        assert.match((await use('wave'))!, /^Only someone in the same place as Visitors/);
        assert.match((await use('reset'))!, /^Only someone in|^Only someone near/);
        assert.equal(acted.length, 3);
    });

    it('takes a thing that holds the game, elsewhere, as the game itself (a chessboard played on a floor pad, H49)', async () => {
        const pad = { id: 'built:pad', zone: 'zone:garden', game: `object:${Did}/visitors` };
        const { live, world, acted } = setup({}, [pad, { id: 'built:other', zone: 'zone:garden' }]);
        const ben = OtherSysopDid;
        const use = (name: string) => live.use(ben, live.actorOf(ben), pad.game, name, {});
        world.enter(ben);
        world.go(ben, 'north');
        //  in the pad's place: as if in the game's
        assert.equal(await use('wave'), null);
        assert.match((await use('add'))!, /^Only someone near/);
        //  by another thing there: not near it
        assert.equal(world.approach(ben, 'built:other', new Set(['built:other'])), null);
        assert.match((await use('add'))!, /^Only someone near/);
        //  by the pad: near it
        assert.equal(world.approach(ben, 'built:pad', new Set(['built:pad'])), null);
        assert.equal(await use('add'), null);
        assert.equal(acted.length, 2);
    });

    it("takes sitting in a player's seat at the game as being near it (2026-12-21)", async () => {
        const game = `object:${Did}/visitors`;
        const pad = { id: 'built:pad', zone: 'zone:garden', game };
        const chair = { id: 'built:chair', zone: 'zone:garden', seats: [{ at: { x: 0, y: 0.45, z: 0 } }], plays: { game, side: 'white' } };
        const other = { id: 'built:stool', zone: 'zone:garden', seats: [{ at: { x: 0, y: 0.45, z: 0 } }] };
        const { live, world, acted } = setup({}, [pad, chair, other]);
        const ben = OtherSysopDid;
        const use = (name: string) => live.use(ben, live.actorOf(ben), game, name, {});
        world.enter(ben);
        world.go(ben, 'north');
        //  on another seat: not near it
        assert.equal(world.sit(ben, { thing: 'stool', index: 0 }, { x: 3, y: 0.45, z: 3 } as never, 0), null);
        assert.match((await use('add'))!, /^Only someone near/);
        //  in the game's chair: near it
        assert.equal(world.sit(ben, { thing: 'chair', index: 0 }, { x: 1, y: 0.45, z: 1 } as never, 0), null);
        assert.equal(await use('add'), null);
        assert.equal(acted.length, 1);
    });

    it('hears many edits a minute, counted apart from the rest, and answers what it refuses', async () => {
        const { live } = setup();
        const sent: { ref?: string; code?: string }[] = [];
        const viewer = { you: `person:${OtherSysopDid}`, actor: OtherSysopDid, acted: 0, said: [], peer: { send: (t: string) => sent.push(JSON.parse(t) as { ref?: string }), backlog: () => 0 } };
        const edit = (n: number) => live.hear(viewer as never, JSON.stringify({ $type: 'nexus.cyberspace.dev.space.edit', version: 1, ref: `e${n}`, op: 'status' }));
        for (let i = 0; i < 180; i++) {
            edit(i);
        }
        assert.equal(sent.length, 180);
        assert.ok(sent.every(x => 'edit.often' !== x.code));
        edit(180);
        assert.deepEqual([sent.at(-1)?.ref, sent.at(-1)?.code], ['e180', 'edit.often']);
        for (let i = 181; i < 500; i++) {
            edit(i);
        }
        assert.equal(sent.length, 360, 'a flood is not answered for ever');
        assert.equal(viewer.said.length, 0);
    });

    it('takes a use message on the live stream, answering a refusal with a notice', async () => {
        const { live, world, acted, entity } = setup();
        world.enter(OtherSysopDid);
        const sent: Record<string, unknown>[] = [];
        const viewer = {
            you: `person:${OtherSysopDid}`,
            did: OtherSysopDid,
            bbs: null,
            actor: OtherSysopDid,
            allowed: () => true,
            why: () => '',
            muter: OtherSysopDid,
            view: { entities: [], presence: [], groups: [], links: [] },
            peer: {
                send: (t: string) => sent.push(JSON.parse(t) as Record<string, unknown>),
                backlog: () => 0,
            },
            at: null,
            atSince: '',
            acted: 0,
            said: [],
        };
        const say = async (m: unknown) => {
            live.hear(viewer as never, JSON.stringify(m));
            await new Promise(r => setImmediate(r));
        };
        await say({ $type: 'nexus.cyberspace.dev.space.use', object: entity.id, action: 'look' });
        assert.deepEqual(acted.at(-1), {
            object: entity.id,
            action: 'look',
            args: {},
            by: live.actorOf(OtherSysopDid),
        });
        assert.equal(sent.length, 0);
        await say({
            $type: 'nexus.cyberspace.dev.space.use',
            object: entity.id,
            action: 'add',
            args: { amount: 1 },
        });
        assert.equal(sent.at(-1)?.$type, 'nexus.cyberspace.dev.space.notice');
        assert.match(String(sent.at(-1)?.text), /^Only someone near Visitors/);
        //  a watcher can't act
        await say({ $type: 'nexus.cyberspace.dev.space.use', object: entity.id, action: 'look', nothing: 1 });
        viewer.actor = null as never;
        await say({ $type: 'nexus.cyberspace.dev.space.use', object: entity.id, action: 'look' });
        assert.equal(acted.length, 2);
    });

    it("lets the object's owner use any of its actions, from anywhere in the world", async () => {
        const { live, world, acted, entity } = setup();
        assert.match((await live.use(SysopDid, live.actorOf(SysopDid), entity.id, 'wind', {}))!, /not in the world/);
        world.enter(SysopDid);
        world.go(SysopDid, 'north');
        assert.equal(await live.use(SysopDid, live.actorOf(SysopDid), entity.id, 'wind', {}), null);
        assert.equal(await live.use(SysopDid, live.actorOf(SysopDid), entity.id, 'reset', {}), null);
        assert.equal(acted.length, 2);
    });
});

describe("an action's line", () => {
    it('is plain text naming who, the object, and its own arguments, or the manifest is refused', () => {
        const [move] = actionsOf([
            {
                name: 'move',
                who: 'anyone',
                args: { move: { kind: 'text', maxLength: 10 }, fast: { kind: 'boolean' } },
                say: '{by} moves\n {move} on {object}',
            },
        ])!;
        assert.equal(move!.say, '{by} moves {move} on {object}');
        assert.equal(sayLine(move!, '@ana.example', 'Chessboard', { move: 'e2e4' }), '@ana.example moves e2e4 on Chessboard');
        assert.equal(sayLine(move!, '@ana', 'Board', {}), '@ana moves on Board', 'an argument not given left out');
        assert.equal(
            actionsOf([{ name: 'move', who: 'anyone', say: '{by} moves {to}' }]),
            null,
            'a placeholder it has no argument for'
        );
        assert.equal(sayLine({ name: 'x', label: 'x', args: {}, who: 'anyone' }, '@a', 'B', {}), null);
        const [cheer] = actionsOf([
            { name: 'cheer', who: 'anyone', args: { loud: { kind: 'boolean' } }, say: 'Loud: {loud}. {by}' },
        ])!;
        assert.equal(sayLine(cheer!, '@a‮b', 'B', { loud: true }), 'Loud: yes. @a b');
        assert.equal(actionsOf([{ name: 'x', who: 'anyone', say: 'y'.repeat(300) }])![0]!.say!.length, 120);
    });
});
