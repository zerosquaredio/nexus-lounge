//  A resource node (build_resource_nodes.md): serves its owner's folders to
//  the hub, through the hub's tunnel agent (frpc), which runs beside it.
//
//    node src/main.ts node.json

import { ConfigError, readConfig } from './config.ts';
import { Files } from './files.ts';
import { createNodeServer } from './server.ts';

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
const look = async () => {
    await files.scan();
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

const server = createNodeServer(config, files, log);
server.listen(config.port, '127.0.0.1', () => log(`node ${config.name} on 127.0.0.1:${config.port}, for ${config.owner}`));
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => server.close(() => process.exit(0)));
}
