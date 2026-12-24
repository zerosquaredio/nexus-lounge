//  The little of AT the directory needs, over plain HTTPS: where an account's
//  data lives, one record, and which accounts hold a record type.

import { resolveTxt } from 'node:dns/promises';
import { HubError } from './errors.ts';
import type { JsonFetcher } from './net.ts';
import { isDid } from './rules.ts';
import { obj } from './input.ts';

export const PlcDirectory = 'https://plc.directory';

type Json = Record<string, unknown>;


export interface AtClient {
    //  the account's server (PDS), from its DID document
    resolvePds(did: string): Promise<string>;
    getRecord(did: string, collection: string, rkey: string): Promise<{ cid: string; value: unknown } | null>;
    //  an account's records of one type, up to |max|
    listRecords(did: string, collection: string, max?: number): Promise<{ rkey: string; cid: string; value: unknown }[]>;
    //  a file (blob) of an account, by its CID, up to |maxBytes|
    getBlob(did: string, cid: string, maxBytes: number): Promise<Buffer>;
    //  whether the account is active, as its host says (account spec);
    //  throws when its host can't be asked
    getRepoStatus(did: string): Promise<{ active: boolean; status: string | null }>;
    //  one page of the accounts holding a record type, from a relay
    listRepos(collection: string, cursor?: string): Promise<{ dids: string[]; cursor?: string }>;
    resolveHandle(handle: string): Promise<string>;
    //  when a did:plc account was made (its first entry in the PLC
    //  directory); null for a did:web, which records no such thing
    accountCreated(did: string): Promise<string | null>;
}

//  An account's DID document, from the PLC directory or its did:web host
async function didDocumentOf(fetchJson: JsonFetcher, did: string): Promise<Json> {
    if (!isDid(did)) {
        throw new HubError('did', `Not a DID: ${did}`);
    }
    if (did.startsWith('did:plc:')) {
        return obj(await fetchJson(`${PlcDirectory}/${did}`));
    }
    const host = decodeURIComponent(did.slice('did:web:'.length));
    if (host.includes(':') || host.includes('/')) {
        throw new HubError('did', `did:web with a port or path isn't supported: ${did}`);
    }
    return obj(await fetchJson(`https://${host}/.well-known/did.json`));
}

//  The handle an account's DID document names, unchecked: for showing whom
//  a DID is (the admin's command line), never to trust it. null if it names
//  none, or the document can't be read.
export async function claimedHandle(fetchJson: JsonFetcher, did: string): Promise<string | null> {
    try {
        const doc = await didDocumentOf(fetchJson, did);
        const aka = Array.isArray(doc.alsoKnownAs) ? doc.alsoKnownAs : [];
        const first = aka.find((a): a is string => 'string' === typeof a && a.startsWith('at://'));
        return first ? first.slice('at://'.length) : null;
    } catch {
        return null;
    }
}

export function atClient(fetchJson: JsonFetcher, relay: string): AtClient {
    const didDocument = (did: string) => didDocumentOf(fetchJson, did);

    return {
        async resolvePds(did) {
            const doc = await didDocument(did);
            if (doc.id !== did) {
                throw new HubError('did', `The DID document isn't for ${did}`);
            }
            const services = Array.isArray(doc.service) ? doc.service : [];
            const pds = services
                .map(obj)
                .find(s => 'string' === typeof s.id && s.id.endsWith('#atproto_pds'));
            const url = pds && 'string' === typeof pds.serviceEndpoint ? pds.serviceEndpoint : '';
            if (!url.startsWith('https://')) {
                throw new HubError('did', `${did} names no https:// account server`);
            }
            return url.replace(/\/+$/, '');
        },

        async getRecord(did, collection, rkey) {
            const pds = await this.resolvePds(did);
            const q = new URLSearchParams({ repo: did, collection, rkey });
            try {
                const reply = obj(
                    await fetchJson(`${pds}/xrpc/com.atproto.repo.getRecord?${q}`, { maxBytes: 32 * 1024 })
                );
                return 'string' === typeof reply.cid ? { cid: reply.cid, value: reply.value } : null;
            } catch (e) {
                if (/HTTP 400|HTTP 404/.test((e as Error).message)) {
                    return null; //  no such record
                }
                throw e;
            }
        },

        async listRecords(did, collection, max = 200) {
            const pds = await this.resolvePds(did);
            const out: { rkey: string; cid: string; value: unknown }[] = [];
            let cursor: string | undefined;
            //  a server may give a cursor for ever: only so many pages, and
            //  none after an empty one or the same cursor again
            let pages = 0;
            do {
                const q = new URLSearchParams({ repo: did, collection, limit: '100', ...(cursor ? { cursor } : {}) });
                const reply = obj(
                    await fetchJson(`${pds}/xrpc/com.atproto.repo.listRecords?${q}`, { maxBytes: 512 * 1024 })
                );
                for (const r of Array.isArray(reply.records) ? reply.records : []) {
                    const rec = obj(r);
                    const uri = 'string' === typeof rec.uri ? rec.uri : '';
                    if ('string' === typeof rec.cid && uri.startsWith(`at://${did}/${collection}/`)) {
                        out.push({ rkey: uri.split('/').pop() ?? '', cid: rec.cid, value: rec.value });
                    }
                }
                const next = 'string' === typeof reply.cursor && reply.cursor && Array.isArray(reply.records) && reply.records.length ? reply.cursor : undefined;
                cursor = next === cursor ? undefined : next;
            } while (cursor && out.length < max && ++pages < 2 + Math.ceil(max / 25));
            return out.slice(0, max);
        },

        async getBlob(did, cid, maxBytes) {
            if (!/^[a-z0-9]{8,200}$/i.test(cid)) {
                throw new HubError('blob', `Not a CID: ${cid}`);
            }
            const pds = await this.resolvePds(did);
            const q = new URLSearchParams({ did, cid });
            const body = await fetchJson(`${pds}/xrpc/com.atproto.sync.getBlob?${q}`, { bytes: true, maxBytes });
            return body as Buffer;
        },

        async getRepoStatus(did) {
            const pds = await this.resolvePds(did);
            const q = new URLSearchParams({ did });
            const reply = (await fetchJson(`${pds}/xrpc/com.atproto.sync.getRepoStatus?${q}`, {
                reply: true,
                maxBytes: 16 * 1024,
            })) as { status: number; body: Buffer };
            let body: Json = {};
            try {
                body = obj(JSON.parse(reply.body.toString('utf8')));
            } catch {
                //  not JSON
            }
            if (200 === reply.status && 'boolean' === typeof body.active) {
                return {
                    active: body.active,
                    status: 'string' === typeof body.status ? body.status.slice(0, 32) : null,
                };
            }
            //  its host doesn't have it: gone, or moving
            if (400 === reply.status && 'RepoNotFound' === body.error) {
                return { active: false, status: 'not-found' };
            }
            throw new HubError('status', `${did}'s host answered ${reply.status}`);
        },

        async listRepos(collection, cursor) {
            const q = new URLSearchParams({ collection, limit: '500' });
            if (cursor) {
                q.set('cursor', cursor);
            }
            const reply = obj(
                await fetchJson(`${relay}/xrpc/com.atproto.sync.listReposByCollection?${q}`, {
                    maxBytes: 1024 * 1024,
                })
            );
            const dids = (Array.isArray(reply.repos) ? reply.repos : [])
                .map(r => obj(r).did)
                .filter((d): d is string => 'string' === typeof d && isDid(d));
            return {
                dids,
                cursor: 'string' === typeof reply.cursor && reply.cursor ? reply.cursor : undefined,
            };
        },

        async accountCreated(did) {
            if (!isDid(did)) {
                throw new HubError('did', `Not a DID: ${did}`);
            }
            if (!did.startsWith('did:plc:')) {
                return null;
            }
            const log = await fetchJson(`${PlcDirectory}/${did}/log/audit`, { maxBytes: 512 * 1024 });
            const first = Array.isArray(log) ? obj(log[0]) : {};
            const at = 'string' === typeof first.createdAt ? first.createdAt : '';
            if (!at || Number.isNaN(Date.parse(at))) {
                throw new HubError('did', `The PLC directory has no history for ${did}`);
            }
            return new Date(at).toISOString();
        },

        //  A handle's DID, by DNS then HTTPS, checked against the DID
        //  document so a handle can't claim an account that doesn't name it
        async resolveHandle(handle) {
            const name = handle.replace(/^@/, '').toLowerCase();
            let did: string | null = null;
            try {
                const txt = (await resolveTxt(`_atproto.${name}`)).map(parts => parts.join(''));
                did = txt.map(t => /^did=(did:\S+)$/.exec(t)?.[1]).find(d => d && isDid(d)) ?? null;
            } catch {
                did = null;
            }
            if (!did) {
                try {
                    const text = await fetchJson(`https://${name}/.well-known/atproto-did`, {
                        text: true,
                        maxBytes: 256,
                    }).catch(() => null);
                    did = 'string' === typeof text && isDid(text.trim()) ? text.trim() : null;
                } catch {
                    did = null;
                }
            }
            if (!did) {
                throw new HubError('handle', `Couldn't find the account for ${name}`);
            }
            const doc = await didDocument(did);
            const aka = Array.isArray(doc.alsoKnownAs) ? doc.alsoKnownAs : [];
            if (!aka.includes(`at://${name}`)) {
                throw new HubError('handle', `${name} isn't confirmed by its account`);
            }
            return did;
        },
    };
}
