//  Looks at every level (build_asset_levels.md, H35): the levels a look can
//  be made for, how each file says which it is and how it was made, and
//  each level's budget.
//
//  Decision 3 (revised 2026-12-12): the levels are the ways of seeing
//  (text, ANSI, the map, 3D), plus one optional 3D version made by hand
//  for small devices, `3d-low`, where cutting a model down by machine
//  would spoil it. How much a 3D view draws (Low, Medium, High) is the
//  viewer's setting, not a level: it draws `3d` as made, or cut down, or
//  `3d-low` where there is one. Decision 5: the levels fall into three
//  families, and only within one can a lower level be drawn from a
//  higher. Decision 6: a file's `level` and `made`; one without a level
//  is read as its kind's usual level, one without `made` as made by hand.
//  Decision 8: the budgets, the admin's.

export const Levels = ['text', 'ansi', 'map', '3d-low', '3d'] as const;
export type Level = (typeof Levels)[number];
export const ThreeDLevels = ['3d-low', '3d'] as const;
export type ThreeDLevel = (typeof ThreeDLevels)[number];

//  how a file was made at its level: by a person, or drafted by a tool and
//  looked over by its author. What the hub makes itself is the hub's, and
//  never said so in a manifest
export const Mades = ['hand', 'checked'] as const;
export type Made = (typeof Mades)[number];

export type Family = 'words' | 'flat' | '3d';
export function familyOf(level: Level): Family {
    return 'text' === level ? 'words' : 'ansi' === level || 'map' === level ? 'flat' : '3d';
}

export function isLevel(v: unknown): v is Level {
    return 'string' === typeof v && (Levels as readonly string[]).includes(v);
}

//  The levels a file of |kind| may be made for: a model's are the 3D ones;
//  a picture's the map's (an icon, a sprite sheet) and the 3D ones (a
//  texture for a floor or a wall); ANSI's, ANSI. Sounds, programs and the
//  rest have no level: they serve every view alike
export function levelsFor(kind: string): readonly Level[] {
    return 'model' === kind ? ThreeDLevels : 'picture' === kind ? ['map', ...ThreeDLevels] : 'ansi' === kind ? ['ansi'] : [];
}

//  A file's level where it says none (decision 6): its kind's usual one.
//  A model is 3D's one version; a floor's or a wall's picture a texture,
//  so 3D's too; any other picture the map's
export function defaultLevel(kind: string, slot?: string | null): Level | null {
    if ('model' === kind) {
        return '3d';
    }
    if ('picture' === kind) {
        return 'floor' === slot || 'wall' === slot ? '3d' : 'map';
    }
    return 'ansi' === kind ? 'ansi' : null;
}

//  What a file says of its level and how it was made, read as decision 6
//  says: its level where it gives one its kind may be, else its kind's
//  default (null: a level unknown here, so a later hub's, kept but not
//  drawn); made, "hand" unless it says "checked"
export function levelOfFile(f: { level?: unknown; made?: unknown }, kind: string, slot?: string | null): { level: Level | null; made: Made; said: boolean } {
    const said = undefined !== f.level;
    const level = said ? (isLevel(f.level) && levelsFor(kind).includes(f.level) ? f.level : null) : defaultLevel(kind, slot);
    return { level, made: 'checked' === f.made ? 'checked' : 'hand', said };
}

//  What a look is, for its budget (decision 8): a person (people's looks,
//  mobs), a room (a room's shell), or an object (everything else)
export type LookClass = 'person' | 'object' | 'room';
export function classOfSlot(slot: string | null | undefined): LookClass {
    return 'person' === slot || 'mob' === slot ? 'person' : 'room' === slot ? 'room' : 'object';
}

//  Each 3D level's budget (decision 8): triangles by class, the longest
//  side of any texture, and a model file's bytes (refused over it, as a
//  file over the hub's limit is; the others reported, not refused).
//  A model's bytes are mostly its textures: one 2048 texture is 1 to 3 MB,
//  a realistic material three or four of them; geometry 30 to 40 bytes a
//  triangle, before compression. `3d` is the most a hub sends everyone,
//  aimed at a desktop with its own graphics card; `3d-low` a phone's or a
//  standalone headset's. Provisional, from world.md §2.2 (VRChat's ranks)
//  until measured on real devices (§7). The map's, an icon's side; ANSI's,
//  its columns
export interface LevelBudgets {
    '3d': { person: number; object: number; room: number; textureSide: number; fileBytes: number };
    '3d-low': { person: number; object: number; room: number; textureSide: number; fileBytes: number };
    map: { iconSide: number; sheetSide: number };
    ansi: { columns: number };
}
export const DefaultBudgets: LevelBudgets = {
    //  32 MB until the hub compresses (meshopt, KTX2), which would bring a
    //  model at this budget to about 10 to 20 MB
    '3d': { person: 150_000, object: 50_000, room: 300_000, textureSide: 4096, fileBytes: 32 * 1024 * 1024 },
    '3d-low': { person: 10_000, object: 5_000, room: 30_000, textureSide: 1024, fileBytes: 8 * 1024 * 1024 },
    map: { iconSide: 128, sheetSide: 2048 },
    ansi: { columns: 80 },
};

//  The most bytes a model made for |level| may be: `3d`'s, else (`3d-low`,
//  or where no level is known) `3d-low`'s
export function modelBytes(budgets: LevelBudgets, level: string | null | undefined): number {
    return '3d' === level ? budgets['3d'].fileBytes : budgets['3d-low'].fileBytes;
}

//  Said beside a model's credit where the hub made its lighter copy (a
//  change to the work, which licences such as CC BY 4.0 ask be noted)
export const SimplifiedNote = 'simplified for low-resolution viewers';

export const LevelNames: Record<Level, string> = {
    text: 'Text',
    ansi: 'ANSI',
    map: 'the map',
    '3d-low': '3D Low',
    '3d': '3D',
};

//  How a file measures against its level's budget (step 2): what's over,
//  in words; none, within it. Not refused for it, yet (each hub's rules,
//  step 4)
export function overBudget(
    budgets: LevelBudgets,
    level: Level,
    cls: LookClass,
    measured: { triangles?: number; textureSide?: number; width?: number; height?: number }
): string[] {
    const out: string[] = [];
    const n = (v: number) => v.toLocaleString('en-US');
    if ('3d' === level || '3d-low' === level) {
        const b = budgets[level];
        if (undefined !== measured.triangles && measured.triangles > b[cls]) {
            out.push(`${n(measured.triangles)} triangles, over ${LevelNames[level]}'s ${n(b[cls])} for ${'person' === cls ? 'a person' : 'room' === cls ? 'a room' : 'an object'}`);
        }
        const side = measured.textureSide ?? Math.max(measured.width ?? 0, measured.height ?? 0);
        if (side > b.textureSide) {
            out.push(`a texture ${n(side)} pixels a side, over ${LevelNames[level]}'s ${n(b.textureSide)}`);
        }
    } else if ('map' === level) {
        const side = Math.max(measured.width ?? 0, measured.height ?? 0);
        if (side > budgets.map.sheetSide) {
            out.push(`${n(side)} pixels a side, over the map's ${n(budgets.map.sheetSide)} for a sprite sheet`);
        }
    }
    return out;
}

//  ---- each hub's rules (decision 7, step 4) ----

//  What a hub asks of boards' looks: the levels each must have
//  (`required`), what happens to one without them (`missing`: the hub
//  fills the gap, drawing a lower level of the same family or its own
//  look, or refuses the look), and to one over its level's budget
//  (`overBudget`: reported, or refused). `shared`: stricter settings for
//  the looks seen in the hub's own common places (people's, a board's door
//  and stand), so casual building in a board's own rooms isn't shut out
export interface LevelRules {
    required: Level[];
    missing: 'fill' | 'refuse';
    overBudget: 'report' | 'refuse';
}
export interface HubLevelRules extends LevelRules {
    shared?: Partial<LevelRules>;
}
//  lenient (decision 7): words required (always met for now: every slot
//  has words of its own, and no manifest gives a look its own yet), gaps
//  filled, over budget reported (the owner's, 2026-12-12)
export const DefaultRules: HubLevelRules = { required: ['text'], missing: 'fill', overBudget: 'report' };
//  the slots whose looks are seen in the hub's common places
export const SharedSlots: readonly string[] = ['person', 'door', 'board'];

//  The rules for a look in |slot|: the shared ones over the hub's where it
//  is seen in the common places
export function rulesFor(rules: HubLevelRules, slot: string | null | undefined): LevelRules {
    const base = { required: rules.required, missing: rules.missing, overBudget: rules.overBudget };
    return slot && SharedSlots.includes(slot) && rules.shared ? { ...base, ...rules.shared } : base;
}

//  The levels |rules| require that a slot's files don't give: of those its
//  kind can be made for (a model's slot: 3d, 3d-low, and map, a picture
//  beside it); `text` met for now (DefaultRules)
export function missingLevels(rules: LevelRules, kind: string, has: { levels: Partial<Record<string, unknown>>; icon?: unknown }): Level[] {
    const can: readonly Level[] = 'model' === kind ? [...ThreeDLevels, 'map'] : levelsFor(kind);
    return rules.required.filter(l => 'text' !== l && can.includes(l) && !(l in has.levels) && !('map' === l && has.icon));
}

//  Whether |rules| refuse a slot's look: missing a required level the hub
//  won't fill, or over budget where the hub refuses that; why, in words
export function ruledOut(rules: LevelRules, kind: string, has: { levels: Partial<Record<string, unknown>>; icon?: unknown }, over: string[]): string | null {
    const missing = missingLevels(rules, kind, has);
    if (missing.length && 'refuse' === rules.missing) {
        //  "no version for the map or 3D Low"
        return `it has no version for ${missing.map(l => LevelNames[l]).join(' or ')}, which this hub requires`;
    }
    if (over.length && 'refuse' === rules.overBudget) {
        return `it is over this hub's budget (${over.join('; ')})`;
    }
    return null;
}

