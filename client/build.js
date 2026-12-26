//  Makes the client's folder, ready to run: Electron as published, with
//  src/ in it. Built away from this repo (a few hundred megabytes, and the
//  repo may be in a synced folder): node build.js [FOLDER], by default
//  D:\Cyberspace\client-build. Nothing is signed or installed yet.

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

//  the version, and npm's own hash of its package (its installer then checks
//  the program it downloads against the hashes in that package)
const Electron = '45.8.2';
const Hash = 'sha512-m8Nk0X0bvjDBzMiFaOAW55ZuL/Bd8E76RpWfKCLDnQSNck+pVjAVybLfSAd5ju6boPpZsetOKpTs/7/RND9mTQ==';

const here = dirname(fileURLToPath(import.meta.url));
const to = resolve(process.argv[2] || 'D:\\Cyberspace\\client-build');
const tools = join(to, `electron-${Electron}`);
const made = join(to, 'Cyberclient');
const run = (file, args) => execFileSync(process.execPath, [file, ...args], { cwd: tools, stdio: 'inherit' });

const pack = join(tools, 'node_modules', 'electron');
if (!existsSync(join(pack, 'dist', 'electron.exe'))) {
    mkdirSync(tools, { recursive: true });
    writeFileSync(join(tools, 'package.json'), JSON.stringify({ private: true }));
    run(join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'), ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--save-exact', `electron@${Electron}`]);
    const lock = JSON.parse(readFileSync(join(tools, 'package-lock.json'), 'utf8'));
    if (lock.packages['node_modules/electron'].integrity !== Hash) {
        throw new Error("Electron's package isn't the one expected");
    }
    run(join(pack, 'install.js'), []);
}

rmSync(made, { recursive: true, force: true });
cpSync(join(pack, 'dist'), made, { recursive: true });
renameSync(join(made, 'electron.exe'), join(made, 'Cyberclient.exe'));
rmSync(join(made, 'resources', 'default_app.asar'), { force: true });
const app = join(made, 'resources', 'app');
mkdirSync(app, { recursive: true });
cpSync(join(here, 'src'), join(app, 'src'), { recursive: true });
cpSync(join(here, 'package.json'), join(app, 'package.json'));
console.log(`Made: ${join(made, 'Cyberclient.exe')}`);
