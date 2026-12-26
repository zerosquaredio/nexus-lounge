import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { type AddressInfo, connect, type Socket } from 'node:net';
import { test } from 'node:test';
import { closeServers } from '../src/stopping.ts';

const listening = async (s: Server): Promise<number> => {
    await new Promise<void>(done => s.listen(0, '127.0.0.1', done));
    return (s.address() as AddressInfo).port;
};
const connected = async (port: number): Promise<Socket> => {
    const c = connect(port, '127.0.0.1');
    c.on('error', () => {});
    await new Promise<void>(done => c.once('connect', () => done()));
    return c;
};

test('a connection that asks for nothing holds up no stop', { timeout: 10_000 }, async () => {
    const s = createServer((_, res) => res.end('ok'));
    const accepted = new Promise(done => s.once('connection', done));
    const c = await connected(await listening(s));
    await accepted;
    let plain = false;
    s.on('close', () => (plain = true));
    const stopped = closeServers([s], 200);
    await new Promise(done => setTimeout(done, 80));
    assert.equal(plain, false, 'close() alone waits for it');
    await stopped;
    assert.equal(plain, true);
    c.destroy();
});

test('what is being answered may finish first', { timeout: 10_000 }, async () => {
    const s = createServer((_, res) => void setTimeout(() => res.end('done'), 100));
    const asked = new Promise(done => s.once('request', done));
    const got = fetch(`http://127.0.0.1:${await listening(s)}/`).then(r => r.text());
    await asked;
    const from = Date.now();
    await closeServers([s], 5_000);
    assert.equal(await got, 'done');
    assert.ok(Date.now() - from < 1_500, 'and nothing is waited for after it');
});

test('nor does a connection handed on, as a web socket is', { timeout: 10_000 }, async () => {
    const s = createServer();
    let ours: Socket | null = null;
    s.on('upgrade', (_, socket) => void (ours = socket as Socket));
    const c = await connected(await listening(s));
    const upgraded = new Promise(done => s.once('upgrade', done));
    c.write('GET / HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n');
    await upgraded;
    await closeServers([s], 100);
    c.destroy();
    ours!.destroy();
});

test('an answer that never ends is cut off', { timeout: 10_000 }, async () => {
    const s = createServer((_, res) => void res.write('and '));
    const asked = new Promise(done => s.once('request', done));
    const got = fetch(`http://127.0.0.1:${await listening(s)}/`).then(r => r.text()).then(() => 'ended', () => 'cut');
    await asked;
    await closeServers([s], 100);
    assert.equal(await got, 'cut');
});
