//  Voices of one's own (build_voice.md §2e, decision 4.4): a Kokoro voice
//  file from one's node, or from a board one is a confirmed member of, to
//  speak one's typed lines in, alone or blended with another. A voice file
//  is a Kokoro style: 510 rows of 256 numbers (float32, little-endian),
//  522,240 bytes, named .kokoro on a node. It's served by the hub, by its
//  hash, to those who hear its speaker; the hub's admin may stop one (one
//  that imitates a real person, say), and its speaker is then given a voice
//  the hub picks.

import type { DatabaseSync } from 'node:sqlite';
import type { FileCredit } from './looks.ts';
import { plain } from './input.ts';

export const VoiceFileRows = 510;
export const VoiceFileWidth = 256;
export const VoiceFileBytes = VoiceFileRows * VoiceFileWidth * 4;
export const VoiceMediaType = 'application/x-kokoro-voice';
export const VoiceExtension = '.kokoro';
//  real voices' numbers lie within about ±3.2; anything well beyond isn't one
const MostValue = 8;

//  A file voice as a voice's name (in a person's choice and in what's sent
//  to listeners): f: and its hash
export const FileVoiceRe = /^f:[0-9a-f]{64}$/;
export const fileVoiceId = (sha256: string): string => `f:${sha256}`;
export const isFileVoice = (name: string): boolean => FileVoiceRe.test(name);
export const shaOfVoice = (name: string): string => name.slice(2);
//  where a listener's page fetches it
export const VoiceFilePath = '/voice/file/';

//  Why |body| isn't a voice file, or null
export function checkVoiceFile(body: Buffer): string | null {
    if (body.length !== VoiceFileBytes) {
        return `not a Kokoro voice (one is ${VoiceFileBytes.toLocaleString('en-US')} bytes)`;
    }
    for (let i = 0; i < body.length; i += 4) {
        const v = body.readFloatLE(i);
        if (!Number.isFinite(v) || Math.abs(v) > MostValue) {
            return 'not a Kokoro voice (its numbers are out of range)';
        }
    }
    return null;
}

//  A voice's name from its file's: "neon-cat.kokoro" is "Neon cat"
export function voiceFileTitle(path: string): string {
    const base = (path.split('/').pop() ?? path).replace(/\.kokoro$/i, '').replace(/[-_.]+/g, ' ');
    const t = Array.from(plain(base, { spaces: true })).slice(0, 40).join('') || 'A voice';
    return t.charAt(0).toUpperCase() + t.slice(1);
}

//  A voice file one may choose: where it is, and what it's called
export interface VoiceFileOffer {
    sha256: string;
    source: 'node' | 'board';
    //  the node's or the board's name
    origin: string;
    title: string;
    credit?: FileCredit;
}

export interface VoiceFileRow extends VoiceFileOffer {
    firstDid: string;
    createdAt: string;
    stopped: boolean;
}

interface Row {
    sha256: string;
    source: string;
    origin: string;
    title: string;
    credit: string | null;
    first_did: string;
    created_at: string;
    stopped: number;
}

function rowOf(r: Row): VoiceFileRow {
    let credit: FileCredit | undefined;
    try {
        credit = r.credit ? (JSON.parse(r.credit) as FileCredit) : undefined;
    } catch {
        credit = undefined;
    }
    return {
        sha256: r.sha256,
        source: 'board' === r.source ? 'board' : 'node',
        origin: r.origin,
        title: r.title,
        ...(credit ? { credit } : {}),
        firstDid: r.first_did,
        createdAt: r.created_at,
        stopped: 1 === r.stopped,
    };
}

//  The voice files chosen on this hub (the registry's voice_file)
export class VoiceFiles {
    private db: DatabaseSync;
    private now: () => Date;

    constructor(db: DatabaseSync, now: () => Date = () => new Date()) {
        this.db = db;
        this.now = now;
    }

    get(sha256: string): VoiceFileRow | null {
        const r = this.db.prepare('SELECT * FROM voice_file WHERE sha256 = ?').get(sha256) as Row | undefined;
        return r ? rowOf(r) : null;
    }

    list(): VoiceFileRow[] {
        return (this.db.prepare('SELECT * FROM voice_file ORDER BY created_at DESC').all() as unknown as Row[]).map(rowOf);
    }

    //  |did| chose it: kept (where it is now, its name), unless stopped
    chosen(offer: VoiceFileOffer, did: string): void {
        this.db
            .prepare(
                `INSERT INTO voice_file (sha256, source, origin, title, credit, first_did, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT (sha256) DO UPDATE SET source = excluded.source, origin = excluded.origin, title = excluded.title, credit = excluded.credit`
            )
            .run(offer.sha256, offer.source, offer.origin, offer.title, offer.credit ? JSON.stringify(offer.credit) : null, did, this.now().toISOString());
    }

    //  The admin stops it, or lets it be used again; false if unknown
    stop(sha256: string, stopped: boolean): boolean {
        return this.db.prepare('UPDATE voice_file SET stopped = ? WHERE sha256 = ?').run(stopped ? 1 : 0, sha256).changes > 0;
    }

    stopped(sha256: string): boolean {
        return !!this.db.prepare('SELECT 1 FROM voice_file WHERE sha256 = ? AND stopped = 1').get(sha256);
    }
}
