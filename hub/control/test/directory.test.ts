import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { atClient, type AtClient } from '../src/atproto.ts';
import { type HubConfig } from '../src/config.ts';
import { Directory } from '../src/directory.ts';
import { accountEvent, AccountStatuses, checkAccounts } from '../src/account_status.ts';
import { accountsUrl, AccountsInAddress, applyEvent, assetChange, readFrame, recordChange, refusal, streamUrl } from '../src/jetstream.ts';
import { pointsAtHub, sanitizeListing, sanitizeStatus } from '../src/listing.ts';
import { fetchPublicJson, isPublicAddress } from '../src/net.ts';
import { Registry } from '../src/registry.ts';
import { BbsDid, OtherSysopDid, SysopDid, draftConfig } from './helpers.ts';

const Other = 'did:plc:eeeeeeeeeeeeeeeeeeeeeeee';
const Third = 'did:plc:ffffffffffffffffffffffff';
const ListingNsid = 'nexus.cyberspace.dev.leaf.listing';
const StatusNsid = 'nexus.cyberspace.dev.leaf.status';

const listing = (overrides: Record<string, unknown> = {}) => ({
    $type: ListingNsid,
    name: 'Cool BBS',
    description: 'Doors and ANSI',
    tags: ['retro', 'ansi'],
    endpoints: [{ protocol: 'web', uri: 'https://coolbbs.hub.test/' }],
    createdAt: '2026-11-09T00:00:00.000Z',
    ...overrides,
});

describe('fetching from addresses others choose', () => {
    it('knows public from private addresses', () => {
        for (const ip of ['1.1.1.1', '8.8.8.8', '2606:4700::1111', '2001:4860:4860::8888', '::ffff:8.8.8.8', '2002:808:808::1']) {
            assert.ok(isPublicAddress(ip), ip);
        }
        for (const ip of [
            '127.0.0.1',
            '10.1.2.3',
            '172.16.0.1',
            '192.168.50.233',
            '169.254.169.254',
            '100.64.0.1',
            '0.0.0.0',
            '::1',
            '::',
            'fe80::1',
            'fd00::1',
            '::ffff:127.0.0.1',
            '::ffff:10.0.0.1',
            '64:ff9b::a00:1',
            '::ffff:7f00:1', '::7f00:1', '::ffff:a9fe:a9fe', '2002:7f00:1::', '2002:a9fe:a9fe::1', 'fec0::1', '2001:db8::1', '2001:0:1::1',
            'not an ip',
        ]) {
            assert.equal(isPublicAddress(ip), false, ip);
        }
    });

    it('refuses anything but public https', async () => {
        for (const url of [
            'http://example.com/x',
            'https://127.0.0.1/x',
            'https://[::1]/x',
            'https://192.168.1.1/x',
            'https://user:pw@example.com/x',
            'file:///etc/passwd',
            'not a url',
        ]) {
            await assert.rejects(fetchPublicJson(url), Error, url);
        }
    });

    it('refuses a name that resolves to this machine', async () => {
        await assert.rejects(
            fetchPublicJson('https://localhost/x', { timeoutMs: 3000 }),
            /not a public address/
        );
    });
});

describe('listings from the network', () => {
    it('keeps only known fields, within limits', () => {
        const l = sanitizeListing(
            listing({
                name: `  Cool\u0007 BBS‮  `,
                description: 'x'.repeat(2000),
                tags: ['Retro', 'retro', 'no<script>', 'ok-tag', ...Array(20).fill('t')],
                rating: 'ADULT',
                evil: { nested: true },
                endpoints: [
                    { protocol: 'web', uri: 'https://coolbbs.hub.test/' },
                    { protocol: 'web', uri: 'javascript:alert(1)' },
                    { protocol: 'web', uri: 'http://plain.example/' },
                    { protocol: 'ssh', uri: 'ssh://bbs.example:22' },
                    { protocol: 'ftp', uri: 'ftp://x.example/' },
                    { protocol: 'web', uri: 'https://u:p@x.example/' },
                ],
                hours: {
                    timezone: 'Not/AZone',
                    weekly: [
                        { days: ['fri', 'funday'], from: '19:00', to: '23:00' },
                        { days: ['sat'], from: '25:00', to: '23:00' },
                    ],
                },
            })
        );
        assert.ok(l);
        assert.equal(l.name, 'Cool  BBS');
        assert.equal(Array.from(l.description).length, 500);
        assert.deepEqual(l.tags, ['retro', 'ok-tag', 't']);
        assert.equal(l.rating, 'adult');
        assert.deepEqual(
            l.endpoints.map(e => e.uri),
            ['https://coolbbs.hub.test/', 'ssh://bbs.example:22']
        );
        assert.deepEqual(l.hours, {
            timezone: '',
            weekly: [{ days: ['fri'], from: '19:00', to: '23:00' }],
            note: '',
        });
        assert.equal('evil' in l, false);
    });

    it('needs a name; no rating is general, and one not understood counts as adult', () => {
        assert.equal(sanitizeListing({ description: 'no name' }), null);
        assert.equal(sanitizeListing(null), null);
        assert.equal(sanitizeListing({ name: 'Plain' })?.rating, 'general');
        assert.equal(sanitizeListing(listing({ rating: 'spicy' }))?.rating, 'adult');
    });

    it('rates a listing by the highest of its rating and its self-labels', () => {
        const labelled = (rating: string, ...vals: string[]) =>
            sanitizeListing(listing({ rating, labels: { values: vals.map(val => ({ val })) } }))?.rating;
        assert.equal(labelled('general', 'porn'), 'adult');
        assert.equal(labelled('general', 'nudity'), 'mature');
        assert.equal(labelled('adult', 'nudity'), 'adult', 'a label never lowers it');
        assert.equal(labelled('mature', 'something-else'), 'mature');
    });

    it('checks status records too', () => {
        assert.deepEqual(
            sanitizeStatus({ state: 'maintenance', message: 'New disk', until: '2026-12-01T20:00:00Z' }),
            {
                state: 'maintenance',
                message: 'New disk',
                until: '2026-12-01T20:00:00.000Z',
                updatedAt: null,
            }
        );
        assert.equal(sanitizeStatus({ state: 'Up Now!' }), null);
        assert.equal(sanitizeStatus({ state: 'v2-migration' })!.state, 'v2-migration', 'digits, as the board allows');
    });

    it("knows whether a listing names a BBS's address on this hub", () => {
        const l = sanitizeListing(listing())!;
        assert.ok(pointsAtHub(l, 'coolbbs', 'hub.test'));
        assert.equal(pointsAtHub(l, 'other', 'hub.test'), false);
        assert.equal(pointsAtHub(l, 'coolbbs', 'elsewhere.test'), false);
    });
});

let config: HubConfig;
let registry: Registry;
let directory: Directory;

function setup(overrides: Partial<HubConfig['directory']> = {}) {
    config = draftConfig({ domain: 'hub.test', directory: overrides });
    registry = new Registry(':memory:', config.registration);
    directory = new Directory(registry, config);
}

describe('the directory', () => {
    beforeEach(() => setup());

    it("neither takes nor shows the listing of an account that isn't active, and shows it again once it is", () => {
        registry.add('coolbbs', SysopDid);
        registry.setBbsDid('coolbbs', BbsDid);
        directory.putListing(BbsDid, 'cid1', listing());
        const statuses = new AccountStatuses(registry.db);
        directory.statuses = statuses;
        assert.equal(statuses.set(BbsDid, false, 'deactivated'), true);
        assert.deepEqual(directory.entries(), []);
        assert.equal(directory.forBbs(registry.mustGet('coolbbs')), null);
        assert.equal(directory.putListing(BbsDid, 'cid2', listing()), false, 'not taken');
        assert.equal(statuses.set(BbsDid, true, null), true);
        assert.equal(directory.entries().length, 1);
        assert.equal(directory.forBbs(registry.mustGet('coolbbs'))?.listing.name, 'Cool BBS');
    });

    it('keeps a listing again when it reads more of the same record than before', () => {
        directory.putListing(BbsDid, 'cid1', listing());
        const stored = () =>
            (registry.db.prepare('SELECT listing, updated_at FROM directory_entry WHERE did = ?').get(BbsDid) as {
                listing: string;
                updated_at: string;
            });
        //  as an older hub kept it, before it read the splash
        const old = JSON.parse(stored().listing);
        delete old.splash;
        registry.db.prepare('UPDATE directory_entry SET listing = ? WHERE did = ?').run(JSON.stringify(old), BbsDid);
        const splash = { sha256: 'ab'.repeat(32), size: 100 };
        directory.putListing(BbsDid, 'cid1', listing({ splash }));
        assert.deepEqual(JSON.parse(stored().listing).splash, splash, 'the same record, read again');
        //  and nothing is written when nothing differs
        const before = stored().updated_at;
        directory.putListing(BbsDid, 'cid1', listing({ splash }));
        assert.equal(stored().updated_at, before);
    });

    it('links a listing to a registered BBS only when both sides agree', () => {
        registry.add('coolbbs', SysopDid);
        directory.putListing(BbsDid, 'cid1', listing());
        assert.equal(directory.entry(BbsDid)?.bbs, null, 'the sysop named no account');

        registry.setBbsDid('coolbbs', BbsDid);
        assert.equal(directory.entry(BbsDid)?.bbs?.name, 'coolbbs');
        assert.equal(directory.forBbs(registry.mustGet('coolbbs'))?.listing.name, 'Cool BBS');

        //  an impostor's listing naming coolbbs's address links to nothing
        directory.putListing(Other, 'cid2', listing({ name: 'Fake Cool BBS' }));
        assert.equal(directory.entry(Other)?.bbs, null);

        //  and a sysop claiming an account whose listing doesn't name them
        registry.add('thief', OtherSysopDid, Third);
        directory.putListing(Third, 'cid3', listing({ endpoints: [] }));
        assert.equal(directory.entry(Third)?.bbs, null);
        assert.equal(directory.forBbs(registry.mustGet('thief')), null);
    });

    it('a suspended BBS is no longer linked', () => {
        registry.add('coolbbs', SysopDid, BbsDid);
        directory.putListing(BbsDid, 'cid1', listing());
        registry.setState('coolbbs', 'suspended');
        assert.equal(directory.entry(BbsDid)?.bbs, null);
    });

    it('shows only the ratings the hub allows', () => {
        directory.putListing(BbsDid, 'c1', listing({ name: 'Plain' }));
        directory.putListing(Other, 'c2', listing({ name: 'Grown-up', rating: 'adult' }));
        assert.deepEqual(
            directory.entries().map(e => e.listing.name),
            ['Plain']
        );
    });

    it("shares nothing of a BBS rated above what the hub shows: its art, models and objects", () => {
        registry.add('coolbbs', SysopDid, BbsDid);
        directory.putListing(BbsDid, 'c1', listing({ rating: 'adult' }));
        const bbs = registry.mustGet('coolbbs');
        assert.equal(directory.forBbs(bbs)?.listing.rating, 'adult', 'linked');
        assert.equal(directory.shown(bbs), null, 'but not shown on a general hub');
        config = draftConfig({
            domain: 'hub.test',
            directory: { ratings: ['general', 'mature', 'adult'] },
            policy: { minimumAge: 18 },
        });
        registry = new Registry(':memory:', config.registration);
        directory = new Directory(registry, config);
        registry.add('coolbbs', SysopDid, BbsDid);
        directory.putListing(BbsDid, 'c1', listing({ rating: 'adult' }));
        assert.equal(directory.shown(registry.mustGet('coolbbs'))?.listing.rating, 'adult', 'shown where adult is');
    });

    it('hides accounts the admin chose, now and later', () => {
        directory.putListing(Other, 'c1', listing());
        directory.hide(Other, 'spam');
        assert.equal(directory.entry(Other), null);
        assert.equal(directory.putListing(Other, 'c2', listing()), false);
        assert.deepEqual(
            directory.hidden().map(h => h.reason),
            ['spam']
        );
        directory.unhide(Other);
        assert.equal(directory.putListing(Other, 'c3', listing()), true);
    });

    it('in "hub" scope keeps only its own BBSes', () => {
        setup({ scope: 'hub' });
        registry.add('coolbbs', SysopDid, BbsDid);
        assert.equal(directory.putListing(BbsDid, 'c1', listing()), true);
        assert.equal(directory.putListing(Other, 'c2', listing()), false);
    });

    it('ignores a rewrite with no change', () => {
        let clock = Date.UTC(2026, 10, 9);
        directory = new Directory(registry, config, () => new Date(clock));
        directory.putListing(Other, 'same', listing());
        clock += 60_000;
        directory.putListing(Other, 'same', listing());
        assert.equal(directory.entry(Other)?.updatedAt, '2026-11-09T00:00:00.000Z');
    });
});

describe('following the network', () => {
    beforeEach(() => setup());

    const commit = (did: string, collection: string, operation: string, record?: unknown) => ({
        did,
        seq: 1,
        kind: 'commit',
        commit: { operation, collection, rkey: 'self', cid: `cid-${operation}`, record },
    });

    it('applies listing and status changes', () => {
        assert.ok(applyEvent(directory, commit(Other, ListingNsid, 'create', listing())));
        assert.ok(
            applyEvent(directory, commit(Other, StatusNsid, 'update', { state: 'down', message: 'Moving' }))
        );
        assert.equal(directory.entry(Other)?.status?.state, 'down');
        assert.ok(applyEvent(directory, commit(Other, StatusNsid, 'delete')));
        assert.equal(directory.entry(Other)?.status, null);
        assert.ok(applyEvent(directory, commit(Other, ListingNsid, 'delete')));
        assert.equal(directory.entry(Other), null);
    });

    it('ignores everything else', () => {
        assert.equal(applyEvent(directory, { did: Other, kind: 'identity' }), false);
        assert.equal(applyEvent(directory, commit(Other, 'app.bsky.feed.post', 'create', {})), false);
        assert.equal(
            applyEvent(directory, {
                ...commit(Other, ListingNsid, 'create', listing()),
                commit: { ...commit(Other, ListingNsid, 'create', listing()).commit, rkey: 'other' },
            }),
            false
        );
        //  a status for an account with no listing
        assert.equal(applyEvent(directory, commit(Third, StatusNsid, 'create', { state: 'up' })), false);
        assert.equal(directory.entry(Third), null);
    });

    it("passes on changes to an account's art, and nothing else", () => {
        const art = 'nexus.cyberspace.dev.asset.item';
        assert.equal(assetChange(directory, { ...commit(Other, art, 'create', {}), commit: { collection: art, rkey: 'a'.repeat(64) } }), Other);
        assert.equal(assetChange(directory, commit(Other, art, 'delete')), Other);
        assert.equal(assetChange(directory, commit(Other, ListingNsid, 'create', listing())), null);
        assert.equal(assetChange(directory, { did: Other, kind: 'identity' }), null);
    });

    it('says which kind of record changed, so only its readers read again', () => {
        const at = (collection: string) => ({ ...commit(Other, collection, 'create', {}), commit: { collection, rkey: 'r' } });
        assert.deepEqual(recordChange(directory, at('nexus.cyberspace.dev.asset.item')), { did: Other, kind: 'asset' });
        assert.deepEqual(recordChange(directory, at('nexus.cyberspace.dev.object')), { did: Other, kind: 'object' });
        assert.deepEqual(recordChange(directory, at('nexus.cyberspace.dev.world.place')), { did: Other, kind: 'place' });
        assert.equal(recordChange(directory, at(ListingNsid)), null);
    });

    it('asks for our record types, from where it stopped', () => {
        const url = new URL(streamUrl(directory, '28727421697')!);
        assert.equal(url.pathname, '/xrpc/network.bsky.jetstream.subscribeEvents');
        assert.deepEqual(url.searchParams.getAll('kinds'), ['commit', 'identity']);
        assert.deepEqual(url.searchParams.getAll('collections'), [
            ListingNsid,
            StatusNsid,
            'nexus.cyberspace.dev.asset.item',
            'nexus.cyberspace.dev.leaf.manifest',
        ]);
        assert.equal(url.searchParams.has('dids'), false, 'every account');
        assert.equal(url.searchParams.get('cursor'), '28727421697');
        assert.equal(new URL(streamUrl(directory, null)!).searchParams.has('cursor'), false);
        assert.equal(new URL(streamUrl(directory, '')!).searchParams.has('cursor'), false, 'cleared');
        //  a cursor saved before v2, a time: a few seconds back
        const old = new URL(streamUrl(directory, '1795907117231000')!);
        assert.equal(old.searchParams.get('cursor'), String(1795907117231000 - 5_000_000));
    });

    it('in "hub" scope follows only its own BBSes, or nothing', () => {
        setup({ scope: 'hub' });
        assert.equal(streamUrl(directory, null), null);
        registry.add('coolbbs', SysopDid, BbsDid);
        assert.deepEqual(new URL(streamUrl(directory, null)!).searchParams.getAll('dids'), [BbsDid]);
    });

    it('asks for account events of the accounts it holds something of, or of everyone if too many', () => {
        assert.equal(accountsUrl(directory, [], null), null);
        const url = new URL(accountsUrl(directory, [BbsDid, Other, BbsDid], 42)!);
        assert.deepEqual(url.searchParams.getAll('kinds'), ['account']);
        assert.deepEqual(url.searchParams.getAll('dids'), [BbsDid, Other]);
        assert.equal(url.searchParams.get('cursor'), '42');
        const many = Array.from({ length: AccountsInAddress + 1 }, (_, i) => `did:plc:${String(i).padStart(24, 'a')}`);
        const all = new URL(accountsUrl(directory, many, null)!);
        assert.equal(all.searchParams.has('dids'), false);
        assert.equal(all.searchParams.has('cursor'), false);
    });

    it("reads v2's frames", () => {
        //  as the stream sends them (2026-11-29)
        const { event } = readFrame({
            $type: 'message',
            payload: {
                $type: 'network.bsky.jetstream.subscribeEvents#commit',
                cid: 'bafyreibf5',
                collection: ListingNsid,
                did: Other,
                operation: 'create',
                record: listing(),
                rev: '3n3fw6m26bl2g',
                rkey: 'self',
                seq: 28727421697,
                time: '2026-11-29T00:04:23.397410Z',
                witnessedAt: '2026-11-29T00:04:23.397410Z',
            },
        });
        assert.deepEqual(event, {
            did: Other,
            seq: 28727421697,
            time: '2026-11-29T00:04:23.397410Z',
            kind: 'commit',
            commit: { operation: 'create', collection: ListingNsid, rkey: 'self', cid: 'bafyreibf5', record: listing() },
        });
        assert.ok(applyEvent(directory, event!));
        assert.equal(directory.entry(Other)?.listing.name, 'Cool BBS');

        const account = readFrame({
            $type: 'message',
            payload: {
                $type: 'network.bsky.jetstream.subscribeEvents#account',
                account: { active: false, status: 'deactivated', did: Other, seq: 35979833702, time: '2026-11-29T00:04:24.311Z' },
                did: Other,
                seq: 28727422168,
                time: '2026-11-29T00:04:24.604903Z',
            },
        }).event!;
        assert.equal(account.seq, 28727422168);
        assert.deepEqual(accountEvent(account), { did: Other, active: false, status: 'deactivated' });
        assert.equal(applyEvent(directory, account), false);

        assert.equal(readFrame({ $type: 'message', payload: { $type: 'something.else#commit' } }).event, undefined);
        assert.deepEqual(readFrame({ $type: 'info', payload: { name: 'OutdatedCursor', message: 'resumed from 5' } }), {
            note: 'OutdatedCursor: resumed from 5',
        });
        assert.deepEqual(readFrame({ error: 'ConsumerTooSlow', message: 'bye' }), { note: 'ConsumerTooSlow: bye' });
        assert.deepEqual(readFrame(null), {});
    });

    it("takes only a Jetstream v2 address", () => {
        assert.doesNotThrow(() => draftConfig({ directory: { jetstream: 'wss://js.example/xrpc/network.bsky.jetstream.subscribeEvents' } }));
        for (const bad of ['wss://jetstream2.us-west.bsky.network/subscribe', 'https://js.example/']) {
            assert.throws(() => draftConfig({ directory: { jetstream: bad } }), /Jetstream v2/, bad);
        }
    });

    it('learns why the stream refused to open', async () => {
        const asked: string[] = [];
        const get = (async (url: string) => {
            asked.push(url);
            return new Response(JSON.stringify({ error: 'CursorTooOld', message: 'cursor too old' }), { status: 400 });
        }) as unknown as typeof fetch;
        assert.equal(await refusal('wss://js.example/xrpc/x?cursor=1', get), 'CursorTooOld');
        assert.deepEqual(asked, ['https://js.example/xrpc/x?cursor=1']);
        const down = (async () => {
            throw new Error('no route');
        }) as unknown as typeof fetch;
        assert.equal(await refusal('wss://js.example/xrpc/x', down), null);
    });
});

describe('the first sweep', () => {
    beforeEach(() => setup());

    //  a small stand-in network
    function network(
        records: Record<string, { listing?: unknown; status?: unknown; fail?: boolean }>,
        pages: string[][]
    ) {
        const asked: string[] = [];
        const at: AtClient = {
            async resolvePds() {
                return 'https://pds.example';
            },
            async getRecord(did, collection) {
                asked.push(`${did} ${collection.split('.').pop()}`);
                const r = records[did];
                if (r?.fail) {
                    throw new Error('server down');
                }
                const value = collection === ListingNsid ? r?.listing : r?.status;
                return value ? { cid: `cid-${did}`, value } : null;
            },
            async listRecords() {
                return [];
            },
            async getRepoStatus() {
                return { active: true, status: null };
            },
            async getBlob() {
                throw new Error('no blobs here');
            },
            async listRepos(_collection, cursor) {
                const i = cursor ? Number(cursor) : 0;
                return { dids: pages[i] ?? [], cursor: i + 1 < pages.length ? String(i + 1) : undefined };
            },
            async resolveHandle() {
                throw new Error('unused');
            },
            async accountCreated() {
                throw new Error('unused');
            },
        };
        return { at, asked };
    }

    it('fetches every listing the relay knows of, page by page', async () => {
        directory.putListing(Third, 'old', listing({ name: 'Gone' }));
        const { at } = network(
            {
                [BbsDid]: { listing: listing({ name: 'One' }), status: { state: 'up' } },
                [Other]: { listing: listing({ name: 'Two' }) },
                [Third]: {},
                'did:plc:gggggggggggggggggggggggg': { fail: true },
            },
            [
                [BbsDid, Other],
                [Third, 'did:plc:gggggggggggggggggggggggg', BbsDid],
            ]
        );
        const result = await directory.sweep(at, () => {}, 0);
        assert.deepEqual(result, { accounts: 4, listed: 2, removed: 1, failed: 1 });
        assert.deepEqual(
            directory
                .entries()
                .map(e => e.listing.name)
                .sort(),
            ['One', 'Two']
        );
        assert.equal(directory.entry(BbsDid)?.status?.state, 'up');
        assert.ok(directory.getState('lastSweep'));
    });

    it('skips hidden accounts, and in "hub" scope asks only about its own', async () => {
        directory.hide(Other, 'spam');
        const first = network({ [Other]: { listing: listing() } }, [[Other]]);
        await directory.sweep(first.at, () => {}, 0);
        assert.deepEqual(first.asked, []);

        setup({ scope: 'hub' });
        registry.add('coolbbs', SysopDid, BbsDid);
        const second = network({ [BbsDid]: { listing: listing() }, [Other]: { listing: listing() } }, [
            [BbsDid, Other],
        ]);
        await directory.sweep(second.at, () => {}, 0);
        assert.deepEqual(second.asked, [`${BbsDid} listing`, `${BbsDid} status`]);
    });
});

describe('the directory on the hub site', () => {
    it('lists this hub first, then the rest of the network, escaped', async () => {
        const { createSite } = await import('../src/site.ts');
        const { SignIn } = await import('../src/signin.ts');
        const { request } = await import('node:http');
        setup();
        registry.add('coolbbs', SysopDid, BbsDid);
        registry.add('quiet', OtherSysopDid);
        directory.putListing(BbsDid, 'c1', listing({ hours: { note: 'Evenings' } }));
        directory.putListing(
            Other,
            'c2',
            listing({
                name: 'Far <b>Away</b>',
                endpoints: [{ protocol: 'telnet', uri: 'telnet://far.example:23' }],
            })
        );
        directory.putListing(Third, 'c3', listing({ name: 'Grown-up', rating: 'adult' }));
        const server = createSite({ config, registry, signin: new SignIn(registry.db, config), directory });
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        const port = (server.address() as { port: number }).port;
        const get = (host: string, path: string) =>
            new Promise<string>((resolve, reject) => {
                const req = request(
                    { host: '127.0.0.1', port, path, headers: { Host: host }, agent: false },
                    res => {
                        let body = '';
                        res.on('data', d => (body += d));
                        res.on('end', () => resolve(body));
                    }
                );
                req.on('error', reject);
                req.end();
            });
        try {
            const page = await get('hub.test', '/');
            const ours = page.indexOf('Systems on this hub');
            const elsewhere = page.indexOf('Elsewhere on the network');
            assert.ok(ours > 0 && elsewhere > ours);
            assert.ok(page.indexOf('Cool BBS') > ours && page.indexOf('Cool BBS') < elsewhere);
            assert.ok(
                page.indexOf('quiet') > ours && page.indexOf('quiet') < elsewhere,
                'registered, unlisted'
            );
            assert.ok(page.indexOf('Far &lt;b&gt;Away') > elsewhere);
            assert.doesNotMatch(page, /<b>Away/);
            assert.match(page, /telnet:\/\/far\.example:23/);
            assert.doesNotMatch(page, /Grown-up/);
            assert.match(page, /Register it on this hub/);

            const board = await get('coolbbs.hub.test', '/');
            assert.match(board, /<title>Cool BBS<\/title>/);
            assert.match(board, /Doors and ANSI/);
            assert.match(board, /Evenings/);
        } finally {
            server.closeAllConnections();
            server.close();
        }
    });
});

describe('accounts that are not active', () => {
    beforeEach(() => setup());

    it('keeps only those not active, and tells whether showing changed', () => {
        const statuses = new AccountStatuses(registry.db, () => new Date('2026-11-28T12:00:00Z'));
        assert.equal(statuses.set(BbsDid, true, null), false, 'active, as it was');
        assert.equal(statuses.set(BbsDid, false, 'takendown'), true);
        assert.equal(statuses.set(BbsDid, false, 'suspended'), false, 'still hidden');
        assert.deepEqual(statuses.get(BbsDid), {
            did: BbsDid,
            active: false,
            status: 'suspended',
            updatedAt: '2026-11-28T12:00:00.000Z',
        });
        assert.equal(new AccountStatuses(registry.db).inactive(BbsDid), true, 'kept in the database');
        //  the stream's own states don't hide an account
        assert.equal(statuses.set(Other, false, 'throttled'), false);
        assert.equal(statuses.inactive(Other), false);
        assert.equal(statuses.set(BbsDid, true, null), true);
        assert.deepEqual(statuses.list(), []);
    });

    it("concerns itself only with accounts the hub holds something of", () => {
        const statuses = new AccountStatuses(registry.db);
        assert.equal(statuses.concerns(BbsDid), false, 'a stranger');
        registry.add('coolbbs', SysopDid);
        registry.setBbsDid('coolbbs', BbsDid);
        assert.equal(statuses.concerns(BbsDid), true, 'a BBS registered here');
        directory.putListing(Other, 'cid1', listing());
        assert.equal(statuses.concerns(Other), true, 'a listing in the directory');
        statuses.set(Third, false, 'deleted');
        assert.deepEqual(statuses.concerned().sort(), [BbsDid, Other, Third].sort());
        assert.equal(statuses.concerned(1).length, 1);
    });

    it("reads the stream's account events", () => {
        assert.deepEqual(accountEvent({ kind: 'account', did: BbsDid, account: { active: false, status: 'deleted', did: BbsDid } }), {
            did: BbsDid,
            active: false,
            status: 'deleted',
        });
        assert.deepEqual(accountEvent({ kind: 'account', did: BbsDid, account: { active: true } }), {
            did: BbsDid,
            active: true,
            status: null,
        });
        assert.equal(accountEvent({ kind: 'identity', did: BbsDid }), null);
        assert.equal(accountEvent({ kind: 'account', did: BbsDid, account: {} }), null);
    });

    it("asks each account's host, passing on what each says and leaving those it can't ask", async () => {
        const answers: Record<string, { active: boolean; status: string | null } | Error> = {
            [BbsDid]: { active: false, status: 'deactivated' },
            [Other]: new Error('host down'),
        };
        const at = {
            async getRepoStatus(did: string) {
                const a = answers[did];
                if (a instanceof Error) throw a;
                return a ?? { active: true, status: null };
            },
        } as unknown as AtClient;
        const seen: string[] = [];
        const result = await checkAccounts(at, [BbsDid, Other, BbsDid, SysopDid], (did, active, status) =>
            seen.push(`${did} ${active} ${status}`)
        , 0);
        assert.deepEqual(result, { checked: 2, failed: 1 });
        assert.deepEqual(seen, [`${BbsDid} false deactivated`, `${SysopDid} true null`]);
    });
});

describe("asking an account's host whether it is active", () => {
    const Pds = 'https://pds.example';
    const client = (reply: { status: number; body: unknown }) =>
        atClient(async (url: string) => {
            if (url.startsWith('https://plc.directory/')) {
                return { id: BbsDid, service: [{ id: '#atproto_pds', serviceEndpoint: Pds }] };
            }
            assert.equal(url, `${Pds}/xrpc/com.atproto.sync.getRepoStatus?did=${encodeURIComponent(BbsDid)}`);
            return { status: reply.status, body: Buffer.from(JSON.stringify(reply.body)) };
        }, 'https://relay.example');

    it('reads active, or not with its reason, and an account the host lacks as not active', async () => {
        assert.deepEqual(await client({ status: 200, body: { did: BbsDid, active: true } }).getRepoStatus(BbsDid), {
            active: true,
            status: null,
        });
        assert.deepEqual(
            await client({ status: 200, body: { did: BbsDid, active: false, status: 'takendown' } }).getRepoStatus(BbsDid),
            { active: false, status: 'takendown' }
        );
        assert.deepEqual(
            await client({ status: 400, body: { error: 'RepoNotFound', message: 'no such repo' } }).getRepoStatus(BbsDid),
            { active: false, status: 'not-found' }
        );
    });

    it("throws when the host can't say, so nothing changes", async () => {
        await assert.rejects(client({ status: 502, body: 'Bad gateway' }).getRepoStatus(BbsDid), /answered 502/);
        await assert.rejects(client({ status: 200, body: { did: BbsDid } }).getRepoStatus(BbsDid));
    });
});
