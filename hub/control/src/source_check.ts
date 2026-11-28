//  Checking that a program's source builds into the module the hub runs
//  (build spec of the source check; compute spec §2.6). The admin asks for
//  it while vetting a program (hubctl program check): the hub builds the
//  kept source as its manifest's "build" says, with a compiler the hub has,
//  and compares the hash with the module's. The result is kept beside the
//  programs (board-objects/checks.json), named by the module, the source's
//  files and the compiler, so it holds until any of them changes; the
//  object's page shows it.
//
//  The build runs in a process of its own (source_build_worker.ts) under
//  Node's permission model: it reads only the compilers' files and the
//  worker, writes nothing, starts nothing, and is killed after its time.
//  Its files come from memory and its module goes back the same way. What
//  it builds is only hashed, never run. Node's model doesn't limit the
//  network, so nothing of the source's is ever run as JavaScript: only the
//  compiler's own options are taken (no plugins, no config files), and only
//  source files the compiler reads as source.

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

//  An option: how many words follow it, and what they may be
type Option = { takes: 0 } | { takes: 1; value: RegExp };

interface Compiler {
    //  the URL of its API, for the worker to import
    api: string;
    //  what its source files' names end with
    extension: string;
    options: Record<string, Option>;
    //  options written as one word (-O3), by pattern
    words: RegExp[];
}

const flag: Option = { takes: 0 };
const number = (max: number): Option => ({ takes: 1, value: new RegExp(`^(0|[1-9][0-9]{0,${String(max).length - 1}})$`) });
const oneOf = (...words: string[]): Option => ({ takes: 1, value: new RegExp(`^(${words.join('|')})$`) });
const Name = /^[A-Za-z_$][A-Za-z0-9_$.]{0,99}$/;

//  The compilers the hub has (installed from its lockfile, each at one
//  version), and the options each may be given: what changes the module,
//  never what reads or writes other files or loads code
export const Compilers: Record<string, Compiler> = {
    'assemblyscript@0.28.20': {
        api: import.meta.resolve('assemblyscript/asc'),
        extension: '.ts',
        words: [/^-O[0-3]?[sz]?$/],
        options: {
            '--optimize': flag,
            '--optimizeLevel': number(3),
            '--shrinkLevel': number(2),
            '--converge': flag,
            '--noAssert': flag,
            '--uncheckedBehavior': oneOf('default', 'never', 'always'),
            '--runtime': oneOf('incremental', 'minimal', 'stub'),
            '--exportRuntime': flag,
            '--initialMemory': number(65536),
            '--maximumMemory': number(65536),
            '--sharedMemory': flag,
            '--zeroFilledMemory': flag,
            '--importMemory': flag,
            '--noExportMemory': flag,
            '--stackSize': number(1 << 24),
            '--lowMemoryLimit': number(1 << 24),
            '--memoryBase': number(1 << 24),
            '--tableBase': number(1 << 24),
            '--importTable': flag,
            '--exportTable': flag,
            '--exportStart': { takes: 1, value: Name },
            '--noUnsafe': flag,
            '--use': { takes: 1, value: /^[A-Za-z_$][A-Za-z0-9_$.]{0,99}=[A-Za-z0-9_$.]{0,100}$/ },
            '--enable': { takes: 1, value: /^[a-z-]{1,40}(,[a-z-]{1,40}){0,20}$/ },
            '--disable': { takes: 1, value: /^[a-z-]{1,40}(,[a-z-]{1,40}){0,20}$/ },
            '--trapMode': oneOf('allow', 'clamp', 'js'),
            '--pedantic': flag,
            '--debug': flag,
        },
    },
};

//  How a program says it's built (its manifest's "build")
export interface Build {
    compiler: string;
    entry: string;
    options: string[];
}

//  Why the hub won't build |build| from files named |names|, or null
export function buildProblem(build: Build, names: string[], allowed: string[]): string | null {
    const compiler = Compilers[build.compiler];
    if (!compiler || !allowed.includes(build.compiler)) {
        const have = allowed.filter(c => Compilers[c]);
        return `it's built with ${build.compiler}, which this hub doesn't have (it has ${have.join(', ') || 'none'})`;
    }
    if (!names.includes(build.entry)) {
        return `it starts from ${build.entry}, which isn't one of its source files`;
    }
    const other = names.find(n => !n.endsWith(compiler.extension));
    if (other) {
        return `its source file ${other} isn't one ${build.compiler} builds (${compiler.extension})`;
    }
    for (let i = 0; i < build.options.length; i++) {
        const word = build.options[i]!;
        if (compiler.words.some(re => re.test(word))) {
            continue;
        }
        const option = compiler.options[word];
        if (!option) {
            return `its option ${word} isn't one this hub takes for ${build.compiler}`;
        }
        if (1 === option.takes) {
            const value = build.options[++i];
            if (undefined === value || !option.value.test(value)) {
                return `its option ${word} needs a value this hub takes, not ${undefined === value ? 'nothing' : value}`;
            }
        }
    }
    return null;
}

export interface BuildLimits {
    ms: number;
    memoryMb: number;
}
export const DefaultBuildLimits: BuildLimits = { ms: 60_000, memoryMb: 512 };

const Worker = join(dirname(fileURLToPath(import.meta.url)), 'source_build_worker.ts');
//  the directory holding the compilers: the hub's own dependencies
const Modules = (() => {
    const asc = fileURLToPath(import.meta.resolve('assemblyscript/asc'));
    return asc.slice(0, asc.lastIndexOf('node_modules') + 'node_modules'.length);
})();
const MaxAnswerBytes = 8 * 1024 * 1024;

//  Build |files| as |build| says, in the worker: the module, or why not
export function buildSource(
    build: Build,
    files: { name: string; text: string }[],
    limits: BuildLimits = DefaultBuildLimits
): Promise<{ module: Buffer } | { error: string }> {
    const compiler = Compilers[build.compiler]!;
    return new Promise(resolve => {
        const child = spawn(
            process.execPath,
            [
                '--permission',
                `--allow-fs-read=${Modules}`,
                `--allow-fs-read=${Worker}`,
                `--max-old-space-size=${limits.memoryMb}`,
                Worker,
            ],
            { stdio: ['pipe', 'pipe', 'ignore'], env: {}, windowsHide: true }
        );
        let out = '';
        let done = false;
        const finish = (answer: { module: Buffer } | { error: string }) => {
            if (!done) {
                done = true;
                clearTimeout(timer);
                child.kill('SIGKILL');
                resolve(answer);
            }
        };
        const timer = setTimeout(
            () => finish({ error: `the build took longer than ${Math.round(limits.ms / 1000)} seconds` }),
            limits.ms
        );
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', (part: string) => {
            out += part;
            if (out.length > MaxAnswerBytes) {
                finish({ error: 'the build gave far more than a module' });
            }
        });
        child.on('error', e => finish({ error: `the build couldn't start: ${e.message}` }));
        child.on('close', code => {
            try {
                const answer = JSON.parse(out) as { module?: string; error?: string };
                if ('string' === typeof answer.module) {
                    return finish({ module: Buffer.from(answer.module, 'base64') });
                }
                return finish({ error: String(answer.error ?? 'it built nothing') });
            } catch {
                return finish({ error: `the build stopped (${code ?? 'killed'}), perhaps out of memory` });
            }
        });
        child.stdin.on('error', () => {});
        child.stdin.end(
            JSON.stringify({
                compiler: compiler.api,
                entry: build.entry,
                options: build.options,
                files: Object.fromEntries(files.map(f => [f.name, f.text])),
            })
        );
    });
}

//  A check's result, kept
export interface SourceCheck {
    module: string; //  the module's hash
    sources: string[]; //  its source files' hashes, in order
    compiler: string;
    at: string;
    result: 'built' | 'differs' | 'failed';
    built?: string; //  the hash of what the build gave, when it differs
    reason?: string; //  why it couldn't be built
}

//  A program, as much as a check needs of it
export interface CheckedFiles {
    sha256: string;
    sources: { name: string; sha256: string }[];
    build?: Build;
}

export class SourceChecks {
    path: string;
    filesDir: string;
    constructor(boardObjectsDir: string) {
        this.path = join(boardObjectsDir, 'checks.json');
        this.filesDir = join(boardObjectsDir, 'files');
    }

    private all(): Record<string, SourceCheck> {
        if (!existsSync(this.path)) {
            return {};
        }
        try {
            return JSON.parse(readFileSync(this.path, 'utf8')) as Record<string, SourceCheck>;
        } catch {
            return {};
        }
    }

    //  The check of |p| as it is now, if there is one: the same module,
    //  source files and compiler
    get(p: CheckedFiles): SourceCheck | null {
        const c = this.all()[p.sha256];
        return c &&
            p.build &&
            c.compiler === p.build.compiler &&
            c.sources.join(',') === p.sources.map(s => s.sha256).join(',')
            ? c
            : null;
    }

    //  Build |p|'s source and keep what came of it. Throws when it can't be
    //  tried at all (no build said, or one the hub won't run)
    async check(
        p: CheckedFiles,
        allowed: string[],
        limits: BuildLimits = DefaultBuildLimits,
        now = () => new Date(),
        //  the source's files, when not kept (a program not yet vetted)
        given?: { name: string; text: string }[]
    ): Promise<SourceCheck> {
        if (!p.build) {
            throw new Error("its manifest doesn't say how it's built (\"build\")");
        }
        const problem = buildProblem(
            p.build,
            p.sources.map(s => s.name),
            allowed
        );
        if (problem) {
            throw new Error(problem);
        }
        const files =
            given ??
            p.sources.map(s => ({
                name: s.name,
                text: readFileSync(join(this.filesDir, s.sha256), 'utf8'),
            }));
        const answer = await buildSource(p.build, files, limits);
        const base = {
            module: p.sha256,
            sources: p.sources.map(s => s.sha256),
            compiler: p.build.compiler,
            at: now().toISOString(),
        };
        let check: SourceCheck;
        if ('error' in answer) {
            check = { ...base, result: 'failed', reason: answer.error };
        } else {
            const built = createHash('sha256').update(answer.module).digest('hex');
            check = built === p.sha256 ? { ...base, result: 'built' } : { ...base, result: 'differs', built };
        }
        const all = this.all();
        all[p.sha256] = check;
        writeFileSync(`${this.path}.new`, JSON.stringify(all, null, 2) + '\n');
        renameSync(`${this.path}.new`, this.path);
        return check;
    }
}
