//  For e2e_mud.sh: a connection to the MUD side of the hub, printing what
//  comes back (bytes outside printable ASCII as <n>).
//
//    node mud_probe.ts connect PORT HOST USER   CONNECT through frps's
//                                               tcpmux port, then "ping"
//    node mud_probe.ts gate PORT KEY            TLS to the MUD gate, the
//                                               key when asked, then "ping"
//    node mud_probe.ts key DB BBS PORTAL DID    makes a key; prints it
//    node mud_probe.ts routes DB BBS            the portals whose MUD the
//                                               board's tunnel serves

import { connect } from 'node:net';
import { connect as tlsConnect } from 'node:tls';
import type { Duplex } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { MudKeys } from '../control/src/mud_keys.ts';

const [mode, port, ...rest] = process.argv.slice(2);
const shown = (b: Buffer) => [...b].map(c => (c >= 32 && c < 127) || 10 === c ? String.fromCharCode(c) : `<${c}>`).join('');

function run(sock: Duplex, start: () => void, onData: (all: string) => void): void {
    let all = '';
    sock.on('data', (d: Buffer) => {
        all += shown(d);
        onData(all);
    });
    sock.on('error', e => {
        all += `[error: ${e.message}]`;
    });
    const done = () => {
        process.stdout.write(all);
        process.exit(0);
    };
    sock.on('close', done);
    setTimeout(done, 3000).unref();
    start();
}

if ('connect' === mode) {
    const [host, user] = rest;
    const sock = connect(Number(port), '127.0.0.1');
    let pinged = false;
    run(
        sock,
        () => {
            const auth = Buffer.from(`${user}:`).toString('base64');
            sock.write(`CONNECT ${host}:4000 HTTP/1.1\r\nHost: ${host}:4000\r\nProxy-Authorization: Basic ${auth}\r\n\r\n`);
        },
        all => {
            if (!pinged && all.includes('stand-in MUD')) {
                pinged = true;
                sock.write('ping\r\n');
            }
        }
    );
} else if ('gate' === mode) {
    const [key] = rest;
    const sock = tlsConnect({ port: Number(port), host: '127.0.0.1', servername: 'hub.test', rejectUnauthorized: false });
    let sent = false;
    let pinged = false;
    run(
        sock,
        () => {},
        all => {
            if (!sent && all.includes('Your MUD key: ')) {
                sent = true;
                sock.write(`${key}\r\n`);
            }
            if (!pinged && all.includes('stand-in MUD')) {
                pinged = true;
                sock.write('ping\r\n');
            }
        }
    );
} else if ('key' === mode) {
    const [bbs, portal, did] = rest;
    console.log(new MudKeys(new DatabaseSync(port!)).make(did!, bbs!, portal!).key);
} else if ('routes' === mode) {
    const rows = new DatabaseSync(port!)
        .prepare('SELECT route FROM tunnel_proxy WHERE name = ? AND route IS NOT NULL')
        .all(rest[0]!) as { route: string }[];
    console.log(rows.map(r => r.route).join(','));
} else {
    console.error('usage: mud_probe.ts connect PORT HOST USER | gate PORT KEY | key DB BBS PORTAL DID | routes DB BBS');
    process.exit(2);
}
