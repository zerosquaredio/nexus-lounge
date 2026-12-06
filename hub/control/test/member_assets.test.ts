import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeConfig } from '../src/config.ts';
import { claimsOf, MemberAssets, memberAssetsSummary, type Claim } from '../src/member_assets.ts';
import type { Bbs, Registry } from '../src/registry.ts';
import { testFont, testRegistry, SysopDid } from './helpers.ts';

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const Ana = 'did:plc:anaanaanaanaanaanaanaana';

//  a small portrait with one of ENiGMA½'s menu codes, and SAUCE naming its artist
function portrait(text = 'ANA'): Buffer {
    const art = Buffer.from(`\x1b[1;35m${text}\x1b[0m %UN\r\n`, 'latin1');
    const sauce = Buffer.alloc(128, 0x20);
    sauce.write('SAUCE00', 0, 'latin1');
    sauce.write('Neon jacket', 7, 'latin1');
    sauce.write('Zed', 42, 'latin1');
    sauce.write('ACiD', 62, 'latin1');
    sauce.write('20261206', 82, 'latin1');
    sauce.writeUInt32LE(art.length, 90);
    sauce[94] = 1;
    sauce[95] = 1;
    sauce.writeUInt16LE(20, 96);
    sauce.writeUInt16LE(1, 98);
    return Buffer.concat([art, Buffer.from([0x1a]), sauce]);
}

function png(w: number, h: number): Buffer {
    const b = Buffer.alloc(40);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
    b.writeUInt32BE(13, 8);
    b.write('IHDR', 12, 'latin1');
    b.writeUInt32BE(w, 16);
    b.writeUInt32BE(h, 20);
    return b;
}

const ansiClaim = (body: Buffer, extra: Record<string, unknown> = {}) => ({
    slot: 'portrait',
    available: 'always',
    description: { short: 'a lanky figure in a neon jacket' },
    credit: { author: 'ana' },
    versions: [{ form: 'ansi', sha256: sha(body), size: body.length, mediaType: 'text/x-ansi' }],
    ...extra,
});

describe("members' portraits: claims in a report", () => {
    it('takes a portrait claimed for a member by DID or by user name', () => {
        const body = portrait();
        const { claims, refused } = claimsOf({
            members: [
                { did: Ana, name: 'ana', assets: [ansiClaim(body)] },
                { user: 'Alice', name: 'alice', assets: [ansiClaim(body, { available: 'on-leaf' })] },
                { did: 'did:plc:nobodynobodynobodynobody', name: 'bob' },
            ],
        });
        assert.deepEqual(refused, []);
        assert.equal(claims.length, 2);
        assert.deepEqual(
            { member: claims[0]!.member, did: claims[0]!.did, form: claims[0]!.form, author: claims[0]!.author },
            { member: `did:${Ana}`, did: Ana, form: 'ansi', author: 'ana' }
        );
        assert.equal(claims[0]!.description, 'a lanky figure in a neon jacket');
        assert.deepEqual({ member: claims[1]!.member, did: claims[1]!.did, available: claims[1]!.available }, {
            member: 'user:alice',
            did: null,
            available: 'on-leaf',
        });
    });

    it('refuses a wrong claim alone, and passes over slots it does not take', () => {
        const body = portrait();
        const { claims, refused } = claimsOf({
            members: [
                { did: Ana, name: 'ana', assets: [ansiClaim(body), ansiClaim(body)] },
                { user: 'b', name: 'b', assets: [ansiClaim(body, { available: 'sometimes' })] },
                { user: 'c', name: 'c', assets: [ansiClaim(body, { versions: [{ form: 'model', sha256: sha(body), size: 9 }] })] },
                { user: 'd', name: 'd', assets: [{ ...ansiClaim(body), slot: 'avatar' }] },
                { user: 'e', name: 'e', assets: 'no' },
                {
                    user: 'f',
                    name: 'f',
                    assets: [ansiClaim(body, { versions: [{ form: 'ansi', sha256: sha(body), size: 65 * 1024 }] })],
                },
                {
                    user: 'g',
                    name: 'g',
                    assets: [ansiClaim(body, { versions: [{ form: 'image', sha256: sha(body), size: 10, mediaType: 'image/png' }] })],
                },
            ],
        });
        assert.deepEqual(
            claims.map(c => [c.member, c.form]),
            [
                [`did:${Ana}`, 'ansi'],
                ['user:g', 'image'],
            ]
        );
        assert.deepEqual(
            refused.map(r => r.member),
            [Ana, 'b', 'c', 'e', 'f']
        );
        assert.match(refused[0]!.why, /Only one portrait/);
    });
});

describe("members' portraits: kept by the hub", () => {
    let dir: string;
    let registry: Registry;
    let files: Map<string, Buffer>;
    let fetched: string[];
    let blocked: Set<string>;
    let refusedDids: Set<string>;
    let boards: Bbs[];

    const bbs = (name: string, extra: Partial<Bbs> = {}) =>
        ({ name, state: 'active', connected: true, ...extra }) as Bbs;

    const make = (members: Record<string, unknown> = {}, boardArt = ['coolbbs']) =>
        new MemberAssets(
            {
                config: makeConfig({
                    assets: { boardArt, font: testFont(dir), members: { enabled: true, ...members } },
                }),
                db: registry.db,
                list: () => boards,
                fetch: async (b, hash) => {
                    fetched.push(`${b.name}:${hash.slice(0, 8)}`);
                    const body = files.get(hash);
                    if (!body) {
                        throw new Error('the BBS answered 404');
                    }
                    return body;
                },
                blocked: hash => blocked.has(hash),
                refused: did => refusedDids.has(did),
            },
            join(dir, 'member-assets')
        );
    const claim = (body: Buffer, extra: Record<string, unknown> = {}, member: Record<string, unknown> = { did: Ana }) => {
        files.set(sha(body), body);
        return claimsOf({ members: [{ ...member, name: 'ana', assets: [ansiClaim(body, extra)] }] }).claims;
    };

    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'hub-member-assets-'));
        registry = testRegistry();
        registry.add('coolbbs', SysopDid, null, {});
        registry.add('otherbbs', SysopDid, null, {});
        boards = [bbs('coolbbs'), bbs('otherbbs')];
        files = new Map();
        fetched = [];
        blocked = new Set();
        refusedDids = new Set();
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it("fetches a claimed portrait, bakes it, and serves the hub's own copy", async () => {
        const m = make();
        const body = portrait();
        assert.deepEqual(m.record(boards[0]!, claim(body)), []);
        assert.equal(m.portrait('coolbbs', `did:${Ana}`, true), null, 'not until the hub has it');
        await m.refresh();
        assert.deepEqual(fetched, [`coolbbs:${sha(body).slice(0, 8)}`]);
        const p = m.portrait('coolbbs', `did:${Ana}`, true);
        assert.ok(p);
        assert.match(p.url, /^\/pictures\/[0-9a-f]{64}$/);
        assert.notEqual(p.url, `/pictures/${sha(body)}`, 'drawn, not the raw ANSI');
        assert.equal(p.credit, 'portrait from coolbbs, by Zed of ACiD', "the art's own SAUCE over the claim's word");
        assert.equal(p.description, 'a lanky figure in a neon jacket');
        const file = m.file(p.url.slice(10));
        assert.equal(file?.type, 'image/png');
        assert.equal(m.file(sha(body)), null, 'the raw file is not served');

        //  fetched once
        await m.refresh();
        assert.equal(fetched.length, 1);
        //  kept across a restart
        assert.ok(make().portrait('coolbbs', `did:${Ana}`, true));
    });

    it('takes a PNG as it is, within its size', async () => {
        const m = make();
        const small = png(64, 64);
        const big = png(600, 64);
        const v = (b: Buffer) => ({ versions: [{ form: 'image', sha256: sha(b), size: b.length, mediaType: 'image/png' }] });
        m.record(boards[0]!, [...claim(small, v(small)), ...claim(big, v(big), { user: 'bob' })]);
        await m.refresh();
        assert.equal(m.portrait('coolbbs', `did:${Ana}`, true)?.url, `/pictures/${sha(small)}`);
        assert.equal(m.portrait('coolbbs', 'user:bob', true), null);
        assert.match(m.failed.get(sha(big))?.why ?? '', /larger than 512/);
    });

    it('refuses a file whose bytes are not the ones claimed', async () => {
        const m = make();
        const body = portrait();
        const claims = claim(body);
        files.set(sha(body), portrait('SOMEONE ELSE'));
        m.record(boards[0]!, claims);
        await m.refresh();
        assert.equal(m.portrait('coolbbs', `did:${Ana}`, true), null);
        assert.match(m.failed.get(sha(body))?.why ?? '', /isn't the one/);
    });

    it('uses "on-leaf" only while the board says they are on', async () => {
        const m = make();
        m.record(boards[0]!, claim(portrait(), { available: 'on-leaf' }));
        await m.refresh();
        assert.ok(m.portrait('coolbbs', `did:${Ana}`, true));
        assert.equal(m.portrait('coolbbs', `did:${Ana}`, false), null);
    });

    it('ends a claim the next report leaves out, and deletes its file', async () => {
        const m = make();
        m.record(boards[0]!, claim(portrait()));
        await m.refresh();
        assert.equal(readdirSync(join(dir, 'member-assets', 'files')).length, 1);
        m.record(boards[0]!, []);
        assert.equal(m.portrait('coolbbs', `did:${Ana}`, true), null);
        await m.refresh();
        assert.equal(readdirSync(join(dir, 'member-assets', 'files')).length, 0);
    });

    it('keeps an "always" claim while the board is down', async () => {
        const m = make();
        m.record(boards[0]!, claim(portrait()));
        await m.refresh();
        boards[0] = bbs('coolbbs', { connected: false });
        await m.refresh();
        assert.ok(m.portrait('coolbbs', `did:${Ana}`, true));
    });

    it("takes nothing from a board it doesn't take art from, and says so", async () => {
        const m = make();
        const refused = m.record(boards[1]!, claim(portrait()));
        assert.deepEqual(refused.map(r => r.member), ['*']);
        await m.refresh();
        assert.deepEqual(fetched, []);

        //  nor when members' portraits are off, nor from a suspended board
        const off = new MemberAssets(
            { config: makeConfig({ assets: { boardArt: ['coolbbs'] } }), db: registry.db, list: () => boards },
            join(dir, 'off')
        );
        assert.equal(off.record(boards[0]!, claim(portrait()))[0]?.member, '*');
        const m2 = make();
        m2.record(boards[0]!, claim(portrait()));
        boards[0] = bbs('coolbbs', { state: 'suspended' });
        await m2.refresh();
        assert.equal(memberAssetsSummary(registry.db, join(dir, 'member-assets')).length, 0, 'its claims end');
    });

    it('refuses blocked files and refused accounts, and stops showing what is blocked later', async () => {
        const m = make();
        const body = portrait();
        blocked.add(sha(body));
        assert.match(m.record(boards[0]!, claim(body))[0]?.why ?? '', /blocked/);
        blocked.clear();
        refusedDids.add(Ana);
        assert.match(m.record(boards[0]!, claim(body))[0]?.why ?? '', /that account/);
        refusedDids.clear();
        m.record(boards[0]!, claim(body));
        await m.refresh();
        const p = m.portrait('coolbbs', `did:${Ana}`, true);
        assert.ok(p);
        blocked.add(p.url.slice(10));
        assert.equal(m.portrait('coolbbs', `did:${Ana}`, true), null);
        assert.equal(m.file(p.url.slice(10)), null);
    });

    it("holds each board to its limits, keeping what's under them", () => {
        const m = make({ maxFiles: 1 });
        const claims: Claim[] = [
            ...claim(portrait('ONE')),
            ...claim(portrait('ONE'), {}, { user: 'bob' }),
            ...claim(portrait('TWO'), {}, { user: 'cat' }),
        ];
        const refused = m.record(boards[0]!, claims);
        assert.deepEqual(refused.map(r => r.member), ['cat']);
        assert.equal(memberAssetsSummary(registry.db, join(dir, 'member-assets'))[0]?.claims, 2, 'the same file twice is one');
    });

    it("lists the portraits boards offer for someone's account", async () => {
        const m = make({}, ['coolbbs', 'otherbbs']);
        m.record(boards[0]!, claim(portrait()));
        m.record(boards[1]!, claim(portrait('OTHER')));
        await m.refresh();
        const offers = m.forDid(Ana);
        assert.deepEqual(offers.map(o => o.bbs), ['coolbbs', 'otherbbs']);
        assert.ok(offers.every(o => o.portrait));
        assert.deepEqual(m.forDid('did:plc:nobodynobodynobodynobody'), []);
    });

    it('lets go of everything when the board leaves the hub', async () => {
        const m = make();
        m.record(boards[0]!, claim(portrait()));
        await m.refresh();
        registry.remove('coolbbs');
        boards = boards.slice(1);
        await m.refresh();
        assert.deepEqual(memberAssetsSummary(registry.db, join(dir, 'member-assets')), []);
        assert.equal(existsSync(join(dir, 'member-assets', 'files')) && readdirSync(join(dir, 'member-assets', 'files')).length, 0);
    });
});
