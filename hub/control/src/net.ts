//  Fetching from addresses other people choose (account servers named in DID
//  documents, did:web hosts, handles): only public https:// servers, checked
//  at the moment of connecting so DNS can't be switched under us, with
//  limits on size and time.

import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import type { ClientRequest } from 'node:http';
import { request } from 'node:https';
import { isIP } from 'node:net';
import { HubError } from './errors.ts';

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

//  An IPv6 address's eight groups, however it's written; null if it isn't one
export function ipv6Groups(ip: string): number[] | null {
    if (6 !== isIP(ip)) {
        return null;
    }
    const plain = ip.split('%')[0]!.replace(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/, (_, a, b, c, d) => ((+a << 8) | +b).toString(16) + ':' + ((+c << 8) | +d).toString(16));
    const [left = '', right] = plain.split('::');
    const read = (s: string) => (s ? s.split(':').map(x => parseInt(x, 16)) : []);
    const a = read(left);
    const b = undefined === right ? [] : read(right);
    return undefined === right ? a : [...a, ...Array<number>(8 - a.length - b.length).fill(0), ...b];
}

//  Is this address on the public internet?
export function isPublicAddress(ip: string): boolean {
    const kind = isIP(ip);
    if (4 === kind) {
        return !v4Private(ip);
    }
    if (6 === kind) {
        const g = ipv6Groups(ip);
        if (!g) {
            return false;
        }
        const v4 = (hi: number, lo: number) => !v4Private([hi >> 8, hi & 255, lo >> 8, lo & 255].join('.'));
        //  an IPv4 address inside: mapped (::ffff:a.b.c.d, however it's
        //  written) or 6to4 (2002:)
        if (g.slice(0, 5).every(n => 0 === n) && 0xffff === g[5]) {
            return v4(g[6]!, g[7]!);
        }
        if (0x2002 === g[0]) {
            return v4(g[1]!, g[2]!);
        }
        //  what's given out as public is 2000::/3; not its documentation
        //  (2001:db8::) and Teredo (2001:0::) parts
        return 0x2000 === (g[0]! & 0xe000) && !(0x2001 === g[0] && (0x0db8 === g[1] || 0 === g[1]));
    }
    return false;
}

//  A request's own timeout is for silence: a server sending a byte now and
//  then would hold it, and whatever waits for it, for days. This ends it
//  after |ms|, whatever it sends
export function wholeWithin(req: ClientRequest, ms: number, why: () => Error): void {
    const timer = setTimeout(() => req.destroy(why()), ms);
    timer.unref();
    req.on('close', () => clearTimeout(timer));
}

type LookupCallback = (
    err: NodeJS.ErrnoException | null,
    address: string | LookupAddress[],
    family?: number
) => void;

//  A DNS lookup that refuses non-public answers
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

export interface FetchOptions {
    maxBytes?: number;
    timeoutMs?: number;
    //  return the body as text instead of parsing it as JSON
    text?: boolean;
    //  return the body as bytes (a Buffer), whatever its type
    bytes?: boolean;
    //  return any reply, whatever its status, as { status, body } with the
    //  body as bytes (for programs, which read a service's own errors);
    //  redirects are not followed, whatever this says. A body over maxBytes
    //  is not an error here: the reply comes with no body, and cut
    reply?: boolean;
}

export interface FetchReply {
    status: number;
    body: Buffer;
    //  its body was over the size allowed, so none is given
    cut?: true;
}

export type JsonFetcher = (url: string, options?: FetchOptions) => Promise<unknown>;

//  GET a JSON document from a public https:// server
export const fetchPublicJson: JsonFetcher = (url, options = {}) => {
    const maxBytes = options.maxBytes ?? 64 * 1024;
    const timeoutMs = options.timeoutMs ?? 10_000;
    let target: URL;
    try {
        target = new URL(url);
    } catch {
        return Promise.reject(new HubError('fetch', `Not a URL: ${url}`));
    }
    if ('https:' !== target.protocol || target.username || target.password) {
        return Promise.reject(new HubError('fetch', `Only plain https:// addresses: ${url}`));
    }
    const host = target.hostname.replace(/^\[|\]$/g, '');
    if (isIP(host) && !isPublicAddress(host)) {
        return Promise.reject(new HubError('fetch', `${host} is not a public address`));
    }
    return new Promise((resolve, reject) => {
        const req = request(
            target,
            {
                method: 'GET',
                lookup: publicLookup as never,
                headers: {
                    //  a program's fetch takes any reply, JSON first: some sites
                    //  (GitHub's pages) answer 410 to a request for JSON alone
                    Accept: options.bytes
                        ? '*/*'
                        : options.reply
                          ? 'application/json, */*;q=0.8'
                          : options.text
                            ? 'text/plain'
                            : 'application/json',
                    'User-Agent': 'nexus-lounge-hub',
                },
                timeout: timeoutMs,
            },
            res => {
                if (200 !== res.statusCode && !options.reply) {
                    res.resume();
                    return reject(new HubError('fetch', `${url}: HTTP ${res.statusCode}`));
                }
                let size = 0;
                const chunks: Buffer[] = [];
                res.on('data', (chunk: Buffer) => {
                    size += chunk.length;
                    if (size > maxBytes) {
                        if (options.reply) {
                            resolve({ status: res.statusCode ?? 0, body: Buffer.alloc(0), cut: true } satisfies FetchReply);
                            req.destroy();
                            return;
                        }
                        req.destroy(new HubError('fetch', `${url}: more than ${maxBytes} bytes`));
                        return;
                    }
                    chunks.push(chunk);
                });
                res.on('end', () => {
                    if (options.reply) {
                        return resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks) } satisfies FetchReply);
                    }
                    if (options.bytes) {
                        return resolve(Buffer.concat(chunks));
                    }
                    const body = Buffer.concat(chunks).toString('utf8');
                    if (options.text) {
                        return resolve(body);
                    }
                    try {
                        resolve(JSON.parse(body));
                    } catch {
                        reject(new HubError('fetch', `${url}: not JSON`));
                    }
                });
                res.on('error', reject);
            }
        );
        wholeWithin(req, 3 * timeoutMs, () => new HubError('fetch', `${url}: took too long`));
        req.on('timeout', () => req.destroy(new HubError('fetch', `${url}: timed out`)));
        req.on('error', reject);
        req.end();
    });
};
