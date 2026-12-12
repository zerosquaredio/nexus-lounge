//  A direct message to the admin when something waits for their say
//  (build_admin_notices.md): a program or type boards' objects name that
//  the hub hasn't approved, a board asking for something (access.ts), or
//  a file a board's manifest names that the hub won't keep (board_files.ts:
//  over its limits; only told). Sent from the hub's own AT account, over
//  Bluesky chat, to each admin hub.json's notices.dmTo names.
//
//  The message only tells: what waits, and the command to look at it. It
//  carries no link and approves nothing; approving stays hubctl over SSH.
//  Each waiting item is told once; at most one message every 10 minutes.

import type { HubConfig } from './config.ts';
import type { Waiting } from './compute_grants.ts';
import { askText, type AccessRequest } from './access.ts';
import type { HubAccount } from './hub_account.ts';
import type { RefusedNotice } from './board_files.ts';
import type { Measure } from './board_manifests.ts';
import { ChatService } from './hub_account.ts';
import { plainText } from './object_actions.ts';

//  at most one message this often
export const NoticeWindowMs = 10 * 60 * 1000;
//  a message names at most this many items, then "and N more"
const MaxListed = 10;
//  a board's name for what it published, cut to this
const MaxName = 60;

//  What sending needs: a message to one account
export interface ChatSender {
    send(toDid: string, text: string): Promise<void>;
}

//  Bluesky chat, through the hub account's session
export function hubChat(account: HubAccount): ChatSender {
    return {
        async send(toDid, text) {
            const convo = await account.request(
                'chat.bsky.convo.getConvoForMembers',
                {},
                { proxy: ChatService, query: { members: [toDid] } }
            );
            const id = (convo.convo as { id?: unknown } | undefined)?.id;
            if ('string' !== typeof id) {
                throw new Error('Bluesky chat gave no conversation with the admin');
            }
            await account.request(
                'chat.bsky.convo.sendMessage',
                { convoId: id, message: { text } },
                { proxy: ChatService }
            );
        },
    };
}

//  The message: plain words, a board's own words quoted and marked as its
export function noticeText(
    domain: string,
    items: Waiting[],
    adminPage = false,
    asks: AccessRequest[] = [],
    files: RefusedNotice[] = [],
    measures: Measure[] = []
): string {
    const waiting = items.length + asks.length;
    const lines = [
        waiting
            ? `${domain}: ${waiting} waiting for you.`
            : files.length
              ? `${domain}: ${files.length} board file(s) not kept.`
              : `${domain}: ${measures.length} board look(s) over their level's budget or refused by this hub's rules.`,
    ];
    const listed = [
        ...asks.map(r => askText(r)),
        ...items.map(w => {
            const name = plainText(w.name, MaxName);
            return `${w.kind} ${w.sha256.slice(0, 12)} named by ${w.bbs}${name ? ` ("${name}")` : ''}`;
        }),
        ...files.map(f => `not kept: ${f.board}'s ${f.file.kind} ${f.file.sha256.slice(0, 12)}, which ${plainText(f.file.reason, 120)}`),
        //  reported, not refused, for now (asset levels, step 2)
        ...measures.map(m => `${m.refused ? 'refused here' : 'over budget'}: ${m.board}'s ${m.file.kind} ${m.file.sha256.slice(0, 12)} (${m.file.slot ? `slot ${m.file.slot}` : 'a record'}): ${plainText(m.refused ?? m.over.join('; '), 160)}`),
    ];
    lines.push(...listed.slice(0, MaxListed));
    if (listed.length > MaxListed) {
        lines.push(`and ${listed.length - MaxListed} more`);
    }
    if (asks.length) {
        lines.push('See the requests with: hubctl requests');
    }
    if (items.length) {
        lines.push('See them with: hubctl compute waiting');
    }
    if (files.length) {
        lines.push("Boards' files with: hubctl files (raise assets.boardFiles' limits in hub.json to keep more)");
    }
    if (adminPage && waiting) {
        //  no link: a lookalike message mustn't lead to a lookalike page
        lines.push("Or on your hub's admin page.");
    }
    return lines.join('\n');
}

export interface NoticeDeps {
    config: Pick<HubConfig, 'domain' | 'notices'> & { admins?: { page: boolean } };
    //  what boards' objects name that waits (none, where compute is off)
    grants?: { unnoticed(): Waiting[]; markNoticed(items: Waiting[]): void } | null;
    //  boards' requests (access.ts)
    requests?: { unnoticed(): AccessRequest[]; markNoticed(items: AccessRequest[]): void } | null;
    //  boards' files the hub won't keep (board_files.ts)
    files?: { unnoticed(): RefusedNotice[]; markNoticed(items: RefusedNotice[]): void } | null;
    //  boards' looks over their level's budget (board_manifests.ts)
    measures?: { unnoticedMeasures(): Measure[]; markMeasuresNoticed(items: Measure[]): void } | null;
    chat: ChatSender;
    resolveHandle: (handle: string) => Promise<string>;
    log?: (line: string) => void;
    now?: () => number;
}

export type TickResult = 'off' | 'nothing' | 'later' | 'sent' | 'failed';

export class AdminNotices {
    deps: NoticeDeps;
    now: () => number;
    private lastTry = -Infinity;
    //  the last failure logged, per admin
    private lastError = new Map<string, string>();
    private busy = false;
    private dids = new Map<string, string>();

    constructor(deps: NoticeDeps) {
        this.deps = deps;
        this.now = deps.now ?? Date.now;
    }

    get on(): boolean {
        return this.deps.config.notices.dmTo.length > 0;
    }

    //  An admin's DID, from hub.json's handle (looked up once)
    async didOf(given: string): Promise<string> {
        if (given.startsWith('did:')) {
            return given;
        }
        let did = this.dids.get(given);
        if (!did) {
            did = await this.deps.resolveHandle(given);
            this.dids.set(given, did);
        }
        return did;
    }

    //  The message to each admin; which couldn't be sent, and why
    async sendAll(text: string): Promise<{ to: string; why: string }[]> {
        const failed: { to: string; why: string }[] = [];
        for (const to of this.deps.config.notices.dmTo) {
            try {
                await this.deps.chat.send(await this.didOf(to), text);
            } catch (e) {
                failed.push({ to, why: (e as Error).message });
            }
        }
        return failed;
    }

    //  Called every half minute: tell the admins what is new, when the
    //  window allows. Sent to at least one, the items are told; a failure
    //  is logged once per admin and cause. Sent to none, they stay untold
    //  and are tried again at the next window.
    async tick(): Promise<TickResult> {
        if (!this.on) {
            return 'off';
        }
        if (this.busy) {
            return 'later';
        }
        const items = this.deps.grants?.unnoticed() ?? [];
        const asks = this.deps.requests?.unnoticed() ?? [];
        const files = this.deps.files?.unnoticed() ?? [];
        const measures = this.deps.measures?.unnoticedMeasures() ?? [];
        if (!items.length && !asks.length && !files.length && !measures.length) {
            return 'nothing';
        }
        if (this.now() - this.lastTry < NoticeWindowMs) {
            return 'later';
        }
        this.lastTry = this.now();
        this.busy = true;
        try {
            const failed = await this.sendAll(
                noticeText(this.deps.config.domain, items, !!this.deps.config.admins?.page, asks, files, measures)
            );
            for (const to of this.deps.config.notices.dmTo) {
                const f = failed.find(x => x.to === to);
                if (f && f.why !== this.lastError.get(to)) {
                    this.deps.log?.(`admin notices: couldn't send a DM to ${to}: ${f.why}`);
                } else if (!f && this.lastError.has(to)) {
                    this.deps.log?.(`admin notices: sending to ${to} again`);
                }
                if (f) this.lastError.set(to, f.why);
                else this.lastError.delete(to);
            }
            if (failed.length === this.deps.config.notices.dmTo.length) {
                return 'failed';
            }
            this.deps.grants?.markNoticed(items);
            this.deps.requests?.markNoticed(asks);
            this.deps.files?.markNoticed(files);
            this.deps.measures?.markMeasuresNoticed(measures);
            return 'sent';
        } finally {
            this.busy = false;
        }
    }

    //  hubctl notices test: a message to each admin now; who couldn't get it
    test(): Promise<{ to: string; why: string }[]> {
        return this.sendAll(
            `${this.deps.config.domain}: a test message. The hub will DM you here when a program or type, or a board's request, waits for you.`
        );
    }
}
