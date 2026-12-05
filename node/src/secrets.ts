//  Where the node keeps a sign-in's tokens (build_resource_nodes_2.md, 2b,
//  decision 7): the system's own key store, through the system's own tool
//  (Windows' DPAPI through PowerShell, the Linux keyring through
//  secret-tool, the macOS keychain through security), or, where there's
//  none, a key file only the node's user can read. A secret never goes on
//  a command line, where other users may see it: it's passed on stdin.

import { spawn } from 'node:child_process';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

//  Runs a program with |input| on its stdin; its exit code and stdout
export type Run = (cmd: string, args: string[], input: string) => Promise<{ code: number; stdout: string }>;

export const run: Run = (cmd, args, input) =>
    new Promise(resolve => {
        let child;
        try {
            child = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
        } catch {
            return resolve({ code: -1, stdout: '' });
        }
        let out = '';
        child.stdout.setEncoding('utf8').on('data', (d: string) => {
            if (out.length < 1_000_000) {
                out += d;
            }
        });
        child.on('error', () => resolve({ code: -1, stdout: '' }));
        child.on('close', code => resolve({ code: code ?? -1, stdout: out }));
        child.stdin.on('error', () => {});
        child.stdin.end(input);
    });

export interface TokenStore {
    //  where it keeps them, for the log
    readonly kind: string;
    get(name: string): Promise<string | null>;
    set(name: string, value: string): Promise<void>;
    delete(name: string): Promise<void>;
}

export class SecretError extends Error {}

const NameRe = /^[a-z0-9-]{1,40}$/;
const Service = 'nexus-cyberspace-node';

function checkName(name: string): void {
    if (!NameRe.test(name)) {
        throw new SecretError(`not a secret's name: ${name}`);
    }
}

async function readOrNull(file: string): Promise<string | null> {
    try {
        return await readFile(file, 'utf8');
    } catch (e) {
        if ('ENOENT' === (e as NodeJS.ErrnoException).code) {
            return null;
        }
        throw e;
    }
}

//  Windows: DPAPI, for the node's own user; the sealed bytes are kept in
//  the node's folder, and only that user, on that machine, can open them
function dpapiScript(verb: 'Protect' | 'Unprotect'): string {
    return (
        "$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;" +
        '$b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim());' +
        `[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${verb}($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser))`
    );
}

export class DpapiStore implements TokenStore {
    readonly kind = 'Windows DPAPI';
    private dir: string;
    private exec: Run;
    constructor(dir: string, exec: Run = run) {
        this.dir = dir;
        this.exec = exec;
    }

    private async call(verb: 'Protect' | 'Unprotect', base64: string): Promise<string> {
        const r = await this.exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', dpapiScript(verb)], base64);
        const out = r.stdout.trim();
        if (0 !== r.code || !/^[A-Za-z0-9+/=]+$/.test(out)) {
            throw new SecretError(`DPAPI couldn't ${verb.toLowerCase()} it`);
        }
        return out;
    }

    async get(name: string): Promise<string | null> {
        checkName(name);
        const sealed = await readOrNull(join(this.dir, `${name}.dpapi`));
        if (null === sealed) {
            return null;
        }
        return Buffer.from(await this.call('Unprotect', sealed.trim()), 'base64').toString('utf8');
    }

    async set(name: string, value: string): Promise<void> {
        checkName(name);
        const sealed = await this.call('Protect', Buffer.from(value, 'utf8').toString('base64'));
        await mkdir(this.dir, { recursive: true, mode: 0o700 });
        await writeFile(join(this.dir, `${name}.dpapi`), sealed, { mode: 0o600 });
    }

    async delete(name: string): Promise<void> {
        checkName(name);
        await rm(join(this.dir, `${name}.dpapi`), { force: true });
    }
}

//  Linux: the keyring (the Secret Service), through secret-tool, which reads
//  the secret from stdin; values kept as hex
export class KeyringStore implements TokenStore {
    readonly kind = 'the keyring (secret-tool)';
    private exec: Run;
    constructor(exec: Run = run) {
        this.exec = exec;
    }

    async get(name: string): Promise<string | null> {
        checkName(name);
        const r = await this.exec('secret-tool', ['lookup', 'service', Service, 'account', name], '');
        const out = r.stdout.trim();
        return 0 === r.code && /^([0-9a-f]{2})+$/.test(out) ? Buffer.from(out, 'hex').toString('utf8') : null;
    }

    async set(name: string, value: string): Promise<void> {
        checkName(name);
        const r = await this.exec(
            'secret-tool',
            ['store', '--label', `Cyberspace node: ${name}`, 'service', Service, 'account', name],
            Buffer.from(value, 'utf8').toString('hex')
        );
        if (0 !== r.code) {
            throw new SecretError("the keyring wouldn't keep it");
        }
    }

    async delete(name: string): Promise<void> {
        checkName(name);
        await this.exec('secret-tool', ['clear', 'service', Service, 'account', name], '');
    }
}

//  macOS: the login keychain, through security; adding is done in its
//  interactive mode, reading the command from stdin, so the secret is never
//  an argument; values kept as hex
export class KeychainStore implements TokenStore {
    readonly kind = 'the macOS keychain';
    private exec: Run;
    constructor(exec: Run = run) {
        this.exec = exec;
    }

    async get(name: string): Promise<string | null> {
        checkName(name);
        const r = await this.exec('security', ['find-generic-password', '-s', Service, '-a', name, '-w'], '');
        const out = r.stdout.trim();
        return 0 === r.code && /^([0-9a-f]{2})+$/.test(out) ? Buffer.from(out, 'hex').toString('utf8') : null;
    }

    async set(name: string, value: string): Promise<void> {
        checkName(name);
        const hex = Buffer.from(value, 'utf8').toString('hex');
        const r = await this.exec('security', ['-i'], `add-generic-password -U -s ${Service} -a ${name} -w ${hex}\n`);
        if (0 !== r.code || !(await this.get(name))) {
            throw new SecretError("the keychain wouldn't keep it");
        }
    }

    async delete(name: string): Promise<void> {
        checkName(name);
        await this.exec('security', ['delete-generic-password', '-s', Service, '-a', name], '');
    }
}

//  Anywhere else: AES-256-GCM, with a key in a file only the node's user
//  can read (made on first use)
export class KeyFileStore implements TokenStore {
    readonly kind = 'a key file';
    private dir: string;
    constructor(dir: string) {
        this.dir = dir;
    }

    private async key(): Promise<Buffer> {
        const file = join(this.dir, 'key');
        const old = await readFile(file).catch(() => null);
        if (old && 32 === old.length) {
            return old;
        }
        await mkdir(this.dir, { recursive: true, mode: 0o700 });
        const key = randomBytes(32);
        await writeFile(file, key, { mode: 0o600 });
        return key;
    }

    async get(name: string): Promise<string | null> {
        checkName(name);
        const sealed = await readOrNull(join(this.dir, `${name}.sealed`));
        if (null === sealed) {
            return null;
        }
        const b = Buffer.from(sealed.trim(), 'base64');
        if (b.length < 29) {
            throw new SecretError(`${name}'s sealed file is damaged`);
        }
        try {
            const d = createDecipheriv('aes-256-gcm', await this.key(), b.subarray(0, 12));
            d.setAuthTag(b.subarray(12, 28));
            return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
        } catch {
            throw new SecretError(`${name} can't be opened with the key file`);
        }
    }

    async set(name: string, value: string): Promise<void> {
        checkName(name);
        const key = await this.key();
        const iv = randomBytes(12);
        const c = createCipheriv('aes-256-gcm', key, iv);
        const body = Buffer.concat([c.update(value, 'utf8'), c.final()]);
        await writeFile(join(this.dir, `${name}.sealed`), Buffer.concat([iv, c.getAuthTag(), body]).toString('base64'), {
            mode: 0o600,
        });
    }

    async delete(name: string): Promise<void> {
        checkName(name);
        await rm(join(this.dir, `${name}.sealed`), { force: true });
    }
}

//  The system's key store if its tool is there and works (tried with a
//  throwaway secret), the key file if not
export async function openTokenStore(
    dir: string,
    opts: { platform?: NodeJS.Platform; exec?: Run } = {}
): Promise<TokenStore> {
    const platform = opts.platform ?? process.platform;
    const exec = opts.exec ?? run;
    const system: TokenStore | null =
        'win32' === platform
            ? new DpapiStore(dir, exec)
            : 'linux' === platform
              ? new KeyringStore(exec)
              : 'darwin' === platform
                ? new KeychainStore(exec)
                : null;
    if (system) {
        try {
            const probe = randomBytes(8).toString('hex');
            await system.set('probe', probe);
            const back = await system.get('probe');
            await system.delete('probe');
            if (back === probe) {
                return system;
            }
        } catch {
            //  the key file, below
        }
    }
    return new KeyFileStore(dir);
}
