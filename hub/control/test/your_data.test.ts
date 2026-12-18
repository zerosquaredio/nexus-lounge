import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { crc32, inflateRawSync } from 'node:zlib';
import { Registry } from '../src/registry.ts';
import { Moderation } from '../src/moderation.ts';
import { EntryBans, SoundBans } from '../src/sound_bans.ts';
import { HouseRules } from '../src/house_rules.ts';
import { Profiles } from '../src/profiles.ts';
import { PersonColumns, PersonTables, YourData } from '../src/your_data.ts';
import { zip } from '../src/zip.ts';
import { draftConfig } from './helpers.ts';

const Ana = 'did:plc:anaanaanaanaanaanaanaana';
const Ben = 'did:plc:benbenbenbenbenbenbenben';

//  A ZIP read back, by its central directory: name to contents
function unzip(buf: Buffer): Record<string, string> {
    const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    const count = buf.readUInt16LE(end + 10);
    let at = buf.readUInt32LE(end + 16);
    const out: Record<string, string> = {};
    for (let i = 0; i < count; i++) {
        const crc = buf.readUInt32LE(at + 16);
        const packed = buf.readUInt32LE(at + 20);
        const nameLen = buf.readUInt16LE(at + 28);
        const local = buf.readUInt32LE(at + 42);
        const name = buf.subarray(at + 46, at + 46 + nameLen).toString();
        const start = local + 30 + buf.readUInt16LE(local + 26);
        const data = inflateRawSync(buf.subarray(start, start + packed));
        assert.equal(crc32(data) >>> 0, crc, `${name}'s check`);
        out[name] = data.toString();
        at += 46 + nameLen;
    }
    return out;
}

function hub() {
    const config = draftConfig({ domain: 'hub.test', database: ':memory:' });
    return new Registry(':memory:', config.registration);
}

describe('what this hub holds about you (H40)', () => {
    it('writes a ZIP any unzipper reads', () => {
        const files = unzip(zip([{ name: 'a.txt', data: 'hello' }, { name: 'b.json', data: '{"x":1}' }]));
        assert.deepEqual(files, { 'a.txt': 'hello', 'b.json': '{"x":1}' });
        assert.throws(() => zip([{ name: '../x', data: '' }]), /not a plain file name/);
    });

    it('decides on every table that names someone', () => {
        const registry = hub();
        const tables = (registry.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(t => t.name);
        const naming = tables.filter(t => (registry.db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).some(c => PersonColumns.includes(c.name)));
        assert.deepEqual(naming.filter(t => !PersonTables[t]), [], 'a table naming someone, not yet decided on in PersonTables');
        for (const [t, d] of Object.entries(PersonTables)) {
            assert.ok(tables.includes(t), `${t} is a table`);
            assert.ok((registry.db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).some(c => c.name === d.column), `${t}.${d.column}`);
        }
        //  never deleted on request: what was done about someone
        for (const t of ['space_block', 'sound_ban', 'space_report', 'moderation_log', 'hub_ban', 'abuse_report']) {
            assert.equal(PersonTables[t]!.forget, false, t);
        }
    });

    it("gives Ben what is his, as he was told it, and no one else's data or secrets", () => {
        const registry = hub();
        const profiles = new Profiles(registry.db);
        profiles.signedIn({ did: Ben, handle: 'ben.test' });
        profiles.signedIn({ did: Ana, handle: 'ana.test' });
        const moderation = new Moderation(registry.db);
        moderation.mute(Ben, `person:${Ana}`, '@ana.test');
        moderation.block(Ben, 'space', { forMs: 3_600_000, reason: 'by @mod: spam' });
        moderation.report({ reporter: Ben, person: `person:${Ana}`, subject: Ana, label: '@ana.test', note: 'Rude.', messages: [{ did: Ana, nick: 'ana', text: 'something Ana said', time: '2026-12-18T10:00:00.000Z' }] });
        moderation.report({ reporter: Ana, person: `person:${Ben}`, subject: Ben, label: '@ben.test', note: 'Ana about Ben', messages: [] });
        new SoundBans(registry.db).ban(Ben, 'hub', {}, { did: Ana, label: '@ana.test' }, null, 'noise');
        new EntryBans(registry.db).ban(Ben, 'owner', { owner: Ana }, { did: Ana, label: '@ana.test' }, null, 'rude');
        new HouseRules(registry.db).agree(Ben, 'garden', 'Be kind.');
        registry.db.prepare("INSERT INTO web_session (token_hash, did, handle, created_at, expires_at) VALUES ('secret-hash-1', ?, 'ben.test', 'x', 1)").run(Ben);
        registry.db.prepare("INSERT INTO oauth_session (did, value) VALUES (?, 'secret-oauth-2')").run(Ben);
        registry.add('coolbbs', Ana, null, { web: 8080, ws: 8810 });
        registry.db.prepare("INSERT INTO mud_key (hash, did, bbs, portal, made_at) VALUES ('secret-key-3', ?, 'coolbbs', 'mud', 'x')").run(Ben);
        const files = unzip(new YourData(registry.db).zip(Ben, 'ben.test', { chat: [{ time: 't', room: '#space', text: 'hi all' }] }));
        assert.deepEqual(Object.keys(files).sort(), ['README.txt', 'boards.json', 'building.json', 'cached.json', 'groups.json', 'moderation.json', 'profile.json', 'sessions.json', 'space.json']);
        const all = Object.values(files).join('\n');
        for (const secret of ['secret-hash-1', 'secret-oauth-2', 'secret-key-3']) {
            assert.equal(all.includes(secret), false, secret);
        }
        assert.equal(all.includes('Ana about Ben'), false, 'a report about him protects whoever made it');
        assert.equal(all.includes('something Ana said'), false, "what others said isn't his");
        const m = JSON.parse(files['moderation.json']!);
        assert.equal(m.spaceBans[0].reason, 'by @mod: spam');
        assert.deepEqual(
            m.silencesKeepOutsAndSpectator.map((b: { kind: string; scope: string; by_label: string }) => [b.kind, b.scope, b.by_label]).sort(),
            [['entry', 'owner', '@ana.test'], ['sound', 'hub', "the hub's moderators"]]
        );
        assert.equal(m.reportsYouMade[0].note, 'Rude.');
        const space = JSON.parse(files['space.json']!);
        assert.equal(space.youMuted[0].label, '@ana.test');
        assert.equal(space.houseRulesAgreed[0].place, 'garden');
        assert.equal(space.recentChat[0].text, 'hi all');
        assert.match(files['README.txt']!, /For @ben\.test \(did:plc:ben/);
        assert.equal(JSON.parse(files['profile.json']!).profile[0].handle, 'ben.test');
    });

    it('forgets what is his to delete, and keeps bans, silences, keep-outs and reports', () => {
        const registry = hub();
        new Profiles(registry.db).signedIn({ did: Ben, handle: 'ben.test' });
        const moderation = new Moderation(registry.db);
        moderation.mute(Ben, `person:${Ana}`, '@ana.test');
        moderation.block(Ben, 'space', {});
        moderation.report({ reporter: Ben, person: `person:${Ana}`, subject: Ana, label: '@ana.test', note: 'Rude.', messages: [] });
        new SoundBans(registry.db).ban(Ben, 'hub', {}, { did: Ana, label: '@ana.test' }, null);
        new EntryBans(registry.db).ban(Ben, 'owner', { owner: Ana }, { did: Ana, label: '@ana.test' }, null);
        registry.db.prepare("INSERT INTO hub_group (name, note, created_at) VALUES ('mods', '', 'x')").run();
        registry.db.prepare("INSERT INTO hub_group_member (name, did, added_at) VALUES ('mods', ?, 'x')").run(Ben);
        registry.db.prepare("INSERT INTO oauth_session (did, value) VALUES (?, 'x')").run(Ben);
        new YourData(registry.db).forget(Ben);
        const count = (sql: string) => (registry.db.prepare(sql).get(Ben) as { n: number }).n;
        assert.equal(count('SELECT count(*) AS n FROM profile WHERE did = ?'), 0);
        assert.equal(count('SELECT count(*) AS n FROM space_mute WHERE did = ?'), 0);
        assert.equal(count('SELECT count(*) AS n FROM hub_group_member WHERE did = ?'), 0);
        assert.equal(count('SELECT count(*) AS n FROM oauth_session WHERE did = ?'), 0);
        assert.equal(count('SELECT count(*) AS n FROM space_block WHERE subject = ?'), 1, 'his ban stays');
        assert.equal(count('SELECT count(*) AS n FROM sound_ban WHERE subject = ?'), 2, 'his silence and keep-out stay');
        assert.equal(count('SELECT count(*) AS n FROM space_report WHERE reporter = ?'), 1, 'his report stays');
        assert.ok(moderation.blockOf([Ben], 'space'), 'still in force');
    });
});
