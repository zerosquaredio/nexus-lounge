//  Signing in to the hub's site with AT (hub plan H3): who a sysop is.
//
//  The hub asks for the base "atproto" scope only (identity), and signs the
//  AT session out as soon as it knows the DID, so it holds no AT tokens.
//  What it keeps is its own browser session.

import type { DatabaseSync } from 'node:sqlite';
import type { HubConfig } from './config.ts';
import { HubError } from './errors.ts';
import { hashToken, newToken } from './tokens.ts';
import { clientDocument, isPublicClient, OAuthClient } from './oauth_client.ts';

export const CallbackPath = '/oauth/callback';
//  served by the site for a public client (an https:// address)
export const ClientMetadataPath = '/oauth/client-metadata.json';
export const SessionDays = 7;

export interface Identity {
    did: string;
    handle: string | null;
}

export interface WebSession extends Identity {
    expiresAt: number;
    //  when they signed in (an ISO time), for pages that want a fresh
    //  sign-in (the admin page)
    createdAt?: string;
}

export function clientMetadata(config: HubConfig) {
    return clientDocument(config, {
        metadataPath: ClientMetadataPath,
        name: config.domain,
        redirectUri: `${config.site.publicUrl}${CallbackPath}`,
        scope: 'atproto',
    });
}

export class SignIn extends OAuthClient {
    now: () => number;
    protected readonly sessions = 'oauth_session';

    constructor(db: DatabaseSync, config: HubConfig, now: () => number = Date.now) {
        super(db, config);
        this.now = now;
    }

    protected document() {
        return clientMetadata(this.config);
    }

    //  What the site serves for a public client: its metadata, and the
    //  public half of its signing key. Null for a loopback client.
    async publicDocuments(): Promise<{ metadata: unknown; jwks: unknown } | null> {
        if (!isPublicClient(this.config)) {
            return null;
        }
        const client = await this.getClient();
        return { metadata: client.clientMetadata, jwks: client.jwks };
    }

    //  Where to send the browser to approve. The handle only finds their
    //  account's server: who they are is asked once they are back (finish).
    //  |browser|: a secret this browser keeps, which must come back with it
    async start(handle: string, browser: string): Promise<string> {
        const client = await this.getClient();
        const url = await client.authorize(handle, { scope: 'atproto', state: JSON.stringify({ browser: hashToken(browser) }) });
        return url.toString();
    }

    //  As start(), for someone who gives no handle ("Sign in with
    //  Bluesky"): they approve at |server| (site.signInServer), as whichever
    //  account they are signed in to there
    async startAt(server: string, browser: string): Promise<string> {
        const client = await this.getClient();
        const url = await client.authorize(server, { scope: 'atproto', state: JSON.stringify({ browser: hashToken(browser) }) });
        return url.toString();
    }

    //  The browser came back: who it is. The handle is the account's own,
    //  checked both ways (null if it doesn't check out), never the one they
    //  typed: an account's server may let them approve as another account
    //  than that, and the handle said who the hub's root admin was
    //  (2026-12-24). |browser|: the secret this browser was given at the
    //  start; without the right one, someone else began this sign-in, and
    //  would have had them signed in as themselves
    async finish(params: URLSearchParams, browser: string | undefined): Promise<Identity> {
        const client = await this.getClient();
        const { session, state } = await client.callback(params);
        const did = session.did;
        const { browser: began } = this.sentAlong(state);
        const same = !!browser && began === hashToken(browser);
        const handle = same ? await this.handleOf(did).catch(() => null) : null;
        //  identity is all the hub needs: give the AT session back
        await session
            .signOut()
            .catch(() => this.db.prepare('DELETE FROM oauth_session WHERE did = ?').run(did));
        if (!same) {
            throw new HubError('signin', 'this browser did not begin that sign-in');
        }
        return { did, handle };
    }

    //  The handle |did| holds now, checked both ways; null if none that
    //  checks out. Throws if it can't be asked
    async handleOf(did: string): Promise<string | null> {
        const client = await this.getClient();
        const info = await client.identityResolver.resolve(did);
        return 'handle.invalid' === info.handle ? null : info.handle.toLowerCase();
    }

    //  The handles kept for people, asked again: one given up, or never
    //  theirs, is forgotten; one that can't be asked just now is left
    async recheckHandles(): Promise<number> {
        const rows = this.db.prepare('SELECT did, handle FROM profile WHERE handle IS NOT NULL UNION SELECT did, handle FROM web_session WHERE handle IS NOT NULL').all() as { did: string; handle: string }[];
        let changed = 0;
        for (const { did, handle } of rows) {
            let is: string | null;
            try {
                is = await this.handleOf(did);
            } catch {
                continue;
            }
            if (is !== handle.toLowerCase()) {
                this.db.prepare('UPDATE profile SET handle = ? WHERE did = ?').run(is, did);
                this.db.prepare('UPDATE web_session SET handle = ? WHERE did = ?').run(is, did);
                changed++;
            }
        }
        return changed;
    }

    //  The hub's own browser session: a random token, of which only a hash
    //  is kept
    createSession(identity: Identity): string {
        const token = newToken();
        this.db.prepare('DELETE FROM web_session WHERE expires_at < ?').run(this.now());
        this.db
            .prepare(
                'INSERT INTO web_session (token_hash, did, handle, created_at, expires_at) VALUES (?, ?, ?, ?, ?)'
            )
            .run(
                hashToken(token),
                identity.did,
                identity.handle,
                new Date(this.now()).toISOString(),
                this.now() + SessionDays * 24 * 60 * 60 * 1000
            );
        return token;
    }

    session(token: string | undefined): WebSession | null {
        if (!token) {
            return null;
        }
        const row = this.db
            .prepare('SELECT did, handle, created_at, expires_at FROM web_session WHERE token_hash = ?')
            .get(hashToken(token)) as
            | { did: string; handle: string | null; created_at: string; expires_at: number }
            | undefined;
        if (!row || row.expires_at < this.now()) {
            return null;
        }
        return { did: row.did, handle: row.handle, expiresAt: row.expires_at, createdAt: row.created_at };
    }

    endSession(token: string | undefined): void {
        if (token) {
            this.db.prepare('DELETE FROM web_session WHERE token_hash = ?').run(hashToken(token));
        }
    }
}
