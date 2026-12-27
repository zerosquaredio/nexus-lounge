import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkLook, HubLooks, isOggAudio, libraryOf, limitFor, lookLimits, MaxSoundSeconds, oggSeconds, slotInfo, slotOfFor, SlotNames, WorldLooks } from '../src/looks.ts';
import { BoardFiles } from '../src/board_files.ts';
import { manifestLooks, manifestSlots } from '../src/board_manifests.ts';
import type { Chat } from '../src/chat.ts';
import { buildState } from '../src/live.ts';
import { Presence } from '../src/presence.ts';
import { Profiles } from '../src/profiles.ts';
import { Registry } from '../src/registry.ts';
import { World } from '../src/world.ts';
import { draftConfig, SysopDid } from './helpers.ts';
import { makeConfig } from '../src/config.ts';
import { manifest, protocolPage } from '../src/protocols.ts';
import { box, buildGlb, makePng, strip } from './glb.ts';
import { DefaultBudgets } from '../src/levels.ts';
import { HubCuts } from '../src/hub_cuts.ts';
import { checkGlb, hubCopyBudget } from '../src/gltf.ts';

const Limits = { model: 1024 * 1024, picture: 64 * 1024, sound: 64 * 1024 };

test("a model's bytes are its level's (asset levels, decision 8): the lesser of the hub's limit and its level's", () => {
    const mb = 1024 * 1024;
    const files = { model: 32 * mb, picture: 2 * mb, sound: 4 * mb, ansi: 1, program: 1, source: 1, type: 1, gallery: 1, voice: 1 };
    const limits = lookLimits(files, DefaultBudgets);
    assert.deepEqual([limitFor(limits, 'model', '3d'), limitFor(limits, 'model', '3d-low'), limitFor(limits, 'model', null), limitFor(limits, 'picture', '3d')], [32 * mb, 8 * mb, 8 * mb, 2 * mb]);
    assert.equal(limitFor(lookLimits({ ...files, model: 16 * mb }, DefaultBudgets), 'model', '3d'), 16 * mb, "the hub's own limit lower");
    assert.equal(limitFor(lookLimits(files), 'model', '3d-low'), 32 * mb, 'without budgets, the kind\'s');
    const tight = { ...DefaultBudgets, '3d-low': { ...DefaultBudgets['3d-low'], fileBytes: 10 } };
    assert.throws(() => checkLook('model', buildGlb({ meshes: [{ primitives: [box(1, 1, 1)] }], nodes: [{ mesh: 0 }] }), limitFor(lookLimits(files, tight), 'model', '3d-low'), '3d-low'), /more than the 10/);
});
const door = () => buildGlb({ meshes: [{ primitives: [box(1.4, 2.3, 0.2)] }], nodes: [{ mesh: 0 }] });
const figure = () => buildGlb({ meshes: [{ primitives: [box(0.5, 1.8, 0.3)] }], nodes: [{ mesh: 0 }] });

//  an Ogg stream's first page (header, one segment, the codec's header:
//  Opus at 48 kHz, Vorbis at |rate|), and with |granule|, a last page
//  saying how many samples it plays
function ogg(codec = 'OpusHead', granule?: bigint, rate = 44_100): Buffer {
    const head = Buffer.alloc(28);
    head.write('OggS', 0, 'latin1');
    head[26] = 1;
    head[27] = 19;
    const id = Buffer.alloc(19);
    if ('vorbis' === codec) {
        id.writeUInt32LE(rate, 5);
    }
    const first = Buffer.concat([head, Buffer.from(codec, 'latin1'), id]);
    if (undefined === granule) {
        return first;
    }
    const last = Buffer.alloc(28);
    last.write('OggS', 0, 'latin1');
    last.writeBigInt64LE(granule, 6);
    last[26] = 1;
    last[27] = 0;
    return Buffer.concat([first, last]);
}

function setup(now = { t: 0 }) {
    const dir = mkdtempSync(join(tmpdir(), 'hub-looks-'));
    const looks = new HubLooks(
        dir,
        () => Limits,
        () => now.t
    );
    return { dir, looks, now, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test('a sound: how long it plays, from its last page, and no longer than a sound may', () => {
    assert.equal(oggSeconds(ogg('OpusHead', 30n * 48_000n)), 30);
    assert.equal(oggSeconds(ogg('vorbis', 90n * 22_050n, 22_050)), 90);
    assert.equal(oggSeconds(ogg('vorbis', 10n, 0)), null, 'no rate');
    assert.equal(oggSeconds(ogg('FLAC')), null);
    assert.equal(checkLook('sound', ogg('OpusHead', 30n * 48_000n), Limits.sound).mediaType, 'audio/ogg');
    const long = ogg('OpusHead', BigInt(MaxSoundSeconds + 1) * 48_000n);
    assert.throws(() => checkLook('sound', long, Limits.sound), /more than the 600 a sound may/);
});

test('slots: the list, object:<type>, and what a manifest file fills', () => {
    assert.ok(SlotNames.includes('door'));
    assert.equal(slotInfo('door')!.kind, 'model');
    assert.equal(slotInfo('floor')!.kind, 'picture');
    assert.equal(slotInfo('sound')!.kind, 'sound');
    assert.equal(slotInfo('object:robot-cat')!.kind, 'model');
    assert.equal(slotInfo('object:'), null);
    assert.equal(slotInfo('roof'), null);
    assert.equal(slotOfFor('slot:door'), 'door');
    assert.equal(slotOfFor('slot:roof'), null);
    assert.equal(slotOfFor('splash'), null);
    assert.equal(slotOfFor(7), null);
});

test('a file checked for its slot: a model cleaned, a picture and a sound by their headers, the rest refused', () => {
    const m = checkLook('model', door(), Limits.model);
    assert.equal(m.mediaType, 'model/gltf-binary');
    assert.match(m.sha256, /^[0-9a-f]{64}$/);
    const p = checkLook('picture', makePng({ width: 4, height: 4, colour: [1, 2, 3] }), Limits.picture);
    assert.equal(p.mediaType, 'image/png');
    assert.equal(checkLook('sound', ogg(), Limits.sound).mediaType, 'audio/ogg');
    assert.ok(isOggAudio(ogg('\x01vorbis')));
    assert.ok(!isOggAudio(ogg('FLAC')));
    assert.throws(() => checkLook('model', Buffer.from('not a model'), Limits.model));
    assert.throws(() => checkLook('picture', Buffer.from('GIF89a........'), Limits.picture), /PNG or a JPEG/);
    assert.throws(() => checkLook('sound', ogg('FLAC'), Limits.sound), /Ogg Vorbis or Ogg Opus/);
    assert.throws(() => checkLook('model', door(), 10), /more than the 10/);
});

test("the hub's looks: set, listed, served, cleared, and files no one names let go", () => {
    const s = setup();
    try {
        const f = s.looks.set('door', door(), 'door.glb');
        assert.equal(f.kind, 'model');
        assert.equal(s.looks.slots().door!.sha256, f.sha256);
        assert.equal(s.looks.file(f.sha256)!.type, 'model/gltf-binary');
        assert.ok(existsSync(s.looks.file(f.sha256)!.path));
        assert.throws(() => s.looks.set('roof', door(), 'x'), /isn't a slot/);
        assert.throws(() => s.looks.set('floor', door(), 'x'), /PNG or a JPEG/);
        const m = s.looks.manifest();
        assert.deepEqual(m.files, [
            {
                sha256: f.sha256,
                size: f.size,
                kind: 'model',
                mediaType: 'model/gltf-binary',
                for: 'slot:door',
                url: `/assets/${f.sha256}`,
            },
        ]);
        assert.equal(m.slots.floor!.kind, 'picture');
        assert.ok(s.looks.clear('door'));
        assert.ok(!s.looks.clear('door'));
        assert.equal(s.looks.file(f.sha256), null);
        assert.deepEqual(readdirSync(join(s.dir, 'files')), []);
    } finally {
        s.done();
    }
});

test('looks offered to people: titled, not twice, withdrawn by their first digits', () => {
    const s = setup();
    try {
        assert.throws(() => s.looks.offer(figure(), '', 'f.glb'), /--title/);
        const o = s.looks.offer(figure(), 'Plain figure', 'f.glb');
        assert.throws(() => s.looks.offer(figure(), 'Again', 'f.glb'), /offered already/);
        assert.deepEqual(
            s.looks.offered().map(x => x.title),
            ['Plain figure']
        );
        assert.equal(s.looks.manifest().offered[0]!.url, `/assets/${o.sha256}`);
        assert.equal(s.looks.withdraw(o.sha256.slice(0, 6)), null);
        assert.equal(s.looks.withdraw(o.sha256.slice(0, 12))!.title, 'Plain figure');
        assert.deepEqual(s.looks.offered(), []);
    } finally {
        s.done();
    }
});

test('what hubctl sets, the running hub reads within seconds', () => {
    const s = setup();
    try {
        const hub = new HubLooks(
            s.dir,
            () => Limits,
            () => s.now.t
        );
        assert.deepEqual(hub.slots(), {});
        s.looks.set('door', door(), 'door.glb');
        //  read at most every two seconds
        assert.deepEqual(hub.slots(), {});
        s.now.t += 2500;
        assert.ok(hub.slots().door);
    } finally {
        s.done();
    }
});

test("the hub's public manifest and /protocol say its looks", () => {
    const s = setup();
    try {
        const config = makeConfig({ domain: 'hub.example' });
        assert.equal((manifest(config) as { looks?: unknown }).looks, undefined);
        const f = s.looks.set('door', door(), 'door.glb');
        const m = manifest(config, s.looks) as { looks: { files: { for: string; sha256: string }[] } };
        assert.deepEqual(
            m.looks.files.map(x => [x.for, x.sha256]),
            [['slot:door', f.sha256]]
        );
        const page = protocolPage(config, s.looks);
        assert.match(page, /<h2>Looks<\/h2>/);
        assert.match(page, /<code>door<\/code><\/td><td>model<\/td><td>[^<]*<\/td><td>the hub's own/);
        assert.match(page, /<code>floor<\/code><\/td><td>picture<\/td><td>[^<]*<\/td><td>built in/);
    } finally {
        s.done();
    }
});

//  ---- the layers (step 5b) ----

test("a manifest's slots: each once, by the first file of the kind it takes", () => {
    const a = 'a'.repeat(64);
    const b = 'b'.repeat(64);
    assert.deepEqual(
        manifestSlots({
            files: [
                { sha256: a, size: 1, kind: 'picture', for: 'slot:door' },
                { sha256: b.toUpperCase(), size: 1, kind: 'model', for: 'slot:door' },
                { sha256: a, size: 1, kind: 'model', for: 'slot:door' },
                { sha256: a, size: 1, kind: 'picture', for: 'slot:floor' },
                { sha256: a, size: 1, kind: 'model', for: 'slot:roof' },
                { sha256: a, size: 1, kind: 'model', for: 'splash' },
                { sha256: 'short', size: 1, kind: 'model', for: 'slot:mob' },
            ],
        }),
        {
            //  the picture beside its model: its picture for the map (step 5)
            door: { sha256: b, kind: 'model', level: '3d', made: 'hand', levels: { '3d': { sha256: b, made: 'hand' } }, icon: { sha256: a, made: 'hand' } },
            floor: { sha256: a, kind: 'picture', level: '3d', made: 'hand', levels: { '3d': { sha256: a, made: 'hand' } } },
        }
    );
    assert.deepEqual(manifestSlots(null), {});
    //  a look's credit, from its files (one not a credit left out)
    const credit = { text: 'Doors by angeliqueshelley', url: 'https://skfb.ly/oRHUM', licence: 'CC-BY-4.0' };
    const credited = manifestSlots({
        files: [
            { sha256: a, size: 1, kind: 'model', for: 'slot:door', credit },
            { sha256: b, size: 1, kind: 'model', for: 'slot:person', credit: { licence: 'CC0-1.0' } },
        ],
    });
    assert.deepEqual(credited.door!.credit, credit);
    assert.equal(credited.person!.credit, undefined);
});

test("a manifest's files at each level (build_asset_levels.md step 1): said or their kind's, how made, and the usual one drawn", () => {
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(x => x.repeat(64));
    const value = {
        files: [
            { sha256: a, size: 1, kind: 'model', for: 'slot:door', level: '3d-low', made: 'checked' },
            { sha256: b, size: 1, kind: 'model', for: 'slot:door', level: '3d' },
            { sha256: c, size: 1, kind: 'model', for: 'slot:door', level: '3d-ultra' },
            { sha256: d, size: 1, kind: 'model', for: 'slot:mob', level: 'map' },
            { sha256: c, size: 1, kind: 'picture', for: 'slot:board', level: 'map' },
            { sha256: d, size: 1, kind: 'ansi', for: 'at://did:plc:x/nexus.cyberspace.board.object/1' },
            { sha256: a, size: 1, kind: 'sound', for: 'slot:sound', level: 'map' },
        ],
    };
    const slots = manifestSlots(value);
    assert.deepEqual([slots.door!.sha256, slots.door!.level], [b, '3d'], "the kind's own level drawn, though named second");
    assert.deepEqual(slots.door!.levels, { '3d-low': { sha256: a, made: 'checked' }, '3d': { sha256: b, made: 'hand' } });
    assert.equal(slots.mob, undefined, 'a model is no map look');
    const looks = manifestLooks(value);
    assert.deepEqual(
        looks.map(l => [l.sha256[0], l.kind, l.slot, l.level, l.made, l.said]),
        [
            ['a', 'model', 'door', '3d-low', 'checked', true],
            ['b', 'model', 'door', '3d', 'hand', true],
            ['c', 'model', 'door', null, 'hand', true],
            ['d', 'model', 'mob', null, 'hand', true],
            ['c', 'picture', 'board', 'map', 'hand', true],
            ['d', 'ansi', null, 'ansi', 'hand', false],
        ],
        "a level unknown here, or its kind can't be, kept as none; a sound has no level"
    );
});

function layers(cuts?: HubCuts, ruled?: (board: string, slot: string) => string | null) {
    const s = setup();
    const files = new BoardFiles(
        join(s.dir, 'board-files'),
        () => makeConfig({ domain: 'hub.example' }).assets.boardFiles
    );
    const boardDoor = buildGlb({ meshes: [{ primitives: [box(1, 2, 0.1)] }], nodes: [{ mesh: 0 }] });
    const named = [
        { sha256: sha(boardDoor), size: boardDoor.length, kind: 'model' as const },
        { sha256: sha(Junk), size: Junk.length, kind: 'model' as const },
    ];
    files.name('cool', named);
    files.put(named[0]!.sha256, boardDoor);
    files.put(named[1]!.sha256, Junk);
    const slots: Record<string, Record<string, { sha256: string; kind: 'model'; level?: string; levels?: Record<string, { sha256: string }>; icon?: { sha256: string }; credit?: { text: string; licence?: string } }>> = {
        cool: {
            door: { sha256: named[0]!.sha256, kind: 'model' },
            mob: { sha256: named[1]!.sha256, kind: 'model' },
        },
    };
    const blocked = new Set<string>();
    const logged: string[] = [];
    const world = new WorldLooks(
        {
            hub: s.looks,
            files,
            slotsOf: b => slots[b] ?? {},
            blocked: h => blocked.has(h),
            maxBytes: () => Limits,
            ...(cuts ? { cuts } : {}),
            ...(ruled ? { ruledOut: ruled } : {}),
            log: l => logged.push(l),
        },
        join(s.dir, 'board-looks')
    );
    return { ...s, files, world, slots, blocked, logged, named };
}
const Junk = Buffer.from('not a model at all');
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

test("looks by layer: a board's own over the hub's, the hub's over the built-in shape", () => {
    const s = layers();
    try {
        assert.equal(s.world.pick(null, ['door']), null, 'nothing set: the built-in shape');
        const hubDoor = s.looks.set('door', door(), 'door.glb');
        assert.equal(s.world.pick(null, ['door'])!.sha256, hubDoor.sha256);
        const theirs = s.world.pick('cool', ['door'])!;
        assert.notEqual(theirs.sha256, hubDoor.sha256);
        assert.equal(theirs.url, `/assets/${theirs.sha256}`);
        //  served: the cleaned copy
        assert.ok(existsSync(s.world.file(theirs.sha256)!.path));
        assert.equal(s.world.file(theirs.sha256)!.type, 'model/gltf-binary');
        //  in another board's rooms, and the hub's, the hub's
        assert.equal(s.world.pick('other', ['door'])!.sha256, hubDoor.sha256);
        assert.deepEqual(Object.keys(s.world.place('cool')), ['door']);
        assert.equal(s.world.place('cool').door!.sha256, theirs.sha256);
        assert.equal(s.world.place(null).door!.sha256, hubDoor.sha256);
        //  its credit, as its manifest gives it, with the look
        const credit = { text: 'Doors by angeliqueshelley', licence: 'CC-BY-4.0' };
        s.slots.cool!.door!.credit = credit;
        assert.deepEqual(s.world.pick('cool', ['door'])!.credit, credit);
        delete s.slots.cool!.door!.credit;
        //  the board's layer first, whatever the slot: its "object" before
        //  the hub's "object:cat"
        s.looks.set('object:cat', door(), 'cat.glb');
        s.slots.cool!.object = s.slots.cool!.door!;
        assert.equal(s.world.pick('cool', ['object:cat', 'object'])!.sha256, theirs.sha256);
        assert.notEqual(s.world.pick(null, ['object:cat', 'object']), null);
    } finally {
        s.done();
    }
});

test("a board's look carries its hand-made 3d-low model as its low version, once kept and passed (asset levels, step 5)", () => {
    const s = layers();
    try {
        const full = buildGlb({ meshes: [{ primitives: [box(1, 2, 0.1)] }], nodes: [{ mesh: 0 }] });
        const light = buildGlb({ meshes: [{ primitives: [box(1, 2, 0.12)] }], nodes: [{ mesh: 0 }] });
        s.slots.cool!.person = { sha256: sha(full), kind: 'model', level: '3d', levels: { '3d': { sha256: sha(full) }, '3d-low': { sha256: sha(light) } } };
        s.files.name('cool', [
            { sha256: sha(full), size: full.length, kind: 'model' },
            { sha256: sha(light), size: light.length, kind: 'model' },
        ]);
        s.files.put(sha(full), full);
        assert.equal(s.world.boardLook('cool', 'person')!.low, undefined, 'the low one not kept yet');
        s.files.put(sha(light), light);
        const look = s.world.boardLook('cool', 'person')!;
        assert.ok(look.low && look.low.sha256 !== look.sha256);
        assert.equal(look.low.url, `/assets/${look.low.sha256}`);
        assert.ok(s.world.file(look.low.sha256), 'served, cleaned');
        //  a slot whose only model is 3d-low: drawn at every Detail, no low of its own
        s.slots.cool!.person = { sha256: sha(light), kind: 'model', level: '3d-low', levels: { '3d-low': { sha256: sha(light) } } };
        assert.equal(s.world.boardLook('cool', 'person')!.low, undefined);
        //  a low one that fails its check: the look without it
        s.slots.cool!.person = { sha256: sha(full), kind: 'model', level: '3d', levels: { '3d-low': { sha256: sha(Junk) } } };
        assert.equal(s.world.boardLook('cool', 'person')!.low, undefined);
    } finally {
        s.done();
    }
});

test("a model no light copy can be made of: Medium's stands in for it", async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cuts-'));
    const copy = checkGlb(buildGlb({ meshes: [{ primitives: [box(0.5, 1, 0.05)] }], nodes: [{ mesh: 0 }] }), hubCopyBudget('3d-low', 8 * 1024 * 1024)).cleaned;
    const cuts = new HubCuts(
        {
            fill: () => ({ enabled: true, seconds: 30 }),
            budgets: () => DefaultBudgets,
            cut: async (_, target) => (target.triangles < 100_000 ? { error: 'too many pieces' } : { glb: copy, figures: { trianglesBefore: 12, trianglesAfter: 12, drawCallsBefore: 1, drawCallsAfter: 1, textures: 0 } }),
        },
        dir
    );
    const s = layers(cuts);
    try {
        s.world.pick('cool', ['door']);
        await cuts.idle();
        const look = s.world.pick('cool', ['door'])!;
        assert.equal(look.low!.sha256, sha(copy));
        assert.equal(look.mid!.sha256, sha(copy));
    } finally {
        s.done();
        rmSync(dir, { recursive: true, force: true });
    }
});

test("where its maker made no low version, a model gets the hub's own copy once made (asset levels, step 6)", async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cuts-'));
    const copy = checkGlb(buildGlb({ meshes: [{ primitives: [box(0.5, 1, 0.05)] }], nodes: [{ mesh: 0 }] }), hubCopyBudget('3d-low', 8 * 1024 * 1024)).cleaned;
    const asked: string[] = [];
    const cuts = new HubCuts(
        {
            fill: () => ({ enabled: true, seconds: 30 }),
            budgets: () => DefaultBudgets,
            cut: async body => {
                asked.push(sha(body));
                return { glb: copy, figures: { trianglesBefore: 12, trianglesAfter: 12, drawCallsBefore: 1, drawCallsAfter: 1, textures: 0 } };
            },
        },
        dir
    );
    const s = layers(cuts);
    try {
        const first = s.world.pick('cool', ['door'])!;
        assert.equal(first.low, undefined, 'asked for, not made yet');
        await cuts.idle();
        //  made from the cleaned file the hub serves
        assert.deepEqual(asked, [first.sha256, first.sha256], 'the light copy, and the one for Medium');
        const look = s.world.pick('cool', ['door'])!;
        assert.equal(look.low!.hub, true);
        assert.equal(look.low!.sha256, sha(copy));
        //  each with what fetching it takes, packed; and the model's own
        assert.equal(look.mid!.hub, true);
        assert.equal(look.low!.bytes, readFileSync(join(dir, `${sha(copy)}.gz`)).length);
        assert.ok(look.bytes! > 0);
        assert.equal(s.world.file(look.low!.sha256)!.path, join(dir, sha(copy)));
        //  the hub's own looks too
        const hubDoor = s.looks.set('gate', door(), 'gate.glb');
        s.world.pick(null, ['gate']);
        await cuts.idle();
        assert.equal(s.world.pick(null, ['gate'])!.low!.hub, true);
        assert.ok(asked.includes(hubDoor.sha256));
        //  a builder's upload, not yet reviewed, as a placed thing wears it
        //  (through the library): its copy too
        const upload = s.looks.addVariant('crate', figure(), { words: 'a heavy crate', about: 'a crate', suits: ['decoration'], credit: { text: 'Ana', licence: 'CC-BY-4.0' }, by: 'did:plc:builder', reviewed: false });
        assert.equal(s.world.libraryLook('crate', upload.n)!.low, undefined, 'asked for');
        await cuts.idle();
        assert.ok(asked.includes(upload.sha256));
        assert.equal(s.world.libraryLook('crate', upload.n)!.low!.hub, true);
        //  a hand-made one comes first
        const full = buildGlb({ meshes: [{ primitives: [box(1, 2, 0.1)] }], nodes: [{ mesh: 0 }] });
        const light = buildGlb({ meshes: [{ primitives: [box(1, 2, 0.12)] }], nodes: [{ mesh: 0 }] });
        s.files.name('cool', [
            { sha256: sha(full), size: full.length, kind: 'model' },
            { sha256: sha(light), size: light.length, kind: 'model' },
        ]);
        s.files.put(sha(full), full);
        s.files.put(sha(light), light);
        s.slots.cool!.person = { sha256: sha(full), kind: 'model', level: '3d', levels: { '3d-low': { sha256: sha(light) } } };
        const theirs = s.world.boardLook('cool', 'person')!;
        assert.equal(theirs.low!.hub, undefined);
        assert.equal(theirs.mid, undefined, "none for a person's look");
        //  and a model made for 3d-low gets none
        s.slots.cool!.person = { sha256: sha(light), kind: 'model', level: '3d-low' };
        const n = asked.length;
        assert.equal(s.world.boardLook('cool', 'person')!.low, undefined);
        await cuts.idle();
        assert.equal(asked.length, n);
        //  blocked: not given out
        s.blocked.add(sha(copy));
        assert.equal(s.world.pick('cool', ['door'])!.low, undefined);
        assert.equal(s.world.file(sha(copy)), null);
    } finally {
        s.done();
        rmSync(dir, { recursive: true, force: true });
    }
});

test("a board's look carries its picture for the map, once kept and passed as a picture (asset levels, step 5)", () => {
    const s = layers();
    try {
        const icon = makePng({ width: 64, height: 64, colour: [200, 30, 30] });
        s.files.name('cool', [...s.named, { sha256: sha(icon), size: icon.length, kind: 'picture' }]);
        s.slots.cool!.door = { ...s.slots.cool!.door!, icon: { sha256: sha(icon) } };
        assert.equal(s.world.pick('cool', ['door'])!.icon, undefined, 'not kept yet');
        s.files.put(sha(icon), icon);
        const look = s.world.pick('cool', ['door'])!;
        assert.equal(look.icon!.sha256, sha(icon));
        assert.equal(look.icon!.url, `/assets/${sha(icon)}`);
        assert.equal(s.world.file(sha(icon))!.type, 'image/png');
        //  one that isn't a picture: the look without it
        s.slots.cool!.door = { ...s.slots.cool!.door!, icon: { sha256: sha(Junk) } };
        assert.equal(s.world.pick('cool', ['door'])!.icon, undefined);
    } finally {
        s.done();
    }
});

test('a long credit is kept whole, and one past the limit refused, never cut short', () => {
    const s = layers();
    try {
        const text = 'A street, made from: ' + 'A Shop by Someone; '.repeat(100) + 'A Gate by the Last';
        const given = (name: string, credit: string) => s.looks.addVariant(name, door(), { words: 'a street', about: 'a street', suits: ['decoration'], credit: { text: credit, licence: 'CC-BY-4.0' }, by: 'hubctl', reviewed: true });
        assert.equal(given('street', text).credit.text, text);
        assert.throws(() => given('longer street', 'x'.repeat(3001)), /at most 3000 characters/);
    } finally {
        s.done();
    }
});

test("people's decks wear the library's first \"cyberdeck - hovering\" (else its \"deck\") and, at the hip, its first \"cyberdeck - hip worn\" (resource_node.md §1.2)", () => {
    const s = layers();
    try {
        const credit = { text: 'Kenney', licence: 'CC0-1.0' };
        assert.equal(s.world.place(null).deck, undefined);
        s.looks.addVariant('deck', door(), { words: 'a glowing core', about: 'a deck', suits: ['decoration'], credit, by: 'hubctl', reviewed: true });
        s.looks.addVariant('cyberdeck - hip worn 10', door(), { words: 'a round deck', about: 'a deck at the hip', suits: ['decoration'], credit, by: 'hubctl', reviewed: true });
        s.looks.addVariant('cyberdeck - hip worn 1', figure(), { words: 'a tablet', about: 'a deck at the hip', suits: ['decoration'], credit, by: 'hubctl', reviewed: true });
        const placed = s.world.place(null);
        assert.equal(placed.deck!.sha256, sha(door()), 'its "deck" while it has no hovering cyberdeck');
        assert.equal(placed.hipDeck!.sha256, sha(figure()), '1 before 10');
        s.looks.addVariant('cyberdeck - hovering 1', figure(), { words: 'a cube of lights', about: 'a deck', suits: ['decoration'], credit, by: 'hubctl', reviewed: true });
        assert.equal(s.world.place(null).deck!.sha256, sha(figure()));
    } finally {
        s.done();
    }
});

test('the decks people may carry, hovering ones first, and the one someone chose: theirs while the library has it, none, or the default (resource_node.md §1.2)', () => {
    const s = layers();
    try {
        const credit = { text: 'Cube by Kenney', licence: 'CC0-1.0' };
        assert.deepEqual(s.world.decks(), []);
        s.looks.addVariant('cyberdeck - hip worn 1', figure(), { words: 'a tablet', about: 'a deck at the hip', suits: ['decoration'], credit, by: 'hubctl', reviewed: true });
        s.looks.addVariant('cyberdeck - hovering 10', door(), { words: 'an orb', about: 'a deck', suits: ['decoration'], credit, by: 'hubctl', reviewed: true });
        s.looks.addVariant('cyberdeck - hovering 2', figure(), { words: 'a cube', about: 'a deck', suits: ['decoration'], credit, by: 'hubctl', reviewed: true });
        s.looks.addVariant('deck', door(), { words: 'a core', about: 'a deck', suits: ['decoration'], credit, by: 'hubctl', reviewed: true });
        //  not yet reviewed: not offered
        s.looks.addVariant('cyberdeck - hovering 3', door(), { words: 'a pyramid', about: 'a deck', suits: ['decoration'], credit, by: 'someone', reviewed: false });
        s.looks.addVariant('lamp', door(), { words: 'a lamp', about: 'a lamp', suits: ['light'], credit, by: 'hubctl', reviewed: true });
        const decks = s.world.decks();
        assert.deepEqual(
            decks.map(d => [d.name, d.hip]),
            [
                ['cyberdeck - hovering 2', false],
                ['cyberdeck - hovering 10', false],
                ['deck', false],
                ['cyberdeck - hip worn 1', true],
            ]
        );
        assert.equal(decks[0]!.words, 'a cube');
        assert.equal(s.world.personDeck(null), undefined, 'the default');
        assert.equal(s.world.personDeck('none'), null);
        assert.equal(s.world.personDeck('cyberdeck - hip worn 1')!.hip, true);
        assert.equal(s.world.personDeck('cyberdeck - hip worn 1')!.sha256, sha(figure()));
        assert.equal(s.world.personDeck('cyberdeck - hovering 10')!.hip, undefined);
        assert.equal(s.world.personDeck('cyberdeck - hovering 3'), undefined, 'one not offered: the default');
        assert.equal(s.world.personDeck('lamp'), undefined, 'not a deck');
    } finally {
        s.done();
    }
});

test("a library model's lighter version made by hand is what Low gets, until its file changes", () => {
    const s = layers();
    try {
        const v = s.looks.addVariant('tank', figure(), { words: 'a long tank', about: 'a tank', suits: ['decoration'], credit: { text: 'Ana', licence: 'CC0-1.0' }, by: 'hubctl', reviewed: true });
        assert.equal(s.world.libraryLook('tank', v.n)!.low, undefined);
        const low = s.looks.setLow('tank', v.n, door())!;
        const look = s.world.libraryLook('tank', v.n)!;
        assert.equal(look.sha256, v.sha256);
        assert.deepEqual(look.low, { url: `/assets/${low.sha256}`, sha256: low.sha256 }, "its maker's, not the hub's copy");
        assert.equal(s.looks.file(low.sha256)!.type, 'model/gltf-binary');
        //  the same file again leaves it; another, and it's of a model gone
        s.looks.replaceVariant('tank', v.n, figure());
        assert.ok(s.world.libraryLook('tank', v.n)!.low);
        s.looks.replaceVariant('tank', v.n, door());
        assert.equal(s.world.libraryLook('tank', v.n)!.low, undefined);
        s.looks.setLow('tank', v.n, figure());
        s.looks.setLow('tank', v.n, null);
        assert.equal(s.looks.file(v.sha256), null, 'its file let go');
        assert.throws(() => s.looks.setLow('tank', 9, door()), /has no "tank" 9/);
        assert.throws(() => s.looks.setLow('tank', v.n, Buffer.from('nope')));
    } finally {
        s.done();
    }
});

test("the hub's own looks carry their pictures for the map: its slots', the library's and those offered (looks step f)", () => {
    const s = layers();
    try {
        const icon = makePng({ width: 64, height: 64, colour: [10, 120, 200] });
        const url = `/assets/${sha(icon)}`;
        s.looks.set('door', door(), 'door.glb');
        s.looks.setIcon({ slot: 'door' }, icon);
        assert.equal(s.world.pick(null, ['door'])!.icon!.url, url);
        const v = s.looks.addVariant('lamp', figure(), { words: 'a tall lamp', about: 'a lamp', suits: ['light'], credit: { text: 'Kenney', licence: 'CC0-1.0' }, by: 'hubctl', reviewed: true });
        assert.equal(s.world.libraryLook('lamp', v.n)!.icon, undefined);
        s.looks.setIcon({ name: 'lamp', n: v.n }, icon);
        assert.equal(s.world.libraryLook('lamp', v.n)!.icon!.sha256, sha(icon));
        const o = s.looks.offer(figure(), 'A figure', 'fig.glb', { text: 'Kenney', licence: 'CC0-1.0', url: 'https://kenney.nl' });
        s.looks.setIcon({ offered: o.sha256.slice(0, 12) }, icon);
        assert.equal(s.world.offeredLook(o.sha256)!.icon!.url, url);
        //  and whose it is, with it
        assert.deepEqual(s.world.offeredLook(o.sha256)!.credit, { text: 'Kenney', url: 'https://kenney.nl', licence: 'CC0-1.0' });
        //  served from the hub's store, and kept while named
        assert.equal(s.looks.file(sha(icon))!.type, 'image/png');
        s.looks.setIcon({ slot: 'door' }, null);
        s.looks.setIcon({ name: 'lamp', n: v.n }, null);
        assert.ok(s.looks.file(sha(icon)), 'still the offered look\'s');
        s.looks.setIcon({ offered: o.sha256 }, null);
        assert.equal(s.looks.file(sha(icon)), null);
        //  a picture only
        assert.throws(() => s.looks.setIcon({ slot: 'door' }, Buffer.from('nope')), /PNG or a JPEG/);
    } finally {
        s.done();
    }
});

test("a board's look this hub's rules refuse isn't drawn: the hub's own instead (decision 7)", () => {
    const refusing = new Set<string>();
    const s = layers(undefined, (_b, slot) => (refusing.has(slot) ? 'it has no version for 3D Low, which this hub requires' : null));
    try {
        const hubDoor = s.looks.set('door', door(), 'door.glb');
        const theirs = s.world.pick('cool', ['door'])!;
        assert.notEqual(theirs.sha256, hubDoor.sha256);
        refusing.add('door');
        assert.equal(s.world.pick('cool', ['door'])!.sha256, hubDoor.sha256);
        //  its sysop's preview sees it all the same
        assert.equal(s.world.boardLook('cool', 'door', true)!.sha256, theirs.sha256);
    } finally {
        s.done();
    }
});

test("a board's room wears its own model and sound over its board's and the hub's, once they're kept and pass", () => {
    const s = layers();
    try {
        const shell = buildGlb({ meshes: [{ primitives: [box(10, 3, 8)] }], nodes: [{ mesh: 0 }] });
        const drip = ogg('OpusHead', 20n * 48_000n);
        const hubShell = s.looks.set('room', door(), 'room.glb');
        const own = { room: sha(shell), sound: sha(drip) };
        //  not kept yet: the hub's
        assert.equal(s.world.place('cool', own).room!.sha256, hubShell.sha256);
        assert.equal(s.world.place('cool', own).sound, undefined);
        s.files.name('cool', [
            { sha256: own.room, size: shell.length, kind: 'model' },
            { sha256: own.sound, size: drip.length, kind: 'sound' },
        ]);
        s.files.put(own.room, shell);
        s.files.put(own.sound, drip);
        const looks = s.world.place('cool', own);
        assert.notEqual(looks.room!.sha256, hubShell.sha256, 'its own, cleaned');
        assert.ok(s.world.file(looks.room!.sha256));
        assert.equal(looks.sound!.sha256, own.sound, 'a sound as it is');
        assert.equal(looks.sound!.credit, undefined);
        const credit = { text: 'Drips by Ana', licence: 'CC-BY-4.0' };
        assert.deepEqual(s.world.place('cool', { ...own, credits: { sound: credit } }).sound!.credit, credit);
        assert.equal(s.world.place('cool', { ...own, credits: { sound: credit } }).room!.credit, undefined);
        assert.equal(s.world.file(own.sound)!.type, 'audio/ogg');
        //  checked at `3d`'s ceilings, not Low's
        const hall = buildGlb({ meshes: [{ primitives: [strip(40000)] }], nodes: [{ mesh: 0 }] });
        s.files.name('cool', [...s.named, { sha256: own.room, size: shell.length, kind: 'model' }, { sha256: own.sound, size: drip.length, kind: 'sound' }, { sha256: sha(hall), size: hall.length, kind: 'model' }]);
        s.files.put(sha(hall), hall);
        assert.notEqual(s.world.place('cool', { room: sha(hall) }).room!.sha256, hubShell.sha256, 'over Low, within 3d');
        //  its maker's lighter version, with its own credit
        const lowCredit = { text: 'Low hall by Ben', licence: 'CC0-1.0' };
        const lit = s.world.place('cool', { room: sha(hall), roomLow: own.room, credits: { roomLow: lowCredit } }).room!;
        assert.equal(lit.low!.sha256, looks.room!.sha256, 'its cleaned copy');
        assert.deepEqual(lit.low!.credit, lowCredit);
        assert.equal(lit.low!.hub, undefined);
        //  a hub place names none of its own
        assert.equal(s.world.place(null, own).room!.sha256, hubShell.sha256);
        //  blocked: the hub's again
        s.blocked.add(looks.room!.sha256);
        assert.equal(s.world.place('cool', own).room!.sha256, hubShell.sha256);
    } finally {
        s.done();
    }
});

test("a board's look that fails its check, or is blocked, isn't used: the hub's is", () => {
    const s = layers();
    try {
        assert.equal(s.world.pick('cool', ['mob']), null);
        assert.match(s.logged[0]!, /cool's mob .* isn't used/);
        s.world.pick('cool', ['mob']);
        assert.equal(s.logged.length, 1, 'checked once');
        const theirs = s.world.pick('cool', ['door'])!;
        s.blocked.add(theirs.sha256);
        assert.equal(s.world.pick('cool', ['door']), null);
        assert.equal(s.world.file(theirs.sha256), null);
        s.blocked.clear();
        //  a prune keeps what's still kept and used (the key holds the
        //  level, which the hash isn't read from)
        const stand = s.world.pick('cool', ['door'])!;
        s.world.prune();
        assert.ok(s.world.file(stand.sha256), 'still served after a prune');
        assert.ok(readdirSync(join(s.dir, 'board-looks')).length > 0);
        //  the board's files let go: its cleaned copies too
        s.files.sweep([]);
        s.world.prune();
        assert.equal(s.world.pick('cool', ['door']), null);
        assert.deepEqual(readdirSync(join(s.dir, 'board-looks')), []);
    } finally {
        s.done();
    }
});

test("a record's own model (a mob's look): the board's file checked, with its credit; none until it passes", () => {
    const s = layers();
    try {
        const credit = { text: 'Botdog by Nikki Morin', licence: 'CC-BY-3.0' };
        const own = s.world.ownLook('cool', { model: s.named[0]!.sha256, credit }, 'mob')!;
        assert.match(own.url, /^\/assets\/[0-9a-f]{64}$/);
        assert.deepEqual(own.credit, credit);
        assert.equal(s.world.ownLook('cool', { model: s.named[1]!.sha256 }, 'mob'), null, 'not a model');
        assert.equal(s.world.ownLook('cool', { model: 'b'.repeat(64) }, 'mob'), null, 'not kept');
        //  checked at `3d`'s ceilings, not Low's (the robot dog's 30,088)
        const big = buildGlb({ meshes: [{ primitives: [strip(40000)] }], nodes: [{ mesh: 0 }] });
        s.files.name('cool', [...s.named, { sha256: sha(big), size: big.length, kind: 'model' }]);
        s.files.put(sha(big), big);
        assert.ok(s.world.ownLook('cool', { model: sha(big) }, 'mob'), 'over Low, within 3d');
        //  its maker's lighter version: drawn at Low as it is, with its
        //  own credit, the hub making none; too heavy for Low, or not kept,
        //  and the hub's copy as before (none here: no copier)
        const lowCredit = { text: 'Low dog by Ben', licence: 'CC0-1.0' };
        const low = s.world.ownLook('cool', { model: sha(big), low: { model: s.named[0]!.sha256, credit: lowCredit } }, 'mob')!;
        assert.equal(low.low!.hub, undefined);
        assert.deepEqual(low.low!.credit, lowCredit);
        assert.match(low.low!.url, /^\/assets\/[0-9a-f]{64}$/);
        assert.equal(s.world.ownLook('cool', { model: s.named[0]!.sha256, low: { model: sha(big) } }, 'mob')!.low, undefined, 'over Low: not used');
        assert.equal(s.world.ownLook('cool', { model: sha(big), low: { model: 'e'.repeat(64) } }, 'mob')!.low, undefined, 'not kept');
    } finally {
        s.done();
    }
});

test('the live model carries the looks: a place its own, a board its stand', () => {
    const s = layers();
    try {
        const config = draftConfig({
            domain: 'hub.test',
            database: ':memory:',
            site: { publicUrl: 'https://hub.test' },
            space: {
                enabled: true,
                join: 'anyone',
                chat: { enabled: true },
                live: { enabled: true },
                places: [{ id: 'entry', title: 'The Entryway' }],
            },
        });
        const registry = new Registry(':memory:', config.registration);
        registry.add('cool', SysopDid, null, { web: 8080, ws: 8810 });
        const profiles = new Profiles(registry.db);
        const presence = new Presence(registry, config, profiles);
        const chat = { present: () => [] } as unknown as Chat;
        const world = new World(config);
        const hubDoor = s.looks.set('door', door(), 'door.glb');
        const stand = s.looks.set('board', door(), 'stand.glb');
        const state = buildState({ config, registry, presence, profiles, chat, world, looks: s.world });
        const zone = state.entities.find(e => 'zone:entry' === e.id) as {
            looks?: Record<string, { sha256: string }>;
        };
        assert.deepEqual(Object.keys(zone.looks!), ['door']);
        assert.equal(zone.looks!.door!.sha256, hubDoor.sha256);
        const leaf = state.entities.find(e => 'leaf:cool' === e.id) as { model?: { sha256: string } };
        assert.equal(leaf.model!.sha256, stand.sha256);
        //  none set: no field at all
        const plain = buildState({ config, registry, presence, profiles, chat, world });
        assert.equal(
            (plain.entities.find(e => 'zone:entry' === e.id) as { looks?: unknown }).looks,
            undefined
        );
    } finally {
        s.done();
    }
});

test("the hub's own look for a slot carries whose it is, shown with it (2026-12-15)", () => {
    const s = layers();
    try {
        s.looks.set('person', figure(), 'figure.glb', { text: 'Someone, Some Pack', licence: 'CC-BY-4.0', url: 'https://example.com/pack' });
        assert.deepEqual(s.world.person(null, [])!.credit, { text: 'Someone, Some Pack', url: 'https://example.com/pack', licence: 'CC-BY-4.0' });
        //  set again without one: none
        s.looks.set('person', figure(), 'figure.glb');
        assert.equal(s.world.person(null, [])!.credit, undefined);
    } finally {
        s.done();
    }
});

test("what someone wears: their choice while it's offered, else their first board's, else the hub's", () => {
    const s = layers();
    try {
        //  cool offers its door model as its members' look, for the test
        s.slots.cool!.person = s.slots.cool!.door!;
        const theirs = s.world.boardLook('cool', 'person')!;
        assert.equal(s.world.person(null, []), null, 'nothing anywhere: the built-in figure');
        const hubFigure = s.looks.set('person', figure(), 'figure.glb');
        const offer = s.looks.offer(door(), 'Door person', 'door.glb');
        assert.equal(s.world.person(null, [])!.sha256, hubFigure.sha256);
        assert.equal(
            s.world.person(null, ['aaa', 'cool'])!.sha256,
            theirs.sha256,
            'the first board of theirs with one'
        );
        assert.equal(s.world.person('hub', ['cool'])!.sha256, hubFigure.sha256);
        assert.equal(s.world.person('board:cool', ['cool'])!.sha256, theirs.sha256);
        assert.equal(s.world.person('board:cool', [])!.sha256, hubFigure.sha256, 'no longer confirmed');
        assert.equal(s.world.person(`offer:${offer.sha256}`, [])!.sha256, offer.sha256);
        s.looks.withdraw(offer.sha256);
        assert.equal(
            s.world.person(`offer:${offer.sha256}`, ['cool'])!.sha256,
            hubFigure.sha256,
            'withdrawn: the hub default'
        );
    } finally {
        s.done();
    }
});

test('the library (build_looks_content.md decisions 4 and 11): names with numbered variants, reviewed, kept by number', () => {
    const { looks, dir, done } = setup();
    try {
        const credit = { text: 'Kenney', licence: 'CC0-1.0', url: 'https://kenney.nl' };
        const one = looks.addVariant('Armchair', figure(), { words: 'a deep red armchair', suits: ['seat'], about: 'an armchair', credit, by: 'hubctl', reviewed: true });
        assert.deepEqual([one.n, one.status, one.kind], [1, 'reviewed', 'model']);
        const two = looks.addVariant('armchair', door(), { words: 'a tall wing chair', credit, by: 'did:plc:someone', reviewed: false });
        assert.deepEqual([two.n, two.status], [2, 'proposed']);
        //  an upload waiting (decision 5): its uploader's to choose, no one else's
        const views = libraryOf(looks, h => h === 'f'.repeat(64));
        assert.equal(views.library('armchair', 2, 'model', 'did:plc:someone')!.words, 'a tall wing chair');
        assert.equal(views.library('armchair', 2, 'model', 'did:plc:other'), null);
        assert.deepEqual(views.libraryList('did:plc:someone')[0]!.variants, [{ n: 1, words: 'a deep red armchair' }, { n: 2, words: 'a tall wing chair', mine: true }]);
        assert.deepEqual(views.libraryList()[0]!.variants.map(v => v.n), [1]);
        assert.deepEqual([looks.uploadedBytes('did:plc:someone'), looks.uploads({ status: 'proposed' }).length], [two.size, 1]);
        assert.equal(libraryOf(looks, h => h === two.sha256).library('armchair', 2, 'model', 'did:plc:someone'), null, 'blocked: offered to no one');
        assert.equal(looks.variant('armchair')!.variant.n, 1, 'the default: the first reviewed');
        assert.equal(looks.variant('armchair', 2)!.variant.words, 'a tall wing chair');
        assert.throws(() => looks.reviewVariant('armchair', 2, 'default'), /isn't reviewed/);
        looks.reviewVariant('armchair', 2, 'review');
        looks.reviewVariant('armchair', 2, 'default');
        assert.equal(looks.variant('armchair')!.variant.n, 2);
        //  withdrawn: kept for what uses it, its number still found; not in the manifest
        looks.reviewVariant('armchair', 2, 'withdraw');
        assert.equal(looks.variant('armchair')!.variant.n, 1, 'the default moves to one still offered');
        assert.equal(looks.variant('armchair', 2)!.variant.status, 'withdrawn');
        const listed = looks.manifest().library!.find(l => 'armchair' === l.name)!;
        assert.deepEqual(listed.variants.map(v => v.n), [1]);
        assert.ok(looks.file(two.sha256), 'its file still served');
        //  rules
        assert.throws(() => looks.addVariant('Bad/Name', figure(), { words: 'x', suits: ['seat'], credit, by: 'hubctl', reviewed: true }), /1 to 40 lower-case/);
        assert.throws(() => looks.addVariant('stool', figure(), { words: 'a stool', credit, by: 'hubctl', reviewed: true }), /says what it suits/);
        assert.throws(() => looks.addVariant('stool', figure(), { words: 'a stool', suits: ['throne'], credit, by: 'hubctl', reviewed: true }), /isn't something a look suits/);
        assert.throws(() => looks.addVariant('stool', figure(), { words: 'a stool', suits: ['seat'], credit: { text: '', licence: '' }, by: 'hubctl', reviewed: true }), /credit/);
        assert.throws(() => looks.addVariant('armchair', figure(), { words: 'again', credit, by: 'hubctl', reviewed: true }), /already/);
        //  a floor's: a picture
        const oak = looks.addVariant('oak', makePng({ width: 4, height: 4 }), { words: 'pale oak boards', suits: ['floor'], colour: '#c8a165', metres: 1.5, credit, by: 'hubctl', reviewed: true });
        assert.deepEqual([oak.kind, oak.colour, oak.metres], ['picture', '#c8a165', 1.5]);
        //  each variant's level and how it was made (asset levels, step 1)
        assert.deepEqual([oak.level, oak.made, one.level, one.made], ['3d', 'hand', '3d', 'hand']);
        const low = looks.addVariant('armchair', buildGlb({ meshes: [{ primitives: [box(0.9, 1, 0.9)] }], nodes: [{ mesh: 0 }] }), { words: 'a lighter armchair, by hand', level: '3d-low', made: 'checked', credit, by: 'hubctl', reviewed: true });
        assert.deepEqual([low.level, low.made], ['3d-low', 'checked']);
        assert.throws(() => looks.addVariant('armchair', buildGlb({ meshes: [{ primitives: [box(0.8, 1, 0.8)] }], nodes: [{ mesh: 0 }] }), { words: 'flat', level: 'map', credit, by: 'hubctl', reviewed: true }), /made for one of 3d-low/);
        assert.equal(looks.manifest().library!.find(l => 'armchair' === l.name)!.variants.at(-1)!.level, '3d-low');
        assert.throws(() => looks.addVariant('oak', makePng({ width: 5, height: 5 }), { words: 'huge', metres: 50, credit, by: 'hubctl', reviewed: true }), /0\.1 to 20 metres/);
        //  a place's floor and walls chosen from it (step c), over the hub's own
        looks.set('floor', makePng({ width: 2, height: 2 }), 'floor.png');
        const world = new WorldLooks({ hub: looks, files: null, slotsOf: () => ({}), maxBytes: () => Limits }, join(dir, 'board'));
        assert.equal(world.place(null).floor!.sha256, looks.slots().floor!.sha256, "the hub's, where none is chosen");
        const chosen = world.place(null, undefined, { floor: { name: 'oak', n: 1 }, walls: { name: 'oak', n: 9 } });
        assert.deepEqual([chosen.floor!.sha256, chosen.floor!.metres], [oak.sha256, 1.5]);
        assert.equal(chosen.wall, undefined, 'a variant it lacks: the hub\'s (none here)');
        assert.equal(world.libraryLook('oak', 1), null, 'a picture is no model');
        //  a place's scene, a model, is its room
        assert.equal(world.place(null, undefined, { scene: { name: 'armchair', n: 1 } }).room!.sha256, looks.library().find(l => 'armchair' === l.name)!.variants[0]!.sha256);
        //  a model's height (H46): drawn so tall whatever its file, on its look
        const tall = looks.addVariant('armchair', buildGlb({ meshes: [{ primitives: [box(0.7, 1.1, 0.7)] }], nodes: [{ mesh: 0 }] }), { words: 'a tall armchair', heightCm: 140, credit, by: 'hubctl', reviewed: true });
        assert.equal(tall.heightCm, 140);
        assert.equal(world.libraryLook('armchair', tall.n)!.heightCm, 140);
        assert.equal(looks.setHeight('armchair', tall.n, 120), true);
        assert.equal(looks.setHeight('armchair', tall.n, 120), false, 'as it was');
        assert.equal(world.libraryLook('armchair', tall.n)!.heightCm, 120);
        assert.equal(looks.setHeight('armchair', tall.n, null), true);
        assert.equal(world.libraryLook('armchair', tall.n)!.heightCm, undefined, 'as its file is');
        assert.throws(() => looks.setHeight('armchair', tall.n, 5000), /0\.1 to 10 metres/);
        assert.throws(() => looks.setHeight('oak', 1, 100), /only models have a height/);
        assert.throws(() => looks.addVariant('armchair', buildGlb({ meshes: [{ primitives: [box(0.6, 1.2, 0.6)] }], nodes: [{ mesh: 0 }] }), { words: 'tiny', heightCm: 2, credit, by: 'hubctl', reviewed: true }), /0\.1 to 10 metres/);
        //  building's view of it: a name is models or pictures
        const { library, libraryList } = libraryOf(looks);
        assert.equal(library('oak', 1, 'picture')!.words, 'pale oak boards');
        assert.equal(library('oak', 1), null);
        assert.deepEqual(libraryList().map(l => [l.name, l.kind]), [['armchair', 'model'], ['oak', 'picture']]);
    } finally {
        done();
    }
});

test("the kinds' slots: thing:seat and thing:tool:paint, the hub's look for each kind of built thing", () => {
    const { looks, done } = setup();
    try {
        assert.equal(slotInfo('thing:seat')!.kind, 'model');
        assert.equal(slotInfo('thing:tool:paint')!.kind, 'model');
        assert.equal(slotInfo('thing:'), null);
        looks.set('thing:seat', figure(), 'chair.glb');
        assert.ok(looks.slots()['thing:seat']);
    } finally {
        done();
    }
});
