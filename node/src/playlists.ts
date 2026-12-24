//  A station of the node's own tracks (resource_node.md §1.2): a folder of
//  audio files, and a tracks.json in it saying, for each file, its title,
//  artist and licence (the hub plays and offers only tracks declared under
//  a licence that lets them be passed on, or the owner's own work), played
//  in its order. The node measures each track's length itself.
//
//    {
//      "default": { "artist": "Type 42", "licence": "CC-BY-4.0",
//                   "url": "https://...", "credit": "Music by Type 42" },
//      "tracks": [ { "file": "distant.opus", "title": "Distant" }, ... ]
//    }

import { open, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Files } from './files.ts';

//  the licences a shared track may have: each lets it be passed on
export const Licences = ['CC0-1.0', 'CC-BY-3.0', 'CC-BY-4.0', 'CC-BY-SA-3.0', 'CC-BY-SA-4.0', 'own'] as const;
export type Licence = (typeof Licences)[number];
export const MaxTracks = 200;
//  audio the hub plays: Ogg (Opus or Vorbis)
export const AudioTypes = new Set(['audio/ogg']);

export interface Track {
    path: string;
    sha256: string;
    size: number;
    type: string;
    title: string;
    artist: string;
    licence: Licence;
    url?: string;
    credit?: string;
    seconds: number;
}

const text = (v: unknown, max: number): string =>
    'string' === typeof v ? v.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim().slice(0, max) : '';
const https = (v: unknown): string | undefined => {
    try {
        const u = 'string' === typeof v ? new URL(v) : null;
        return u && 'https:' === u.protocol && !u.username && !u.password && u.href.length <= 600 ? u.href : undefined;
    } catch {
        return undefined;
    }
};

//  How long an Ogg file plays, in seconds, from its last page's granule
//  position: Opus (48 kHz, less its pre-skip) or Vorbis (its own rate).
//  Null when it can't tell
export function oggSeconds(head: Buffer, tail: Buffer): number | null {
    let rate = 0;
    let skip = 0;
    const opus = head.indexOf('OpusHead');
    if (opus >= 0 && head.length >= opus + 12) {
        rate = 48000;
        skip = head.readUInt16LE(opus + 10);
    } else {
        const vorbis = head.indexOf('\x01vorbis', 0, 'latin1');
        if (vorbis >= 0 && head.length >= vorbis + 16) {
            rate = head.readUInt32LE(vorbis + 12);
        }
    }
    const last = tail.lastIndexOf('OggS');
    if (!rate || last < 0 || tail.length < last + 14) {
        return null;
    }
    const granule = Number(tail.readBigUInt64LE(last + 6));
    const seconds = (granule - skip) / rate;
    return Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 100) / 100 : null;
}

async function seconds(file: string, size: number): Promise<number | null> {
    const f = await open(file, 'r');
    try {
        const head = Buffer.alloc(Math.min(size, 4096));
        await f.read(head, 0, head.length, 0);
        const tailSize = Math.min(size, 65536);
        const tail = Buffer.alloc(tailSize);
        await f.read(tail, 0, tailSize, size - tailSize);
        return oggSeconds(head, tail);
    } finally {
        await f.close();
    }
}

//  A station's tracks, from |where| ("<folder>/<path>") among the node's
//  folders: those its tracks.json declares, in its order, that are listed,
//  audio the hub plays, and measured. Why any were left out, in |problems|
export async function readPlaylist(
    where: string,
    folders: { name: string; path: string }[],
    files: Files,
    problems: string[] = []
): Promise<Track[]> {
    const [name, ...rest] = where.split('/');
    const folder = folders.find(f => f.name === name);
    if (!folder) {
        problems.push(`${where}: no folder named ${name}`);
        return [];
    }
    let raw: unknown;
    try {
        raw = JSON.parse(await readFile(join(folder.path, ...rest, 'tracks.json'), 'utf8'));
    } catch (e) {
        problems.push(`${where}/tracks.json: ${(e as Error).message}`);
        return [];
    }
    const r = (raw ?? {}) as { default?: Record<string, unknown>; tracks?: unknown };
    const base = r.default && 'object' === typeof r.default ? r.default : {};
    const list = Array.isArray(r.tracks) ? r.tracks.slice(0, MaxTracks) : [];
    const listed = new Map(files.list().map(f => [f.path, f]));
    const out: Track[] = [];
    for (const one of list) {
        const t = { ...base, ...((one ?? {}) as Record<string, unknown>) };
        const file = text(t.file, 200);
        const path = `${where}/${file}`;
        const f = file && !file.includes('..') ? listed.get(path) : undefined;
        if (!f || !AudioTypes.has(f.type)) {
            problems.push(`${path}: not one of the node's Ogg audio files`);
            continue;
        }
        const licence = Licences.find(l => l === t.licence);
        const title = text(t.title, 200);
        const artist = text(t.artist, 200);
        if (!licence || !title || !artist) {
            problems.push(`${path}: needs a title, an artist and a licence (${Licences.join(', ')})`);
            continue;
        }
        const found = await files.find(f.sha256);
        const length = found ? await seconds(found.file, found.size).catch(() => null) : null;
        if (!length) {
            problems.push(`${path}: couldn't tell how long it plays`);
            continue;
        }
        const url = https(t.url);
        const credit = text(t.credit, 200);
        out.push({ path, sha256: f.sha256, size: f.size, type: f.type, title, artist, licence, ...(url ? { url } : {}), ...(credit ? { credit } : {}), seconds: length });
    }
    return out;
}
