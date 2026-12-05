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

export type SiteKind = 'feed' | 'picture';

export interface SiteConfig {
    name: string;
    url: string;
    kind: SiteKind;
    //  what it is, in the owner's words, if they gave any
    description?: string;
}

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
        }));
        this.hosts = new Set(sites.map(s => new URL(s.url).hostname.replace(/^\[|\]$/g, '').toLowerCase()));
        this.get = opts.get ?? httpsGet;
        this.now = opts.now ?? Date.now;
        this.log = opts.log ?? (() => {});
    }

    //  Fetch each site whose time has come, one at a time
    async fetchDue(): Promise<void> {
        if (this.fetching) {
            return;
        }
        this.fetching = true;
        try {
            for (const s of this.sites) {
                const every = 'feed' === s.config.kind ? FeedEveryMs : PictureEveryMs;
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
        const max = 'feed' === s.config.kind ? MaxFeedBytes : MaxPictureBytes;
        try {
            const reply = await fetchListed(s.config.url, this.hosts, { maxBytes: max, timeoutMs: TimeoutMs }, this.get);
            if ('feed' === s.config.kind) {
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
            url: s.config.url,
            ...(s.config.description ? { description: s.config.description } : {}),
            fetchedAt: s.fetchedAt,
            problem: s.problem,
            ...(s.feed ? { title: s.feed.title, items: s.feed.items } : {}),
            ...(s.picture ? { picture: { sha256: s.picture.sha256, size: s.picture.size, type: s.picture.type } } : {}),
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
