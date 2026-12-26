//  Stopping the hub: its servers take nobody new, what's being answered has
//  |graceMs| to finish, and then every connection still open is cut.
//
//  A server's own close() waits for them all, and a connection that never
//  asked for anything counts: one of those held the hub, answering nobody
//  new, until the system stopped it by force a minute and a half later.
import type { Server } from 'node:http';

export const GraceMs = 1_000;

export async function closeServers(servers: Server[], graceMs = GraceMs): Promise<void> {
    const closed = servers.map(s => new Promise<void>(done => s.close(() => done())));
    //  those kept open for a next request go as soon as they're answered
    const idle = setInterval(() => servers.forEach(s => s.closeIdleConnections()), 50);
    let late: NodeJS.Timeout | undefined;
    //  (one handed on, as a web socket is, isn't the server's to cut: it's
    //  not waited for)
    const cut = new Promise<void>(done => {
        late = setTimeout(() => {
            servers.forEach(s => s.closeAllConnections());
            late = setTimeout(done, 100);
        }, graceMs);
    });
    await Promise.race([Promise.all(closed), cut]);
    clearInterval(idle);
    clearTimeout(late);
}
