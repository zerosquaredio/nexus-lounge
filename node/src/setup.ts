//  A node set up from the two files the hub's New token page gives (plan
//  H55), for the Windows installer: they're checked, and the node's own
//  config written from them. Of the hub's node.json only who the node is and
//  where its hub is are taken, so a file from elsewhere can't share a folder
//  or have a program run; the folder is the one its owner chose.
//
//    node src/setup.ts --data DIR --config node.json --token node-token.txt
//        --folder DIR [--drive N] [--check] [--say FILE]
//
//  --check changes nothing; --say has what went wrong written to a file.

import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { ConfigError, DefaultPort, DefaultSettingsPort, makeConfig } from './config.ts';
import { folderName, whyNotFolder } from './settings_config.ts';

export class SetupError extends Error {}

export interface SetupAsked {
    data: string;
    config: string;
    token: string;
    folder: string;
    //  a letter for that folder, made by the launcher
    drive?: string;
    check?: boolean;
    home?: string;
    portFree?: (port: number) => Promise<boolean>;
}

const MaxBytes = 64 * 1024;
const TokenRe = /^hub_[A-Za-z0-9_-]{20,200}$/;

function read(path: string, what: string): string {
    try {
        const s = lstatSync(path);
        if (!s.isFile() || s.size > MaxBytes) {
            throw new Error('not one of the hub’s files');
        }
        return readFileSync(path, 'utf8').replace(/^\uFEFF/, '');
    } catch (e) {
        throw new SetupError('ENOENT' === (e as NodeJS.ErrnoException).code ? `There’s no ${what} at ${path}.` : `Couldn’t read ${path}: ${(e as Error).message}.`);
    }
}

const portIsFree = (port: number) =>
    new Promise<boolean>(done => {
        const s = createServer();
        s.once('error', () => done(false));
        s.listen(port, '127.0.0.1', () => s.close(() => done(true)));
    });

//  What was set up, or a SetupError saying why not
export async function setUp(asked: SetupAsked): Promise<{ name: string; domain: string; folder: string; settingsPort: number }> {
    const file = join(asked.data, 'node.json');
    if (existsSync(file)) {
        throw new SetupError(`A node is set up here already, in ${asked.data}.`);
    }
    let given: Record<string, unknown>;
    try {
        given = JSON.parse(read(asked.config, 'node.json')) as Record<string, unknown>;
    } catch (e) {
        throw e instanceof SetupError ? e : new SetupError(`${asked.config} isn’t the node.json the hub gave you.`);
    }
    const token = read(asked.token, 'node-token.txt').trim();
    if (!TokenRe.test(token)) {
        throw new SetupError(`${asked.token} isn’t the token the hub gave you: it’s one line, starting with hub_.`);
    }
    const folder = resolve(asked.folder);
    const isNew = !existsSync(folder);
    if (!isNew) {
        const why = await whyNotFolder(folder, { files: [file], dataDir: asked.data, home: asked.home ?? homedir() });
        if (why) {
            throw new SetupError(`${folder}: ${why}`);
        }
    }
    if (asked.drive && !/^[D-Z]$/i.test(asked.drive)) {
        throw new SetupError('A drive letter is one from D to Z.');
    }
    const free = asked.portFree ?? portIsFree;
    let settingsPort = DefaultSettingsPort;
    while (settingsPort === DefaultPort || !(await free(settingsPort))) {
        if (++settingsPort > DefaultSettingsPort + 50) {
            throw new SetupError('No port is free for the node’s settings page.');
        }
    }
    const hub = (given?.direct as { hub?: unknown } | undefined)?.hub;
    const raw = {
        name: given?.name,
        domain: given?.domain,
        owner: given?.owner,
        folders: [{ name: folderName(folder, []), path: folder.replace(/\\/g, '/') }],
        direct: { tokenFile: 'node-token.txt', ...(undefined === hub ? {} : { hub }) },
        ...(DefaultSettingsPort === settingsPort ? {} : { settingsPort }),
    };
    let made;
    try {
        made = makeConfig(raw, asked.data);
    } catch (e) {
        throw e instanceof ConfigError ? new SetupError(`${asked.config} isn’t the node.json the hub gave you: ${e.message}.`) : e;
    }
    if (!asked.check) {
        mkdirSync(asked.data, { recursive: true, mode: 0o700 });
        if (isNew) {
            mkdirSync(folder, { recursive: true });
            const why = await whyNotFolder(folder, { files: [file], dataDir: asked.data, home: asked.home ?? homedir() });
            if (why) {
                throw new SetupError(`${folder}: ${why}`);
            }
        }
        writeFileSync(join(asked.data, 'node-token.txt'), `${token}\n`, { mode: 0o600 });
        writeFileSync(join(asked.data, 'drive.txt'), asked.drive ? `${asked.drive.toUpperCase()}\n${folder}\n` : '');
        //  last, and whole: with it there, the node is set up
        writeFileSync(`${file}.new`, `${JSON.stringify(raw, null, 4)}\n`);
        renameSync(`${file}.new`, file);
    }
    return { name: made.name, domain: made.domain, folder, settingsPort };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    const { values: v } = parseArgs({
        options: {
            data: { type: 'string' }, config: { type: 'string' }, token: { type: 'string' }, folder: { type: 'string' },
            drive: { type: 'string' }, check: { type: 'boolean' }, say: { type: 'string' },
        },
    });
    //  (a byte order mark, by which the installer knows it for UTF-8)
    const say = (text: string) => (v.say ? writeFileSync(v.say, `\uFEFF${text}`) : console.log(text));
    try {
        if (!v.data || !v.config || !v.token || !v.folder) {
            throw new SetupError('Give --data, --config, --token and --folder.');
        }
        const done = await setUp({ data: resolve(v.data), config: v.config, token: v.token, folder: v.folder, drive: v.drive || undefined, check: v.check });
        say(`${done.name} on ${done.domain}`);
    } catch (e) {
        say(e instanceof SetupError ? e.message : `It couldn’t be set up: ${(e as Error).message}`);
        process.exitCode = 1;
    }
}
