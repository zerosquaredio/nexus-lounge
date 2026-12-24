//  The common space's chat (hub plan H15), on a private freeq server: an IRC
//  server that knows people by their DID and keeps nothing on disk when run
//  without a database.
//
//  freeq listens on 127.0.0.1 only, and the hub is the one way in:
//
//    - Who may connect is decided here. A browser reaches freeq through the
//      hub's own /chat/irc, which needs a signed-in session and the join rule
//      (hub plan H14), and the hub holds that connection. A BBS's door (F19)
//      comes in the same way at /api/bbs/chat, for a member who confirmed
//      that BBS at the hub. When someone's access ends the hub closes their
//      connection: freeq has no command to do that.
//    - Who someone is comes from here too. The hub asks freeq for a single-use
//      login token for the DID it signed in, with a handle under chat.<domain>,
//      and freeq is started to accept only those (generate.ts), so nobody can
//      use freeq's own AT sign-in to appear as some other account.
//    - The room belongs to the hub. freeq keeps rooms in memory and gives a
//      new room to whoever enters first, so after any restart the hub's bot
//      takes the room back before anyone else is let in.
//    - Each connection signs in as the person it was let in for, and nobody
//      else. The hub reads what a client sends freeq (ClientFrames) and closes
//      the connection if its sign-in names any other DID: a BBS holds logins
//      for several of its members, and must not use one on another's door.
//    - The hub's bot remembers what was said in the room for a few minutes,
//      in memory only, so a report can carry it (H18, moderation.ts).
//    - Places (H23, world.ts): each place has a room, and global channels
//      are rooms too. The bot holds them all. A connection may be only in
//      its place's room and the channels: when someone moves, the hub
//      itself parts them from the old place's room and joins them to the
//      new one, on each of their connections.

import { createHash, createHmac } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { connect, isIP, type Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import type { HubConfig } from './config.ts';
import { HubError } from './errors.ts';
import type { RecentMessage } from './moderation.ts';

//  What the hub and freeq share (freeq's BROKER_SHARED_SECRET): kept out of
//  config files
export const ChatSecretEnv = 'HUB_CHAT_SECRET';
export const MinChatSecret = 32;
//  where the browser connects, on the hub's own address
export const ChatPath = '/chat/irc';
//  where a BBS's door connects for one of its members
export const BbsChatPath = '/api/bbs/chat';

const Host = '127.0.0.1';
const BotNick = 'hub';
const ConnectMs = 5_000;
const BotHandshakeMs = 15_000;
const MaxRetryMs = 30_000;
//  what the bot remembers of the room, at most
const MaxRecent = 1000;
//  a client's frames to freeq: IRC lines, small
const MaxClientFrame = 64 * 1024;
//  a SASL answer, put back together from its chunks
const MaxSaslAnswer = 8 * 1024;
const SaslChunk = 400;

export interface ChatHooks {
    //  whether someone may be in the room (the space's join rule, and no
    //  block from the room)
    mayJoin(did: string): boolean;
    //  whether a browser session is still signed in
    sessionValid(session: string): boolean;
    //  the rooms someone may be in now: their place's and the channels
    //  (world.ts); without places, the one room
    roomsFor?(did: string): string[];
    //  the room of the place they would arrive in
    arrivalRoom?(did: string): string;
    //  their first connection opened, their last closed
    entered?(did: string): void;
    left?(did: string): void;
}

export interface ChatTicket {
    token: string;
    did: string;
    nick: string;
    //  how to show them
    label: string;
    //  the room of the place they arrive in
    room: string;
    //  the global channels they may join
    channels: string[];
    path: string;
}

export interface ChatPerson {
    did: string;
    session: string;
    address: string;
    //  for a BBS's member, in place of a browser session: whether it holds
    valid?: () => boolean;
}

interface Link {
    person: ChatPerson;
    client: Duplex;
    upstream: Socket;
    since: string;
    frames: ClientFrames;
}

//  A text frame from a client to freeq, masked as clients' are: what the
//  hub sends on someone's behalf when it moves them
export function clientFrame(text: string, mask: Buffer = Buffer.from([0x5a, 0x17, 0xc3, 0x88])): Buffer {
    const payload = Buffer.from(text, 'utf8');
    const head =
        payload.length < 126
            ? Buffer.from([0x81, 0x80 | payload.length])
            : Buffer.from([0x81, 0x80 | 126, payload.length >> 8, payload.length & 0xff]);
    const masked = Buffer.from(payload);
    for (let i = 0; i < masked.length; i++) {
        masked[i] = (masked[i] as number) ^ (mask[i % 4] as number);
    }
    return Buffer.concat([head, mask, masked]);
}

function hash(value: string): string {
    return createHash('sha256').update(value).digest('hex');
}

export function chatDomain(domain: string): string {
    return `chat.${domain}`;
}

//  The handle freeq knows someone by: never their own, so that only the hub
//  can name one it accepts
export function chatHandle(did: string, domain: string): string {
    return `${hash(did).slice(0, 16)}.${chatDomain(domain)}`;
}

//  An IRC nick from their handle. The ending keeps two people whose handles
//  look alike here apart
export function chatNick(handle: string | null, did: string): string {
    const base = (handle ?? 'user')
        .toLowerCase()
        .replace(/\.bsky\.social$/, '')
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^[-_]+/, '')
        .slice(0, 24)
        .replace(/[-_]+$/, '');
    return `${base || 'user'}-${hash(did).slice(0, 4)}`;
}

export function signBroker(secret: string, timestamp: string, body: string): string {
    return createHmac('sha256', secret).update(`ts=${timestamp}\n`).update(body).digest('base64url');
}

const TagEscapes: Record<string, string> = { ':': ';', s: ' ', r: '\r', n: '\n', '\\': '\\' };

export function parseIrc(line: string): {
    tags: Record<string, string>;
    prefix: string;
    command: string;
    params: string[];
} {
    let rest = line.trimStart();
    let prefix = '';
    const tags: Record<string, string> = {};
    if (rest.startsWith('@')) {
        const space = rest.indexOf(' ');
        for (const pair of (space < 0 ? rest.slice(1) : rest.slice(1, space)).split(';')) {
            const eq = pair.indexOf('=');
            const key = eq < 0 ? pair : pair.slice(0, eq);
            if (key) {
                tags[key] = eq < 0 ? '' : pair.slice(eq + 1).replace(/\\(.)/g, (_, c: string) => TagEscapes[c] ?? c);
            }
        }
        rest = space < 0 ? '' : rest.slice(space + 1).trimStart();
    }
    if (rest.startsWith(':')) {
        const space = rest.indexOf(' ');
        prefix = space < 0 ? rest.slice(1) : rest.slice(1, space);
        rest = space < 0 ? '' : rest.slice(space + 1);
    }
    const colon = rest.startsWith(':') ? 0 : rest.indexOf(' :');
    const head = colon < 0 ? rest : rest.slice(0, colon);
    const words = head.split(' ').filter(Boolean);
    if (colon >= 0) {
        words.push(rest.slice(0 === colon && rest.startsWith(':') ? 1 : colon + 2));
    }
    return { tags, prefix, command: (words.shift() ?? '').toUpperCase(), params: words };
}

//  What a client sends freeq, read as WebSocket frames: each whole frame is
//  checked before it goes on, and any sign-in in it must be for |did|. freeq
//  ends every message with a line break and puts its SASL answer back
//  together from 400-byte chunks; this does the same, and refuses anything
//  it can't read the same way: fragments, extensions, stray carriage
//  returns. push() gives the bytes to pass on, or null to close
//
//  Only what the hub's chat page and BBS doors send gets through: signing in,
//  entering, leaving and speaking in the rooms they may be in (their
//  place's, and the channels). Not other rooms, private messages, topics,
//  client tags (edits, reactions) or freeq's own commands, none of which the
//  hub's moderation sees (hub plan §5.2, item 8).
export class ClientFrames {
    did: string;
    rooms: () => string[];
    //  the rooms they have joined, as far as what they sent says
    joined = new Set<string>();
    buffer: Buffer = Buffer.alloc(0);
    answer = '';
    signingIn = false;
    //  why the connection was refused, for the log: never what was said
    refused = '';

    constructor(did: string, rooms: string | (() => string[]) = '#space') {
        this.did = did;
        const fixed = 'string' === typeof rooms ? [rooms] : null;
        this.rooms = fixed ? () => fixed : (rooms as () => string[]);
    }

    push(chunk: Buffer): Buffer | null {
        this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk;
        const out: Buffer[] = [];
        while (this.buffer.length >= 2) {
            const b0 = this.buffer[0] as number;
            const b1 = this.buffer[1] as number;
            let length = b1 & 0x7f;
            let at = 2;
            if (126 === length) {
                if (this.buffer.length < 4) {
                    break;
                }
                length = this.buffer.readUInt16BE(2);
                at = 4;
            } else if (127 === length) {
                if (this.buffer.length < 10) {
                    break;
                }
                const big = this.buffer.readBigUInt64BE(2);
                length = big > BigInt(MaxClientFrame) ? MaxClientFrame + 1 : Number(big);
                at = 10;
            }
            const opcode = b0 & 0x0f;
            //  masked, no extensions, whole messages, nothing too big
            if (!(b1 & 0x80) || b0 & 0x70 || length > MaxClientFrame || ![1, 2, 8, 9, 10].includes(opcode)) {
                return null;
            }
            if (opcode <= 2 && !(b0 & 0x80)) {
                return null;
            }
            const end = at + 4 + length;
            if (this.buffer.length < end) {
                break;
            }
            const frame = this.buffer.subarray(0, end);
            if (opcode <= 2) {
                const mask = frame.subarray(at, at + 4);
                const payload = Buffer.from(frame.subarray(at + 4));
                for (let i = 0; i < payload.length; i++) {
                    payload[i] = (payload[i] as number) ^ (mask[i % 4] as number);
                }
                if (!this.message(payload.toString('utf8'))) {
                    return null;
                }
            }
            out.push(Buffer.from(frame));
            this.buffer = this.buffer.subarray(end);
        }
        return Buffer.concat(out);
    }

    //  One message: lines, each checked
    message(text: string): boolean {
        for (const raw of text.split('\n')) {
            const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
            if (/[\r\0]/.test(line) || !this.line(line)) {
                return false;
            }
        }
        return true;
    }

    line(line: string): boolean {
        if ('' === line.trim()) {
            return true;
        }
        const { tags, prefix, command, params } = parseIrc(line);
        const refuse = (why: string) => {
            this.refused = why;
            return false;
        };
        //  clients send neither: tags carry edits and reactions, which the
        //  hub doesn't see, and a prefix is the server's to set
        if (Object.keys(tags).length || line.trimStart().startsWith('@')) {
            return refuse('a message tag');
        }
        if (prefix || line.trimStart().startsWith(':')) {
            return refuse('a prefix');
        }
        const inRoom = (target: string | undefined) =>
            this.rooms().some(r => r.toLowerCase() === (target ?? '').toLowerCase());
        switch (command) {
            case 'CAP':
            case 'NICK':
            case 'USER':
            case 'PING':
            case 'PONG':
                return true;
            case 'JOIN':
                //  a room alone (not "JOIN 0", lists, or a key)
                if (1 === params.length && inRoom(params[0])) {
                    this.joined.add((params[0] ?? '').toLowerCase());
                    return true;
                }
                return refuse('JOIN elsewhere');
            case 'PART':
                //  without a parting message, which would be said outside the room's record
                if (1 === params.length && (inRoom(params[0]) || this.joined.has((params[0] ?? '').toLowerCase()))) {
                    this.joined.delete((params[0] ?? '').toLowerCase());
                    return true;
                }
                return refuse('PART with a message');
            case 'PRIVMSG': {
                if (2 !== params.length || !inRoom(params[0])) {
                    return refuse('PRIVMSG to someone or somewhere else');
                }
                //  text, or an action (/me); no other CTCP
                const text = params[1] ?? '';
                return !text.includes('\x01') || /^\x01ACTION [^\x01]*\x01?$/.test(text)
                    ? true
                    : refuse('a CTCP request');
            }
            case 'AUTHENTICATE':
                break;
            default:
                return refuse(command ? `${command.slice(0, 20)}` : 'an empty command');
        }
        const param = params[0] ?? '';
        if ('*' === param) {
            this.answer = '';
            return true;
        }
        if ('+' === param && !this.answer) {
            return true;
        }
        if ('ATPROTO-CHALLENGE' === param.toUpperCase()) {
            this.signingIn = true;
            this.answer = '';
            return true;
        }
        if (!this.signingIn) {
            return false;
        }
        if ('+' !== param) {
            if (!/^[A-Za-z0-9+/=_-]+$/.test(param)) {
                return false;
            }
            this.answer += param;
            if (this.answer.length > MaxSaslAnswer) {
                return false;
            }
            if (param.length >= SaslChunk) {
                return true;
            }
        }
        const answer = this.answer;
        this.answer = '';
        try {
            const said = JSON.parse(Buffer.from(answer, 'base64').toString('utf8')) as { did?: unknown };
            return said?.did === this.did;
        } catch {
            return false;
        }
    }
}

export class Chat {
    config: HubConfig;
    secret: string;
    log: (line: string) => void;
    hooks: ChatHooks = { mayJoin: () => false, sessionValid: () => false };
    //  told when someone joins or leaves
    onChange: () => void = () => {};
    links = new Set<Link>();
    ready = false;
    stopped = true;
    bot: Socket | null = null;
    retries = 0;
    retryTimer: NodeJS.Timeout | null = null;
    sweepTimer: NodeJS.Timeout | null = null;
    //  what was said in the room lately, oldest first
    recentLines: RecentMessage[] = [];
    //  told each line the hub's own connection hears in a place's room
    //  (typed lines spoken, build_voice.md §2e)
    private heardListeners: ((m: RecentMessage) => void)[] = [];
    //  when each person last spoke in the room, by DID (H19)
    spoke = new Map<string, number>();
    //  the rooms the hub holds: every place's and every channel (H23);
    //  set from world.ts, or the one room
    rooms: string[] = [];
    //  the bot's connection while it is up: the rooms it is in, those it
    //  holds as their operator, and a way to send it a line
    private botRooms: Set<string> | null = null;
    private botOpped: Set<string> | null = null;
    private botSend: ((line: string) => void) | null = null;

    constructor(config: HubConfig, secret: string, log: (line: string) => void = () => {}) {
        if (secret.length < MinChatSecret) {
            throw new HubError('config', `${ChatSecretEnv} must be at least ${MinChatSecret} characters`);
        }
        this.config = config;
        this.secret = secret;
        this.log = log;
    }

    get chat() {
        return this.config.space.chat;
    }

    get held(): string[] {
        return (this.rooms.length ? this.rooms : [this.chat.room]).map(r => r.toLowerCase());
    }

    //  The rooms change while the hub runs (a board's rooms open and
    //  close, build_board_places.md): the bot enters the new ones, taking
    //  them as their operator, and leaves the gone
    setRooms(rooms: string[]): void {
        this.rooms = rooms;
        const now = new Set(this.held);
        const inRooms = this.botRooms;
        const send = this.botSend;
        if (!inRooms || !send || !this.ready) {
            return;
        }
        for (const r of now) {
            if (!inRooms.has(r)) {
                inRooms.add(r);
                send(`JOIN ${r}`);
            }
        }
        for (const r of [...inRooms]) {
            if (!now.has(r)) {
                inRooms.delete(r);
                this.botOpped?.delete(r);
                send(`PART ${r}`);
            }
        }
    }

    //  Whether the hub holds |room| as its operator, so others may enter
    holds(room: string): boolean {
        return this.ready && !!this.botOpped?.has(room.toLowerCase());
    }

    //  A line from the hub itself in |room|, to everyone there (a place's
    //  sound changing, build_voice.md §2f): said by its own connection, so
    //  the chat page and boards' doors show it as the hub's. False if the
    //  hub isn't in the room now
    announce(room: string, text: string): boolean {
        const send = this.botSend;
        const line = text.replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ').trim().slice(0, 400);
        if (!send || !this.ready || !(this.botRooms?.has(room) || this.botRooms?.has(room.toLowerCase())) || !line) {
            return false;
        }
        send(`PRIVMSG ${room} :${line}`);
        return true;
    }

    private roomsFor(did: string): string[] {
        return this.hooks.roomsFor ? this.hooks.roomsFor(did) : [this.chat.room];
    }

    get botDid(): string {
        return `did:web:${this.config.domain}`;
    }

    bind(hooks: ChatHooks): void {
        this.hooks = hooks;
    }

    start(): void {
        this.stopped = false;
        this.sweepTimer = setInterval(() => this.sweep(), this.chat.checkSeconds * 1000);
        this.sweepTimer.unref();
        this.connectBot();
    }

    stop(): void {
        this.stopped = true;
        this.ready = false;
        if (this.retryTimer) {
            clearTimeout(this.retryTimer);
        }
        if (this.sweepTimer) {
            clearInterval(this.sweepTimer);
        }
        this.bot?.destroy();
        this.closeLinks(() => true);
    }

    //  A single-use login for someone allowed in. Refused until the hub holds
    //  the room, so nobody can get there first
    async issue(who: { did: string; handle: string | null }, path: string = ChatPath): Promise<ChatTicket> {
        if (!this.hooks.mayJoin(who.did)) {
            throw new HubError('chat-not-allowed', "You can't join this hub's common space yet.");
        }
        if (!this.ready) {
            throw new HubError('chat-unavailable', 'Chat is not available right now.');
        }
        const token = await this.loginToken(who.did, chatHandle(who.did, this.config.domain));
        const room = (this.hooks.arrivalRoom?.(who.did) ?? this.chat.room).toLowerCase();
        return {
            token,
            did: who.did,
            nick: chatNick(who.handle, who.did),
            label: who.handle ? `@${who.handle}` : who.did,
            room,
            channels: this.hooks.roomsFor ? this.roomsFor(who.did).filter(r => r !== room) : [],
            path,
        };
    }

    //  A browser's connection, already checked for its origin and session:
    //  joined to freeq, and held so it can be closed. Returns why not, if not
    attach(req: IncomingMessage, client: Duplex, head: Buffer, person: ChatPerson): number | null {
        if (!this.ready) {
            return 503;
        }
        if (!this.hooks.mayJoin(person.did)) {
            return 403;
        }
        const mine = [...this.links].filter(l => l.person.did === person.did).length;
        if (mine >= this.chat.maxConnections) {
            return 429;
        }
        const key = String(req.headers['sec-websocket-key'] ?? '');
        const version = String(req.headers['sec-websocket-version'] ?? '');
        if (
            'websocket' !== String(req.headers.upgrade ?? '').toLowerCase() ||
            !/^[A-Za-z0-9+/]{22}==$/.test(key) ||
            '13' !== version
        ) {
            return 400;
        }
        const upstream = connect({ host: Host, port: this.chat.webPort });
        upstream.setTimeout(ConnectMs, () => upstream.destroy());
        const first = 0 === mine;
        //  in the world first, so the rooms they may join are their place's
        if (first) {
            this.hooks.entered?.(person.did);
        }
        const frames = new ClientFrames(person.did, () => this.roomsFor(person.did));
        const link: Link = { person, client, upstream, since: new Date().toISOString(), frames };
        this.links.add(link);
        this.onChange();
        const close = () => {
            if (this.links.delete(link)) {
                if (!this.connections(person.did)) {
                    this.hooks.left?.(person.did);
                }
                this.onChange();
            }
            client.destroy();
            upstream.destroy();
        };
        for (const side of [client, upstream]) {
            side.once('close', close);
            side.once('error', close);
        }
        const pass = (chunk: Buffer): void => {
            const ok = frames.push(chunk);
            if (!ok) {
                this.log(
                    `chat: closed ${person.did}: ${
                        frames.refused
                            ? `it sent ${frames.refused}, which this hub's chat doesn't take`
                            : 'its sign-in was not theirs, or freeq could read it otherwise'
                    }`
                );
                return close();
            }
            if (ok.length) {
                upstream.write(ok);
            }
        };
        upstream.once('connect', () => {
            upstream.setTimeout(0);
            //  only what freeq needs: no cookies, nothing else from the browser
            const forwarded = isIP(person.address) ? `X-Forwarded-For: ${person.address}\r\n` : '';
            upstream.write(
                `GET /irc HTTP/1.1\r\nHost: ${Host}:${this.chat.webPort}\r\nConnection: Upgrade\r\n` +
                    `Upgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${key}\r\n` +
                    `${forwarded}\r\n`
            );
            upstream.pipe(client);
            if (head.length) {
                pass(head);
            }
            client.on('data', pass);
        });
        return null;
    }

    //  Close the connection of anyone who should no longer have one
    sweep(): void {
        this.closeLinks(
            ({ person }) =>
                !(person.valid ? person.valid() : this.hooks.sessionValid(person.session)) ||
                !this.hooks.mayJoin(person.did),
            'access ended'
        );
    }

    //  What was said in the last few minutes: in |rooms|, if given
    recent(rooms?: string[]): RecentMessage[] {
        const since = new Date(Date.now() - this.chat.reportMinutes * 60_000).toISOString();
        this.recentLines = this.recentLines.filter(m => m.time >= since);
        const want = rooms ? new Set(rooms.map(r => r.toLowerCase())) : null;
        return this.recentLines.filter(m => !want || !m.room || want.has(m.room));
    }

    //  The rooms someone's connections have joined
    roomsOf(did: string): string[] {
        return [...new Set([...this.links].filter(l => l.person.did === did).flatMap(l => [...l.frames.joined]))];
    }

    //  Someone moved from one place's room to another's (world.ts): on each
    //  of their connections that is in the old one, the hub parts it and
    //  joins the new one for them. freeq answers as it would their own
    relocate(did: string, from: string | null, to: string | null): void {
        const was = from?.toLowerCase() ?? null;
        const now = to?.toLowerCase() ?? null;
        if (was === now) {
            return;
        }
        for (const link of this.links) {
            if (link.person.did !== did || !was || !link.frames.joined.has(was)) {
                continue;
            }
            const lines = [`PART ${was}`, ...(now ? [`JOIN ${now}`] : [])];
            link.frames.joined.delete(was);
            if (now) {
                link.frames.joined.add(now);
            }
            link.upstream.write(clientFrame(`${lines.join('\r\n')}\r\n`));
        }
    }

    //  An action said for someone in |room| on a connection of their own
    //  that's in it (a spoken line, build_voice.md §2b): as if they had
    //  sent it, so freeq names them and every view, the door's too, shows
    //  it as theirs, kept and reported as their chat is. A browser's
    //  connection first, a board's door's else. False if none is in the room
    act(did: string, room: string, action: string): boolean {
        const want = room.toLowerCase();
        const text = action.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').trim();
        const links = [...this.links].filter(l => l.person.did === did && l.frames.joined.has(want));
        const link = links.find(l => !l.person.valid) ?? links[0];
        if (!text || !link) {
            return false;
        }
        link.upstream.write(clientFrame(`PRIVMSG ${want} :\x01ACTION ${text}\x01\r\n`));
        return true;
    }

    onHeard(listener: (m: RecentMessage) => void): void {
        this.heardListeners.push(listener);
    }

    heard(m: RecentMessage): void {
        if (m.did) {
            this.spoke.set(m.did, Date.parse(m.time) || Date.now());
        }
        for (const l of this.heardListeners) {
            try {
                l(m);
            } catch (e) {
                this.log(`chat: a line heard went wrong: ${e instanceof Error ? e.message : String(e)}`);
            }
        }
        this.recentLines.push(m);
        if (this.recentLines.length > MaxRecent) {
            this.recentLines.splice(0, this.recentLines.length - MaxRecent);
        }
    }

    //  Who is connected now
    connected(): string[] {
        return [...new Set([...this.links].map(l => l.person.did))];
    }

    //  Who is connected, and since when (their first connection still open)
    present(): { did: string; since: string }[] {
        const out = new Map<string, string>();
        for (const l of this.links) {
            const was = out.get(l.person.did);
            if (!was || l.since < was) {
                out.set(l.person.did, l.since);
            }
        }
        return [...out.entries()].map(([did, since]) => ({ did, since }));
    }

    //  When someone connected to the room last did something there
    //  (connected, or spoke), or null if they aren't connected (H19)
    activeAt(did: string): number | null {
        const mine = [...this.links].filter(l => l.person.did === did);
        if (!mine.length) {
            return null;
        }
        return Math.max(this.spoke.get(did) ?? 0, ...mine.map(l => Date.parse(l.since) || 0));
    }

    connections(did: string): number {
        return [...this.links].filter(l => l.person.did === did).length;
    }

    closeLinks(which: (link: Link) => boolean, why?: string): void {
        for (const link of [...this.links]) {
            if (which(link)) {
                if (why) {
                    this.log(`chat: closed ${link.person.did}: ${why}`);
                }
                link.client.destroy();
                link.upstream.destroy();
            }
        }
    }

    async loginToken(did: string, handle: string): Promise<string> {
        const body = JSON.stringify({ did, handle });
        const timestamp = String(Math.floor(Date.now() / 1000));
        const res = await fetch(`http://${Host}:${this.chat.webPort}/auth/broker/web-token`, {
            method: 'POST',
            redirect: 'error',
            signal: AbortSignal.timeout(ConnectMs),
            headers: {
                'Content-Type': 'application/json',
                'X-Broker-Timestamp': timestamp,
                'X-Broker-Signature': signBroker(this.secret, timestamp, body),
            },
            body,
        });
        if (!res.ok) {
            throw new Error(`freeq refused a login token (${res.status})`);
        }
        const token = ((await res.json()) as { token?: unknown }).token;
        if ('string' !== typeof token || !token) {
            throw new Error('freeq gave no login token');
        }
        return token;
    }

    connectBot(): void {
        this.runBot().catch(e => {
            this.log(`chat: ${(e as Error).message}`);
            this.retryBot();
        });
    }

    retryBot(): void {
        if (this.stopped || this.retryTimer) {
            return;
        }
        const delay = Math.min(MaxRetryMs, 1000 * 2 ** this.retries++);
        this.retryTimer = setTimeout(() => {
            this.retryTimer = null;
            this.connectBot();
        }, delay);
        this.retryTimer.unref();
    }

    //  The hub's own connection: signs in, enters the room, and must hold it
    //  as its operator before anyone else is let in
    async runBot(): Promise<void> {
        const handle = `${BotNick}.${chatDomain(this.config.domain)}`;
        const token = await this.loginToken(this.botDid, handle);
        if (this.stopped) {
            return;
        }
        const rooms = new Set(this.held);
        //  rooms not yet held as their operator
        const waiting = new Set(rooms);
        const socket = connect({ host: Host, port: this.chat.ircPort });
        this.bot = socket;
        let buffer = '';
        let nick = BotNick;
        const opped = new Set<string>();
        const send = (line: string) => socket.write(`${line}\r\n`);
        this.botRooms = rooms;
        this.botOpped = opped;
        this.botSend = send;
        const fail = (why: string) => {
            this.log(`chat: ${why}`);
            socket.destroy();
        };
        const handshake = setTimeout(() => fail('the hub could not take its rooms in time'), BotHandshakeMs);
        const onLine = (line: string) => {
            const { tags, prefix, command, params } = parseIrc(line);
            switch (command) {
                case 'PRIVMSG': {
                    const target = params[0]?.toLowerCase() ?? '';
                    if (rooms.has(target)) {
                        const time = tags.time && !Number.isNaN(Date.parse(tags.time)) ? tags.time : undefined;
                        this.heard({
                            did: tags.account || null,
                            nick: (prefix.split('!')[0] ?? '').slice(0, 64),
                            text: (params[1] ?? '').slice(0, 1000),
                            time: (time ? new Date(time) : new Date()).toISOString(),
                            room: target,
                        });
                    }
                    return;
                }
                case 'PING':
                    return send(`PONG :${params.at(-1) ?? ''}`);
                case 'CAP':
                    return 'ACK' === params[1]?.toUpperCase() ? send('AUTHENTICATE ATPROTO-CHALLENGE') : undefined;
                case 'AUTHENTICATE': {
                    const answer = { did: this.botDid, method: 'web-token', signature: token };
                    return send(`AUTHENTICATE ${Buffer.from(JSON.stringify(answer)).toString('base64url')}`);
                }
                case '903':
                    return send('CAP END');
                case '904':
                case '905':
                case '906':
                case '433':
                case '432':
                case 'ERROR':
                    return fail(`the hub could not sign in to chat (${command})`);
                case '001':
                    nick = params[0] ?? nick;
                    return [...rooms].forEach(r => send(`JOIN ${r}`));
                case '353': {
                    const r = params[2]?.toLowerCase() ?? '';
                    if (
                        rooms.has(r) &&
                        (params[3] ?? '')
                            .split(' ')
                            .some(n => /^[~&@%+]*@[~&@%+]*/.test(n) && n.replace(/^[~&@%+]+/, '') === nick)
                    ) {
                        opped.add(r);
                    }
                    return;
                }
                case '366': {
                    const r = params[1]?.toLowerCase() ?? '';
                    if (!waiting.has(r)) {
                        return;
                    }
                    if (!opped.has(r)) {
                        return fail(`the hub is not the operator of ${r}`);
                    }
                    waiting.delete(r);
                    if (waiting.size) {
                        return;
                    }
                    clearTimeout(handshake);
                    this.ready = true;
                    this.retries = 0;
                    return this.log(`chat: holding ${[...rooms].join(', ')}`);
                }
            }
        };
        socket.setEncoding('utf8');
        socket.setKeepAlive(true, 30_000);
        socket.once('connect', () => {
            send('CAP LS 302');
            send(`NICK ${BotNick}`);
            send(`USER ${BotNick} 0 * :${this.config.domain}`);
            //  the tags say who said what, for reports
            send('CAP REQ :sasl message-tags server-time account-tag');
        });
        socket.on('data', (chunk: string) => {
            buffer += chunk;
            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop() ?? '';
            lines.filter(Boolean).forEach(onLine);
        });
        socket.once('error', e => this.log(`chat: ${e.message}`));
        socket.once('close', () => {
            clearTimeout(handshake);
            if (this.bot === socket) {
                this.bot = null;
                this.botRooms = null;
                this.botOpped = null;
                this.botSend = null;
            }
            //  nobody stays in a room the hub no longer holds
            this.ready = false;
            this.closeLinks(() => true);
            this.retryBot();
        });
    }
}
