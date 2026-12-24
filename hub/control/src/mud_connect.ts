//  The way to a board's MUD through frps, the same for a MUD client at the
//  gate (mud_gate.ts) and for the terminal in a browser (mud_bridge.ts).
import { connect as netConnect } from 'node:net';
import type { Duplex } from 'node:stream';
import type { HubConfig } from './config.ts';

//  frps's answer before the MUD's own bytes, at most
const MaxReply = 8192;

export interface MudWay {
    //  given up before it was through, by whoever wanted it
    cancel(): void;
}

export interface MudWant {
    name: string;
    portal: string;
    //  another connection, for tests
    connect?: () => Duplex;
    timeoutMs?: number;
    //  through: the MUD's end, and what it said already
    done(upstream: Duplex, first: Buffer): void;
    //  not through: it kept silent, or it isn't there
    fail(why: 'silent' | 'away'): void;
}

export function wayToMud(config: Pick<HubConfig, 'domain' | 'mudClients'>, want: MudWant): MudWay {
    const upstream = want.connect ? want.connect() : netConnect(config.mudClients.connectPort, '127.0.0.1');
    const host = `${want.name}.${config.domain}`;
    const auth = Buffer.from(`${want.portal}:`, 'utf8').toString('base64');
    let reply = Buffer.alloc(0);
    let over = false;
    //  true the first time only: through, given up or failed, once
    const end = () => {
        if (over) {
            return false;
        }
        over = true;
        clearTimeout(timer);
        upstream.removeListener('data', onReply);
        return true;
    };
    const fail = (why: 'silent' | 'away') => {
        if (end()) {
            upstream.destroy();
            want.fail(why);
        }
    };
    const timer = setTimeout(() => fail('silent'), want.timeoutMs ?? 10_000);
    const onError = () => fail('away');
    const onReply = (chunk: Buffer) => {
        reply = Buffer.concat([reply, chunk]);
        const at = reply.indexOf('\r\n\r\n');
        if (at < 0) {
            if (reply.length > MaxReply) {
                fail('away');
            }
            return;
        }
        if (!/^HTTP\/1\.[01] 200 /.test(reply.subarray(0, at).toString('latin1'))) {
            return fail('away');
        }
        if (end()) {
            upstream.removeListener('error', onError);
            want.done(upstream, reply.subarray(at + 4));
        }
    };
    upstream.on('error', onError);
    upstream.on('data', onReply);
    upstream.write(`CONNECT ${host}:4000 HTTP/1.1\r\nHost: ${host}:4000\r\nProxy-Authorization: Basic ${auth}\r\n\r\n`);
    return {
        cancel() {
            if (end()) {
                upstream.destroy();
            }
        },
    };
}
