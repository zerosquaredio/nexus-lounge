//  Looks at every level (build_asset_levels.md, H35): the levels a look can
//  be made for, how each file says which it is and how it was made, and
//  each level's budget.
//
//  Decision 3: the levels rank detail, not immersion (a headset uses the
//  3D level one class below the same device on a screen). Decision 5: they
//  fall into three families, and only within one can a lower level be
//  drawn from a higher. Decision 6: a file's `level` and `made`; one
//  without a level is read as the level its kind is drawn at today, one
//  without `made` as made by hand. Decision 8: the budgets, the admin's.

export const Levels = ['text', 'ansi', 'map', '3d-light', '3d-standard', '3d-full'] as const;
export type Level = (typeof Levels)[number];
export const ThreeDLevels = ['3d-light', '3d-standard', '3d-full'] as const;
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

//  A file's level where it says none (decision 6): what its kind is drawn
//  at today. A floor's or a wall's picture is a texture, so 3D Light's
export function defaultLevel(kind: string, slot?: string | null): Level | null {
    if ('model' === kind) {
        return '3d-light';
    }
    if ('picture' === kind) {
        return 'floor' === slot || 'wall' === slot ? '3d-light' : 'map';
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

//  Each 3D level's budget (decision 8, from world.md §2.2): triangles by
//  class, and the longest side of any texture. The map's, an icon's side;
//  ANSI's, its columns
export interface LevelBudgets {
    '3d-light': { person: number; object: number; room: number; textureSide: number };
    '3d-standard': { person: number; object: number; room: number; textureSide: number };
    '3d-full': { person: number; object: number; room: number; textureSide: number };
    map: { iconSide: number; sheetSide: number };
    ansi: { columns: number };
}
export const DefaultBudgets: LevelBudgets = {
    '3d-light': { person: 10_000, object: 5_000, room: 30_000, textureSide: 1024 },
    '3d-standard': { person: 70_000, object: 20_000, room: 100_000, textureSide: 2048 },
    '3d-full': { person: 150_000, object: 50_000, room: 300_000, textureSide: 4096 },
    map: { iconSide: 128, sheetSide: 2048 },
    ansi: { columns: 80 },
};

export const LevelNames: Record<Level, string> = {
    text: 'Text',
    ansi: 'ANSI',
    map: 'the map',
    '3d-light': '3D Light',
    '3d-standard': '3D Standard',
    '3d-full': '3D Full',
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
    if ('3d-light' === level || '3d-standard' === level || '3d-full' === level) {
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
