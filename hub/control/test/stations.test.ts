//  Stations a room has on offer, and the radio that plays them
//  (resource_node.md §1.2)

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { makeConfig } from '../src/config.ts';
import { linksOf, type Entity } from '../src/live.ts';
import type { NodeSite } from '../src/node_sites.ts';
import { sitesOf, tracksOf } from '../src/node_sites.ts';
import type { Bbs } from '../src/registry.ts';
import { allowedStream, mayShareAudio, offersIn, screensByZone, stationsByZone, stepStation } from '../src/stations.ts';
import type { Place } from '../src/world.ts';

const Ana = 'did:plc:anaaaaaaaaaaaaaaaaaaaaaa';
const Bo = 'did:plc:boooooooooooooooooooooooo';

const node = (name: string, sysopDid: string, more: Partial<Bbs> = {}): Bbs =>
    ({ name, kind: 'node', sysopDid, state: 'active', connected: true, ...more }) as Bbs;
const station = (name: string, url: string, rooms: string[], more: Partial<NodeSite> = {}): NodeSite => ({
    name,
    kind: 'station',
    url,
    fetchedAt: null,
    problem: null,
    rooms,
    live: true,
    playing: null,
    ...more,
});

describe('stations on offer', () => {
    const config = makeConfig({ space: { enabled: true, streamHosts: ['radio.example'] }, nodes: { hubNode: 'hubnode' } });
    const places: Record<string, Partial<Place>> = { workshop: { offers: ['hubnode', 'anadeck'] }, hall: { offers: 'any' }, shut: {} };
    const sites: Record<string, NodeSite[]> = {
        hubnode: [
            station('one', 'https://radio.example/one.mp3', ['workshop', 'shut'], { credit: 'Radio One', playing: 'A song' }),
            station('elsewhere', 'https://other.example/x.mp3', ['workshop']),
            { name: 'news', kind: 'feed', url: 'https://radio.example/feed', fetchedAt: null, problem: null },
        ],
        anadeck: [station('mine', 'https://radio.example/mine.mp3', ['with me'])],
        bodeck: [station('bos', 'https://radio.example/bo.mp3', ['workshop', 'hall'])],
    };
    const where: Record<string, string> = { [Ana]: 'workshop', [Bo]: 'hall' };
    const deps = (nodes: Bbs[], cfg = config) => ({
        config: cfg,
        nodes: () => nodes,
        sites: (n: string) => sites[n] ?? [],
        place: (id: string) => (places[id] ? ({ id, ...places[id] } as Place) : null),
        whereIs: (did: string) => where[did] ?? null,
    });

    it("are a connected node's stations, in the rooms it names that let it, from stream sites the admin allows", () => {
        const map = stationsByZone(deps([node('hubnode', Ana), node('anadeck', Ana), node('bodeck', Bo)]));
        assert.deepEqual(
            map.get('zone:workshop'),
            [
                { id: 'anadeck/mine', node: 'leaf:anadeck', of: 'person', with: Ana, name: 'mine', url: 'https://radio.example/mine.mp3', live: true, playing: null },
                { id: 'hubnode/one', node: 'leaf:hubnode', of: 'hub', name: 'one', url: 'https://radio.example/one.mp3', credit: 'Radio One', live: true, playing: 'A song' },
            ],
            "Bo's node isn't let in the workshop; another site's stream isn't offered"
        );
        assert.deepEqual(map.get('zone:hall')?.map(s => s.id), ['bodeck/bos'], 'a place letting any node');
        assert.equal(map.get('zone:shut'), undefined, "a place that lets none: nothing, whatever the node says");
        //  a node off, suspended, or no stream sites allowed: none
        assert.equal(stationsByZone(deps([node('hubnode', Ana, { connected: false })])).size, 0);
        assert.equal(stationsByZone(deps([node('hubnode', Ana, { state: 'suspended' })])).size, 0);
        assert.equal(stationsByZone(deps([node('hubnode', Ana)], makeConfig({ space: { enabled: true } }))).size, 0);
        //  "with me": wherever its owner is now, if that place lets it
        where[Ana] = 'hall';
        assert.deepEqual(stationsByZone(deps([node('anadeck', Ana)])).get('zone:hall')?.map(s => s.with), [Ana]);
        where[Ana] = 'shut';
        assert.equal(stationsByZone(deps([node('anadeck', Ana)])).size, 0);
        where[Ana] = 'workshop';
    });

    it("are read from a node's sites as the node said them, checked", () => {
        const [s] = sitesOf({ sites: [{ name: 'one', kind: 'station', url: 'https://radio.example/one.mp3', rooms: ['workshop', 'with me', 'Bad Room!'], credit: 'Radio', live: 'yes', playing: 'x'.repeat(300) }] });
        assert.deepEqual([s!.rooms, s!.credit, s!.live, s!.playing!.length], [['workshop', 'with me'], 'Radio', null, 200]);
    });

    it('check the stream, the place, and step round', () => {
        assert.equal(allowedStream('https://radio.example/a.mp3', ['radio.example']), 'https://radio.example/a.mp3');
        assert.equal(allowedStream('http://radio.example/a.mp3', ['radio.example']), null);
        assert.equal(allowedStream('https://u:p@radio.example/a.mp3', ['radio.example']), null);
        assert.equal(offersIn({ offers: 'any' } as Place, 'x'), true);
        assert.equal(offersIn({} as Place, 'x'), false);
        assert.deepEqual([stepStation(['a', 'b', 'c'], 'c', 1), stepStation(['a', 'b', 'c'], 'a', -1), stepStation(['a', 'b'], 'gone', 1), stepStation([], 'a', 1)], ['a', 'c', 'a', undefined]);
    });
});

describe("a station of a node's own tracks", () => {
    const sha = (c: string) => c.repeat(64);
    const track = (more: object = {}) => ({ name: 'a.opus', sha256: sha('a'), size: 1000, type: 'audio/ogg', title: 'A', artist: 'Ana', licence: 'CC-BY-4.0', seconds: 120.5, ...more });

    it('takes only tracks declared under a licence that lets them be passed on, measured, Ogg', () => {
        assert.deepEqual(
            tracksOf([
                track({ url: 'https://example.org/a', credit: 'Ana, 2026' }),
                track({ licence: 'all rights reserved' }),
                track({ type: 'audio/mpeg' }),
                track({ seconds: 0 }),
                track({ sha256: 'nope' }),
                track({ title: '' }),
            ]),
            [{ ...track(), url: 'https://example.org/a', credit: 'Ana, 2026' }]
        );
        const [s] = sitesOf({ sites: [{ name: 'neon', kind: 'station', rooms: ['workshop'], playlist: [track()], download: true }] });
        assert.deepEqual([s!.url, s!.live, s!.download, s!.playlist!.length], ['', true, true, 1]);
    });

    it("is offered from nodes the admin lets share audio, the hub's own unless it's off, needing no stream site", () => {
        const sites = { hubnode: [{ name: 'neon', kind: 'station', url: '', fetchedAt: null, problem: null, rooms: ['workshop'], live: true, playing: null, playlist: tracksOf([track()]), download: true }] as NodeSite[] };
        const deps = (audio: object) => ({
            config: makeConfig({ space: { enabled: true }, nodes: { hubNode: 'hubnode', ...audio } }),
            nodes: () => [node('hubnode', Ana), node('anadeck', Ana)],
            sites: (n: string) => (sites as Record<string, NodeSite[]>)[n] ?? (sites as Record<string, NodeSite[]>).hubnode!,
            place: (id: string) => ({ id, offers: 'any' }) as Place,
            whereIs: () => null,
        });
        const ids = (audio: object) => stationsByZone(deps(audio)).get('zone:workshop')?.map(s => s.id) ?? [];
        assert.deepEqual(ids({}), ['hubnode/neon'], "trusted, the default: the hub's own node alone");
        const [st] = stationsByZone(deps({})).get('zone:workshop')!;
        assert.deepEqual([st!.url, st!.tracks?.length, st!.download], [undefined, 1, true]);
        assert.deepEqual(ids({ audioTrusted: ['anadeck'] }), ['anadeck/neon', 'hubnode/neon']);
        assert.deepEqual(ids({ audio: 'open' }), ['anadeck/neon', 'hubnode/neon']);
        assert.deepEqual(ids({ audio: 'off' }), []);
        assert.equal(mayShareAudio(makeConfig({ nodes: { hubNode: 'hubnode', audio: 'off' } }), 'hubnode'), false);
    });
});

describe("a node's screens", () => {
    it('are read from its sites, and offered where its stations would be', () => {
        const [s] = sitesOf({ sites: [{ name: 'wall', kind: 'screen', rooms: ['workshop', 'with me'], style: 'rain', words: ['Wake up', 'x'.repeat(80), 7] }] });
        assert.deepEqual([s!.kind, s!.url, s!.style, s!.rooms, s!.words!.map(w => w.length)], ['screen', '', 'rain', ['workshop', 'with me'], [7, 60]]);
        const deps = {
            config: makeConfig({ space: { enabled: true }, nodes: { hubNode: 'hubnode' } }),
            nodes: () => [node('hubnode', Ana), node('anadeck', Ana)],
            sites: (n: string) => ('hubnode' === n ? [s!] : [{ ...s!, rooms: ['with me'] }]),
            place: (id: string) => ({ id, offers: 'workshop' === id ? ['hubnode', 'anadeck'] : [] }) as unknown as Place,
            whereIs: () => 'workshop',
        };
        assert.deepEqual(screensByZone(deps).get('zone:workshop'), [
            { id: 'anadeck/wall', node: 'leaf:anadeck', of: 'person', with: Ana, name: 'wall', style: 'rain', words: s!.words },
            { id: 'hubnode/wall', node: 'leaf:hubnode', of: 'hub', name: 'wall', style: 'rain', words: s!.words },
        ]);
    });

    it("wire a screen showing a node's to that node, the hub's while none offers one", () => {
        const laptop = { id: 'built:i7', type: 'built', zone: 'zone:workshop', screen: 'node' } as unknown as Entity;
        const zone = (screens: object[]) => ({ id: 'zone:workshop', type: 'zone', screens }) as unknown as Entity;
        assert.deepEqual(linksOf([zone([{ id: 'hubnode/wall', node: 'leaf:hubnode', of: 'hub' }]), laptop]), [
            { id: 'link:built:i7', from: 'built:i7', to: 'iface:zone:workshop', kind: 'data', zone: 'zone:workshop', node: 'leaf:hubnode', of: 'hub' },
        ]);
        assert.equal(linksOf([zone([]), laptop])[0]!.node, 'hub');
    });
});

describe("a radio's wires", () => {
    const zone = (stations: object[]) => ({ id: 'zone:workshop', type: 'zone', stations }) as unknown as Entity;
    const radio = (more: object = {}) => ({ id: 'built:i9', type: 'built', zone: 'zone:workshop', player: 'radio', ...more }) as unknown as Entity;
    const hub = { id: 'hubnode/one', node: 'leaf:hubnode', of: 'hub' };
    const deck = { id: 'anadeck/mine', node: 'leaf:anadeck', of: 'person', with: `person:${Ana}` };

    it("run to each node offering a station, to its owner while their deck carries it, the playing one streaming", () => {
        assert.deepEqual(linksOf([zone([deck, hub]), radio({ on: true, tuned: 'anadeck/mine' })]), [
            { id: 'link:built:i9:leaf:anadeck', from: 'built:i9', to: `person:${Ana}`, kind: 'data', zone: 'zone:workshop', node: 'leaf:anadeck', of: 'person', streaming: true },
            { id: 'link:built:i9:leaf:hubnode', from: 'built:i9', to: 'iface:zone:workshop', kind: 'data', zone: 'zone:workshop', node: 'leaf:hubnode', of: 'hub' },
        ]);
        //  off: none streams
        assert.ok(linksOf([zone([deck, hub]), radio({ tuned: 'anadeck/mine' })]).every(l => !l.streaming));
        //  with no station here, the hub's, which runs it
        assert.deepEqual(linksOf([zone([]), radio()]), [{ id: 'link:built:i9', from: 'built:i9', to: 'iface:zone:workshop', kind: 'data', zone: 'zone:workshop', node: 'hub', of: 'hub' }]);
    });
});
