//  A reader of one kind of record boards publish: art, models, live
//  objects, rooms, the manifest of their files. They differ in what a
//  record says and what is kept of it; alike, and here: which boards are
//  read and when (follower.ts), what of a board goes and what stays while it
//  is away, and being told of changes.

import type { AtClient } from './atproto.ts';
import type { Granted } from './access.ts';
import type { HubConfig } from './config.ts';
import { BoardFollower } from './follower.ts';
import type { Bbs } from './registry.ts';

export interface BoardReaderDeps {
    config: HubConfig;
    //  the BBSes registered here
    list: () => Bbs[];
    at?: AtClient | null;
    //  whether a BBS's account is linked to it here (its listing names it)
    linked?: (bbs: Bbs) => boolean;
    //  whether a file is blocked on this hub (asset_blocks.ts): not taken,
    //  and what was taken of it is neither shown nor served
    blocked?: (sha256: string) => boolean;
    //  whether the hub refuses everything from an account (hubctl asset
    //  refuse, or the account isn't active)
    refused?: (did: string) => boolean;
    log?: (line: string) => void;
    //  the time, for tests
    now?: () => number;
}

//  A record as its collection lists it
export interface ListedRecord {
    rkey: string;
    cid: string;
    value: unknown;
}

//  Whether |bbs| is one to take anything from: active, and its account not
//  refused
export function inGoodStanding(bbs: Bbs, refused?: (did: string) => boolean): boolean {
    return 'active' === bbs.state && !(bbs.bbsDid && (refused?.(bbs.bbsDid) ?? false));
}

//  Whether the hub takes |bbs|'s art, and the models and members' art that
//  come with it: assets.boardArt, or granted on request (access.ts)
export function artTakenFrom(bbs: Bbs, deps: { config: HubConfig; access?: Granted; refused?: (did: string) => boolean }): boolean {
    return inGoodStanding(bbs, deps.refused) && (deps.config.assets.boardArt.includes(bbs.name) || !!deps.access?.has(bbs.name, 'art'));
}

export abstract class BoardReader<D extends BoardReaderDeps = BoardReaderDeps> {
    deps: D;
    log: (line: string) => void;
    now: () => number;
    //  what it reads, for the log ("board art")
    readonly name: string;
    protected readonly follow: BoardFollower;

    protected constructor(deps: D, name: string) {
        this.deps = deps;
        this.name = name;
        this.log = deps.log ?? (() => {});
        this.now = deps.now ?? Date.now;
        this.follow = new BoardFollower({ name, list: () => this.deps.list(), now: () => this.now(), log: line => this.log(line) });
    }

    //  Whether the hub takes these records from |bbs| at all
    protected abstract readsFrom(bbs: Bbs): boolean;
    //  What |bbs| publishes now, taken; |did| is its account
    protected abstract readOne(bbs: Bbs, at: NonNullable<D['at']>, did: string): Promise<void>;
    //  |bbs| isn't read from (any more): what was taken of it goes
    protected abstract letGo(bbs: Bbs): void;
    //  Boards not among |registered| have left the hub: nothing of theirs stays
    protected forgetGone(_registered: ReadonlySet<string>): void {}
    //  |bbs| can't be read just now, not being linked to its account here.
    //  What was taken stays, so a short gap costs nothing to fetch again
    protected away(_bbs: Bbs): void {}
    //  After the boards: |only| as refresh() was asked
    protected async afterBoards(_only?: string[]): Promise<void> {}
    //  Whether a change to |bbs|'s records is worth reading them for
    protected wanted(_bbs: Bbs): boolean {
        return true;
    }

    //  Read what each board publishes (or only those named), and take what
    //  is new. One reading at a time
    refresh(only?: string[]): Promise<void> {
        return this.follow.run(() => this.read(only));
    }

    //  One account's records changed (the network's stream says so): read
    //  that board's again, soon, once however many changes come
    changed(did: string): void {
        this.follow.later(did, names => this.refresh(names), bbs => this.wanted(bbs));
    }

    protected async read(only?: string[]): Promise<void> {
        const bbses = this.deps.list();
        this.forgetGone(new Set(bbses.map(b => b.name)));
        this.follow.forgetOldFailures();
        for (const bbs of bbses.filter(b => !only || only.includes(b.name))) {
            const at = this.deps.at as D['at'];
            if (!this.readsFrom(bbs)) {
                this.letGo(bbs);
            } else if (!at || !bbs.bbsDid || !this.deps.linked?.(bbs)) {
                this.away(bbs);
            } else {
                this.follow.reading(bbs);
                await this.readOne(bbs, at, bbs.bbsDid);
            }
        }
        await this.afterBoards(only);
    }

    //  |bbs|'s records in |collection|, |max| at most; null, and said in
    //  the log, if they can't be read
    protected async listed(bbs: Bbs, collection: string, max: number): Promise<ListedRecord[] | null> {
        try {
            return await this.deps.at!.listRecords(bbs.bbsDid!, collection, max);
        } catch (e) {
            this.log(`${this.name}: can't read ${bbs.name}'s records: ${(e as Error).message}`);
            return null;
        }
    }

    isBlocked(sha256: string): boolean {
        return this.deps.blocked?.(sha256) ?? false;
    }

    //  for tests: how long changes settle, and what failed lately
    get settleMs(): number {
        return this.follow.settleMs;
    }
    set settleMs(ms: number) {
        this.follow.settleMs = ms;
    }
    get failed(): Map<string, number> {
        return this.follow.failed;
    }
}

//  |reader| read first after |firstMs|, then hourly in case the stream
//  missed something; a fault is logged, never the hub's
export function startReading(reader: Pick<BoardReader, 'refresh' | 'log' | 'name'>, firstMs: number): void {
    const read = () => void reader.refresh().catch(e => reader.log(`${reader.name}: ${(e as Error).message}`));
    setTimeout(read, firstMs).unref();
    setInterval(read, 60 * 60_000).unref();
}
