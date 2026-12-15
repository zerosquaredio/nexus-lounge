//  A resource node (build_resource_nodes.md): serves its owner's folders to
//  the hub, through the hub's tunnel agent (frpc), which runs beside it.
//
//    node src/main.ts node.json

import { createServer } from 'node:http';
import { join } from 'node:path';
import { ConfigError, readConfig } from './config.ts';
import { Dropbox, SyncEveryMs } from './dropbox.ts';
import { Files } from './files.ts';
import { openTokenStore } from './secrets.ts';
import { createNodeServer } from './server.ts';
import { settingsHandler } from './settings.ts';
import { readPlaylist } from './playlists.ts';
import { Inbox } from './inbox.ts';
import { ScreenPrograms } from './screens.ts';
import { Sites } from './sites.ts';

const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`);

const file = process.argv[2] ?? 'node.json';
let config;
try {
    config = readConfig(file);
} catch (e) {
    console.error(e instanceof ConfigError ? `node.json: ${e.message}` : (e as Error).message);
    process.exit(1);
}

const files = new Files(config.folders);
//  (its sites first: a station of its own tracks is read after each look)
const sites = new Sites(config.sites, { log });
const look = async () => {
    await files.scan();
    for (const p of sites.playlists()) {
        const problems: string[] = [];
        const tracks = await readPlaylist(p.tracks, config.folders, files, problems);
        sites.setPlaylist(p.name, tracks);
        log(`station ${p.name}: ${tracks.length} track(s)${problems.length ? `; left out: ${problems.slice(0, 5).join('; ')}` : ''}`);
    }
    log(`${files.list().length} files in ${config.folders.length} folder(s)${files.truncated ? ' (stopped at the most a node lists)' : ''}`);
    for (const p of files.problems.slice(0, 20)) {
        log(`  ${p}`);
    }
};
await look();
let looking = false;
setInterval(() => {
    if (looking) {
        return;
    }
    looking = true;
    look()
        .catch(e => log(`couldn't look at the folders: ${(e as Error).message}`))
        .finally(() => (looking = false));
}, config.rescanSeconds * 1000);

//  the sites its owner listed, fetched on their own schedule (a feed every
//  15 minutes, a picture every 5), looked at each minute
if (config.sites.length) {
    log(`${config.sites.length} site(s): ${config.sites.map(s => `${s.name} (${s.kind})`).join(', ')}`);
    const fetchSites = () => void sites.fetchDue().catch(e => log(`couldn't fetch the sites: ${(e as Error).message}`));
    fetchSites();
    setInterval(fetchSites, 60_000);
}

//  the owner's accounts (step 2b): their tokens sealed in the system's key
//  store, or a key file where there's none
const store = await openTokenStore(join(config.dataDir, 'secrets'));
log(`sign-ins are kept with ${store.kind}${'a key file' === store.kind ? ` (${join(config.dataDir, 'secrets')}; the system's key store wasn't there)` : ''}`);
let dropbox: Dropbox | null = null;
if (config.dropbox.folder || config.dropbox.full) {
    dropbox = new Dropbox(config.dropbox, store, config.dataDir, { log, cacheBytes: config.dropboxCacheBytes });
    await dropbox.load();
    const syncDropbox = () => {
        if (dropbox!.kind) {
            void dropbox!.sync().catch(e => log(`dropbox: ${(e as Error).message}`));
        }
    };
    syncDropbox();
    setInterval(syncDropbox, SyncEveryMs);
}

//  screens whose programs run here (screens.ts)
const screens = new ScreenPrograms(config.sites, config.folders, config.dataDir, { log });
await screens.start();
//  copies sent to it, into its inbox folder (inbox.ts), where it has one
const inbox = new Inbox(config, { log });
const server = createNodeServer(config, files, log, sites, dropbox, screens, inbox);
server.listen(config.port, '127.0.0.1', () => log(`node ${config.name} on 127.0.0.1:${config.port}, for ${config.owner}`));

//  the settings page, on loopback only (both of its addresses, as a
//  browser may try either for "localhost"), never through the tunnel
const settings = settingsHandler({ config, dropbox, store: store.kind, log });
const pages = ['127.0.0.1', '::1'].map(address => {
    const s = createServer(settings.handle);
    s.on('error', e => {
        if ('::1' !== address) {
            log(`the settings page couldn't open on ${address}:${config.settingsPort}: ${e.message}`);
        }
    });
    s.listen(config.settingsPort, address);
    return s;
});
log(`settings: ${settings.link}`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
        pages.forEach(p => p.close());
        screens.stop();
        server.close(() => process.exit(0));
    });
}
