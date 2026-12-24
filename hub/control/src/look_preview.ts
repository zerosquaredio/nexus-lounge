//  The preview page (build_asset_levels.md decision 11, step 3): a look
//  as this hub would take it and draw it at each 3D level, before anyone
//  meets it in the world. Two ways in:
//
//  - a file tried: a .glb a builder or a board's sysop sends, checked as a
//    board's file is, measured against this hub's budgets, and the hub's
//    own `3d-low` copy made of it as it would be (hub_cuts.ts, in the same
//    worker, under the same limit on time). Kept in memory, for the one who
//    sent it, for half an hour; never served to anyone else, never put in
//    the world.
//  - a board's look the hub keeps: the file it serves and the low version
//    a viewer at Low gets (the board's own `3d-low`, or the hub's copy).
//
//  The page draws both with the hub's own viewer code (web/look_preview.js,
//  model_load.js), one camera turning both, with what the hub makes of
//  each: refused and why, within or over each level's budget, the copy
//  made, light enough already, or failed and why.

import { randomBytes } from 'node:crypto';
import type { CutFigures } from './cutdown.ts';
import { budgetForLevel, checkGlb, hubCopyBudget, type ModelFigures } from './gltf.ts';
import { cutInWorker, type Cutter } from './hub_cuts.ts';
import { checkHere, type ModelCheck } from './model_check.ts';
import { esc } from './html.ts';
import { StageStyle } from './model_files.ts';
import { LevelNames, modelBytes, overBudget, type LevelBudgets, type LookClass } from './levels.ts';

export const PreviewPath = '/looks/preview';
export const PreviewFilePath = '/looks/preview/file/';

//  what the hub makes of one look, as the page shows it
export interface PreviewReport {
    id: string;
    cls: LookClass;
    //  as given: refused, or taken and measured
    original: { url: string; figures: ModelFigures; over3d: string[]; over3dLow: string[] } | { refused: string };
    //  what a viewer at Low draws
    low:
        | { url: string; figures: ModelFigures; by: 'hub' | 'maker'; cut?: CutFigures; seconds?: number }
        | { fits: true } //  light enough already: the look itself at every Detail
        | { waiting: true } //  the hub's copy, asked for, not made yet
        | { failed: string }
        | { none: string }; //  none made, and why (refused, filling off)
}

const KeepMs = 30 * 60_000;
//  the most tried files held at once, all people together; the oldest goes
const MaxHeld = 8;
//  the most waiting their turn to be cut
const MaxWaiting = 4;

interface Held {
    did: string;
    at: number;
    original: Buffer | null;
    low: Buffer | null;
    report: PreviewReport;
}

export interface LookPreviewDeps {
    budgets: () => LevelBudgets;
    fill: () => { enabled: boolean; seconds: number };
    cut?: Cutter;
    //  the model checker (model_check.ts); on this thread, if none
    check?: ModelCheck;
    now?: () => number;
}

const figuresOf = (body: Buffer, budget: Parameters<typeof checkGlb>[1]): ModelFigures => checkGlb(body, budget).measured;

export class LookPreviews {
    private readonly deps: LookPreviewDeps;
    private readonly held = new Map<string, Held>();
    private turn: Promise<unknown> = Promise.resolve();
    private waiting = 0;

    constructor(deps: LookPreviewDeps) {
        this.deps = deps;
    }

    private now(): number {
        return this.deps.now?.() ?? Date.now();
    }

    private sweep(): void {
        const now = this.now();
        for (const [id, h] of this.held) {
            if (now - h.at > KeepMs) {
                this.held.delete(id);
            }
        }
        while (this.held.size > MaxHeld) {
            this.held.delete(this.held.keys().next().value!);
        }
    }

    //  A file |did| tries, as a look of class |cls|: what the hub makes of
    //  it. Null when too many are waiting for their turn
    async tryFile(did: string, body: Buffer, cls: LookClass): Promise<PreviewReport | null> {
        if (this.waiting >= MaxWaiting) {
            return null;
        }
        const id = randomBytes(9).toString('base64url');
        const budgets = this.deps.budgets();
        const url = (which: string) => `${PreviewFilePath}${id}/${which}`;
        let original: Buffer | null = null;
        let report: PreviewReport;
        try {
            const checked = await (this.deps.check ?? checkHere)(body, budgetForLevel('3d', modelBytes(budgets, '3d')));
            original = checked.cleaned;
            const m = checked.measured;
            const side = { triangles: m.triangles, textureSide: m.maxTextureSide };
            report = {
                id,
                cls,
                original: { url: url('original'), figures: m, over3d: overBudget(budgets, '3d', cls, side), over3dLow: overBudget(budgets, '3d-low', cls, side) },
                low: { none: '' },
            };
        } catch (e) {
            report = { id, cls, original: { refused: (e as Error).message }, low: { none: 'the hub would not take the file, so it makes no copy' } };
        }
        let low: Buffer | null = null;
        if (original) {
            if (!this.deps.fill().enabled) {
                report.low = { none: "this hub doesn't make lighter copies (its admin's setting): Low draws the look itself" };
            } else {
                const b = budgets['3d-low'];
                const target = { triangles: b[cls], textureSide: b.textureSide, drawCalls: budgetForLevel('3d-low', b.fileBytes).drawCalls };
                //  one at a time, the hub over: each waits for the one before
                this.waiting++;
                const mine = this.turn.then(async () => {
                    const started = this.now();
                    const made = await (this.deps.cut ?? cutInWorker)(original!, target, this.deps.fill().seconds * 1000);
                    return { made, seconds: (this.now() - started) / 1000 };
                });
                this.turn = mine.catch(() => {});
                try {
                    const { made, seconds } = await mine;
                    if ('fits' in made) {
                        report.low = { fits: true };
                    } else if ('error' in made) {
                        report.low = { failed: made.error };
                    } else {
                        try {
                            const checked = await (this.deps.check ?? checkHere)(made.glb, hubCopyBudget('3d-low', b.fileBytes));
                            low = checked.cleaned;
                            report.low = { url: url('low'), figures: checked.measured, by: 'hub', cut: made.figures, seconds: Math.round(seconds * 10) / 10 };
                        } catch (e) {
                            report.low = { failed: `its copy didn't pass the check: ${(e as Error).message}` };
                        }
                    }
                } finally {
                    this.waiting--;
                }
            }
        }
        this.held.set(id, { did, at: this.now(), original, low, report });
        this.sweep();
        return report;
    }

    //  A tried file's model, to |did| only
    file(did: string, id: string, which: string): Buffer | null {
        this.sweep();
        const h = this.held.get(id);
        if (!h || h.did !== did) {
            return null;
        }
        return 'original' === which ? h.original : 'low' === which ? h.low : null;
    }
}

//  What the hub makes of a board's look it keeps: |look|, the file it
//  serves, and |low|, the lighter one a viewer at Low gets, if any; else
//  how it stands with the hub's copy
export function boardReport(
    budgets: LevelBudgets,
    cls: LookClass,
    look: { url: string; body: Buffer },
    low: { url: string; body: Buffer; by: 'hub' | 'maker' } | null,
    state: 'made' | 'fits' | 'failed' | 'waiting' | null
): PreviewReport {
    const m = figuresOf(look.body, hubCopyBudget('3d', modelBytes(budgets, '3d')));
    const side = { triangles: m.triangles, textureSide: m.maxTextureSide };
    return {
        id: '',
        cls,
        original: { url: look.url, figures: m, over3d: overBudget(budgets, '3d', cls, side), over3dLow: overBudget(budgets, '3d-low', cls, side) },
        low: low
            ? { url: low.url, figures: figuresOf(low.body, hubCopyBudget('3d-low', budgets['3d-low'].fileBytes)), by: low.by }
            : 'fits' === state
              ? { fits: true }
              : 'failed' === state
                ? { failed: 'the hub tried and could not make one (its log says why)' }
                : 'waiting' === state || 'made' === state
                  ? { waiting: true }
                  : { none: "the hub hasn't been asked for one yet: it is, the first time someone meets the look" },
    };
}

const ClassNames: Record<LookClass, string> = { person: 'a person', object: 'an object', room: 'a room' };

//  The page: a form to try a file, the two views, and the report (filled
//  by the script from the JSON, or here for a board's look)
export function previewPageBody(options: { report?: PreviewReport; title?: string; budgets: LevelBudgets; maxBytes: number; boards: { name: string; looks: { slot: string; sha256: string }[] }[] }): string {
    const b = options.budgets;
    const n = (v: number) => v.toLocaleString('en-US');
    const looks = options.boards.flatMap(x => x.looks.map(l => ({ board: x.name, ...l })));
    return `<p><a href="/space">Cyberspace</a> · <a href="/bbs">Your systems</a></p>
<p>See a 3D look as this hub takes it and draws it: as made (${esc(LevelNames['3d'])}), and what a viewer at Low gets (${esc(LevelNames['3d-low'])}): its maker's lighter version, or the copy the hub makes. One camera turns both.</p>
<p class="dim">This hub's budgets: ${esc(LevelNames['3d'])} a person ${n(b['3d'].person)} triangles, an object ${n(b['3d'].object)}, a room ${n(b['3d'].room)}, pictures ${n(b['3d'].textureSide)} a side;
${esc(LevelNames['3d-low'])} ${n(b['3d-low'].person)}, ${n(b['3d-low'].object)} and ${n(b['3d-low'].room)}, pictures ${n(b['3d-low'].textureSide)}.</p>
<h2>Try a file</h2>
<form id="preview-form" class="preview-form">
<label for="preview-file">A model (.glb or a .vrm avatar, up to ${Math.round(options.maxBytes / 1024 / 1024)} MB)</label>
<input type="file" id="preview-file" accept=".glb,.vrm,model/gltf-binary" required>
<label for="preview-class">It's</label>
<select id="preview-class">${(['object', 'person', 'room'] as LookClass[]).map(c => `<option value="${c}">${ClassNames[c]}</option>`).join('')}</select>
<button type="submit">See it</button>
</form>
<p class="dim">Nothing is kept: the file and the copy go after half an hour, and nobody else sees them.</p>
${
    looks.length
        ? `<h2>Your boards' looks</h2><ul>${looks
              .slice(0, 100)
              .map(l => `<li><a href="${PreviewPath}?board=${encodeURIComponent(l.board)}&amp;slot=${encodeURIComponent(l.slot)}">${esc(l.board)}: ${esc(l.slot)}</a></li>`)
              .join('')}</ul>`
        : ''
}
<div id="preview" class="preview" data-report="${options.report ? esc(JSON.stringify(options.report)) : ''}"${options.title ? ` data-title="${esc(options.title)}"` : ''}>
<p id="preview-status" class="notice" role="status"></p>
<div class="preview-bar" hidden>
<button type="button" data-look="front">Front</button> <button type="button" data-look="right">Right</button> <button type="button" data-look="back">Back</button> <button type="button" data-look="left">Left</button> <button type="button" data-look="top">Top</button> <button type="button" data-look="under">Under</button>
<label><input type="checkbox" id="preview-turn"> Turn</label>
<label><input type="checkbox" id="preview-wire"> Wireframe</label>
<label><input type="checkbox" id="preview-light" checked> Soft light (Medium and High)</label>
<label>Moving <select id="preview-anim"><option value="">still</option></select></label>
<label>Height <input type="number" id="preview-height" min="0.1" max="10" step="0.05" placeholder="as made" size="6"> m</label>
<label><input type="checkbox" id="preview-door" checked> Beside a door (2.3 m)</label>
<span id="preview-tall" class="dim" role="status"></span>
</div>
<div class="preview-views" hidden>
<div class="preview-view"><h3>As made</h3><canvas id="preview-a"></canvas><div id="preview-fa" class="preview-figures"></div></div>
<div class="preview-view"><h3>At Low</h3><canvas id="preview-b"></canvas><div id="preview-fb" class="preview-figures"></div></div>
</div>
</div>
<noscript><p class="dim">The preview needs scripts.</p></noscript>
<script type="module" src="/web/look_preview.js"></script>`;
}

export const PreviewStyle = `
.preview-form { display: flex; flex-wrap: wrap; gap: 0.5em; align-items: center; }
.preview-bar { display: flex; flex-wrap: wrap; gap: 0.6em; align-items: center; margin: 0.5em 0; }
.preview-views { display: grid; grid-template-columns: 1fr 1fr; gap: 0.5em; }
.preview-view canvas { width: 100%; height: 420px; display: block; touch-action: none; }
${StageStyle}
.preview-view h3 { margin: 0.3em 0; }
.preview-figures ul { margin: 0.3em 0; padding-left: 1.2em; }
@media (max-width: 700px) { .preview-views { grid-template-columns: 1fr; } .preview-view canvas { height: 300px; } }
`;
