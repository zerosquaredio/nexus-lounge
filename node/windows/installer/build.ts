//  Makes the node's installer for Windows (plan H55), on Windows:
//
//    node windows/installer/build.ts --inno DIR [--out DIR]
//
//  DIR holds Inno Setup (ISCC.exe; its own installer makes a portable copy
//  with /PORTABLE=1). Node.js comes from nodejs.org, held to the hash below;
//  the launcher is made with the compiler that is part of Windows.

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const NodeVersion = '24.24.0';
//  nodejs.org/dist/vX/SHASUMS256.txt, node-vX-win-x64.zip
const NodeSha256 = '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc';

const { values: v } = parseArgs({ options: { inno: { type: 'string' }, out: { type: 'string' } } });
const here = import.meta.dirname;
const root = resolve(here, '../..');
const out = resolve(v.out ?? join(process.env.LOCALAPPDATA ?? homedir(), 'cyberspace-node-build'));
const iscc = join(resolve(v.inno ?? join(out, 'inno')), 'ISCC.exe');
const csc = join(process.env.WINDIR ?? 'C:/Windows', 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
for (const f of [iscc, csc]) {
    if (!existsSync(f)) {
        throw new Error(`there's no ${f}`);
    }
}
const run = (what: string, args: string[]) => execFileSync(what, args, { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true, maxBuffer: 1 << 26 });

const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string };
const zipName = `node-v${NodeVersion}-win-x64`;
const zip = join(out, `${zipName}.zip`);
mkdirSync(out, { recursive: true });
if (!existsSync(zip)) {
    const r = await fetch(`https://nodejs.org/dist/v${NodeVersion}/${zipName}.zip`);
    if (!r.ok) {
        throw new Error(`nodejs.org answered ${r.status}`);
    }
    writeFileSync(zip, Buffer.from(await r.arrayBuffer()));
}
const sha = createHash('sha256').update(readFileSync(zip)).digest('hex');
if (sha !== NodeSha256) {
    throw new Error(`${zip} isn't Node.js ${NodeVersion}: its SHA-256 is ${sha}`);
}

//  what's installed: Node.js, the node's program, and its launcher
const stage = join(out, 'stage');
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage);
run('C:/Windows/System32/tar.exe', ['-xf', zip, '-C', stage, '--strip-components', '1', `${zipName}/node.exe`, `${zipName}/LICENSE`]);
cpSync(join(stage, 'LICENSE'), join(stage, 'NODEJS-LICENSE.txt'));
rmSync(join(stage, 'LICENSE'));
cpSync(join(root, 'src'), join(stage, 'src'), { recursive: true });
cpSync(join(root, 'package.json'), join(stage, 'package.json'));
cpSync(resolve(root, '../LICENSE'), join(stage, 'LICENSE.txt'));
const info = join(out, 'Version.cs');
writeFileSync(info, `[assembly: System.Reflection.AssemblyVersion("${version}.0")]\r\n[assembly: System.Reflection.AssemblyFileVersion("${version}.0")]\r\n`);
run(csc, [
    '/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/warnaserror+',
    `/win32icon:${join(here, 'node.ico')}`, `/win32manifest:${join(here, 'launcher.manifest')}`,
    '/r:System.dll', '/r:System.Drawing.dll', '/r:System.Windows.Forms.dll',
    `/out:${join(stage, 'CyberspaceNode.exe')}`, join(here, 'Launcher.cs'), info,
]);
run(iscc, ['/Qp', `/DStage=${stage}`, `/DOut=${out}`, `/DVersion=${version}`, join(here, 'node.iss')]);
const made = join(out, `CyberspaceNodeSetup-${version}.exe`);
const bytes = readFileSync(made);
console.log(`${made}\n${(bytes.length / 1024 / 1024).toFixed(1)} MB, SHA-256 ${createHash('sha256').update(bytes).digest('hex')}`);
