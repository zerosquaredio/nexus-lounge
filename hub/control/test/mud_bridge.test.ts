//  The web terminal's way to a MUD of its own (mud_bridge.ts): the line
//  editor between enig-term and the MUD, and the bridge's checks

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough, Duplex } from 'node:stream';
import { makeConfig } from '../src/config.ts';
import { LineEditor, MaxLine, MudBridge } from '../src/mud_bridge.ts';
import type { WsPeer } from '../src/websocket.ts';

const IAC = 255;
const WILL = 251;
const WONT = 252;
const DO = 253;
const SB = 250;
const SE = 240;
const ECHO = 1;
const NAWS = 31;
const b = (...xs: (number | string)[]) =>
    Buffer.concat(xs.map(x => ('string' === typeof x ? Buffer.from(x, 'latin1') : Buffer.from([x]))));

describe('the line editor', () => {
    it('echoes and edits a line, and sends it whole', () => {
        const e = new LineEditor();
        let r = e.fromTerminal(b('lok'));
        assert.deepEqual(r.mud, b());
        assert.deepEqual(r.term, b('lok'));
        r = e.fromTerminal(b(8));
        assert.deepEqual(r.term, b(8, ' ', 8));
        r = e.fromTerminal(b(0x7f, 'ook', 13));
        assert.deepEqual(r.mud, b('look', 13, 10));
        assert.deepEqual(r.term, b(8, ' ', 8, 'ook', 13, 10));
        //  CR LF from the terminal is one Enter; LF alone is one too
        assert.deepEqual(e.fromTerminal(b('n', 13, 10)).mud, b('n', 13, 10));
        assert.deepEqual(e.fromTerminal(b('s', 10)).mud, b('s', 13, 10));
        //  backspace on nothing echoes nothing
        assert.deepEqual(e.fromTerminal(b(8)).term, b());
    });

    it('drops arrows and other controls, clears with ^U, and stops at its longest', () => {
        const e = new LineEditor();
        assert.deepEqual(e.fromTerminal(b(0x1b, '[A', 'x', 0x1b, '[1;5C', 7, 'y')).term, b('xy'));
        assert.deepEqual(e.fromTerminal(b(0x15)).term, b(8, ' ', 8, 8, ' ', 8));
        e.fromTerminal(Buffer.alloc(MaxLine + 10, 0x61));
        assert.equal(e.fromTerminal(b(13)).mud.length, MaxLine + 2);
    });

    it('passes keys straight on, unechoed, while the MUD echoes (a password)', () => {
        const e = new LineEditor();
        e.fromMud(b('Password: ', IAC, WILL, ECHO));
        assert.equal(e.remoteEcho, true);
        const r = e.fromTerminal(b('se', IAC, IAC, 'cret', 13));
        assert.deepEqual(r.mud, b('se', IAC, IAC, 'cret', 13, 10));
        assert.deepEqual(r.term, b());
        e.fromMud(b(IAC, WONT, ECHO));
        assert.equal(e.remoteEcho, false);
        assert.deepEqual(e.fromTerminal(b('hi')).term, b('hi'));
    });

    it('passes a long telnet command on, and refuses one longer than any real one', () => {
        const e = new LineEditor();
        assert.equal(e.fromTerminal(b(IAC, SB, 201, 'x'.repeat(3000), IAC, SE)).mud.length, 3005);
        const flood = new LineEditor();
        flood.fromTerminal(b(IAC, SB, 201));
        assert.throws(() => flood.fromTerminal(Buffer.alloc(16_000, 0x61)), /too long/);
    });

    it("passes the terminal's telnet answers on at once, whole, mid-line too", () => {
        const e = new LineEditor();
        e.fromTerminal(b('ab'));
        const r = e.fromTerminal(b(IAC, DO, ECHO, IAC, SB, NAWS, 0, 80, 0, 25, IAC, SE, 'c'));
        assert.deepEqual(r.mud, b(IAC, DO, ECHO, IAC, SB, NAWS, 0, 80, 0, 25, IAC, SE));
        assert.deepEqual(r.term, b('c'));
        //  split across messages
        assert.deepEqual(e.fromTerminal(b(IAC)).mud, b());
        assert.deepEqual(e.fromTerminal(b(DO)).mud, b());
        assert.deepEqual(e.fromTerminal(b(ECHO)).mud, b(IAC, DO, ECHO));
        //  an escaped 255 typed is data
        assert.deepEqual(e.fromTerminal(b(IAC, IAC, 13)).mud, b('abc', IAC, IAC, 13, 10));
    });

    it("leaves the MUD's bytes as they are, subnegotiations and all", () => {
        const e = new LineEditor();
        const gmcp = b(IAC, SB, 201, 'Core.Hello {"echo":', ECHO, '}', IAC, SE, 'text');
        assert.deepEqual(e.fromMud(gmcp), gmcp);
        assert.equal(e.remoteEcho, false, 'an ECHO byte inside a subnegotiation is no WILL ECHO');
    });
});

//  A stand-in for the browser's end
function fakePeer() {
    const sent: Buffer[] = [];
    const bytes: ((b: Buffer) => void)[] = [];
    const closes: (() => void)[] = [];
    let open = true;
    const peer: WsPeer = {
        get open() {
            return open;
        },
        send: () => open,
        sendBytes: (x: Buffer) => {
            if (open) {
                sent.push(x);
            }
            return open;
        },
        close: () => {
            if (open) {
                open = false;
                closes.forEach(c => c());
            }
        },
        onClose: h => closes.push(h),
        onText: () => {},
        onBytes: h => bytes.push(h),
        backlog: () => 0,
    };
    return { peer, sent: () => Buffer.concat(sent).toString('latin1'), type: (s: string) => bytes.forEach(h => h(b(s))) };
}

//  A stand-in for frps and the MUD: answers the CONNECT, then echoes
//  nothing back but says what it got
function fakeMud(answer = 'HTTP/1.1 200 OK\r\n\r\n') {
    const got: string[] = [];
    const sides: Duplex[] = [];
    let connects = '';
    const make = (): Duplex => {
        const toHub = new PassThrough();
        let first = true;
        const side = new Duplex({
            read() {},
            write(chunk: Buffer, _enc, done) {
                const text = chunk.toString('latin1');
                if (first) {
                    first = false;
                    connects = text;
                    side.push(Buffer.from(`${answer}Welcome to the Shadows.\r\nName: `, 'latin1'));
                } else {
                    got.push(text);
                }
                done();
            },
        });
        void toHub;
        sides.push(side);
        return side;
    };
    return { make, got, sides, connect: () => connects };
}

describe('the MUD bridge', () => {
    const config = makeConfig({ domain: 'hub.test', mudClients: { enabled: true, perKey: 2, maxConnections: 3 } });
    const tick = () => new Promise(r => setImmediate(r));

    it('passes a player through to the MUD route, as the gate does, editing their lines', async () => {
        const mud = fakeMud();
        const logs: string[] = [];
        const bridge = new MudBridge({ config, shut: () => null, connect: mud.make, log: l => logs.push(l) });
        const { peer, sent, type } = fakePeer();
        bridge.attach(peer, 'did:plc:ana', 'shadow', 'awake', '203.0.113.9');
        await tick();
        assert.match(mud.connect(), /^CONNECT shadow\.hub\.test:4000 HTTP\/1\.1\r\n/);
        assert.match(mud.connect(), new RegExp(`Proxy-Authorization: Basic ${Buffer.from('awake:').toString('base64')}`));
        assert.match(sent(), /Welcome to the Shadows\.\r\nName: $/);
        type('Ana\r');
        await tick();
        assert.deepEqual(mud.got, ['Ana\r\n']);
        assert.match(sent(), /Name: Ana\r\n$/, 'echoed by the bridge');
        assert.ok(logs.some(l => /did:plc:ana to shadow\/awake from 203\.0\.113\.9, in the browser/.test(l)));
        assert.equal(bridge.count, 1);
        peer.close();
        assert.equal(bridge.count, 0);
    });

    it("says why when they may not go in, and holds to the gate's limits", async () => {
        let why: string | null = 'You may not.';
        const bridge = new MudBridge({ config, shut: () => why, connect: fakeMud().make });
        const kept = fakePeer();
        bridge.attach(kept.peer, 'did:plc:ana', 'shadow', 'awake', 'a');
        assert.match(kept.sent(), /You may not\./);
        assert.equal(kept.peer.open, false);

        why = null;
        const peers = [fakePeer(), fakePeer(), fakePeer()];
        for (const p of peers) {
            bridge.attach(p.peer, 'did:plc:ana', 'shadow', 'awake', 'a');
        }
        await tick();
        assert.match(peers[2]!.sent(), /connected to shadow 2 times already/);
        const other = fakePeer();
        bridge.attach(other.peer, 'did:plc:ben', 'shadow', 'awake', 'b');
        await tick();
        const full = fakePeer();
        bridge.attach(full.peer, 'did:plc:carl', 'shadow', 'awake', 'c');
        assert.match(full.sent(), /full just now/);

        //  the minute's recheck closes those who may no longer go in
        why = 'shadow was suspended.';
        bridge.recheck();
        assert.match(peers[0]!.sent(), /\[hub\.test: shadow was suspended\.\]/);
        assert.equal(bridge.count, 0);
    });

    it('says why when the MUD goes: the hub, if the hub shut it', async () => {
        let why: string | null = null;
        const mud = fakeMud();
        const bridge = new MudBridge({ config, shut: () => why, connect: mud.make });
        const a = fakePeer();
        bridge.attach(a.peer, 'did:plc:ana', 'shadow', 'awake', 'a');
        await tick();
        mud.sides[0]!.destroy();
        await tick();
        assert.match(a.sent(), /\[shadow closed the connection\.\]/);
        //  suspended: its tunnel is cut before the minute's recheck
        const b2 = fakePeer();
        bridge.attach(b2.peer, 'did:plc:ana', 'shadow', 'awake', 'a');
        await tick();
        why = "shadow isn't open on this hub.";
        mud.sides[1]!.destroy();
        await tick();
        assert.match(b2.sent(), /\[hub\.test: shadow isn't open on this hub\.\]/);
    });

    it("tells them when the MUD isn't there", async () => {
        const bridge = new MudBridge({ config, shut: () => null, connect: fakeMud('HTTP/1.1 404 Not Found\r\n\r\n').make });
        const p = fakePeer();
        bridge.attach(p.peer, 'did:plc:ana', 'shadow', 'awake', 'a');
        await tick();
        assert.match(p.sent(), /isn't connected to the hub just now/);
        assert.equal(bridge.count, 0);
    });
});
