//  What the hub's two AT OAuth clients share: signing people in
//  (signin.ts) and the hub's own account (hub_account.ts). They differ in
//  what they ask for and where the browser comes back; each keeps its AT
//  sessions apart, so signing someone in can never sign the hub's account
//  out.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { HubConfig } from './config.ts';

export const JwksPath = '/oauth/jwks.json';
const SigningAlg = 'ES256';
const StateMaxAgeMs = 60 * 60 * 1000;

//  The AT OAuth library is loaded only when someone signs in
type Lib = typeof import('@atproto/oauth-client-node');
type Client = InstanceType<Lib['NodeOAuthClient']>;

//  The OAuth library's stores, in the registry's database: the state of
//  sign-ins under way shared, the sessions not
function oauthStore(db: DatabaseSync, name: 'oauth_state' | 'oauth_session' | 'hub_oauth_session', keyColumn: 'key' | 'did') {
    return {
        get(key: string) {
            const row = db.prepare(`SELECT value FROM ${name} WHERE ${keyColumn} = ?`).get(key) as { value: string } | undefined;
            return row ? JSON.parse(row.value) : undefined;
        },
        set(key: string, value: unknown) {
            if ('oauth_state' === name) {
                db.prepare('DELETE FROM oauth_state WHERE created_at < ?').run(Date.now() - StateMaxAgeMs);
                db.prepare('INSERT OR REPLACE INTO oauth_state (key, value, created_at) VALUES (?, ?, ?)').run(key, JSON.stringify(value), Date.now());
            } else {
                db.prepare(`INSERT OR REPLACE INTO ${name} (did, value) VALUES (?, ?)`).run(key, JSON.stringify(value));
            }
        },
        del(key: string) {
            db.prepare(`DELETE FROM ${name} WHERE ${keyColumn} = ?`).run(key);
        },
    };
}

//  On an https:// address the hub is a public client: account hosts fetch
//  its metadata from the site, and it proves who it is with a signing key.
//  On http://127.0.0.1 (development) it is a loopback client.
export function isPublicClient(config: HubConfig): boolean {
    return config.site.publicUrl.startsWith('https://');
}

//  A client as account hosts are told of it. They know it by its id, so
//  that must stay byte for byte the same, or the sessions kept are lost
//  (test/oauth_clients.test.ts holds both)
export function clientDocument(config: HubConfig, o: { metadataPath: string; name: string; redirectUri: string; scope: string }) {
    const both = {
        redirect_uris: [o.redirectUri] as [string],
        scope: o.scope,
        grant_types: ['authorization_code', 'refresh_token'] as ['authorization_code', 'refresh_token'],
        response_types: ['code'] as ['code'],
        dpop_bound_access_tokens: true,
    };
    if (isPublicClient(config)) {
        const base = config.site.publicUrl;
        return {
            ...both,
            client_id: `${base}${o.metadataPath}`,
            client_name: o.name,
            client_uri: base,
            application_type: 'web' as const,
            token_endpoint_auth_method: 'private_key_jwt' as const,
            token_endpoint_auth_signing_alg: SigningAlg,
            jwks_uri: `${base}${JwksPath}` as `https://${string}`,
        };
    }
    //  a loopback client is identified by its redirect URI and scope alone,
    //  so the control plane, restoring a session, must build the same
    return {
        ...both,
        client_id: `http://localhost?redirect_uri=${encodeURIComponent(o.redirectUri)}&scope=${encodeURIComponent(o.scope)}`,
        token_endpoint_auth_method: 'none' as const,
        application_type: 'native' as const,
    };
}

//  The public client's signing key: read from its file, or made and saved
//  there (readable by the hub's user only) on first start; both clients
//  share it. Losing it means making a new one: sign-in keeps no AT
//  sessions, but the hub's account would need connecting again.
async function loadSigningKey(lib: Lib, path: string) {
    let text: string;
    try {
        text = await readFile(path, 'utf8');
    } catch (e) {
        if ('ENOENT' !== (e as NodeJS.ErrnoException).code) {
            throw e;
        }
        const key = await lib.JoseKey.generate([SigningAlg], `hub-${Date.now()}`);
        await mkdir(dirname(path), { recursive: true });
        try {
            await writeFile(path, JSON.stringify(key.privateJwk, null, 4), { mode: 0o600, flag: 'wx' });
            return key;
        } catch (e2) {
            //  made by the other client in the meantime: use that one
            if ('EEXIST' !== (e2 as NodeJS.ErrnoException).code) {
                throw e2;
            }
            text = await readFile(path, 'utf8');
        }
    }
    return lib.JoseKey.fromJWK(JSON.parse(text));
}

export abstract class OAuthClient {
    db: DatabaseSync;
    config: HubConfig;
    client: Promise<Client> | null = null;

    constructor(db: DatabaseSync, config: HubConfig) {
        this.db = db;
        this.config = config;
    }

    //  the client as account hosts are told of it, and where its sessions
    //  are kept
    protected abstract document(): ReturnType<typeof clientDocument>;
    protected abstract readonly sessions: 'oauth_session' | 'hub_oauth_session';

    getClient(): Promise<Client> {
        this.client ??= import('@atproto/oauth-client-node')
            .then(
                async lib =>
                    new lib.NodeOAuthClient({
                        clientMetadata: this.document(),
                        keyset: isPublicClient(this.config) ? [await loadSigningKey(lib, this.config.site.signingKey)] : undefined,
                        stateStore: oauthStore(this.db, 'oauth_state', 'key'),
                        sessionStore: oauthStore(this.db, this.sessions, 'did'),
                        requestLock: lib.requestLocalLock,
                    })
            )
            .catch(e => {
                this.client = null; //  try again next time
                throw e;
            });
        return this.client;
    }

    //  what was sent along with a sign-in, come back; nothing if damaged
    protected sentAlong(state: string | null): Record<string, unknown> {
        try {
            const v = JSON.parse(state ?? '{}') as unknown;
            return v && 'object' === typeof v ? (v as Record<string, unknown>) : {};
        } catch {
            return {};
        }
    }
}
