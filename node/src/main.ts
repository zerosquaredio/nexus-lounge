//  A resource node (build_resource_nodes.md): serves its owner's folders to
//  the hub, through the hub's tunnel agent (frpc), which runs beside it.
//
//    node src/main.ts node.json

import { createServer } from 'node:http';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ConfigError, type NodeConfig } from './config.ts';
import { ConfigFile, takeUp } from './config_file.ts';
import { Browsers } from './browsers.ts';
import { Dropbox, SyncEveryMs } from './dropbox.ts';
import { Abouts } from './about.ts';
import { Corrections } from './corrections.ts';
import { Files } from './files.ts';
import { openTokenStore } from './secrets.ts';
import { createNodeServer, listedFiles, nodeHandler, NodeProtocol } from './server.ts';
import { HubLine } from './line.ts';
import { FolderWatch, ListChanges } from './changes.ts';
import { openerPage, settingsHandler } from './settings.ts';
import { ConfigPages } from './settings_config.ts';
import { readPlaylist } from './playlists.ts';
import { Inbox } from './inbox.ts';
import { Manager } from './manage.ts';
import { ScreenPrograms } from './screens.ts';
import { Sites } from './sites.ts';

const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`);

const configFile = new ConfigFile(process.argv[2] ?? 'node.json');
let config: NodeConfig;
try {
    config = configFile.read();
} catch (e) {
    console.error(e instanceof ConfigError ? `node.json: ${e.message}` : (e as Error).message);
    process.exit(1);
}

//  One at a time: two of a node would each take the hub's connection from
//  the other. The settings page's port says whether one is running
await new Promise<void>(resolve => {
    const probe = createServer();
    probe.once('error', (e: NodeJS.ErrnoException) => {
        if ('EADDRINUSE' === e.code) {
            log(`something is using port ${config.settingsPort} already: this node, running in another window? (or give another settingsPort)`);
            process.exit(3);
        }
        resolve();
    });
    probe.listen(config.settingsPort, '127.0.0.1', () => probe.close(() => resolve()));
});

const files = new Files(config.folders);
//  what each is, for the hub's page (about.ts), and what its owner says
//  instead (corrections.ts)
const corrections = new Corrections(join(config.dataDir, 'corrections.json'), log);
await corrections.load();
const abouts = new Abouts(join(config.dataDir, 'about.json'), log, corrections);
//  its files moved, renamed and deleted from the hub's page (manage.ts)
const manager = new Manager({ config, abouts, log });
//  (its sites first: a station of its own tracks is read after each look)
const sites = new Sites(config.sites, { log });
let said = '';
const look = async () => {
    await files.scan();
    await abouts.learn(files);
    await manager.readBins();
    for (const p of sites.playlists()) {
        const problems: string[] = [];
        const tracks = await readPlaylist(p.tracks, config.folders, files, problems);
        sites.setPlaylist(p.name, tracks);
        log(`station ${p.name}: ${tracks.length} track(s)${problems.length ? `; left out: ${problems.slice(0, 5).join('; ')}` : ''}`);
    }
    //  (said when it changes, not each minute)
    const now = `${files.list().length} files in ${config.folders.length} folder(s)${files.truncated ? ' (stopped at the most a node lists)' : ''}${files.problems.slice(0, 20).map(p => `\n  ${p}`).join('')}`;
    if (now !== said) {
        said = now;
        log(now);
    }
};
await look();
//  its list's changes (below, once all it lists from is set up)
let changes: ListChanges | null = null;
let looking = false;
let again = false;
//  those waiting for a look that began after they asked
const waiting: (() => void)[] = [];
const lookAgain = () => {
    if (looking) {
        //  a change while looking: looked at once more after
        again = true;
        return;
    }
    looking = true;
    look()
        .catch(e => log(`couldn't look at the folders: ${(e as Error).message}`))
        .finally(() => {
            looking = false;
            changes?.check();
            if (again) {
                again = false;
                lookAgain();
            } else {
                waiting.splice(0).forEach(done => done());
            }
        });
};
//  the folders looked at, or ten seconds gone (new large files are still
//  being read), whichever is first
const looked = () =>
    new Promise<void>(resolve => {
        waiting.push(resolve);
        setTimeout(resolve, 10_000).unref();
        lookAgain();
    });
setInterval(lookAgain, config.rescanSeconds * 1000);
//  the folders watched, so a change is looked at within seconds (a burst
//  gathered into one look: changes.ts)
const folderWatch = new FolderWatch(lookAgain);
folderWatch.start(config.folders.map(f => f.path), log);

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
const screens = new ScreenPrograms(config.sites, config.folders, config.dataDir, { log, rules: config.compute });
await screens.start();
//  copies sent to it, into its inbox folder (inbox.ts), where it has one
const inbox = new Inbox(config, { log });
//  its list's changes, told to the hub as they come (watchFiles, 1.6):
//  the folders after each look, and its sites' pictures and Dropbox's
//  files every two seconds, by the whole list's fingerprint
changes = new ListChanges(() => [listedFiles(config, files, sites, dropbox, abouts), files.empty, manager.manages, manager.bin]);
changes.check();
setInterval(() => changes!.check(), 2000).unref();
//  reached by its own line to the hub, or by a tunnel agent on a port here
const answers = [config, files, log, sites, dropbox, screens, inbox, changes, looked, abouts, manager] as const;
let line: HubLine | null = null;
let server: ReturnType<typeof createNodeServer> | null = null;
if (config.direct) {
    const { hub, tokenFile } = config.direct;
    line = new HubLine({
        hub,
        name: config.name,
        domain: config.domain,
        token: () => readFileSync(tokenFile, 'utf8').trim(),
        protocol: NodeProtocol,
        handler: nodeHandler(...answers),
        log,
    });
    log(`node ${config.name}, for ${config.owner}, connecting to ${hub} by itself`);
    line.start();
} else {
    server = createNodeServer(...answers);
    server.listen(config.port, '127.0.0.1', () => log(`node ${config.name} on 127.0.0.1:${config.port}, for ${config.owner}`));
}

//  the settings page, on loopback only (both of its addresses, as a
//  browser may try either for "localhost"), never through the tunnel
//  A change to the config file, taken up by the parts that are running (they
//  share |config|): what's no longer shown or shared is gone at once
const apply = (next: NodeConfig) => {
    takeUp(config, next);
    files.setFolders(config.folders);
    screens.setRules(config.compute);
    changes?.check();
    folderWatch.stop();
    folderWatch.start(config.folders.map(f => f.path), log);
    lookAgain();
};
//  a new token from the settings page: kept, tried at once, and how it went,
//  or that it's still trying after a few seconds
const newToken = async (token: string) => {
    const file = config.direct!.tokenFile;
    writeFileSync(`${file}.new`, `${token}\n`, { mode: 0o600 });
    renameSync(`${file}.new`, file);
    line!.retry();
    for (let i = 0; i < 50 && 'trying' === line!.state; i++) {
        await new Promise(r => setTimeout(r, 100));
    }
    return line!.state;
};
const settings = settingsHandler({
    ...(line ? { hub: { state: () => line!.state, newToken } } : {}),
    config,
    dropbox,
    store: store.kind,
    log,
    browsers: new Browsers(join(config.dataDir, 'settings-browsers.json')),
    pages: new ConfigPages({
        config,
        file: configFile,
        apply,
        folders: () => ({ counts: files.counts(), problems: files.problems, looking }),
        programs: () => screens.list().screens,
        bin: manager,
    }),
});
//  the file that opens it: only from the node that has the port
const opener = join(config.dataDir, 'open-settings.html');
let opened = false;
const pages = ['127.0.0.1', '::1'].map(address => {
    const s = createServer(settings.handle);
    s.on('error', e => {
        if ('::1' !== address) {
            log(`the settings page couldn't open on ${address}:${config.settingsPort}: ${e.message}`);
        }
    });
    s.listen(config.settingsPort, address, () => {
        if ('::1' === address) {
            return;
        }
        try {
            mkdirSync(config.dataDir, { recursive: true, mode: 0o700 });
            rmSync(opener, { force: true });
            writeFileSync(opener, openerPage(settings.link), { mode: 0o600 });
            opened = true;
            log(`or open ${opener}`);
        } catch (e) {
            log(`couldn't write ${opener}: ${(e as Error).message}`);
        }
    });
    return s;
});
log(`settings: ${settings.link}`);

let stopping = false;
const stop = () => {
    if (stopping) {
        return;
    }
    stopping = true;
    pages.forEach(p => p.close());
    if (opened) {
        rmSync(opener, { force: true });
    }
    screens.stop();
    folderWatch.stop();
    if (server) {
        server.close(() => process.exit(0));
    } else {
        void line?.stop().finally(() => process.exit(0));
    }
};
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, stop);
}
//  Windows has no such signals between programs: the launcher (windows/)
//  holds its input open, and closing it, or going, stops the node
if ('1' === process.env.CYBERNODE_LAUNCHER) {
    process.stdin.on('end', stop).on('error', stop).resume();
}
