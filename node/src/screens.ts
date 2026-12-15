//  Screens whose program runs on this node (resource_node.md §1.2,
//  compute.md §3.1: a resource node runs its owner's programs): the first
//  compute a node does for a room. A screen names a WebAssembly program in
//  one of the node's folders; the node runs it as the hub runs live
//  objects' programs (run/, a copy of the hub's), each step metered with
//  fuel, in a worker of its own, reaching nothing but its own input. Its
//  values (what the screen shows) go to the hub as soon as they change:
//  the hub asks /_node/screens.json?since=N and is answered once there's
//  something newer, or after a wait. How hard it works (steps a minute,
//  its share of its fuel) goes with them, for the wire's pulses.

import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DefaultStepLimits, runStep, type StepLimits } from './run/program.ts';
import { checkProgram, type CheckedProgram } from './run/wasm_meter.ts';
import type { SiteConfig } from './sites.ts';

//  how soon and how late a program may ask to run again, in seconds
export const MinWake = 2;
export const MaxWake = 3600;
//  steps a program gets when it doesn't ask
export const DefaultWake = 30;
//  how long the hub's question is held, at most
export const MaxWaitMs = 20_000;
//  the time over which how hard it works is measured
export const ComputeWindowMs = 60_000;
//  a screen program's limits on a node: the hub's, with less fuel
export const ScreenLimits: StepLimits = { ...DefaultStepLimits, fuel: 20_000_000, fetches: 0 };

interface Running {
    name: string;
    program: CheckedProgram | null;
    problem: string | null;
    words: string[];
    state: unknown;
    values: Record<string, unknown> | null;
    //  each step's time and fuel, in the window
    steps: { at: number; fuel: number }[];
    //  its steps and fuel since the node started
    total: { steps: number; fuel: number };
    timer: NodeJS.Timeout | null;
}

export class ScreenPrograms {
    private running = new Map<string, Running>();
    private seq = 0;
    private waiting: (() => void)[] = [];
    private now: () => number;
    private log: (line: string) => void;
    private stateFile: string;
    private stopped = false;

    private screens: SiteConfig[];
    private folders: { name: string; path: string }[];

    constructor(
        screens: SiteConfig[],
        folders: { name: string; path: string }[],
        dataDir: string,
        opts: { now?: () => number; log?: (line: string) => void; limits?: StepLimits } = {}
    ) {
        this.screens = screens;
        this.folders = folders;
        this.now = opts.now ?? Date.now;
        this.log = opts.log ?? (() => {});
        this.stateFile = join(dataDir, 'screens.json');
        this.limits = opts.limits ?? ScreenLimits;
    }

    private limits: StepLimits;

    //  Each screen's program read, checked and started, from where they left off
    async start(): Promise<void> {
        let kept: Record<string, unknown> = {};
        try {
            kept = JSON.parse(await readFile(this.stateFile, 'utf8')) as Record<string, unknown>;
        } catch {
            kept = {};
        }
        for (const s of this.screens) {
            if ('screen' !== s.kind || !s.program) {
                continue;
            }
            const r: Running = { name: s.name, program: null, problem: null, words: s.words ?? [], state: kept[s.name] ?? null, values: null, steps: [], total: { steps: 0, fuel: 0 }, timer: null };
            this.running.set(s.name, r);
            const [folder, ...rest] = s.program.split('/');
            const at = this.folders.find(f => f.name === folder);
            try {
                if (!at) {
                    throw new Error(`no folder named ${folder}`);
                }
                r.program = checkProgram(new Uint8Array(await readFile(join(at.path, ...rest))));
            } catch (e) {
                r.problem = (e as Error).message.slice(0, 200);
                this.log(`screen ${s.name}: its program can't be run: ${r.problem}`);
                continue;
            }
            void this.step(r);
        }
    }

    stop(): void {
        this.stopped = true;
        for (const r of this.running.values()) {
            if (r.timer) {
                clearTimeout(r.timer);
            }
        }
        this.waiting.splice(0).forEach(w => w());
    }

    //  One step of |r|'s program, then the next when it asks
    async step(r: Running): Promise<void> {
        if (this.stopped || !r.program) {
            return;
        }
        const result = await runStep(
            r.program,
            { input: { words: r.words }, state: r.state, replies: [], time: new Date(this.now()).toISOString() },
            { allowedHosts: [], limits: this.limits }
        );
        const at = this.now();
        r.steps = r.steps.filter(x => at - x.at < ComputeWindowMs);
        r.steps.push({ at, fuel: result.fuelUsed });
        r.total.steps++;
        r.total.fuel += result.fuelUsed;
        let wake = DefaultWake;
        if (result.ok) {
            if (result.values) {
                r.values = result.values;
            }
            if (undefined !== result.keep) {
                r.state = result.keep;
                await this.keepState();
            }
            r.problem = null;
            if (undefined !== result.wake && result.wake > 0) {
                wake = Math.min(MaxWake, Math.max(MinWake, result.wake));
            }
        } else {
            r.problem = `${result.reason}: ${result.message}`.slice(0, 200);
            this.log(`screen ${r.name}: ${r.problem}`);
            wake = 60;
        }
        this.changed();
        if (!this.stopped) {
            r.timer = setTimeout(() => void this.step(r), wake * 1000);
            r.timer.unref?.();
        }
    }

    private async keepState(): Promise<void> {
        const all: Record<string, unknown> = {};
        for (const r of this.running.values()) {
            all[r.name] = r.state;
        }
        try {
            await writeFile(this.stateFile, JSON.stringify(all));
        } catch (e) {
            this.log(`screens: couldn't keep their state: ${(e as Error).message}`);
        }
    }

    private changed(): void {
        this.seq++;
        this.waiting.splice(0).forEach(w => w());
    }

    //  What the hub reads: each screen's values, and how hard its program
    //  works: steps in the last minute, and the share of its fuel each used
    list(): { seq: number; screens: object[] } {
        const at = this.now();
        return {
            seq: this.seq,
            screens: [...this.running.values()].map(r => {
                const recent = r.steps.filter(x => at - x.at < ComputeWindowMs);
                const share = recent.length ? recent.reduce((a, x) => a + x.fuel, 0) / recent.length / this.limits.fuel : 0;
                return {
                    name: r.name,
                    values: r.values,
                    problem: r.problem,
                    compute: { steps: recent.length, share: Math.round(share * 10000) / 10000, totalSteps: r.total.steps, totalFuel: r.total.fuel },
                };
            }),
        };
    }

    //  The list once it's newer than |since|, or after |waitMs|
    async after(since: number, waitMs: number): Promise<{ seq: number; screens: object[] }> {
        if (this.seq <= since && !this.stopped) {
            await new Promise<void>(resolve => {
                const t = setTimeout(done, Math.min(MaxWaitMs, Math.max(0, waitMs)));
                function done() {
                    clearTimeout(t);
                    resolve();
                }
                this.waiting.push(done);
            });
        }
        return this.list();
    }
}
