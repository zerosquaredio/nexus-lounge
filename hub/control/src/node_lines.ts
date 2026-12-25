//  Nodes connected by themselves, with no tunnel agent beside them (hub plan
//  H55). A node makes one https request to the hub's own site, with its name
//  and token; once the hub accepts, the connection turns round: the hub asks
//  over it, in HTTP/2, and the node answers. HTTP/2 carries many questions at
//  once, each at its own pace, so a held question or a large file holds up
//  nothing else.
//
//    GET /api/node/connect        Authorization: Bearer <the node's token>
//    Upgrade: cyberspace-node     Cyberspace-Node: <its name>
//                                 Cyberspace-Protocol: node=1.6
//
//  Only nodes, never boards: a line reaches nothing but what the node's own
//  program answers. The token is checked again with each heartbeat, so a new
//  token or a suspension cuts the line, as the tunnel server's are cut.

import { connect, constants, type ClientHttp2Session } from 'node:http2';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { HubConfig } from './config.ts';
import { Limiter } from './limiter.ts';
import { answer, offered, ProtocolHeader, Protocols, versionOf, versionRefusal, versionText } from './protocols.ts';
import { DirectPrefix, type Registry } from './registry.ts';
import { bandwidthBytes } from './rules.ts';
import { TunnelAnswer, WholeMs } from './tunnel_fetch.ts';

export const NodeConnectPath = '/api/node/connect';
export const NodeUpgrade = 'cyberspace-node';
//  why the hub ended a line, in its last word to the node
export const Replaced = 'replaced';
export const Refused = 'refused';

//  How much may be on its way unread: for one answer, and for the line. With
//  HTTP/2's own 64 KB, a node 100 ms away sends 640 KB a second at most
const StreamWindow = 1024 * 1024;
const LineWindow = 4 * 1024 * 1024;
//  heartbeats missed before a line is given up
const MissedBeats = 3;
//  wrong tokens from one address, and connections by one node, in ten minutes
const RefusalsEach = 20;
const ConnectionsEach = 60;
const WindowMs = 10 * 60_000;

//  What reaches the hub from one node, held to the hub's limit: how long to
//  wait after taking |bytes|, a second's worth let through at once
export class Pace {
    private readonly rate: number;
    private readonly now: () => number;
    private owed = 0;
    private at: number;

    constructor(bytesPerSecond: number, now: () => number = Date.now) {
        this.rate = bytesPerSecond;
        this.now = now;
        this.at = now();
    }

    take(bytes: number): number {
        const now = this.now();
        this.owed = Math.max(0, this.owed - ((now - this.at) / 1000) * this.rate) + bytes;
        this.at = now;
        return Math.max(0, Math.ceil((this.owed / this.rate - 1) * 1000));
    }
}

interface Line {
    name: string;
    socket: Duplex;
    session: ClientHttp2Session;
    pace: Pace | null;
    beat: ReturnType<typeof setInterval>;
}

export interface NodeLinesDeps {
    config: HubConfig;
    registry: Registry;
    log?: (line: string) => void;
    //  between heartbeats, if not the tunnel's (tests)
    beatMs?: number;
}

export type LineRefusal = { status: number; error: Record<string, string> };

export class NodeLines {
    private readonly deps: NodeLinesDeps;
    private readonly lines = new Map<string, Line>();
    private readonly refusals = new Limiter(RefusalsEach, WindowMs, Date.now);
    private readonly connections = new Limiter(ConnectionsEach, WindowMs, Date.now);

    constructor(deps: NodeLinesDeps) {
        this.deps = deps;
        //  none outlives the hub's program: those it had are gone
        deps.registry.closeDirectProxies();
    }

    has(name: string): boolean {
        return this.lines.has(name);
    }

    //  A node's request to connect: taken, or why not. |address| is whom
    //  wrong tokens are counted against
    accept(req: IncomingMessage, socket: Duplex, head: Buffer, address: string): LineRefusal | null {
        const { registry, config } = this.deps;
        const no = (status: number, error: string, message: string) => ({ status, error: { error, message } });
        if (NodeUpgrade !== String(req.headers.upgrade ?? '').toLowerCase()) {
            return no(426, 'UpgradeRequired', `A node connects here with Upgrade: ${NodeUpgrade}.`);
        }
        //  a node's program sends none; a page in a browser would
        if (undefined !== req.headers.origin) {
            return no(403, 'Forbidden', 'Nodes connect here, not web pages.');
        }
        if (this.refusals.full(address)) {
            return no(429, 'TooMany', 'Too many wrong tokens from this address. Try again later.');
        }
        const token = /^Bearer (\S{1,500})$/.exec(req.headers.authorization ?? '')?.[1];
        const name = req.headers['cyberspace-node'];
        const node = registry.authenticate(name, token);
        if (!node || 'node' !== node.kind) {
            this.refusals.add(address);
            this.log(`REFUSED: unknown node, wrong token, or suspended`);
            return no(401, 'Unauthorized', 'Unknown node, wrong token, or suspended.');
        }
        const versions = offered(req.headers[ProtocolHeader.toLowerCase()], 'node');
        const refusal = versionRefusal(config, 'node', versions);
        if (refusal) {
            return { status: 400, error: refusal };
        }
        if (!this.connections.allow(node.name)) {
            return no(429, 'TooMany', 'This node has connected too often. Try again later.');
        }
        registry.spoke(node.name, 'node', versionText(versions[0]!));
        this.open(node.name, token!, socket, head);
        return null;
    }

    private open(name: string, token: string, socket: Duplex, head: Buffer): void {
        const { config, registry } = this.deps;
        //  the newest is the one kept: an old one may be dead and not know it
        this.end(name, Replaced);

        socket.on('error', () => {});
        (socket as { setNoDelay?: (on: boolean) => void }).setNoDelay?.(true);
        (socket as { setTimeout?: (ms: number) => void }).setTimeout?.(0);
        socket.write(
            `HTTP/1.1 101 Switching Protocols\r\nUpgrade: ${NodeUpgrade}\r\nConnection: Upgrade\r\n` +
                `${ProtocolHeader}: ${answer('node', versionOf(Protocols.node.version)!)}\r\n\r\n`
        );
        if (head.length) {
            socket.unshift(head);
        }
        const session = connect(`http://${name}.${config.domain}`, {
            createConnection: () => socket,
            settings: { enablePush: false, initialWindowSize: StreamWindow },
        });
        session.once('connect', () => session.setLocalWindowSize(LineWindow));

        const beatMs = this.deps.beatMs ?? config.tunnel.heartbeatSeconds * 1000;
        let missed = 0;
        const beat = setInterval(() => {
            if (!registry.authenticate(name, token)) {
                this.log(`${name}: its token changed, or it was suspended; cut`);
                return this.end(name, Refused);
            }
            if (missed >= MissedBeats) {
                this.log(`${name}: no answer to ${missed} heartbeats; cut`);
                session.destroy();
                return void socket.destroy();
            }
            if (session.destroyed) {
                return void socket.destroy();
            }
            missed++;
            session.ping(e => {
                if (!e) {
                    missed = 0;
                }
            });
        }, beatMs);
        beat.unref();

        const rate = bandwidthBytes(config.tunnel.bandwidthLimit);
        const line: Line = { name, socket, session, pace: rate ? new Pace(rate) : null, beat };
        this.lines.set(name, line);
        registry.proxyOpened(name, `${DirectPrefix}${name}`, null);
        this.log(`${name}: connected`);

        session.on('error', e => this.log(`${name}: ${e.message}`));
        //  the node said it's stopping: over at once, held questions too
        session.on('goaway', () => {
            session.destroy();
            socket.destroy();
        });
        session.once('close', () => {
            clearInterval(beat);
            //  (a newer one may have its place)
            if (this.lines.get(name) === line) {
                this.lines.delete(name);
                registry.proxyClosed(name, `${DirectPrefix}${name}`);
                this.log(`${name}: gone`);
            }
        });
    }

    //  |name|'s line ended, told why
    private end(name: string, why: string): void {
        const line = this.lines.get(name);
        if (!line) {
            return;
        }
        const { session, socket } = line;
        if (!session.closed && !session.destroyed) {
            session.goaway(constants.NGHTTP2_NO_ERROR, 0, Buffer.from(why));
        }
        //  a moment for the word to leave, then ended whatever's under way
        setTimeout(() => {
            session.destroy();
            socket.destroy();
        }, 100).unref();
        clearInterval(line.beat);
        this.lines.delete(name);
        this.deps.registry.proxyClosed(name, `${DirectPrefix}${name}`);
    }

    //  What throughTunnel does, over the node's own line: held to a size, to
    //  silence (|silentMs|), and to a time in all
    fetch(
        name: string,
        path: string,
        maxBytes: number,
        silentMs: number,
        spoke: (header: string | string[] | undefined) => string | null = () => null
    ): Promise<Buffer> {
        const line = this.lines.get(name);
        if (!line || line.session.closed || line.session.destroyed) {
            return Promise.reject(new Error('the node isn\'t connected'));
        }
        return new Promise((resolve, reject) => {
            const stream = line.session.request({
                ':path': path,
                //  (by itself, HTTP/2 would add the port, and the node
                //  answers only to its name)
                ':authority': `${name}.${this.deps.config.domain}`,
                'x-forwarded-proto': 'https',
                [ProtocolHeader.toLowerCase()]: answer('node', versionOf(Protocols.node.version)!),
            });
            const chunks: Buffer[] = [];
            let size = 0;
            let answered = false;
            let length: number | null = null;
            let ended = false;
            let resume: ReturnType<typeof setTimeout> | null = null;
            const done = (error: Error | null) => {
                if (ended) {
                    return;
                }
                ended = true;
                clearTimeout(whole);
                if (resume) {
                    clearTimeout(resume);
                }
                if (error) {
                    stream.close(constants.NGHTTP2_CANCEL);
                    return reject(error);
                }
                resolve(Buffer.concat(chunks));
            };
            const whole = setTimeout(() => done(new Error('took too long')), WholeMs);
            whole.unref();
            stream.setTimeout(silentMs, () => done(new Error('no answer in time')));
            stream.on('response', headers => {
                answered = true;
                const status = headers[':status'] ?? 0;
                length = undefined === headers['content-length'] ? null : Number(headers['content-length']);
                const refused = 200 === status ? spoke(headers[ProtocolHeader.toLowerCase()]) : null;
                if (refused || 200 !== status) {
                    done(refused ? new Error(refused) : new TunnelAnswer('the node', status));
                }
            });
            stream.on('data', (chunk: Buffer) => {
                size += chunk.length;
                if (size > maxBytes) {
                    return done(new Error('larger than it may be'));
                }
                chunks.push(chunk);
                const wait = line.pace?.take(chunk.length) ?? 0;
                if (wait > 0) {
                    stream.pause();
                    resume = setTimeout(() => stream.resume(), wait);
                }
            });
            stream.on('error', e => done(e));
            stream.on('end', () => {
                //  one cut short ends too, as if it were whole: it's taken
                //  only at the length it said, or, where it said none, if
                //  neither it nor the line was broken off
                const whole =
                    null === length
                        ? constants.NGHTTP2_NO_ERROR === stream.rstCode && !stream.aborted && !line.session.destroyed
                        : length === size;
                if (answered && whole) {
                    done(null);
                }
            });
            stream.on('close', () => done(new Error('the node went away')));
            stream.end();
        });
    }

    stop(): void {
        for (const { session, socket } of [...this.lines.values()]) {
            session.destroy();
            socket.destroy();
        }
    }

    private log(line: string): void {
        this.deps.log?.(`node line: ${line}`);
    }
}
