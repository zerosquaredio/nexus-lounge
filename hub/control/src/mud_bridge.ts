//  The web terminal's way to a MUD of its own (build_headed_leaves.md,
//  decision 4). A board's terminal talks to the board's own WebSocket
//  through its tunnel; a MUD has none, so the hub takes the terminal's
//  WebSocket itself, signed in as the player, and passes it through frps
//  (tcpmux, on 127.0.0.1 only) to the MUD's route, as the MUD gate does
//  for MUD clients (mud_gate.ts), with the same checks and limits.
//
//  The terminal (enig-term) speaks telnet already, negotiating with the
//  MUD itself, but never echoes: a BBS echoes everything. A MUD expects its
//  client to echo and edit a line, and send it whole, unless it says WILL
//  ECHO (a password). So between them the bridge is a line editor while
//  the MUD isn't echoing, and passes keys straight through while it is.

import { connect as netConnect } from 'node:net';
import type { Duplex } from 'node:stream';
import type { HubConfig } from './config.ts';
import type { WsPeer } from './websocket.ts';

const IAC = 255;
const DONT = 254;
const DO = 253;
const WONT = 252;
const WILL = 251;
const SB = 250;
const SE = 240;
const ECHO = 1;
const ESC = 0x1b;
const CR = 13;
const LF = 10;
const BS = 8;
const DEL = 0x7f;
const CTRL_U = 0x15;
//  a line longer than this takes no more
export const MaxLine = 1000;
//  the longest telnet command (window size, terminal type, GMCP) passed on
const MaxCommand = 4096;
//  frps's answer to the CONNECT, at most
const MaxReply = 8192;
//  the terminal this far behind (bytes not yet sent): it's dropped
const MaxBacklog = 1 << 20;
//  a paste, at most, in one message
export const MaxPaste = 16 * 1024;

//  The line editor between the terminal and the MUD
export class LineEditor {
    //  the MUD said WILL ECHO: it echoes (or hides) what's typed
    remoteEcho = false;
    private line: number[] = [];
    //  where the MUD's stream is in a telnet command
    private mud: 'data' | 'iac' | 'verb' | 'sb' | 'sb-iac' = 'data';
    private mudVerb = 0;
    //  and the terminal's
    private term: 'data' | 'iac' | 'verb' | 'sb' | 'sb-iac' | 'esc' | 'csi' = 'data';
    private termCommand: number[] = [];
    private lastCr = false;

    //  The MUD's bytes, passed on untouched; watching for WILL and WONT ECHO
    fromMud(chunk: Buffer): Buffer {
        for (const b of chunk) {
            switch (this.mud) {
                case 'data':
                    if (IAC === b) {
                        this.mud = 'iac';
                    }
                    break;
                case 'iac':
                    if (b >= WILL && b <= DONT) {
                        this.mudVerb = b;
                        this.mud = 'verb';
                    } else {
                        this.mud = SB === b ? 'sb' : 'data';
                    }
                    break;
                case 'verb':
                    if (ECHO === b && WILL === this.mudVerb) {
                        this.remoteEcho = true;
                    } else if (ECHO === b && WONT === this.mudVerb) {
                        this.remoteEcho = false;
                    }
                    this.mud = 'data';
                    break;
                case 'sb':
                    if (IAC === b) {
                        this.mud = 'sb-iac';
                    }
                    break;
                case 'sb-iac':
                    this.mud = SE === b ? 'data' : 'sb';
                    break;
            }
        }
        return chunk;
    }

    private held(b: number): void {
        if (this.termCommand.length >= MaxCommand) {
            throw new Error('a telnet command too long');
        }
        this.termCommand.push(b);
    }

    //  The terminal's bytes: what goes on to the MUD, and what's echoed
    //  back to the terminal. Telnet commands go on at once; keys are edited
    //  into a line, or passed straight on while the MUD echoes
    //  (throws for a command longer than any real one: the connection ends)
    fromTerminal(chunk: Buffer): { mud: Buffer; term: Buffer } {
        const mud: number[] = [];
        const term: number[] = [];
        const data = (b: number) => {
            const cr = this.lastCr;
            this.lastCr = CR === b;
            //  Enter: CR, or LF not after a CR
            if (CR === b || (LF === b && !cr)) {
                if (!this.remoteEcho) {
                    mud.push(...escaped(this.line));
                    this.line = [];
                    term.push(CR, LF);
                }
                mud.push(CR, LF);
                return;
            }
            if (LF === b) {
                return;
            }
            if (this.remoteEcho) {
                mud.push(...escaped([b]));
                return;
            }
            if (BS === b || DEL === b) {
                if (this.line.length) {
                    this.line.pop();
                    term.push(BS, 0x20, BS);
                }
                return;
            }
            if (CTRL_U === b) {
                for (; this.line.length; this.line.pop()) {
                    term.push(BS, 0x20, BS);
                }
                return;
            }
            //  printable (and the code page's upper half); other controls
            //  have no place in a line
            if (b >= 0x20 && this.line.length < MaxLine) {
                this.line.push(b);
                term.push(b);
            }
        };
        for (const b of chunk) {
            switch (this.term) {
                case 'data':
                    if (IAC === b) {
                        this.term = 'iac';
                    } else if (ESC === b && !this.remoteEcho) {
                        this.term = 'esc';
                    } else {
                        data(b);
                    }
                    break;
                case 'iac':
                    if (IAC === b) {
                        //  an escaped 255, as data
                        this.term = 'data';
                        data(IAC);
                    } else if (b >= WILL && b <= DONT) {
                        this.termCommand = [IAC, b];
                        this.term = 'verb';
                    } else if (SB === b) {
                        this.termCommand = [IAC, SB];
                        this.term = 'sb';
                    } else {
                        mud.push(IAC, b);
                        this.term = 'data';
                    }
                    break;
                case 'verb':
                    this.termCommand.forEach(c => mud.push(c));
                    mud.push(b);
                    this.term = 'data';
                    break;
                case 'sb':
                    this.held(b);
                    if (IAC === b) {
                        this.term = 'sb-iac';
                    }
                    break;
                case 'sb-iac':
                    this.held(b);
                    if (SE === b) {
                        this.termCommand.forEach(c => mud.push(c));
                        this.termCommand = [];
                        this.term = 'data';
                    } else {
                        this.term = 'sb';
                    }
                    break;
                //  a key's escape sequence (arrows and the like): dropped
                //  while editing a line
                case 'esc':
                    this.term = '[' === String.fromCharCode(b) ? 'csi' : 'data';
                    break;
                case 'csi':
                    if (b >= 0x40 && b <= 0x7e) {
                        this.term = 'data';
                    }
                    break;
            }
        }
        return { mud: Buffer.from(mud), term: Buffer.from(term) };
    }
}

//  data bytes for telnet: 255 doubled
function escaped(bytes: number[]): number[] {
    return bytes.flatMap(b => (IAC === b ? [IAC, IAC] : [b]));
}

export interface BridgeDeps {
    config: Pick<HubConfig, 'domain' | 'mudClients'>;
    //  why |did| may not reach |name|'s MUD through |portal| now, or null
    shut: (did: string, name: string, portal: string) => string | null;
    //  a connection to frps's tcpmux port (tests stand one in)
    connect?: () => Duplex;
    log?: (line: string) => void;
    upstreamTimeoutMs?: number;
}

interface Through {
    peer: WsPeer;
    upstream: Duplex | null;
    did: string;
    name: string;
    portal: string;
}

export class MudBridge {
    deps: BridgeDeps;
    private open = new Set<Through>();

    constructor(deps: BridgeDeps) {
        this.deps = deps;
    }

    get count(): number {
        return this.open.size;
    }

    private log(line: string): void {
        this.deps.log?.(`mud bridge: ${line}`);
    }

    //  The terminal's WebSocket, for |did|, to |name|'s MUD through
    //  |portal|, from |address|
    attach(peer: WsPeer, did: string, name: string, portal: string, address: string): void {
        const say = (text: string) => {
            peer.sendBytes(Buffer.from(`\r\n${text}\r\n`, 'latin1'));
            peer.close(1000);
        };
        const { mudClients } = this.deps.config;
        if (this.open.size >= mudClients.maxConnections) {
            return say('The way to MUDs is full just now. Try again later.');
        }
        const mine = [...this.open].filter(t => t.did === did && t.name === name).length;
        if (mine >= mudClients.perKey) {
            return say(`You're connected to ${name} ${mudClients.perKey} times already.`);
        }
        const shut = this.deps.shut(did, name, portal);
        if (shut) {
            this.log(`${did} kept from ${name}/${portal}: ${shut}`);
            return say(shut);
        }
        const through: Through = { peer, upstream: null, did, name, portal };
        this.open.add(through);
        peer.onClose(() => {
            this.open.delete(through);
            through.upstream?.destroy();
        });
        const upstream = this.deps.connect ? this.deps.connect() : netConnect(mudClients.connectPort, '127.0.0.1');
        through.upstream = upstream;
        const host = `${name}.${this.deps.config.domain}`;
        const auth = Buffer.from(`${portal}:`, 'utf8').toString('base64');
        upstream.write(`CONNECT ${host}:4000 HTTP/1.1\r\nHost: ${host}:4000\r\nProxy-Authorization: Basic ${auth}\r\n\r\n`);
        let reply = Buffer.alloc(0);
        const fail = (text: string) => {
            clearTimeout(timer);
            upstream.destroy();
            this.open.delete(through);
            say(text);
        };
        const timer = setTimeout(() => fail("That MUD didn't answer. Try again later."), this.deps.upstreamTimeoutMs ?? 10_000);
        const onError = () => fail("That MUD isn't connected to the hub just now.");
        upstream.on('error', onError);
        const onReply = (chunk: Buffer) => {
            reply = Buffer.concat([reply, chunk]);
            const end = reply.indexOf('\r\n\r\n');
            if (end < 0) {
                if (reply.length > MaxReply) {
                    upstream.removeListener('data', onReply);
                    fail("That MUD isn't connected to the hub just now.");
                }
                return;
            }
            upstream.removeListener('data', onReply);
            clearTimeout(timer);
            if (!/^HTTP\/1\.[01] 200 /.test(reply.subarray(0, end).toString('latin1'))) {
                return fail("That MUD isn't connected to the hub just now.");
            }
            if (!peer.open) {
                upstream.destroy();
                return;
            }
            upstream.removeListener('error', onError);
            this.log(`${did} to ${name}/${portal} from ${address}, in the browser`);
            const editor = new LineEditor();
            const toTerminal = (bytes: Buffer) => {
                if (!bytes.length) {
                    return;
                }
                if (peer.backlog() > MaxBacklog) {
                    this.cut(through, 'Your browser fell too far behind.');
                    return;
                }
                peer.sendBytes(bytes);
            };
            toTerminal(editor.fromMud(reply.subarray(end + 4)));
            upstream.on('data', (chunk: Buffer) => toTerminal(editor.fromMud(chunk)));
            peer.onBytes(bytes => {
                const { mud, term } = editor.fromTerminal(bytes);
                if (upstream.writableLength > MaxBacklog) {
                    this.cut(through, 'That MUD stopped reading.');
                    return;
                }
                if (mud.length) {
                    upstream.write(mud);
                }
                toTerminal(term);
            });
            const close = () => {
                if (this.open.delete(through)) {
                    //  the hub may be why: a MUD suspended has its tunnel cut
                    //  before the minute's recheck would say so
                    const why = this.deps.shut(did, name, portal);
                    const text = why ? `${this.deps.config.domain}: ${why}` : `${name} closed the connection.`;
                    peer.sendBytes(Buffer.from(`\r\n[${text}]\r\n`, 'latin1'));
                    peer.close(1000);
                }
            };
            upstream.on('error', close);
            upstream.on('close', close);
        };
        upstream.on('data', onReply);
    }

    private cut(t: Through, why: string): void {
        if (!this.open.delete(t)) {
            return;
        }
        t.upstream?.destroy();
        t.peer.sendBytes(Buffer.from(`\r\n[${this.deps.config.domain}: ${why}]\r\n`, 'latin1'));
        t.peer.close(1000);
        this.log(`closed ${t.did} at ${t.name}/${t.portal}: ${why}`);
    }

    //  Every minute: those through may still go in
    recheck(): void {
        for (const t of [...this.open]) {
            const shut = this.deps.shut(t.did, t.name, t.portal);
            if (shut) {
                this.cut(t, shut);
            }
        }
    }
}
