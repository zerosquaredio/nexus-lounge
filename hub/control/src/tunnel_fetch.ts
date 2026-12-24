//  A file asked of a board or a node through its tunnel: frps routes by the
//  host name, as it does for visitors, and only the hub reaches frps's
//  vhost port. Held to a size, to silence, and to a time in all.
import { request } from 'node:http';
import type { HubConfig } from './config.ts';
import { wholeWithin } from './net.ts';
import { answer, ProtocolHeader, Protocols, versionOf } from './protocols.ts';

//  how long it may take in all
export const WholeMs = 5 * 60_000;

//  What it answered, where that wasn't the file
export class TunnelAnswer extends Error {
    readonly status: number;

    constructor(who: string, status: number) {
        super(`${who} answered ${status}`);
        this.status = status;
    }
}

export interface TunnelAsk {
    //  the protocol asked by, and who that makes it, in words
    protocol: 'leaf' | 'node';
    who: string;
    //  how long it may be silent
    silentMs: number;
    //  the header of its answer, with the version it speaks: why the answer
    //  can't be taken, if it can't
    spoke?: (header: string | string[] | undefined) => string | null;
}

export function throughTunnel(config: Pick<HubConfig, 'domain' | 'tunnel'>, ask: TunnelAsk) {
    //  |heldMs|: how long the other end was asked to hold the question, on
    //  top of the silence it's allowed
    return (name: string, path: string, maxBytes: number, heldMs = 0): Promise<Buffer> =>
        new Promise((resolve, reject) => {
            const req = request(
                {
                    host: '127.0.0.1',
                    port: config.tunnel.vhostHttpPort,
                    path,
                    headers: {
                        Host: `${name}.${config.domain}`,
                        'X-Forwarded-Proto': 'https',
                        [ProtocolHeader]: answer(ask.protocol, versionOf(Protocols[ask.protocol].version)!),
                    },
                    timeout: ask.silentMs + heldMs,
                },
                res => {
                    const refused = 200 === res.statusCode ? ask.spoke?.(res.headers[ProtocolHeader.toLowerCase()]) : null;
                    if (refused || 200 !== res.statusCode) {
                        res.resume();
                        return reject(refused ? new Error(refused) : new TunnelAnswer(ask.who, res.statusCode ?? 0));
                    }
                    const chunks: Buffer[] = [];
                    let size = 0;
                    res.on('data', (chunk: Buffer) => {
                        size += chunk.length;
                        if (size > maxBytes) {
                            req.destroy(new Error('larger than it may be'));
                            return;
                        }
                        chunks.push(chunk);
                    });
                    res.on('end', () => resolve(Buffer.concat(chunks)));
                    res.on('error', reject);
                }
            );
            wholeWithin(req, WholeMs, () => new Error('took too long'));
            req.on('timeout', () => req.destroy(new Error('no answer in time')));
            req.on('error', reject);
            req.end();
        });
}
