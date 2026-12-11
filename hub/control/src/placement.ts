//  Placing things by rule, and finding a place's features (build_building.md
//  decision 12, step 3). A view can only edit as precisely as it can see:
//  "move the chair near the east wall" from text says what, not exactly
//  where, so each kind of thing says how it's placed when nobody says
//  exactly, and a place's features (its walls, corners, middle, exits,
//  boards, things, and the spots builders name) are what text aims at and
//  what the hub describes things by in turn.
//
//  Coordinates as space.ts has them: the place's middle the origin, x east,
//  z south, y up, in metres; facing in degrees clockwise from north.

import { point, type Point } from './space.ts';
import { facingOf } from './world.ts';

export const Kinds = ['decoration', 'sign', 'seat', 'light', 'tool'] as const;
export type Kind = (typeof Kinds)[number];

export type Wall = 'north' | 'east' | 'south' | 'west';
export type FeatureKind = 'wall' | 'corner' | 'middle' | 'exit' | 'board' | 'portal' | 'gate' | 'named' | 'thing';

export interface Feature {
    //  as people write it: "the north wall", "the fireplace", "the armchair"
    name: string;
    kind: FeatureKind;
    at: Point;
    wall?: Wall;
    //  a thing's id, for a thing
    id?: string;
}

//  how far from a wall a thing stands against it; a sign hangs on it
const OffWall = 0.6;
const OnWall = 0.05;
const InCorner = 0.8;
//  how far from something a thing stands by it
const Beside = 1.2;
//  how close two things (or a thing and someone) may be
const Apart = 0.8;
//  kept inside the walls
const Margin = 0.3;
//  where a sign hangs, and a light put up high, in metres up
export const SignHeight = 1.6;
//  snapped to this, and to this many degrees
const Grid = 0.25;
const TurnStep = 15;

const WallNormal: Record<Wall, [number, number]> = { north: [0, 1], south: [0, -1], east: [-1, 0], west: [1, 0] };
const snap = (n: number) => Math.round(n / Grid) * Grid;
export const snapFacing = (deg: number) => (((Math.round(deg / TurnStep) * TurnStep) % 360) + 360) % 360;

//  A place's features: what text may name in it
export function featuresOf(
    size: { x: number; z: number },
    spots: Record<string, Point>,
    named: Record<string, Point> = {},
    things: { id: string; title: string; at: Point }[] = []
): Feature[] {
    const hx = size.x / 2;
    const hz = size.z / 2;
    const out: Feature[] = [
        { name: 'the north wall', kind: 'wall', wall: 'north', at: point(0, -hz) },
        { name: 'the south wall', kind: 'wall', wall: 'south', at: point(0, hz) },
        { name: 'the east wall', kind: 'wall', wall: 'east', at: point(hx, 0) },
        { name: 'the west wall', kind: 'wall', wall: 'west', at: point(-hx, 0) },
        { name: 'the northeast corner', kind: 'corner', at: point(hx, -hz) },
        { name: 'the northwest corner', kind: 'corner', at: point(-hx, -hz) },
        { name: 'the southeast corner', kind: 'corner', at: point(hx, hz) },
        { name: 'the southwest corner', kind: 'corner', at: point(-hx, hz) },
        { name: 'the middle', kind: 'middle', at: point(0, 0) },
    ];
    for (const [key, at] of Object.entries(spots)) {
        const [kind, name] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
        if ('exit' === kind) {
            out.push({ name: `the ${name} exit`, kind: 'exit', at });
        } else if ('leaf' === kind) {
            out.push({ name, kind: 'board', at });
        } else if ('portal' === kind) {
            out.push({ name: `the ${name}`, kind: 'portal', at });
        } else if ('gate' === kind) {
            out.push({ name: `the ${name}`, kind: 'gate', at });
        }
    }
    for (const [name, at] of Object.entries(named)) {
        out.push({ name: `the ${name}`, kind: 'named', at });
    }
    for (const t of things) {
        out.push({ name: withArticle(t.title, 'the'), kind: 'thing', at: t.at, id: t.id });
    }
    return out;
}

//  |text| without what people write before and after a name
export function plainName(text: string): string {
    return text
        //  as phones' keyboards type it: wide and non-breaking forms, curly
        //  quotes, invisible joiners, and a full stop after a double space
        .normalize('NFKC')
        .replace(/[​-‍⁠﻿]/g, '')
        .replace(/[‘’ʼ]/g, "'")
        .replace(/[“”]/g, '"')
        .toLowerCase()
        .trim()
        .replace(/[.,;:!?]+$/, '')
        .trim()
        .replace(/^["']|["']$/g, '')
        .replace(/^(the|a|an)\s+/, '')
        .replace(/\s+/g, ' ');
}

//  The feature |text| names: whole names first, then a wall or exit by its
//  direction alone ("north": the north wall; "north exit": its exit), then
//  the start of a name. null if none
export function findFeature(features: Feature[], text: string): Feature | null {
    const want = plainName(text);
    if (!want) {
        return null;
    }
    const plain = (f: Feature) => plainName(f.name);
    const whole = features.find(f => plain(f) === want);
    if (whole) {
        return whole;
    }
    const aliases: Record<string, string> = { centre: 'middle', center: 'middle', 'middle of the room': 'middle' };
    if (aliases[want]) {
        return features.find(f => plain(f) === aliases[want]) ?? null;
    }
    const exit = /^(?:exit|door|way)\s+(.+)$/.exec(want) ?? /^(.+)\s+(?:exit|door|way)$/.exec(want);
    if (exit) {
        return features.find(f => 'exit' === f.kind && plain(f) === `${exit[1]} exit`) ?? null;
    }
    const wall = features.find(f => 'wall' === f.kind && plain(f) === `${want} wall`);
    if (wall) {
        return wall;
    }
    const corner = features.find(f => 'corner' === f.kind && plain(f) === `${want} corner`);
    if (corner) {
        return corner;
    }
    return features.find(f => plain(f).startsWith(want)) ?? null;
}

//  Where a thing of |kind| goes by |target| (a feature, or a point: near
//  someone), and which way it faces, by its kind's rules: the nearest
//  free spot, kept |Apart| from everything in |taken|, snapped to the grid
export function placeByRule(
    kind: Kind,
    size: { x: number; z: number },
    target: Feature | Point,
    taken: Point[],
    up = false
): { at: Point; facing: number } {
    const hx = size.x / 2 - Margin;
    const hz = size.z / 2 - Margin;
    const clampX = (x: number) => Math.max(-hx, Math.min(hx, x));
    const clampZ = (z: number) => Math.max(-hz, Math.min(hz, z));
    const feature = 'kind' in target ? target : null;
    const at: Point = feature ? feature.at : (target as Point);
    let base: [number, number];
    let wall: Wall | null = feature?.wall ?? null;
    if (feature && 'wall' === feature.kind) {
        const [nx, nz] = WallNormal[feature.wall!];
        const off = 'sign' === kind ? OnWall : OffWall;
        base = [at.x + nx * off, at.z + nz * off];
    } else if (feature && 'corner' === feature.kind) {
        base = [at.x - Math.sign(at.x) * InCorner, at.z - Math.sign(at.z) * InCorner];
    } else if (feature && 'middle' === feature.kind) {
        base = [0, 0];
    } else {
        //  a step from it towards the middle
        const d = Math.hypot(at.x, at.z);
        base = d > Beside ? [at.x - (at.x / d) * Beside, at.z - (at.z / d) * Beside] : [at.x, at.z + Beside];
    }
    //  a sign hangs on the wall nearest where it's put
    if ('sign' === kind && !wall) {
        const [x, z] = base;
        const gaps: [Wall, number][] = [
            ['north', z + size.z / 2],
            ['south', size.z / 2 - z],
            ['west', x + size.x / 2],
            ['east', size.x / 2 - x],
        ];
        wall = gaps.sort((a, b) => a[1] - b[1])[0]![0];
        base =
            'north' === wall || 'south' === wall
                ? [x, ('north' === wall ? -1 : 1) * (size.z / 2 - OnWall)]
                : [('west' === wall ? -1 : 1) * (size.x / 2 - OnWall), z];
    }
    const onWall = 'sign' === kind;
    const fits = (x: number, z: number) => taken.every(p => Math.hypot(p.x - x, p.z - z) >= Apart);
    //  the nearest free spot on a widening ring; a sign slides along its wall
    let spot: [number, number] = [clampX(snap(base[0])), clampZ(snap(base[1]))];
    if (onWall) {
        spot = [
            'east' === wall ? size.x / 2 - OnWall : 'west' === wall ? -(size.x / 2 - OnWall) : clampX(snap(base[0])),
            'south' === wall ? size.z / 2 - OnWall : 'north' === wall ? -(size.z / 2 - OnWall) : clampZ(snap(base[1])),
        ];
    }
    if (!fits(spot[0], spot[1])) {
        search: for (let r = Grid; r <= 6; r += Grid) {
            const steps = Math.max(8, Math.round((2 * Math.PI * r) / Grid));
            for (let i = 0; i < steps; i++) {
                const a = (2 * Math.PI * i) / steps;
                let x = clampX(snap(spot[0] + r * Math.cos(a)));
                let z = clampZ(snap(spot[1] + r * Math.sin(a)));
                if (onWall) {
                    if ('north' === wall || 'south' === wall) {
                        z = spot[1];
                    } else {
                        x = spot[0];
                    }
                }
                if (fits(x, z)) {
                    spot = [x, z];
                    break search;
                }
            }
        }
    }
    const [x, z] = spot;
    let facing: number;
    if (onWall && wall) {
        const [nx, nz] = WallNormal[wall];
        facing = facingOf(nx, nz);
    } else if (feature && ('named' === feature.kind || 'thing' === feature.kind || 'board' === feature.kind)) {
        facing = Math.hypot(at.x - x, at.z - z) > 0.01 ? facingOf(at.x - x, at.z - z) : 180;
    } else if (wall) {
        const [nx, nz] = WallNormal[wall];
        facing = facingOf(nx, nz);
    } else {
        facing = Math.hypot(x, z) > 0.01 ? facingOf(-x, -z) : 180;
    }
    const y = onWall ? SignHeight : 'light' === kind && up ? SignHeight + 0.6 : 0;
    return { at: point(x, z, y), facing: 'light' === kind ? 0 : snapFacing(facing) };
}

//  |title| with an article: as given when it has one or is a name
//  (capitalised); else |article| ("the", or "a" or "an" as it sounds)
export function withArticle(title: string, article: 'the' | 'a'): string {
    const t = title.trim();
    if (/^(the|a|an)\s/i.test(t) || /^[A-Z]/.test(t)) {
        return t;
    }
    return 'the' === article ? `the ${t}` : `${/^[aeiou]/i.test(t) ? 'an' : 'a'} ${t}`;
}

const Ways = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
export const wayOf = (facing: number) => Ways[Math.round((((facing % 360) + 360) % 360) / 45) % 8]!;

//  A compass way, or degrees, as written: north, ne, 45, "45 degrees"
export function facingFrom(text: string): number | null {
    const t = text.toLowerCase().trim();
    const short: Record<string, string> = { n: 'north', ne: 'northeast', e: 'east', se: 'southeast', s: 'south', sw: 'southwest', w: 'west', nw: 'northwest' };
    const way = Ways.indexOf(short[t] ?? t);
    if (way >= 0) {
        return way * 45;
    }
    const deg = /^(-?\d+(?:\.\d+)?)\s*(?:°|deg|degrees?)?$/.exec(t);
    return deg ? ((Math.round(Number(deg[1])) % 360) + 360) % 360 : null;
}

//  Where a thing is, in the words of the place's features: what it's by
//  (the nearest feature within reach, or a wall it's against), and what
//  it faces (a feature straight ahead, else a compass way)
export function whereWords(
    at: Point,
    facing: number,
    features: Feature[],
    self?: string
): { by: { relation: 'by' | 'against' | 'on' | 'middle' | 'in'; feature: string }; faces: { feature: string | null; way: string } } {
    const others = features.filter(f => !self || f.id !== self);
    const dist = (f: Feature) => Math.hypot(f.at.x - at.x, f.at.z - at.z);
    const wallDist = (f: Feature) =>
        'north' === f.wall || 'south' === f.wall ? Math.abs(f.at.z - at.z) : Math.abs(f.at.x - at.x);
    let by: { relation: 'by' | 'against' | 'on' | 'middle' | 'in'; feature: string };
    const near = others
        .filter(f => !['wall', 'corner', 'middle'].includes(f.kind))
        .map(f => ({ f, d: dist(f) }))
        .filter(x => x.d <= 2.5)
        .sort((a, b) => a.d - b.d)[0];
    const wall = others
        .filter(f => 'wall' === f.kind)
        .map(f => ({ f, d: wallDist(f) }))
        .sort((a, b) => a.d - b.d)[0];
    const corner = others
        .filter(f => 'corner' === f.kind)
        .map(f => ({ f, d: dist(f) }))
        .sort((a, b) => a.d - b.d)[0];
    const againstWall = wall && wall.d <= 1.2 ? wall : null;
    const inCorner = corner && corner.d <= 1.6 ? corner : null;
    if (at.y >= SignHeight - 0.01 && wall && wall.d <= 0.2) {
        by = { relation: 'on', feature: wall.f.name };
    } else if (inCorner && (!near || inCorner.d <= near.d)) {
        by = { relation: 'in', feature: inCorner.f.name };
    } else if (near && (!againstWall || near.d <= againstWall.d)) {
        by = { relation: 'by', feature: near.f.name };
    } else if (againstWall) {
        by = { relation: 'against', feature: againstWall.f.name };
    } else if (Math.hypot(at.x, at.z) <= 2) {
        by = { relation: 'middle', feature: 'the middle' };
    } else {
        by = { relation: 'by', feature: wall ? wall.f.name : 'the middle' };
    }
    //  what's straight ahead, within 20 degrees: the nearest such
    const ahead = others
        .filter(f => 'wall' !== f.kind && 'corner' !== f.kind && dist(f) > 0.5)
        .map(f => {
            const diff = Math.abs((((facingOf(f.at.x - at.x, f.at.z - at.z) - facing) % 360) + 540) % 360 - 180);
            return { f, diff, d: dist(f) };
        })
        .filter(x => x.diff <= 20)
        .sort((a, b) => a.d - b.d)[0];
    return { by, faces: { feature: ahead ? ahead.f.name : null, way: wayOf(facing) } };
}
