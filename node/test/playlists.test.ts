//  A station of the node's own tracks (resource_node.md §1.2): its
//  tracks.json read, each track declared, listed and measured

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeConfig } from '../src/config.ts';
import { Files } from '../src/files.ts';
import { oggSeconds, readPlaylist } from '../src/playlists.ts';
import { Sites } from '../src/sites.ts';

const Owner = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';

//  An Ogg Opus file's first and last pages, as much as is read of them:
//  its pre-skip, and the last granule position
function opus(granule: number, preSkip = 312, filler = 1000): Buffer {
    const head = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(24), Buffer.from('OpusHead'), Buffer.from([1, 2]), Buffer.alloc(2)]);
    head.writeUInt16LE(preSkip, head.length - 2);
    const last = Buffer.concat([Buffer.from('OggS'), Buffer.from([0, 4]), Buffer.alloc(8), Buffer.alloc(20)]);
    last.writeBigUInt64LE(BigInt(granule), 6);
    return Buffer.concat([head, Buffer.alloc(filler, 7), last]);
}

describe("a station of the node's own tracks", () => {
    it("measures an Ogg file from its last page", () => {
        const f = opus(48000 * 90 + 312);
        assert.equal(oggSeconds(f, f), 90);
        const vorbis = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(24), Buffer.from('\x01vorbis', 'latin1'), Buffer.alloc(5), Buffer.alloc(4)]);
        vorbis.writeUInt32LE(44100, vorbis.length - 4);
        const tail = Buffer.concat([Buffer.from('OggS'), Buffer.from([0, 4]), Buffer.alloc(28)]);
        tail.writeBigUInt64LE(BigInt(44100 * 10), 6);
        assert.equal(oggSeconds(vorbis, tail), 10);
        assert.equal(oggSeconds(Buffer.from('nothing'), Buffer.from('nothing')), null);
    });

    it('reads tracks.json: each track declared under a licence that lets it be shared, listed, and measured, in its order', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'playlist-'));
        try {
            mkdirSync(join(dir, 'neon'));
            writeFileSync(join(dir, 'neon', 'b.opus'), opus(48000 * 200));
            writeFileSync(join(dir, 'neon', 'a.opus'), opus(48000 * 100));
            writeFileSync(join(dir, 'neon', 'c.opus'), opus(48000 * 50));
            writeFileSync(join(dir, 'neon', 'song.mp3'), 'not ogg');
            writeFileSync(
                join(dir, 'neon', 'tracks.json'),
                JSON.stringify({
                    default: { artist: 'Ana', licence: 'CC-BY-4.0', url: 'https://example.org/ana' },
                    tracks: [
                        { file: 'b.opus', title: 'Second\u0007 song' },
                        { file: 'a.opus', title: 'First', credit: 'Ana, 2026' },
                        { file: 'c.opus', title: 'Unshareable', licence: 'all rights reserved' },
                        { file: 'song.mp3', title: 'Not Ogg' },
                        { file: '../escape.opus', title: 'Escape' },
                        { file: 'missing.opus', title: 'Missing' },
                    ],
                })
            );
            const config = makeConfig({
                name: 'anasnode',
                domain: 'hub.test',
                owner: Owner,
                folders: [{ name: 'music', path: dir }],
                sites: [{ name: 'neon', kind: 'station', tracks: 'music/neon', rooms: ['workshop'], download: true }],
            });
            const files = new Files(config.folders);
            await files.scan();
            const problems: string[] = [];
            const tracks = await readPlaylist('music/neon', config.folders, files, problems);
            assert.deepEqual(
                tracks.map(t => [t.title, t.artist, t.licence, t.seconds, t.credit ?? null]),
                [
                    ['Second song', 'Ana', 'CC-BY-4.0', 199.99, null],
                    ['First', 'Ana', 'CC-BY-4.0', 99.99, 'Ana, 2026'],
                ]
            );
            assert.equal(problems.length, 4);
            //  listed for the hub with the station, live while it has tracks
            const sites = new Sites(config.sites);
            assert.equal((sites.list()[0] as { live: unknown }).live, false);
            sites.setPlaylist('neon', tracks);
            const listed = sites.list()[0] as Record<string, unknown>;
            assert.deepEqual([listed.url, listed.live, listed.download, (listed.playlist as { name: string }[]).map(t => t.name)], [undefined, true, true, ['b.opus', 'a.opus']]);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('is a station with tracks in one of its folders, not a url too', () => {
        const base = { name: 'anasnode', domain: 'hub.test', owner: Owner, folders: [{ name: 'music', path: tmpdir() }] };
        assert.throws(() => makeConfig({ ...base, sites: [{ name: 'n', kind: 'station', tracks: 'other/x' }] }), /one of the node's folders/);
        assert.throws(() => makeConfig({ ...base, sites: [{ name: 'n', kind: 'station', tracks: 'music/../x' }] }), /one of the node's folders/);
        assert.throws(() => makeConfig({ ...base, sites: [{ name: 'n', kind: 'station', tracks: 'music', url: 'https://x.example/' }] }), /not both/);
        assert.throws(() => makeConfig({ ...base, sites: [{ name: 'n', kind: 'station', url: 'https://x.example/', download: true }] }), /own tracks/);
    });
});
