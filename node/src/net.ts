//  Fetching a site its owner listed (build_resource_nodes_2.md, decision 3;
//  resource node spec §6.2): https only, only the names the owner listed,
//  never a private or local address wherever a name resolves to (checked at
//  the moment of connecting, so the address connected to is the one
//  checked), every redirect checked again as a new request, and limits on
//  size and time. Adapted from the hub's net.ts.

import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { request } from 'node:https';
import { isIP } from 'node:net';

export const MaxRedirects = 3;

function v4Private(ip: string): boolean {
    const [a = 0, b = 0] = ip.split('.').map(Number);
    return (
        0 === a ||
        10 === a ||
        127 === a ||
        (100 === a && b >= 64 && b <= 127) ||
        (169 === a && 254 === b) ||
        (172 === a && b >= 16 && b <= 31) ||
        (192 === a && 0 === b) ||
        (192 === a && 168 === b) ||
        (198 === a && (18 === b || 19 === b)) ||
        a >= 224
    );
}

//  Is this address on the public internet?
export function isPublicAddress(ip: string): boolean {
    const kind = isIP(ip);
    if (4 === kind) {
        return !v4Private(ip);
    }
    if (6 === kind) {
        const lower = ip.toLowerCase();
        const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
        if (mapped) {
            return !v4Private(mapped[1] as string);
        }
        return !(
            '::' === lower ||
            '::1' === lower ||
            /^f[cd]/.test(lower) ||
            /^fe[89ab]/.test(lower) ||
            /^ff/.test(lower) ||
            lower.startsWith('64:ff9b:') ||
            lower.startsWith('2001:db8:')
        );
    }
    return false;
}

export class FetchError extends Error {}

//  Whether |url| may be fetched: plain https, a name on |hosts|, and if
//  an address, a public one. Returns the URL, or throws why not
export function checkTarget(url: string, hosts: ReadonlySet<string>): URL {
    let target: URL;
    try {
        target = new URL(url);
    } catch {
        throw new FetchError(`not an address: ${url.slice(0, 200)}`);
    }
    if ('https:' !== target.protocol || target.username || target.password) {
        throw new FetchError(`only plain https:// addresses: ${target.protocol}`);
    }
    const host = target.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (!hosts.has(host)) {
        throw new FetchError(`${host} isn't one of the sites listed`);
    }
    if (isIP(host) && !isPublicAddress(host)) {
        throw new FetchError(`${host} is not a public address`);
    }
    return target;
}

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

//  A DNS lookup that refuses non-public answers: the address it gives is the
//  one connected to
function publicLookup(hostname: string, options: { all?: boolean }, cb: LookupCallback): void {
    dnsLookup(hostname, { all: true }, (err, addresses) => {
        if (err) {
            return cb(err, []);
        }
        const bad = addresses.find(a => !isPublicAddress(a.address));
        if (bad || 0 === addresses.length) {
            const e = new Error(`${hostname} is not a public address`) as NodeJS.ErrnoException;
            e.code = 'ENOTPUBLIC';
            return cb(e, []);
        }
        if (options.all) {
            return cb(null, addresses);
        }
        const first = addresses[0] as LookupAddress;
        cb(null, first.address, first.family);
    });
}

//  One GET, no redirects followed: what came back
export interface Reply {
    status: number;
    location: string | null;
    type: string;
    body: Buffer;
}
export type Getter = (target: URL, maxBytes: number, timeoutMs: number) => Promise<Reply>;

//  The real one, over the network, with the public lookup
export const httpsGet: Getter = (target, maxBytes, timeoutMs) =>
    new Promise((resolve, reject) => {
        const req = request(
            target,
            {
                method: 'GET',
                lookup: publicLookup as never,
                headers: { Accept: '*/*', 'User-Agent': 'nexus-lounge-node' },
                timeout: timeoutMs,
            },
            res => {
                const status = res.statusCode ?? 0;
                const location = 'string' === typeof res.headers.location ? res.headers.location : null;
                const type = String(res.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
                if (status >= 300 && status < 400) {
                    res.resume();
                    return resolve({ status, location, type, body: Buffer.alloc(0) });
                }
                let size = 0;
                const chunks: Buffer[] = [];
                res.on('data', (chunk: Buffer) => {
                    size += chunk.length;
                    if (size > maxBytes) {
                        req.destroy(new FetchError(`more than ${maxBytes} bytes`));
                        return;
                    }
                    chunks.push(chunk);
                });
                res.on('end', () => resolve({ status, location, type, body: Buffer.concat(chunks) }));
                res.on('error', reject);
            }
        );
        req.on('timeout', () => req.destroy(new FetchError('timed out')));
        req.on('error', reject);
        req.end();
    });

//  GET |url|, a site its owner listed, following up to MaxRedirects
//  redirects, each checked again; only a 200 is an answer
export async function fetchListed(
    url: string,
    hosts: ReadonlySet<string>,
    opts: { maxBytes: number; timeoutMs: number },
    get: Getter = httpsGet
): Promise<Reply> {
    let next = url;
    for (let hop = 0; hop <= MaxRedirects; hop++) {
        const target = checkTarget(next, hosts);
        let reply: Reply;
        try {
            reply = await get(target, opts.maxBytes, opts.timeoutMs);
        } catch (e) {
            throw e instanceof FetchError ? e : new FetchError((e as Error).message);
        }
        if (reply.status >= 300 && reply.status < 400 && reply.location) {
            next = new URL(reply.location, target).toString();
            continue;
        }
        if (200 !== reply.status) {
            throw new FetchError(`HTTP ${reply.status}`);
        }
        return reply;
    }
    throw new FetchError(`more than ${MaxRedirects} redirects`);
}
