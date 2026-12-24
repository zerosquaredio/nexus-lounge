//  The sites a node's owner lists (build_resource_nodes_2.md, 2a): each a
//  feed or a picture, fetched by the node on its own schedule (decision
//  4: a feed every 15 minutes, a picture every 5, at most), its last good
//  answer kept. The hub reads them as `/_node/sites.json`; a site's
//  picture is listed among the node's files (as `@sites/<name>.<ext>`, a
//  path no folder can have) so the hub fetches, checks and keeps it as it
//  does any file.

import { createHash } from 'node:crypto';
import { FeedError, parseFeed, type Feed } from './feeds.ts';
import { FetchError, fetchListed, httpsGet, type Getter } from './net.ts';
import type { Track } from './playlists.ts';

export type SiteKind = 'feed' | 'picture' | 'station' | 'screen';

export interface SiteConfig {
    name: string;
    url: string;
    kind: SiteKind;
    //  what it is, in the owner's words, if they gave any
    description?: string;
    //  a station's (resource_node.md §1.2): where what's on is read, its
    //  credit, and the hub's places it's offered in (WithMe: where its
    //  owner is)
    nowPlaying?: string;
    credit?: string;
    rooms?: string[];
    //  a station of the node's own tracks: where they are ("<folder>/<path>",
    //  with a tracks.json), in place of a stream's url; and whether
    //  listeners may download them
    tracks?: string;
    download?: boolean;
    //  a screen's: the style views draw it in, and words to show in it,
    //  listed or from one of the node's feeds (its latest items' titles)
    style?: (typeof ScreenStyles)[number];
    words?: string[];
    wordsFrom?: string;
    //  its program, run on this node (screens.ts): "<folder>/<path>.wasm"
    program?: string;
}

export const ScreenStyles = ['rain'] as const;
export const MaxWords = 20;
export const MaxWord = 60;

//  a station offered wherever its node's owner is (their deck)
export const WithMe = 'with me';
export const MaxCredit = 200;
export const StationEveryMs = 60_000;
export const MaxStatusBytes = 256 * 1024;

export const MaxSites = 20;
export const MaxDescription = 300;
export const FeedEveryMs = 15 * 60_000;
export const PictureEveryMs = 5 * 60_000;
export const MaxFeedBytes = 1024 * 1024;
//  as the hub takes pictures
export const MaxPictureBytes = 2 * 1024 * 1024;
export const TimeoutMs = 15_000;

interface Picture {
    sha256: string;
    size: number;
    type: 'image/png' | 'image/jpeg' | 'image/webp';
    body: Buffer;
}

//  each picture's ending, as it's listed among the files
const Endings: Readonly<Record<Picture['type'], string>> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

interface SiteState {
    config: SiteConfig;
    //  when it was last tried, and last fetched well
    triedAt: number;
    fetchedAt: string | null;
    //  why the last try failed, if it did; the last good answer is kept
    problem: string | null;
    feed: Feed | null;
    picture: Picture | null;
    //  a station's, from its status: whether it's on the air, and what's on
    live: boolean | null;
    playing: string | null;
    //  a station of its own tracks: them, as last read (playlists.ts)
    playlist: Track[] | null;
}

//  What a station's status says (AzuraCast's now playing, or Icecast's
//  status-json): whether it's on the air and what's on, plain text only
export function stationStatus(raw: unknown): { live: boolean | null; playing: string | null } {
    const text = (v: unknown) => ('string' === typeof v ? v.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim().slice(0, 200) : '');
    const r = (Array.isArray(raw) ? raw[0] : raw) as Record<string, unknown> | null;
    if (!r || 'object' !== typeof r) {
        return { live: null, playing: null };
    }
    //  AzuraCast
    if ('now_playing' in r || 'is_online' in r) {
        const song = ((r.now_playing as Record<string, unknown> | null)?.song ?? {}) as Record<string, unknown>;
        const playing = text(song.text) || [text(song.artist), text(song.title)].filter(Boolean).join(' - ');
        return { live: 'boolean' === typeof r.is_online ? r.is_online : null, playing: playing || null };
    }
    //  Icecast
    const ice = r.icestats as Record<string, unknown> | undefined;
    if (ice && 'object' === typeof ice) {
        const source = (Array.isArray(ice.source) ? ice.source[0] : ice.source) as Record<string, unknown> | undefined;
        return { live: !!source, playing: (source && text(source.title)) || null };
    }
    return { live: null, playing: null };
}

//  What a picture is, from its first bytes: PNG, JPEG or WebP, or not one
function pictureType(body: Buffer): Picture['type'] | null {
    if (body.length > 8 && 0x89 === body[0] && 0x50 === body[1] && 0x4e === body[2] && 0x47 === body[3]) {
        return 'image/png';
    }
    if (body.length > 3 && 0xff === body[0] && 0xd8 === body[1] && 0xff === body[2]) {
        return 'image/jpeg';
    }
    if (body.length > 16 && 'RIFF' === body.toString('latin1', 0, 4) && 'WEBP' === body.toString('latin1', 8, 12)) {
        return 'image/webp';
    }
    return null;
}

//  A feed's text, in the encoding its XML declaration names (UTF-8 if none)
function feedText(body: Buffer): string {
    const declared = /^\s*<\?xml[^>]*encoding\s*=\s*["']([A-Za-z0-9._-]{1,40})["']/.exec(body.subarray(0, 200).toString('latin1'))?.[1];
    try {
        return new TextDecoder(declared ?? 'utf-8').decode(body);
    } catch {
        return new TextDecoder('utf-8').decode(body);
    }
}

export class Sites {
    private sites: SiteState[];
    readonly hosts: ReadonlySet<string>;
    private get: Getter;
    private now: () => number;
    private log: (line: string) => void;
    private fetching = false;

    constructor(
        sites: SiteConfig[],
        opts: { get?: Getter; now?: () => number; log?: (line: string) => void } = {}
    ) {
        this.sites = sites.map(config => ({
            config,
            triedAt: 0,
            fetchedAt: null,
            problem: null,
            feed: null,
            picture: null,
            live: null,
            playing: null,
            playlist: null,
        }));
        //  a station's stream is never fetched here: only its status
        const host = (u: string) => new URL(u).hostname.replace(/^\[|\]$/g, '').toLowerCase();
        this.hosts = new Set(sites.flatMap(s => ('screen' === s.kind ? [] : 'station' === s.kind ? (s.nowPlaying ? [host(s.nowPlaying)] : []) : [host(s.url)])));
        this.get = opts.get ?? httpsGet;
        this.now = opts.now ?? Date.now;
        this.log = opts.log ?? (() => {});
    }

    //  A screen's words: its own, then its feed's latest titles
    private wordsOf(c: SiteConfig): string[] {
        const feed = c.wordsFrom ? this.sites.find(x => x.config.name === c.wordsFrom)?.feed : null;
        const titles = (feed?.items ?? []).map(i => Array.from(i.title).slice(0, MaxWord).join(''));
        return [...(c.words ?? []), ...titles].slice(0, MaxWords);
    }

    //  The stations of the node's own tracks, by name and where their
    //  tracks are
    playlists(): { name: string; tracks: string }[] {
        return this.sites.flatMap(s => (s.config.tracks ? [{ name: s.config.name, tracks: s.config.tracks }] : []));
    }

    //  A station's tracks, as just read
    setPlaylist(name: string, tracks: Track[]): void {
        const s = this.sites.find(x => x.config.name === name && x.config.tracks);
        if (s) {
            s.playlist = tracks;
        }
    }

    //  Fetch each site whose time has come, one at a time
    async fetchDue(): Promise<void> {
        if (this.fetching) {
            return;
        }
        this.fetching = true;
        try {
            for (const s of this.sites) {
                if (('station' === s.config.kind && !s.config.nowPlaying) || 'screen' === s.config.kind) {
                    continue;
                }
                const every = 'feed' === s.config.kind ? FeedEveryMs : 'station' === s.config.kind ? StationEveryMs : PictureEveryMs;
                if (this.now() - s.triedAt >= every) {
                    await this.fetchOne(s);
                }
            }
        } finally {
            this.fetching = false;
        }
    }

    private async fetchOne(s: SiteState): Promise<void> {
        s.triedAt = this.now();
        const max = 'feed' === s.config.kind ? MaxFeedBytes : 'station' === s.config.kind ? MaxStatusBytes : MaxPictureBytes;
        const url = 'station' === s.config.kind ? s.config.nowPlaying! : s.config.url;
        try {
            const reply = await fetchListed(url, this.hosts, { maxBytes: max, timeoutMs: TimeoutMs }, this.get);
            if ('station' === s.config.kind) {
                let raw: unknown;
                try {
                    raw = JSON.parse(reply.body.toString('utf8'));
                } catch {
                    throw new FetchError('its status is not JSON');
                }
                const status = stationStatus(raw);
                s.live = status.live;
                s.playing = status.playing;
            } else if ('feed' === s.config.kind) {
                s.feed = parseFeed(feedText(reply.body), s.config.url);
            } else {
                const type = pictureType(reply.body);
                if (!type) {
                    throw new FetchError('not a PNG, JPEG or WebP picture');
                }
                s.picture = {
                    sha256: createHash('sha256').update(reply.body).digest('hex'),
                    size: reply.body.length,
                    type,
                    body: reply.body,
                };
            }
            s.fetchedAt = new Date(this.now()).toISOString();
            s.problem = null;
        } catch (e) {
            if (!(e instanceof FetchError || e instanceof FeedError)) {
                throw e;
            }
            s.problem = e.message.slice(0, 200);
            this.log(`site ${s.config.name}: ${s.problem}`);
        }
    }

    //  What the hub reads: each site, its last good answer, and why the last
    //  try failed, if it did
    list(): object[] {
        return this.sites.map(s => ({
            name: s.config.name,
            kind: s.config.kind,
            ...(s.config.url ? { url: s.config.url } : {}),
            ...(s.config.description ? { description: s.config.description } : {}),
            fetchedAt: s.fetchedAt,
            problem: s.problem,
            ...(s.feed ? { title: s.feed.title, items: s.feed.items } : {}),
            ...(s.picture ? { picture: { sha256: s.picture.sha256, size: s.picture.size, type: s.picture.type } } : {}),
            ...('station' === s.config.kind
                ? {
                      rooms: s.config.rooms ?? [],
                      ...(s.config.credit ? { credit: s.config.credit } : {}),
                      live: s.config.tracks ? null !== s.playlist && s.playlist.length > 0 : s.live,
                      playing: s.playing,
                      ...(s.config.tracks
                          ? {
                                playlist: (s.playlist ?? []).map(({ path, ...t }) => ({ ...t, name: path.split('/').pop() })),
                                ...(s.config.download ? { download: true } : {}),
                            }
                          : {}),
                  }
                : {}),
            ...('screen' === s.config.kind ? { rooms: s.config.rooms ?? [], style: s.config.style ?? 'rain', words: this.wordsOf(s.config), ...(s.config.program ? { program: true } : {}) } : {}),
        }));
    }

    //  The pictures, as the node lists its files
    files(): { path: string; sha256: string; size: number; type: string }[] {
        return this.sites.flatMap(s =>
            s.picture
                ? [
                      {
                          path: `@sites/${s.config.name}.${Endings[s.picture.type]}`,
                          sha256: s.picture.sha256,
                          size: s.picture.size,
                          type: s.picture.type,
                      },
                  ]
                : []
        );
    }

    //  A picture's bytes, by its hash, if it's one of the latest
    picture(sha256: string): { body: Buffer; type: string } | null {
        const p = this.sites.find(s => s.picture?.sha256 === sha256)?.picture;
        return p ? { body: p.body, type: p.type } : null;
    }
}
