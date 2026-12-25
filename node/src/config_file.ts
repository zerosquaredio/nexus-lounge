//  The node's config file, changed by its settings page (plan H55): only the
//  parts a change is about, with whatever else the owner wrote kept as it
//  was. The file is read again for each change, so one made by hand meanwhile
//  isn't lost; what would result is checked as at start before anything is
//  written; and the file as it was is kept beside it (node.json.last), to go
//  back to.

import { copyFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { ConfigError, makeConfig, type NodeConfig } from './config.ts';

export type RawConfig = Record<string, unknown>;

export class ConfigFile {
    readonly file: string;

    constructor(file: string) {
        this.file = resolve(file);
    }

    private get last(): string {
        return `${this.file}.last`;
    }

    private parse(file: string): RawConfig {
        let raw: unknown;
        try {
            raw = JSON.parse(readFileSync(file, 'utf8'));
        } catch (e) {
            throw new ConfigError(`can't read ${file}: ${(e as Error).message}`);
        }
        if (!raw || 'object' !== typeof raw || Array.isArray(raw)) {
            throw new ConfigError(`${file} isn't a node's config`);
        }
        return raw as RawConfig;
    }

    raw(): RawConfig {
        return this.parse(this.file);
    }

    read(): NodeConfig {
        return makeConfig(this.raw(), dirname(this.file));
    }

    //  The file with |edit| made to it, written if it's a config a node would
    //  start with; what it now says
    change(edit: (raw: RawConfig) => void): NodeConfig {
        const raw = this.raw();
        edit(raw);
        return this.write(raw);
    }

    get canUndo(): boolean {
        return existsSync(this.last);
    }

    //  The file as it was before the last change (which undoing again redoes)
    undo(): NodeConfig {
        return this.write(this.parse(this.last));
    }

    private write(raw: RawConfig): NodeConfig {
        const next = makeConfig(raw, dirname(this.file));
        const fresh = `${this.file}.new`;
        writeFileSync(fresh, `${JSON.stringify(raw, null, 4)}\n`);
        copyFileSync(this.file, this.last);
        //  put in place whole, so the file is never half written
        renameSync(fresh, this.file);
        return next;
    }
}

//  What a running node takes up without starting again; the rest is read
//  only when it starts
const Live = ['folders', 'rules', 'inbox', 'receiveBytes', 'compute'] as const satisfies readonly (keyof NodeConfig)[];

//  |config|, which the running node's parts share, given what |next| says of those
export function takeUp(config: NodeConfig, next: NodeConfig): void {
    for (const key of Live) {
        if (undefined === next[key]) {
            delete (config as Partial<NodeConfig>)[key];
        } else {
            Object.assign(config, { [key]: next[key] });
        }
    }
}

//  What differs in |next|: what can be taken up now, and what waits for a start
export function differences(config: NodeConfig, next: NodeConfig): { live: string[]; restart: string[] } {
    const keys = [...new Set([...Object.keys(config), ...Object.keys(next)])] as (keyof NodeConfig)[];
    const differ = keys.filter(k => !isDeepStrictEqual(config[k], next[k]));
    const isLive = (k: string) => (Live as readonly string[]).includes(k);
    return { live: differ.filter(isLive), restart: differ.filter(k => !isLive(k)) };
}
