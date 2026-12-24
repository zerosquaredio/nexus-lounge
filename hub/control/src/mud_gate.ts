//  The hub's MUD gate (build_mud_clients.md): where MUD clients (Mudlet,
//  TinTin++, ...) connect over TLS. It asks for a MUD key made at the hub,
//  checks that its owner may still go through that board's portal, and
//  then passes the connection through frps (tcpmux, on 127.0.0.1 only) to
//  the board's MUD proxy, untouched.
//
//  The gate says one plain line and reads one, sending no telnet
//  negotiation of its own. What the client negotiates before its key
//  (telnet's IAC sequences) is held and given to the MUD first, so GMCP and
//  the rest still work. A wrong key, or none in time, closes it.

import { connect as netConnect, createServer as createNetServer, type Server as NetServer, type Socket } from 'node:net';
import { Duplex } from 'node:stream';
import { createSecureContext, TLSSocket, type SecureContext, type SecureContextOptions } from 'node:tls';
import type { HubConfig } from './config.ts';
import { MudKeyRe, type MudKey, type MudKeys } from './mud_keys.ts';

//  a key line longer than this isn't one
const MaxLine = 200;
//  telnet's negotiation held before the key, at most
const MaxHeld = 4096;
//  frps's answer to the CONNECT, at most
const MaxReply = 8192;
//  wrong keys from one address in WrongWindowMs, then it waits
export const MaxWrong = 10;
const WrongWindowMs = 10 * 60_000;
//  new connections from one address a minute
export const MaxPerMinute = 20;

const IAC = 255;
const SB = 250;
const SE = 240;
const WILL = 251;
const DONT = 254;
//  telnet's go ahead: the prompt is whole, though it ends with no newline
//  (clients that wait for a line's end to show it, or to count the
//  connection made, take this instead; others ignore it)
const GA = 249;

export interface GateDeps {
    config: Pick<HubConfig, 'domain' | 'mudClients'>;
    keys: MudKeys;
    //  why |did| may not reach |bbs|'s MUD through |portal| now, or null
    shut: (did: string, bbs: string, portal: string) => string | null;
    //  a connection to frps's tcpmux port (tests stand one in)
    connect?: () => Duplex;
    log?: (line: string) => void;
    now?: () => number;
    keyTimeoutMs?: number;
    upstreamTimeoutMs?: number;
    recheckMs?: number;
    plainWaitMs?: number;
    handshakeTimeoutMs?: number;
}

//  How long the gate waits for a client to start TLS before telling it
//  in plain text that it must
export const PlainWaitMs = 1500;
//  A TLS record's first byte, for a handshake
const TlsHandshake = 0x16;

//  The gate's port: its server, and the certificate changed in place
export interface GateListener {
    server: NetServer;
    setSecureContext(tls: SecureContextOptions): void;
}

//  |sock| as a stream that gives |first| (read already, to tell TLS from
//  plain text) and then the rest. TLS over the socket itself would miss
//  |first|: it reads the socket's handle, not what was put back (tried,
//  Node 24).
function replay(sock: Socket, first: Buffer): Duplex {
    const stream = new Duplex({
        read() {
            sock.resume();
        },
        write(chunk, _encoding, done) {
            sock.write(chunk, done);
        },
        final(done) {
            sock.end();
            done();
        },
        destroy(err, done) {
            sock.destroy();
            done(err);
        },
    });
    stream.push(first);
    sock.on('data', chunk => {
        if (!stream.push(chunk)) {
            sock.pause();
        }
    });
    sock.on('end', () => stream.push(null));
    sock.on('close', () => stream.destroy());
    return stream;
}

interface Passed {
    client: Duplex;
    upstream: Duplex;
    key: MudKey;
}

//  What the client sent before its key: the key's line, the telnet
//  negotiation around it, and whatever came after the line
export class KeyReader {
    private state: 'data' | 'iac' | 'opt' | 'sb' | 'sbiac' = 'data';
    private seq: number[] = [];
    private line: number[] = [];
    held: number[] = [];
    rest: number[] = [];
    key: string | null = null;
    tooLong = false;
    //  the line ended with CR: a LF or NUL straight after belongs to it
    private crEnded = false;

    //  Takes a chunk; true once the line is complete
    push(chunk: Buffer): boolean {
        for (const b of chunk) {
            if (null !== this.key) {
                if (this.crEnded && 0 === this.rest.length && (10 === b || 0 === b)) {
                    this.crEnded = false;
                    continue;
                }
                this.crEnded = false;
                this.rest.push(b);
                continue;
            }
            switch (this.state) {
                case 'data':
                    if (IAC === b) {
                        this.seq = [b];
                        this.state = 'iac';
                    } else if (10 === b || 13 === b) {
                        this.key = Buffer.from(this.line).toString('latin1').trim();
                        this.crEnded = 13 === b;
                    } else if (0 !== b) {
                        this.line.push(b);
                        if (this.line.length > MaxLine) {
                            this.tooLong = true;
                            return true;
                        }
                    }
                    break;
                case 'iac':
                    if (IAC === b) {
                        //  an escaped 255: part of the line, never of a key
                        this.line.push(b);
                        this.state = 'data';
                    } else if (b >= WILL && b <= DONT) {
                        this.seq.push(b);
                        this.state = 'opt';
                    } else if (SB === b) {
                        this.seq.push(b);
                        this.state = 'sb';
                    } else {
                        this.seq.push(b);
                        this.hold();
                    }
                    break;
                case 'opt':
                    this.seq.push(b);
                    this.hold();
                    break;
                case 'sb':
                    this.seq.push(b);
                    if (IAC === b) {
                        this.state = 'sbiac';
                    }
                    break;
                case 'sbiac':
                    this.seq.push(b);
                    if (SE === b) {
                        this.hold();
                    } else {
                        this.state = 'sb';
                    }
                    break;
            }
            if (this.held.length + this.seq.length > MaxHeld) {
                this.tooLong = true;
                return true;
            }
        }
        return null !== this.key;
    }

    private hold(): void {
        this.held.push(...this.seq);
        this.seq = [];
        this.state = 'data';
    }

    //  What the MUD gets first: the held negotiation, then what came after
    //  the key
    forward(): Buffer {
        return Buffer.from([...this.held, ...this.rest]);
    }
}

//  Why a TLS handshake failed, in a few words. A client sending a line of
//  plain text shows as too long a packet (tried, Node 24), or a wrong
//  version number or an HTTP request; one sending a few bytes or none,
//  only as hanging up
export function handshakeWhy(e: Error & { code?: string }): string {
    const text = `${e.code ?? ''} ${e.message}`;
    if (/PACKET_LENGTH_TOO_LONG|WRONG_VERSION_NUMBER|HTTP_REQUEST|UNKNOWN_PROTOCOL/i.test(text)) {
        return 'plain text, not TLS';
    }
    if (/disconnected before secure|ECONNRESET|hang up/i.test(text)) {
        return 'client left before TLS was set up';
    }
    if (/timed? ?out/i.test(text)) {
        return 'handshake timed out';
    }
    return (e.code ?? e.message).slice(0, 60);
}

export class MudGate {
    deps: GateDeps;
    now: () => number;
    //  connections not yet through (waiting for a key or for the board)
    private waiting = new Set<Duplex>();
    private passed = new Set<Passed>();
    private wrong = new Map<string, number[]>();
    private recent = new Map<string, number[]>();
    private timer: NodeJS.Timeout | null = null;
    //  what went wrong before a key, counted between rechecks and logged
    //  as one line: how a client that can't get through fails, without
    //  its address
    private failed = new Map<string, number>();

    constructor(deps: GateDeps) {
        this.deps = deps;
        this.now = deps.now ?? Date.now;
        deps.keys.onEnded(id => this.endKey(id, 'Your MUD key was replaced or removed.'));
    }

    get open(): number {
        return this.waiting.size + this.passed.size;
    }

    //  Connections through, on key |id|
    onKey(id: number): number {
        return [...this.passed].filter(p => p.key.id === id).length;
    }

    private log(line: string): void {
        this.deps.log?.(`mud gate: ${line}`);
    }

    //  Count a failure before a key, by |why|
    tally(why: string): void {
        this.failed.set(why, (this.failed.get(why) ?? 0) + 1);
    }

    //  Log the failures counted since the last time, and start again
    logFailed(): void {
        if (!this.failed.size) {
            return;
        }
        const parts = [...this.failed].sort((a, b) => b[1] - a[1]).map(([why, n]) => `${n} ${why}`);
        this.failed.clear();
        this.log(`before a key, since the last report: ${parts.join('; ')}`);
    }

    //  Times in |map| for |address| within |windowMs|, pruned
    private within(map: Map<string, number[]>, address: string, windowMs: number): number[] {
        const now = this.now();
        const times = (map.get(address) ?? []).filter(t => t > now - windowMs);
        if (times.length) {
            map.set(address, times);
        } else {
            map.delete(address);
        }
        return times;
    }

    //  A client's connection, TLS already ended
    handle(client: Duplex, address: string): void {
        const say = (text: string): void => {
            client.end(`${text}\r\n`);
        };
        client.on('error', () => client.destroy());
        if (this.open >= this.deps.config.mudClients.maxConnections) {
            this.tally('turned away: the gate was full');
            return say('The gate is full just now. Try again later.');
        }
        const recent = this.within(this.recent, address, 60_000);
        if (recent.length >= MaxPerMinute) {
            this.tally('turned away: too many connections from one address');
            return say('Too many connections from your address. Try again in a minute.');
        }
        recent.push(this.now());
        this.recent.set(address, recent);
        if (this.within(this.wrong, address, WrongWindowMs).length >= MaxWrong) {
            this.tally('turned away: too many wrong keys from one address');
            return say('Too many wrong keys from your address. Try again later.');
        }
        this.waiting.add(client);
        client.on('close', () => this.waiting.delete(client));
        client.write(
            Buffer.concat([Buffer.from(`${this.deps.config.domain} MUD gate\r\nYour MUD key: `), Buffer.from([IAC, GA])])
        );

        const reader = new KeyReader();
        const timer = setTimeout(() => {
            client.removeListener('data', onData);
            checked = true;
            this.tally('gave no key in time');
            say('\r\nNo key given in time.');
        }, this.deps.keyTimeoutMs ?? 30_000);
        let checked = false;
        let sent = 0;
        client.once('close', () => {
            clearTimeout(timer);
            if (!checked) {
                this.tally(sent ? 'left while giving a key' : 'left before sending anything');
            }
        });
        const onData = (chunk: Buffer) => {
            sent += chunk.length;
            const whole = reader.push(chunk);
            //  what comes after the key waits here until the MUD answers:
            //  so much of it, and the rest with the client
            if (reader.rest.length > MaxHeld) {
                client.pause();
            }
            if (!whole || checked) {
                return;
            }
            checked = true;
            clearTimeout(timer);
            if (reader.tooLong) {
                client.removeListener('data', onData);
                this.tally('sent something too long for a key');
                return say('\r\nThat isn\'t a MUD key.');
            }
            this.check(client, address, reader, () => client.removeListener('data', onData));
        };
        client.on('data', onData);
    }

    private check(client: Duplex, address: string, reader: KeyReader, stopReading: () => void): void {
        const say = (text: string) => {
            stopReading();
            client.end(`\r\n${text}\r\n`);
        };
        const key = this.deps.keys.find(reader.key ?? '');
        if (!key) {
            const wrong = this.within(this.wrong, address, WrongWindowMs);
            wrong.push(this.now());
            this.wrong.set(address, wrong);
            const given = reader.key ?? '';
            this.tally(
                !given
                    ? 'gave an empty line'
                    : MudKeyRe.test(given)
                      ? 'gave a key not known here'
                      : `gave a line that isn't a key (${given.length} characters)`
            );
            return say('That isn\'t a MUD key here. Make one on the hub, beside the MUD\'s portal.');
        }
        if (this.onKey(key.id) >= this.deps.config.mudClients.perKey) {
            return say(`That key is in use ${this.deps.config.mudClients.perKey} times already.`);
        }
        const shut = this.deps.shut(key.did, key.bbs, key.portal);
        if (shut) {
            this.log(`${key.did} kept from ${key.bbs}/${key.portal}: ${shut}`);
            return say(shut);
        }
        this.through(client, address, key, reader, stopReading);
    }

    //  On to the board's MUD through frps
    private through(client: Duplex, address: string, key: MudKey, reader: KeyReader, stopReading: () => void): void {
        const { domain, mudClients } = this.deps.config;
        const upstream = this.deps.connect ? this.deps.connect() : netConnect(mudClients.connectPort, '127.0.0.1');
        const host = `${key.bbs}.${domain}`;
        const auth = Buffer.from(`${key.portal}:`, 'utf8').toString('base64');
        upstream.write(`CONNECT ${host}:4000 HTTP/1.1\r\nHost: ${host}:4000\r\nProxy-Authorization: Basic ${auth}\r\n\r\n`);
        let reply = Buffer.alloc(0);
        const fail = (text: string) => {
            clearTimeout(timer);
            upstream.destroy();
            stopReading();
            client.resume();
            client.end(`\r\n${text}\r\n`);
        };
        const timer = setTimeout(
            () => fail('That MUD didn\'t answer. Try again later.'),
            this.deps.upstreamTimeoutMs ?? 10_000
        );
        const onError = () => fail('That MUD isn\'t taking MUD clients just now.');
        upstream.on('error', onError);
        //  the client went: so does the way to the MUD
        const gone = () => {
            clearTimeout(timer);
            upstream.destroy();
        };
        client.once('close', gone);
        const onReply = (chunk: Buffer) => {
            reply = Buffer.concat([reply, chunk]);
            const end = reply.indexOf('\r\n\r\n');
            if (end < 0) {
                if (reply.length > MaxReply) {
                    upstream.removeListener('data', onReply);
                    fail('That MUD isn\'t taking MUD clients just now.');
                }
                return;
            }
            upstream.removeListener('data', onReply);
            clearTimeout(timer);
            if (!/^HTTP\/1\.[01] 200 /.test(reply.subarray(0, end).toString('latin1'))) {
                return fail('That MUD isn\'t taking MUD clients just now.');
            }
            stopReading();
            client.removeListener('close', gone);
            upstream.removeListener('error', onError);
            this.waiting.delete(client);
            const passed: Passed = { client, upstream, key };
            this.passed.add(passed);
            this.deps.keys.used(key.id);
            this.log(`${key.did} to ${key.bbs}/${key.portal} from ${address}`);
            const after = reply.subarray(end + 4);
            if (after.length) {
                client.write(after);
            }
            const first = reader.forward();
            if (first.length) {
                upstream.write(first);
            }
            const close = () => {
                if (this.passed.delete(passed)) {
                    client.destroy();
                    upstream.destroy();
                }
            };
            upstream.on('error', close);
            upstream.on('close', close);
            client.on('close', close);
            client.pipe(upstream);
            upstream.pipe(client);
        };
        upstream.on('data', onReply);
    }

    //  Closes what was opened with key |id|, telling the player why
    endKey(id: number, why: string): void {
        for (const p of [...this.passed]) {
            if (p.key.id === id) {
                this.cut(p, why);
            }
        }
    }

    private cut(p: Passed, why: string): void {
        if (!this.passed.delete(p)) {
            return;
        }
        p.upstream.unpipe(p.client);
        p.upstream.destroy();
        p.client.end(`\r\n[${this.deps.config.domain}: ${why}]\r\n`);
        this.log(`closed ${p.key.did} at ${p.key.bbs}/${p.key.portal}: ${why}`);
    }

    //  Every minute: those through still have their key and may still go
    //  in (a key removed by hubctl, someone taken off the room's list)
    recheck(): void {
        this.logFailed();
        //  and the counts kept by address, of those not seen lately
        for (const address of [...this.wrong.keys()]) {
            this.within(this.wrong, address, WrongWindowMs);
        }
        for (const address of [...this.recent.keys()]) {
            this.within(this.recent, address, 60_000);
        }
        for (const p of [...this.passed]) {
            const key = this.deps.keys.get(p.key.id);
            if (!key) {
                this.cut(p, 'Your MUD key was removed.');
                continue;
            }
            const shut = this.deps.shut(key.did, key.bbs, key.portal);
            if (shut) {
                this.cut(p, shut);
            }
        }
    }

    //  The gate on its port (|port| in tests), ending TLS with |tls|
    //  (changed with setSecureContext as the certificate renews).
    //
    //  A client that doesn't start TLS is told, in plain text, that the
    //  gate needs it, rather than left waiting: a TLS client speaks first,
    //  its first byte 0x16 (a handshake record), so one that sends anything
    //  else, or nothing for PlainWaitMs, isn't one. Clients that guess
    //  whether a server takes TLS (MUDBasher, 2026-12-04) connect in plain
    //  text and wait for the server to speak.
    listen(tls: SecureContextOptions, port = this.deps.config.mudClients.port): GateListener {
        let context = createSecureContext({ ...tls, minVersion: 'TLSv1.2' });
        const server = createNetServer(sock => {
            const address = sock.remoteAddress ?? '';
            sock.on('error', () => sock.destroy());
            const plain = (why: string) => {
                this.tally(`no TLS (${why}): told to use it`);
                sock.end(
                    `\r\nThis is the ${this.deps.config.domain} MUD gate. It takes secure connections only: ` +
                        `turn on TLS (or SSL) in your MUD client for ${this.deps.config.domain}, port ${port}, and connect again.\r\n`
                );
            };
            const timer = setTimeout(() => {
                sock.removeListener('data', first);
                plain('sent nothing');
            }, this.deps.plainWaitMs ?? PlainWaitMs);
            const first = (chunk: Buffer) => {
                clearTimeout(timer);
                if (TlsHandshake !== chunk[0]) {
                    return plain('sent plain text');
                }
                sock.pause();
                this.secure(replay(sock, chunk), context, address);
            };
            sock.once('data', first);
            sock.once('close', () => clearTimeout(timer));
        });
        server.listen(port, this.deps.config.mudClients.bindAddr);
        this.timer = setInterval(() => this.recheck(), this.deps.recheckMs ?? 60_000);
        this.timer.unref();
        server.on('close', () => this.stop());
        return {
            server,
            setSecureContext: next => {
                context = createSecureContext({ ...next, minVersion: 'TLSv1.2' });
            },
        };
    }

    //  TLS over |stream|, then the gate
    private secure(stream: Duplex, context: SecureContext, address: string): void {
        const socket = new TLSSocket(stream, { isServer: true, secureContext: context });
        let done = false;
        const timer = setTimeout(() => {
            if (!done) {
                this.tally('TLS failed (handshake timed out)');
                socket.destroy();
            }
        }, this.deps.handshakeTimeoutMs ?? 15_000);
        socket.once('secure', () => {
            done = true;
            clearTimeout(timer);
            this.handle(socket, address);
        });
        socket.on('error', (e: Error & { code?: string }) => {
            if (!done) {
                done = true;
                clearTimeout(timer);
                this.tally(`TLS failed (${handshakeWhy(e)})`);
            }
            socket.destroy();
        });
        socket.once('close', () => {
            clearTimeout(timer);
            if (!done) {
                done = true;
                this.tally('TLS failed (client left before TLS was set up)');
            }
        });
    }

    stop(): void {
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }
        for (const p of [...this.passed]) {
            this.cut(p, 'The hub is restarting.');
        }
        for (const c of this.waiting) {
            c.destroy();
        }
    }
}
