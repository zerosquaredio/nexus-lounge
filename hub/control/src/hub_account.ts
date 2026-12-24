//  The hub's own AT account (hub plan H6): the account its observed status
//  records are published from.
//
//  Unlike sign-in, the hub keeps this AT session: it asks for the base
//  scope plus writing its own record types, nothing else (no posts, no
//  other records). The admin connects it once, from the command line
//  ("hub-account connect HANDLE"); the control plane then uses it.
//
//  On an https:// address it is a public client of its own, apart from
//  sign-in's so that sign-in never offers to write anything: the site
//  serves its metadata, it signs with the same key as sign-in, and the
//  browser comes back to the site, which finishes connecting. Public
//  clients keep their sessions far longer than loopback ones.
//
//  Development (http://127.0.0.1): a loopback client, the browser coming
//  back to 127.0.0.1:<hubAccount.callbackPort>, where the command waits.

import type { HubConfig } from './config.ts';
import { HubError } from './errors.ts';
import { clientDocument, isPublicClient, OAuthClient } from './oauth_client.ts';
import { HubPermissionSet, isFinal, recordNames } from './nsids.ts';

//  the loopback client's, on the command's own port
export const HubAccountCallbackPath = '/callback';
//  the public client's, served by the site
export const HubAccountMetadataPath = '/oauth/hub-account/client-metadata.json';
export const HubAccountWebCallbackPath = '/oauth/hub-account/callback';

export interface HubAccountInfo {
    did: string;
    handle: string | null;
    connectedAt: string;
}

export function observedStatusType(nsidPrefix: string): string {
    return recordNames(nsidPrefix).observedStatus;
}

//  Bluesky's chat service, and the methods DMs to the admin use
//  (build_admin_notices.md)
export const ChatService = 'did:web:api.bsky.chat#bsky_chat';
export const ChatMethods = ['chat.bsky.convo.getConvoForMembers', 'chat.bsky.convo.sendMessage'];

//  Chat permission, only when DMs to the admin are on
export function chatScopes(config: HubConfig): string[] {
    if (!config.notices.dmTo.length) {
        return [];
    }
    if ('transition' === config.notices.chatScope) {
        return ['transition:chat.bsky'];
    }
    return ChatMethods.map(m => `rpc:${m}?aud=${ChatService.replace('#', '%23')}`);
}

//  On the final names, the framework's permission set for hubs
//  (record_names.md, decision 2); before, the one type by name
export function hubAccountScope(config: HubConfig): string {
    const prefix = config.directory.nsidPrefix;
    const records = isFinal(prefix) ? `include:${HubPermissionSet}` : `repo:${observedStatusType(prefix)}`;
    return ['atproto', records, ...chatScopes(config)].join(' ');
}

export function hubAccountRedirectUri(config: HubConfig): string {
    return isPublicClient(config)
        ? `${config.site.publicUrl}${HubAccountWebCallbackPath}`
        : `http://127.0.0.1:${config.hubAccount.callbackPort}${HubAccountCallbackPath}`;
}

export function hubAccountMetadata(config: HubConfig) {
    return clientDocument(config, {
        metadataPath: HubAccountMetadataPath,
        name: `${config.domain}: the hub's own account`,
        redirectUri: hubAccountRedirectUri(config),
        scope: hubAccountScope(config),
    });
}

//  An error from the account's server, with its HTTP status
export class XrpcError extends Error {
    status: number;
    error: string | undefined;

    constructor(nsid: string, status: number, body: Record<string, unknown>) {
        const detail = 'string' === typeof body.message ? body.message : String(body.error ?? 'no detail');
        super(`${nsid} failed (${status}): ${detail}`);
        this.name = 'XrpcError';
        this.status = status;
        this.error = 'string' === typeof body.error ? body.error : undefined;
    }
}

//  What publishing needs of an account: which it is, and writing records
export interface RecordWriter {
    did(): string | null;
    putRecord(collection: string, rkey: string, record: Record<string, unknown>): Promise<void>;
    deleteRecord(collection: string, rkey: string): Promise<void>;
    //  the keys of the account's records in |collection|, up to 10,000
    listKeys(collection: string): Promise<string[]>;
}

export class HubAccount extends OAuthClient implements RecordWriter {
    protected readonly sessions = 'hub_oauth_session';

    protected document() {
        return hubAccountMetadata(this.config);
    }

    //  A public client's metadata, served by the site; null for a loopback
    //  client (its keys are sign-in's, served there)
    async publicMetadata(): Promise<unknown | null> {
        if (!isPublicClient(this.config)) {
            return null;
        }
        return (await this.getClient()).clientMetadata;
    }

    info(): HubAccountInfo | null {
        const row = this.db
            .prepare('SELECT did, handle, connected_at FROM hub_account WHERE id = 1')
            .get() as { did: string; handle: string | null; connected_at: string } | undefined;
        return row ? { did: row.did, handle: row.handle, connectedAt: row.connected_at } : null;
    }

    did(): string | null {
        return this.info()?.did ?? null;
    }

    //  Where to send the admin's browser to approve
    async start(handle: string): Promise<string> {
        const client = await this.getClient();
        const url = await client.authorize(handle, {
            scope: hubAccountScope(this.config),
            state: JSON.stringify({ handle }),
        });
        return url.toString();
    }

    //  The browser came back: keep the session, and remember the account.
    //  Connecting a different account gives the previous one's session back.
    async finish(params: URLSearchParams): Promise<HubAccountInfo> {
        const client = await this.getClient();
        const { session, state } = await client.callback(params);
        const sent = this.sentAlong(state).handle;
        const handle = 'string' === typeof sent ? sent.replace(/^@/, '').toLowerCase() : null;
        const previous = this.did();
        if (previous && previous !== session.did) {
            await this.revoke(previous);
        }
        this.db
            .prepare('INSERT OR REPLACE INTO hub_account (id, did, handle, connected_at) VALUES (1, ?, ?, ?)')
            .run(session.did, handle, new Date().toISOString());
        return this.info() as HubAccountInfo;
    }

    async disconnect(): Promise<HubAccountInfo | null> {
        const info = this.info();
        if (info) {
            await this.revoke(info.did);
            this.db.prepare('DELETE FROM hub_account WHERE id = 1').run();
        }
        return info;
    }

    async revoke(did: string): Promise<void> {
        try {
            const client = await this.getClient();
            await (await client.restore(did)).signOut();
        } catch {
            //  already gone, or the server can't be reached: forget it here
        }
        this.db.prepare('DELETE FROM hub_oauth_session WHERE did = ?').run(did);
    }

    //  The permission the account's server granted, or null when it can't
    //  be asked
    async grantedScope(): Promise<string | null> {
        const did = this.did();
        if (!did) {
            return null;
        }
        try {
            const session = await (await this.getClient()).restore(did);
            return (await session.getTokenInfo()).scope;
        } catch {
            return null;
        }
    }

    //  A call as the account: a procedure (POST |body|), or with |query| a
    //  query (GET); |proxy| has the account's server pass it to a service
    //  (Bluesky chat)
    async request(
        nsid: string,
        body: Record<string, unknown>,
        opts: { proxy?: string; query?: Record<string, string | string[]> } = {}
    ): Promise<Record<string, unknown>> {
        const did = this.did();
        if (!did) {
            throw new HubError('hub-account', 'The hub has no AT account connected ("hub-account connect")');
        }
        const client = await this.getClient();
        const session = await client.restore(did);
        const proxy: Record<string, string> = opts.proxy ? { 'atproto-proxy': opts.proxy } : {};
        let resp: Response;
        if (opts.query) {
            const params = new URLSearchParams();
            for (const [k, v] of Object.entries(opts.query)) {
                for (const one of Array.isArray(v) ? v : [v]) params.append(k, one);
            }
            resp = await session.fetchHandler(`/xrpc/${nsid}?${params}`, { method: 'GET', headers: proxy });
        } else {
            resp = await session.fetchHandler(`/xrpc/${nsid}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...proxy },
                body: JSON.stringify(body),
            });
        }
        const text = await resp.text();
        let parsed: Record<string, unknown> = {};
        try {
            parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
        } catch {
            parsed = { message: text.slice(0, 200) };
        }
        if (!resp.ok) {
            throw new XrpcError(nsid, resp.status, parsed);
        }
        return parsed;
    }

    async putRecord(collection: string, rkey: string, record: Record<string, unknown>): Promise<void> {
        const repo = this.did() as string;
        await this.request('com.atproto.repo.putRecord', { repo, collection, rkey, record });
    }

    async deleteRecord(collection: string, rkey: string): Promise<void> {
        const repo = this.did() as string;
        await this.request('com.atproto.repo.deleteRecord', { repo, collection, rkey });
    }

    async listKeys(collection: string): Promise<string[]> {
        const repo = this.did() as string;
        const keys: string[] = [];
        let cursor: string | undefined;
        do {
            const page = await this.request('com.atproto.repo.listRecords', {}, {
                query: { repo, collection, limit: '100', ...(cursor ? { cursor } : {}) },
            });
            for (const r of Array.isArray(page.records) ? page.records : []) {
                const uri = (r as { uri?: unknown }).uri;
                if ('string' === typeof uri) {
                    keys.push(uri.split('/').pop() as string);
                }
            }
            cursor = 'string' === typeof page.cursor ? page.cursor : undefined;
        } while (cursor && keys.length < 10_000);
        return keys;
    }
}
