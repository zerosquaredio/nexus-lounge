//  A direct message to the admin when something waits for their say
//  (build_admin_notices.md): a program or type boards' objects name that
//  the hub hasn't approved. Sent from the hub's own AT account, over
//  Bluesky chat, to the account hub.json's notices.dmTo names.
//
//  The message only tells: what waits, and the command to look at it. It
//  carries no link and approves nothing; approving stays hubctl over SSH.
//  Each waiting item is told once; at most one message every 10 minutes.

import type { HubConfig } from './config.ts';
import type { Waiting } from './compute_grants.ts';
import type { HubAccount } from './hub_account.ts';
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
export function noticeText(domain: string, items: Waiting[]): string {
    const lines = [`${domain}: ${items.length} waiting for you.`];
    for (const w of items.slice(0, MaxListed)) {
        const name = plainText(w.name, MaxName);
        lines.push(`${w.kind} ${w.sha256.slice(0, 12)} named by ${w.bbs}${name ? ` ("${name}")` : ''}`);
    }
    if (items.length > MaxListed) {
        lines.push(`and ${items.length - MaxListed} more`);
    }
    lines.push('See them with: hubctl compute waiting');
    return lines.join('\n');
}

export interface NoticeDeps {
    config: Pick<HubConfig, 'domain' | 'notices'>;
    grants: { unnoticed(): Waiting[]; markNoticed(items: Waiting[]): void };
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
    private lastError: string | null = null;
    private busy = false;
    private recipient: string | null = null;

    constructor(deps: NoticeDeps) {
        this.deps = deps;
        this.now = deps.now ?? Date.now;
    }

    get on(): boolean {
        return '' !== this.deps.config.notices.dmTo;
    }

    //  The admin's DID, from hub.json's handle (looked up once)
    async to(): Promise<string> {
        const given = this.deps.config.notices.dmTo;
        if (given.startsWith('did:')) {
            return given;
        }
        this.recipient ??= await this.deps.resolveHandle(given);
        return this.recipient;
    }

    //  Called every half minute: tell the admin what is new, when the
    //  window allows. A failure is logged once per cause and tried again
    //  at the next window; the items stay untold until one is sent.
    async tick(): Promise<TickResult> {
        if (!this.on) {
            return 'off';
        }
        if (this.busy) {
            return 'later';
        }
        const items = this.deps.grants.unnoticed();
        if (!items.length) {
            return 'nothing';
        }
        if (this.now() - this.lastTry < NoticeWindowMs) {
            return 'later';
        }
        this.lastTry = this.now();
        this.busy = true;
        try {
            await this.deps.chat.send(await this.to(), noticeText(this.deps.config.domain, items));
            this.deps.grants.markNoticed(items);
            if (this.lastError) {
                this.deps.log?.('admin notices: sending again');
            }
            this.lastError = null;
            return 'sent';
        } catch (e) {
            const why = (e as Error).message;
            if (why !== this.lastError) {
                this.deps.log?.(
                    `admin notices: couldn't send a DM to ${this.deps.config.notices.dmTo}: ${why}`
                );
            }
            this.lastError = why;
            return 'failed';
        } finally {
            this.busy = false;
        }
    }

    //  hubctl notices test: a message now, its failure thrown
    async test(): Promise<void> {
        await this.deps.chat.send(
            await this.to(),
            `${this.deps.config.domain}: a test message. The hub will DM you here when a program or type waits for you.`
        );
    }
}
