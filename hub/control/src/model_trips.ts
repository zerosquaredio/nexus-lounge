//  A thing's model taken away to be worked on (in Blender, say) and what's
//  brought back (build_inspect.md §5, step 5). Out: a link of one's own, for a
//  while, to the model as it looks now (model_export.ts), only where its
//  licence lets it be passed on. What comes back is an upload like any other
//  (site_library.ts), in the library under the model's name, "- changed", with
//  its maker's credit kept; the thing is then drawn as it.

import { randomBytes } from 'node:crypto';
import type { MaterialChanges } from './building_materials.ts';
import type { PartedModel, PartsData } from './building_parts.ts';
import type { ExportOrder } from './model_export.ts';
import type { FileCredit, HubLooks, LibraryName, LibraryVariant } from './looks.ts';
import { inOneWorker } from './one_worker.ts';
import { ModelOutPath } from './site_http.ts';

//  how long a link is good for, and the longest one model may take
export const TripMs = 10 * 60_000;
const WorkMs = 90_000;
//  the most waiting to be made at once: one is made at a time
const MostWaiting = 4;

//  what lets a file be passed on, changed or not
const Passes = /^(cc0|cc[ -]?by|cc attribution|public domain|mit\b|apache|unlicense)/i;
export const mayPass = (licence: string | undefined): boolean => !!licence && Passes.test(licence.trim()) && !/\bND\b|no[ -]?deriv/i.test(licence);

//  What's asked to be taken: the thing's model, and how it's changed
export interface Leaving {
    title: string;
    model: PartedModel;
    parts: PartsData | null;
    //  its size box, metres
    size: { x: number; y: number; z: number };
    //  its look from the library, where it has its own
    look?: { name: string; n: number };
    credit?: FileCredit;
}
//  or why it can't be
export const fileNameOf = (title: string): string => `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'model'}.glb`;
export type Left = { url: string; name: string } | { no: 'licence' | 'unknown'; licence?: string };

//  What was changed of a model, in words for its file and its credit
export function changesIn(l: Leaving): string {
    const here = l.parts?.of === l.model.sha256 ? l.parts : null;
    const changed = Object.entries(here?.changed ?? {});
    const name = (n: string): string => l.model.parts.find(p => String(p.n) === n)?.name ?? n;
    const some = (list: string[]): string => `${list.slice(0, 12).join(', ')}${list.length > 12 ? ` and ${list.length - 12} more` : ''}`;
    const those = (which: (c: (typeof changed)[number][1]) => unknown): string => some(changed.filter(([, c]) => which(c)).map(([n]) => name(n)));
    const left = those(c => c.hide || c.gone);
    const moved = those(c => !c.hide && !c.gone && (c.at || c.turn || c.size));
    const stuff = [...new Set([...Object.keys(here?.materials ?? {}), ...changed.flatMap(([, c]) => Object.keys((c.materials ?? {}) as MaterialChanges))])].map(m => l.model.materials.find(x => String(x.m) === m)?.name ?? m);
    return [left && `left out: ${left}`, moved && `moved, turned or sized: ${moved}`, stuff.length && `materials changed: ${some(stuff)}`, 'made the size it is in the world'].filter(Boolean).join('; ');
}

const Changed = ' - changed';
//  the name in the library for what's made of |name|: its own, "- changed",
//  or, those full, "- changed 2" and on
export function changedName(name: string, full: (name: string) => boolean): string {
    const stem = name.toLowerCase().replace(/ - changed( \d+)?$/, '').replace(/[^a-z0-9 -]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^-+/, '') || 'model';
    for (let k = 1; ; k++) {
        const end = `${Changed}${1 === k ? '' : ` ${k}`}`;
        const said = `${stem.slice(0, 40 - end.length).trim()}${end}`;
        if (!full(said)) {
            return said;
        }
    }
}

type Maker = (body: Buffer, order: ExportOrder) => Promise<Buffer>;
export const exportInWorker: Maker = async (body, order) => {
    const m = await inOneWorker<{ glb?: Uint8Array; error?: string }>(new URL('./model_export_worker.ts', import.meta.url), { body, order }, WorkMs, 1024);
    if (!m.glb) {
        throw new Error(m.error ?? 'nothing came of it');
    }
    return Buffer.from(m.glb.buffer, m.glb.byteOffset, m.glb.byteLength);
};

export interface ModelTripsDeps {
    //  a served model's bytes
    read: (sha256: string) => Buffer | null;
    hub: Pick<HubLooks, 'variant'>;
    //  this hub's address, as a file says where it was changed
    site: string;
    now?: () => number;
    log?: (line: string) => void;
    make?: Maker;
}

interface Trip {
    did: string;
    until: number;
    leaving: Leaving;
    made?: Promise<Buffer>;
}

export class ModelTrips {
    private readonly deps: ModelTripsDeps;
    //  by their links' own words; one for each person, their last
    private readonly trips = new Map<string, Trip>();
    private turn: Promise<unknown> = Promise.resolve();
    private waiting = 0;

    constructor(deps: ModelTripsDeps) {
        this.deps = deps;
    }

    private now(): number {
        return this.deps.now?.() ?? Date.now();
    }

    //  the library's own of a look, where it's from there
    libraryOf(l: Leaving): { name: LibraryName; variant: LibraryVariant } | null {
        const found = l.look ? this.deps.hub.variant(l.look.name, l.look.n) : null;
        return found?.variant.sha256 === l.model.sha256 ? found : null;
    }

    //  A link for |did| to take |leaving| by; or why not
    out(did: string, leaving: Leaving): Left {
        const v = this.libraryOf(leaving)?.variant;
        //  (what one made oneself is one's own to take, whatever others may)
        if (!('own' === v?.right && v.by === did) && !mayPass(leaving.model.licence)) {
            return leaving.model.licence ? { no: 'licence', licence: leaving.model.licence } : { no: 'unknown' };
        }
        for (const [token, t] of this.trips) {
            if (t.did === did || t.until < this.now()) {
                this.trips.delete(token);
            }
        }
        const token = randomBytes(18).toString('base64url');
        this.trips.set(token, { did, until: this.now() + TripMs, leaving });
        return { url: `${ModelOutPath}${token}`, name: fileNameOf(leaving.title) };
    }

    //  What |did| has a link for, by its words
    leaving(did: string, token: string): Leaving | null {
        const t = this.trips.get(token);
        return t && t.did === did && t.until >= this.now() ? t.leaving : null;
    }

    //  Its file, made the first time it's asked for; none for a link that
    //  isn't |did|'s, or is over
    async file(did: string, token: string): Promise<Buffer | null> {
        const l = this.leaving(did, token);
        if (!l) {
            return null;
        }
        const t = this.trips.get(token)!;
        if (!t.made) {
            if (this.waiting >= MostWaiting) {
                throw new Error('others are being made just now: try again in a minute');
            }
            this.waiting++;
            const made = this.turn.then(() => this.make(l));
            t.made = made;
            this.turn = made.catch(() => {}).then(() => this.waiting--);
            //  (failed, it may be asked for again; made, it's not kept past its time)
            made.then(
                () => setTimeout(() => this.trips.get(token) === t && this.trips.delete(token), TripMs).unref(),
                () => (t.made = undefined)
            );
        }
        return t.made;
    }

    private async make(l: Leaving): Promise<Buffer> {
        const body = this.deps.read(l.model.sha256);
        if (!body) {
            throw new Error("its file isn't here");
        }
        const here = l.parts?.of === l.model.sha256 ? l.parts : null;
        const c = l.credit;
        const changes = changesIn(l);
        const whose = c ? `${c.text}${c.licence ? ` (${c.licence}${c.licenceUrl ? `, ${c.licenceUrl}` : ''})` : ''}${c.url ? ` ${c.url}` : ''}` : `${l.title}, from ${this.deps.site}`;
        const started = this.now();
        const glb = await (this.deps.make ?? exportInWorker)(body, {
            changed: here?.changed ?? {},
            materials: here?.materials ?? {},
            size: l.size,
            title: l.title,
            credit: `${whose}. Changed on ${this.deps.site}: ${changes}.`,
            about: { title: l.title, ...(c ? { author: c.text } : {}), ...(c?.licence ? { license: c.licence } : {}), ...(c?.url ? { source: c.url } : {}), changes },
        });
        this.deps.log?.(`models: ${l.model.sha256.slice(0, 12)} made ready to take (${glb.length} bytes, ${((this.now() - started) / 1000).toFixed(1)} s)`);
        return glb;
    }
}
