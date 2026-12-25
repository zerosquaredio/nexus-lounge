//  The node's own connection to its hub, in place of a tunnel agent (hub plan
//  H55; the hub's half is its node_lines.ts). The node makes one https
//  request to the hub, with its name and token; once the hub accepts, the
//  connection turns round and the hub asks over it, in HTTP/2, which the same
//  handler answers as answers a tunnel agent. Nothing listens for it on this
//  machine, and the hub reaches nothing here but that handler.
//
//  When the line ends it's made again: soon at first, then less and less
//  often, up to a minute apart; five minutes after the hub refused the token
//  or another copy of this node took its place.

import { createServer, type Http2Server, type ServerHttp2Session } from 'node:http2';
import { request as httpRequest, type RequestListener } from 'node:http';
import { request as httpsRequest } from 'node:https';
import type { Duplex } from 'node:stream';
import type { TLSSocket } from 'node:tls';

export const ConnectPath = '/api/node/connect';
const Upgrade = 'cyberspace-node';

const FirstWaitMs = 1000;
const MostWaitMs = 60_000;
const RefusedWaitMs = 5 * 60_000;
//  a line that lasted this long was a good one: the next wait is short again
const SteadyMs = 60_000;
const AnswerMs = 20_000;
const BeatMs = 20_000;
const MissedBeats = 3;
const GoodbyeMs = 200;
//  questions the hub may have open at once
const MaxQuestions = 64;

//  how it stands with the hub: refused is the hub not taking its token, which
//  only its owner can mend
export type LineState = 'trying' | 'connected' | 'refused';

export interface LineOptions {
    //  the hub's site: "https://hub.example.org"
    hub: string;
    name: string;
    domain: string;
    //  read each time it connects, so a new one is taken without a restart
    token: () => string;
    //  the node protocol's version it speaks: "node=1.6"
    protocol: string;
    handler: RequestListener;
    log?: (line: string) => void;
    //  shorter in tests
    firstWaitMs?: number;
    refusedWaitMs?: number;
    beatMs?: number;
}

export class HubLine {
    private readonly o: LineOptions;
    private readonly server: Http2Server;
    private session: ServerHttp2Session | null = null;
    //  the connection the session is on
    private socket: Duplex | null = null;
    private timer: ReturnType<typeof setTimeout> | null = null;
    private abandon: (() => void) | null = null;
    private stopped = false;
    private how: LineState = 'trying';
    private waitMs: number;

    constructor(options: LineOptions) {
        this.o = options;
        this.waitMs = this.firstWait;
        this.server = createServer({ settings: { maxConcurrentStreams: MaxQuestions } }, (req, res) => {
            //  whom it's asked as, where HTTP/1.1 has it
            req.headers.host ??= req.authority;
            (options.handler as unknown as (q: typeof req, s: typeof res) => void)(req, res);
        });
        this.server.on('session', s => this.opened(s));
        this.server.on('sessionError', e => this.log(`the line to the hub: ${(e as Error).message}`));
    }

    get connected(): boolean {
        return null !== this.session;
    }

    get state(): LineState {
        return this.connected ? 'connected' : this.how;
    }

    start(): void {
        this.connect();
    }

    //  Tried now, not when it was going to be (its token is another)
    retry(): void {
        if (this.connected || this.stopped) {
            return;
        }
        if (this.timer) {
            clearTimeout(this.timer);
        }
        this.abandon?.();
        this.abandon = null;
        this.how = 'trying';
        this.waitMs = this.firstWait;
        this.connect();
    }

    //  Ended, telling the hub: a web server between them may keep the hub's
    //  side open after this one is gone. Settles once the word has left
    async stop(): Promise<void> {
        this.stopped = true;
        if (this.timer) {
            clearTimeout(this.timer);
        }
        this.abandon?.();
        const { session, socket } = this;
        if (session && !session.destroyed) {
            session.goaway();
            await new Promise(r => setTimeout(r, GoodbyeMs));
            session.destroy();
            socket?.destroy();
        }
    }

    private get firstWait(): number {
        return this.o.firstWaitMs ?? FirstWaitMs;
    }

    private connect(): void {
        this.timer = null;
        if (this.stopped) {
            return;
        }
        let token: string;
        try {
            token = this.o.token();
        } catch (e) {
            this.log(`couldn't read the node's token: ${(e as Error).message}`);
            return this.again(MostWaitMs);
        }
        const url = new URL(ConnectPath, this.o.hub);
        let settled = false;
        //  once: it came to nothing, and when to try again
        const failed = (why: string, wait?: number, refused = false) => {
            if (settled) {
                return;
            }
            settled = true;
            this.abandon = null;
            req.destroy();
            this.how = refused ? 'refused' : 'trying';
            this.log(refused ? `the hub refused this node's token: ${why}` : `couldn't connect to the hub: ${why}`);
            this.again(wait);
        };
        const req = ('https:' === url.protocol ? httpsRequest : httpRequest)(url, {
            //  a connection of its own, not one kept for other requests
            agent: false,
            headers: {
                Connection: 'Upgrade',
                Upgrade,
                Authorization: `Bearer ${token}`,
                'Cyberspace-Node': this.o.name,
                'Cyberspace-Protocol': this.o.protocol,
            },
        });
        const late = setTimeout(() => failed('no answer'), AnswerMs);
        req.on('close', () => clearTimeout(late));
        this.abandon = () => {
            settled = true;
            clearTimeout(late);
            req.destroy();
        };
        req.on('error', e => failed(e.message));
        req.on('response', res => {
            let said = '';
            res.setEncoding('utf8');
            res.on('error', () => {});
            res.on('data', (part: string) => {
                said = (said + part).slice(0, 2000);
            });
            res.on('close', () => {
                let message = '';
                try {
                    message = String((JSON.parse(said) as { message?: unknown }).message ?? '').slice(0, 300);
                } catch {
                    //  not the hub's own words
                }
                const status = res.statusCode ?? 0;
                failed(`it answered ${status}${message ? `: ${message}` : ''}`, status >= 400 && status < 500 ? this.refusedWait : undefined, 401 === status);
            });
        });
        req.on('upgrade', (res, socket, head) => {
            clearTimeout(late);
            if (settled || this.stopped) {
                return void socket.destroy();
            }
            if (Upgrade !== String(res.headers.upgrade ?? '').toLowerCase()) {
                socket.destroy();
                return failed('it answered with another protocol');
            }
            settled = true;
            this.abandon = null;
            this.turnRound(socket, head);
        });
        req.end();
    }

    private turnRound(socket: Duplex, head: Buffer): void {
        const tls = socket as TLSSocket;
        tls.setTimeout?.(0);
        tls.setNoDelay?.(true);
        //  agreed for the request that made it, and HTTP/2 is refused on a
        //  connection that agreed on anything else: this one turned into it
        tls.alpnProtocol = null;
        if (head.length) {
            socket.unshift(head);
        }
        this.socket = socket;
        this.server.emit('connection', socket);
    }

    private opened(session: ServerHttp2Session): void {
        this.session = session;
        this.how = 'trying';
        const { socket } = this;
        const since = Date.now();
        let why = '';
        let missed = 0;
        this.log('connected to the hub');
        const beat = setInterval(() => {
            if (missed >= MissedBeats) {
                this.log('the hub stopped answering');
                return over();
            }
            if (session.destroyed) {
                return over();
            }
            missed++;
            session.ping(e => {
                if (!e) {
                    missed = 0;
                }
            });
        }, this.o.beatMs ?? BeatMs);
        session.on('goaway', (_code, _last, said) => {
            why = said ? Buffer.from(said).toString('utf8').slice(0, 40) : '';
            over();
        });
        session.on('error', () => {});
        //  Ended here, once. A session closes only when its connection has,
        //  and a web server between may leave that half open for good: so
        //  the connection is ended with it
        let ended = false;
        const over = () => {
            if (ended) {
                return;
            }
            ended = true;
            clearInterval(beat);
            session.destroy();
            socket?.destroy();
            this.session = null;
            this.socket = null;
            if (this.stopped) {
                return;
            }
            if (Date.now() - since >= SteadyMs) {
                this.waitMs = this.firstWait;
            }
            if ('replaced' === why) {
                this.log('another copy of this node connected in its place');
                return this.again(this.refusedWait);
            }
            this.log('refused' === why ? 'the hub ended the connection: the token changed, or the node was suspended' : 'the connection to the hub ended');
            this.again();
        };
        session.once('close', over);
        socket?.once('close', over);
    }

    private get refusedWait(): number {
        return this.o.refusedWaitMs ?? RefusedWaitMs;
    }

    //  Tried again after |wait|, or after longer each time; not all nodes at
    //  the same moment, when a hub comes back
    private again(wait?: number): void {
        if (this.stopped) {
            return;
        }
        const base = wait ?? this.waitMs;
        if (undefined === wait) {
            this.waitMs = Math.min(this.waitMs * 2, MostWaitMs);
        }
        const ms = Math.round(base * (0.75 + Math.random() * 0.5));
        this.log(`trying again in ${Math.max(1, Math.round(ms / 1000))} s`);
        this.timer = setTimeout(() => this.connect(), ms);
    }

    private log(line: string): void {
        this.o.log?.(line);
    }
}
