//  A typed line read into the same edit the map and 3D view send, or what is wrong
//  with it.

import type { Opening } from '../web/partition.js';
import { outlineOf } from '../web/room_shape.js';
import { Building } from './building.ts';
import {
    type Carry, type CarryBy, Colours, type EditOp, type EditReply, InflateStep, KindSizes, MaxReactions,
    type Reaction, reactionOf, Shapes, type Tilt,
} from './building_ops.ts';
import {
    cap, cm, isReply, lengthOf, replier, said, SatelliteWords, snap15, splitAt, splitNamed, type T, title,
    unquote,
} from './building_text.ts';
import { parseSet } from './groups.ts';
import { Poses } from './building_figures.ts';
import { facingFrom, type Kind, Kinds, plainName, withArticle } from './placement.ts';
import { point, type Point } from './space.ts';
import type { UnitSystem } from './strings.ts';
import { FeatureNameRe, type Place } from './world.ts';

export class BuildingParse {
    private readonly b: Building;

    constructor(b: Building) {
        this.b = b;
    }

    async parse(did: string, name: string, rest: string, place: Place, units: UnitSystem | undefined, t: T): Promise<EditOp | EditReply> {
        const r = replier(t);
        switch (name) {
            case 'make': {
                const m = /^(\S+)\s*(.*)$/.exec(rest);
                const kind = (m?.[1] ?? '').toLowerCase();
                if (!m || !kind) {
                    return r('build.usage.make', { kinds: Kinds.join(', ') });
                }
                //  a kit's name (step 5c), the longest start of the words that
                //  names one, then one of its sizes: /make hole small by the door
                if (!Kinds.includes(kind as Kind)) {
                    const words = rest.trim().split(/\s+/);
                    for (let n = Math.min(words.length, 6); n >= 1; n--) {
                        const kit = this.b.kits.kitsFor(did).find(k => k.name === plainName(words.slice(0, n).join(' ')));
                        if (!kit) {
                            continue;
                        }
                        let more = words.slice(n);
                        const sized = more[0] && kit.data.sizes?.[more[0].toLowerCase()] ? more[0].toLowerCase() : undefined;
                        if (sized) {
                            more = more.slice(1);
                        }
                        const { head, tail, up } = splitNamed(more.join(' '));
                        return { op: 'make', kit: kit.id, ...(sized ? { sized } : {}), ...(unquote(head) ? { title: unquote(head) } : {}), ...(tail ? { near: tail } : {}), ...(up ? { up } : {}) };
                    }
                }
                //  a tool: /make tool paint|inflate|grab ["NAME"] [by FEATURE]
                let more = m[2] ?? '';
                let tool: string | undefined;
                if ('tool' === kind) {
                    const w = /^(paint|inflate|inflator|grab|grabber)\b\s*(.*)$/i.exec(more);
                    tool = w ? w[1]!.toLowerCase().replace(/^inflator$/, 'inflate').replace(/^grabber$/, 'grab') : 'paint';
                    more = w ? w[2]! : more;
                }
                const { head, tail, up } = splitNamed(more);
                return { op: 'make', kind, ...(tool ? { tool } : {}), title: unquote(head), ...(tail ? { near: tail } : {}), ...(up ? { up } : {}) };
            }
            case 'paint': {
                //  /paint THING COLOUR: its own colour (10d; a paint gun in
                //  hand paints in play instead)
                const m = /^(.+?)\s+(\S+)$/.exec(rest);
                const thing = m ? this.b.findThing(did, place.id, m[1]!) : null;
                if (!m) {
                    return r('build.usage.paint', { colours: Object.keys(Colours).join(', ') });
                }
                if (!thing) {
                    return r('build.thing.unknown', { name: unquote(m[1]!) });
                }
                return { op: 'facts', thing: thing.id, colour: /^(none|plain)$/i.test(m[2]!) ? '' : m[2]! };
            }
            case 'inflate':
            case 'deflate': {
                //  its own size, a quarter bigger or smaller (10d)
                const thing = this.b.findThing(did, place.id, rest);
                if (!thing) {
                    return rest ? r('build.thing.unknown', { name: unquote(rest) }) : r('build.usage.inflate');
                }
                return { op: 'facts', thing: thing.id, scale: 'inflate' === name ? InflateStep : 1 / InflateStep };
            }
            case 'model': {
                //  /model THING NAME [N], or /model THING none (looks step c)
                const found = this.b.thingAndRest(did, place.id, rest);
                if (!found) {
                    return r('build.usage.model');
                }
                const m = /^(.+?)(?:\s+(\d{1,2}))?$/.exec(unquote(found.rest));
                if (!m) {
                    return r('build.usage.model');
                }
                return { op: 'facts', thing: found.thing.id, look: m[1]!, ...(m[2] ? { variant: Number(m[2]) } : {}) };
            }
            case 'floor':
            case 'walls':
            case 'scene': {
                //  /floor NAME [N], /walls NAME [N], /scene NAME [N], none for the hub's (the
                //  "?" forms are answered before here)
                const m = /^(.+?)(?:\s+(\d{1,2}))?$/.exec(unquote(rest).trim());
                if (!m) {
                    return r(`build.usage.${name}`);
                }
                return { op: 'surface', surface: name, look: m[1]!, ...(m[2] ? { variant: Number(m[2]) } : {}) };
            }
            case 'sky': {
                //  /sky COLOUR, /sky none: the colour behind the place in 3D
                const said = unquote(rest).trim();
                return said ? { op: 'surface', surface: 'sky', colour: said } : r('build.usage.sky', { colours: Object.keys(Colours).join(', ') });
            }
            case 'grid':
            case 'tint': {
                //  /grid on|off: the place's lines in 3D; /tint on|off: its
                //  walls' tint
                const said = unquote(rest).trim().toLowerCase();
                return 'on' === said || 'off' === said ? { op: 'surface', surface: name, colour: said } : r(`build.usage.${name}`);
            }
            case 'shape': {
                //  /shape here rectangle|octagon|round [4|8]: the place's own
                //  (round with four walls, or eight)
                const here = /^here\s+(\S+)(?:\s+(\d+)(?:\s+walls?)?)?$/i.exec(rest);
                if (here) {
                    const said = here[1]!.toLowerCase();
                    const walls = here[2];
                    if (walls && !(['round', 'sphere'].includes(said) && ['4', '8'].includes(walls))) {
                        return r('build.usage.placeShape');
                    }
                    return { op: 'size', shape: '8' === walls ? `${said}8` : said };
                }
                //  /shape THING ball|box|cylinder|rod|cone|dart|none
                const found = this.b.thingAndRest(did, place.id, rest);
                return found ? { op: 'facts', thing: found.thing.id, shape: unquote(found.rest) } : r('build.usage.shape', { shapes: Shapes.join(', ') });
            }
            case 'doorway':
            case 'window': {
                //  /doorway PARTITION [at M] [wide M] [high M], /window the
                //  same with [sill M]: an opening added to a partition, at so
                //  far along it from its middle (east when it faces north)
                const unit = String.raw`\s*(?:m|metres?|meters?|cm|ft|feet|foot|'|in|inch|inches|")?`;
                const opts = new RegExp(String.raw`\s+((?:(?:at|wide|high|sill)\s+-?\d+(?:\.\d+)?` + unit + String.raw`\s*)+)$`, 'i').exec(' ' + rest);
                const named = (opts ? (' ' + rest).slice(0, opts.index) : rest).trim();
                if (!named) {
                    return r('build.usage.doorway');
                }
                const thing = this.b.findThing(did, place.id, named, 'partition');
                if (!thing) {
                    return r('build.thing.unknown', { name: unquote(named) });
                }
                //  each in the builder's units unless one is typed (as /size)
                const get = (k: string) => {
                    const m = new RegExp(String.raw`\b${k}\s+(-?)(\d+(?:\.\d+)?` + unit + ')', 'i').exec(opts?.[1] ?? '');
                    if (!m) {
                        return undefined;
                    }
                    const n = 0 === Number.parseFloat(m[2]!) ? 0 : lengthOf(m[2]!, units ?? 'metric');
                    return null === n ? undefined : (m[1] ? -n : n);
                };
                const win = 'window' === name;
                const added: Opening = { at: get('at') ?? 0, width: get('wide') ?? (win ? 1.2 : 1), height: get('high') ?? (win ? 1.2 : 2.1), sill: get('sill') ?? (win ? 0.9 : 0) };
                return { op: 'facts', thing: thing.id, openings: [...((thing.data.openings as Opening[] | undefined) ?? []), added] };
            }
            case 'openings': {
                //  /openings PARTITION none: its doorways and windows taken away
                const m = /^(.+?)\s+none$/i.exec(rest.trim());
                if (!m) {
                    return r('build.usage.doorway');
                }
                const thing = this.b.findThing(did, place.id, m[1]!, 'partition');
                return thing ? { op: 'facts', thing: thing.id, openings: [] } : r('build.thing.unknown', { name: unquote(m[1]!) });
            }
            case 'heights': {
                //  /heights THING true|raised: a globe's satellites' heights
                const found = this.b.thingAndRest(did, place.id, rest);
                return found ? { op: 'facts', thing: found.thing.id, heights: unquote(found.rest) } : r('build.usage.heights');
            }
            case 'connect': {
                //  /connect THING to SOURCE: its data input (a globe's
                //  orbits, H50), the hub's for now
                const m = /^(.+?)\s+to\s+(.+)$/i.exec(rest);
                const thing = m ? this.b.findThing(did, place.id, m[1]!) : null;
                if (!m) {
                    return r('build.usage.connect');
                }
                if (!thing) {
                    return r('build.thing.unknown', { name: unquote(m[1]!) });
                }
                const to = unquote(m[2]!).trim().toLowerCase().replace(/^the\s+/, '');
                return { op: 'facts', thing: thing.id, node: to };
            }
            case 'disconnect': {
                //  /disconnect THING: its data input left unconnected
                const thing = rest ? this.b.findThing(did, place.id, rest) : null;
                return thing ? { op: 'facts', thing: thing.id, node: 'none' } : rest ? r('build.thing.unknown', { name: unquote(rest) }) : r('build.usage.connect');
            }
            case 'satellites': {
                //  /satellites THING stations gps ...|all|none: the groups a
                //  globe shows
                const found = this.b.thingAndRest(did, place.id, rest);
                return found && unquote(found.rest).trim() ? { op: 'facts', thing: found.thing.id, satellites: unquote(found.rest) } : r('build.usage.satellites', { groups: Object.keys(SatelliteWords).join(', ') });
            }
            case 'solid': {
                //  /solid THING on|off: whether it stops walking
                const found = this.b.thingAndRest(did, place.id, rest);
                const said = found ? unquote(found.rest).trim().toLowerCase() : '';
                return found && ('on' === said || 'off' === said) ? { op: 'facts', thing: found.thing.id, solid: 'on' === said } : r('build.usage.solid');
            }
            case 'part': {
                //  /part THING PART hide|show|remove|up 0.2|turn 30|size 2...:
                //  its model's parts; alone, what they are
                const whole = rest ? this.b.findThing(did, place.id, rest) : null;
                const found = whole ? null : this.b.thingAndRest(did, place.id, rest);
                if (!found) {
                    return this.b.parts.parting(whole, t);
                }
                const parts = this.b.parts.typed(found.thing, found.rest, t);
                return 'said' in parts ? (parts as EditReply) : { op: 'facts', thing: found.thing.id, parts };
            }
            case 'material': {
                //  /material THING MATERIAL chrome|colour red|glow teal 3...:
                //  one of its model's materials, wherever it has it
                const whole = rest ? this.b.findThing(did, place.id, rest) : null;
                const found = whole ? { thing: whole, rest: '' } : this.b.thingAndRest(did, place.id, rest);
                const materials = this.b.parts.materialTyped(found?.thing ?? null, found?.rest ?? '', t);
                return 'said' in materials ? (materials as EditReply) : { op: 'facts', thing: found!.thing.id, materials };
            }
            case 'export': {
                //  /export THING: its model as it looks now, to take away
                const thing = rest ? this.b.findThing(did, place.id, rest) : null;
                return thing || !rest ? { op: 'export', ...(thing ? { thing: thing.id } : {}) } : r('build.thing.unknown', { name: unquote(rest) });
            }
            case 'pose': {
                //  /pose THING floppy|stand|sit...: a standing avatar's
                const found = this.b.thingAndRest(did, place.id, rest);
                return found && found.rest.trim() ? { op: 'facts', thing: found.thing.id, pose: unquote(found.rest) } : r('build.usage.pose', { poses: Poses.join(', ') });
            }
            case 'copies': {
                //  /copies THING any|own: who may copy a standing avatar
                const found = this.b.thingAndRest(did, place.id, rest);
                return found && found.rest.trim() ? { op: 'facts', thing: found.thing.id, copies: unquote(found.rest) } : r('build.usage.copies');
            }
            case 'fit': {
                //  /fit THING height|deck|colour|OPTION ...: how a standing
                //  avatar is drawn; alone, what there is to change
                const whole = rest ? this.b.findThing(did, place.id, rest) : null;
                const found = whole ? null : this.b.thingAndRest(did, place.id, rest);
                if (!found) {
                    return this.b.figures.fitting(did, whole, t);
                }
                const fit = this.b.figures.typed(found.thing, unquote(found.rest), t);
                return 'said' in fit ? fit : { op: 'facts', thing: found.thing.id, fit };
            }
            case 'wakes': {
                //  /wakes THING near|room: when a thing that wakes wakes
                const found = this.b.thingAndRest(did, place.id, rest);
                return found ? { op: 'facts', thing: found.thing.id, wakes: unquote(found.rest) } : r('build.usage.wakes');
            }
            case 'cable': {
                //  /cable THING on|off|COLOUR|auto: whether one runs to it
                //  from whoever uses it
                const found = this.b.thingAndRest(did, place.id, rest);
                const said = found ? unquote(found.rest).trim() : '';
                return found && said ? { op: 'facts', thing: found.thing.id, cable: said } : r('build.usage.cable');
            }
            case 'takes': {
                //  /takes THING to PLACE; /takes THING nowhere; /takes THING
                //  with a swirl, or with a fade: how its taker sees it
                const found = this.b.thingAndRest(did, place.id, rest);
                const said = found && /^(to\s|with\s|none$|nowhere$)/i.test(found.rest.trim()) ? unquote(found.rest.trim().replace(/^to\s+/i, '')).trim() : '';
                const by = /^with\s+an?\s+(swirl|fade)$/i.exec(said);
                if (found && by) {
                    return { op: 'facts', thing: found.thing.id, taken: by[1]!.toLowerCase() };
                }
                return found && said ? { op: 'facts', thing: found.thing.id, takes: said } : r('build.usage.takes');
            }
            case 'react': {
                //  /react THING when thrown colour random; when used glow
                //  toggle; when landed say Boing!; /react THING none (10e)
                const m = /^(.+?)\s+(when\s+[\s\S]+|none|nothing)$/i.exec(rest);
                const thing = m ? this.b.findThing(did, place.id, m[1]!) : this.b.findThing(did, place.id, rest);
                if (!thing) {
                    return rest ? r('build.thing.unknown', { name: unquote(m ? m[1]! : rest) }) : r('build.usage.react');
                }
                if (!m) {
                    return r('build.facts.reacts', { thing: cap(withArticle(title(thing), 'the')), list: this.b.kits.reactsWords((thing.data.reacts as Reaction[] | undefined) ?? [], t) });
                }
                if (/^(none|nothing)$/i.test(m[2]!)) {
                    return { op: 'facts', thing: thing.id, reacts: [] };
                }
                //  added to what it has
                const list = [...((thing.data.reacts as Reaction[] | undefined) ?? [])];
                for (const part of m[2]!.split(/\s*;\s*/).filter(Boolean)) {
                    const x = /^when\s+("[^"]+"|thrown|landed|taken|picked up|dropped|put down|used|painted)\s+(colou?r|glow|light|grow|shrink|say)\s*([\s\S]*)$/i.exec(part.trim());
                    if (!x) {
                        return r('build.usage.react');
                    }
                    const choice = x[1]!.startsWith('"') ? x[1]!.slice(1, -1) : undefined;
                    const on = choice ? 'used' : x[1]!.toLowerCase().replace('picked up', 'taken').replace('put down', 'dropped');
                    const doing = x[2]!.toLowerCase().replace('color', 'colour').replace('light', 'glow');
                    const value = x[3]!.trim() || ('glow' === doing ? 'toggle' : '');
                    const one = reactionOf({ on, do: doing, ...(value ? { value } : {}), ...(choice ? { choice } : {}) });
                    if (!one) {
                        return r('build.usage.react');
                    }
                    list.push(one);
                }
                return list.length > MaxReactions ? r('build.react.limit', { max: MaxReactions }) : { op: 'facts', thing: thing.id, reacts: list };
            }
            case 'flight': {
                //  /flight THING lift N, drift N (10e)
                const m = /^(.+?)\s+((?:lift|drift)\b[\s\S]*)$/i.exec(rest);
                const thing = m ? this.b.findThing(did, place.id, m[1]!) : null;
                if (!m) {
                    return r('build.usage.flight');
                }
                if (!thing) {
                    return r('build.thing.unknown', { name: unquote(m[1]!) });
                }
                const op: EditOp = { op: 'facts', thing: thing.id };
                for (const x of m[2]!.toLowerCase().matchAll(/(lift|drift)\s+(\d+(?:\.\d+)?)/g)) {
                    op[x[1] as 'lift' | 'drift'] = Number(x[2]);
                }
                return undefined === op.lift && undefined === op.drift ? r('build.usage.flight') : op;
            }
            case 'changes': {
                //  /changes THING colour any, size own: what play may change
                const m = /^(.+?)\s+((?:colour|color|size)\b.*)$/i.exec(rest);
                const thing = m ? this.b.findThing(did, place.id, m[1]!) : null;
                if (!m) {
                    return r('build.usage.changes');
                }
                if (!thing) {
                    return r('build.thing.unknown', { name: unquote(m[1]!) });
                }
                const changes: { colour?: CarryBy; size?: CarryBy } = {};
                for (const x of m[2]!.toLowerCase().matchAll(/(colou?r|size)\s+(any|anyone|own|builders|none|no one)/g)) {
                    const by: CarryBy = /^any/.test(x[2]!) ? 'any' : /^(own|builders)$/.test(x[2]!) ? 'own' : 'none';
                    changes[/^colo/.test(x[1]!) ? 'colour' : 'size'] = by;
                }
                return Object.keys(changes).length ? { op: 'facts', thing: thing.id, changes } : r('build.usage.changes');
            }
            case 'physics': {
                //  /physics THING weight N [kg], bounce N, drag N (10b)
                const words = rest.split(/\s+/);
                let at = words.findIndex(w => /^(weight|weighs|bounce|bounces|drag)$/i.test(w));
                if (at < 1) {
                    return r('build.usage.physics');
                }
                const thing = this.b.findThing(did, place.id, words.slice(0, at).join(' '));
                if (!thing) {
                    return r('build.thing.unknown', { name: unquote(words.slice(0, at).join(' ')) });
                }
                const op: EditOp = { op: 'facts', thing: thing.id };
                const tail = words.slice(at).join(' ').toLowerCase().replace(/,/g, ' ');
                for (const m of tail.matchAll(/(weight|weighs|bounce|bounces|drag)\s+(\d+(?:\.\d+)?)\s*(kg|g|lb|lbs|pounds?|kilos?|grams?)?/g)) {
                    const n = Number(m[2]);
                    if (/^weigh/.test(m[1]!)) {
                        const unit = m[3] ?? 'kg';
                        op.weight = /^(g|grams?)$/.test(unit) ? n / 1000 : /^(lb|lbs|pounds?)$/.test(unit) ? n * 0.4536 : n;
                    } else if (/^bounce/.test(m[1]!)) {
                        op.bounce = n;
                    } else {
                        op.drag = n;
                    }
                }
                return undefined === op.weight && undefined === op.bounce && undefined === op.drag ? r('build.usage.physics') : op;
            }
            case 'carry': {
                //  /carry THING any|own|none [to home|hub|anywhere|PLACE, PLACE]
                const m = /^(.+?)\s+(any|anyone|everyone|own|builders|none|no one|nobody)(?:\s+to\s+(.+))?$/i.exec(rest);
                if (!m) {
                    return r('build.usage.carry');
                }
                const thing = this.b.findThing(did, place.id, m[1]!);
                if (!thing) {
                    return r('build.thing.unknown', { name: unquote(m[1]!) });
                }
                const w = m[2]!.toLowerCase();
                const by: CarryBy = /^(any|anyone|everyone)$/.test(w) ? 'any' : /^(own|builders)$/.test(w) ? 'own' : 'none';
                const to = (m[3] ?? '').trim().toLowerCase();
                let leaves: Carry['leaves'] = 'home';
                if (/^(anywhere|any)$/.test(to)) {
                    leaves = 'any';
                } else if (/^(the hub|hub|the hub's places|hub places)$/.test(to)) {
                    leaves = 'hub';
                } else if (to && !/^(home|its room|here)$/.test(to)) {
                    const ids: string[] = [];
                    for (const name of to.split(/\s*(?:,|\band\b)\s*/).filter(Boolean)) {
                        const p = this.b.placeNamed(unquote(name));
                        if (!p) {
                            return r('build.place.unknown', { name: unquote(name) });
                        }
                        ids.push(p.id);
                    }
                    leaves = ids;
                }
                return { op: 'facts', thing: thing.id, carry: { by, leaves } };
            }
            case 'kit': {
                //  /kit NAME from THING; /kit NAME size SIZE W by H by D, or
                //  remove; /kit NAME remove; /kit NAME (what it is)
                const from = /^(.+?)\s+from\s+(.+)$/i.exec(rest);
                if (from) {
                    const thing = this.b.findThing(did, place.id, from[2]!);
                    if (!thing) {
                        return r('build.thing.unknown', { name: unquote(from[2]!) });
                    }
                    return { op: 'kit', name: unquote(from[1]!), thing: thing.id };
                }
                const sz = /^(.+?)\s+size\s+(\S+)\s+(.+)$/i.exec(rest);
                if (sz) {
                    if (/^remove$/i.test(sz[3]!.trim())) {
                        return { op: 'kit', name: unquote(sz[1]!), sized: sz[2]!.toLowerCase(), remove: true };
                    }
                    const three = /^(\d+(?:\.\d+)?\s*[a-z'"]*)\s+(?:by|x)\s+(\d+(?:\.\d+)?\s*[a-z'"]*)\s+(?:by|x)\s+(\d+(?:\.\d+)?\s*[a-z'"]*)$/i.exec(sz[3]!.trim());
                    const [x, y, z] = three ? [three[1]!, three[2]!, three[3]!].map(v => lengthOf(v, units)) : [null, null, null];
                    if (null == x || null == y || null == z) {
                        return r('build.usage.kit');
                    }
                    return { op: 'kit', name: unquote(sz[1]!), sized: sz[2]!.toLowerCase(), size: { x, y, z } };
                }
                const gone = /^(.+?)\s+remove$/i.exec(rest);
                if (gone) {
                    return { op: 'kit', name: unquote(gone[1]!), remove: true };
                }
                return rest ? { op: 'kits', name: unquote(rest) } : r('build.usage.kit');
            }
            case 'move': {
                //  /move THING up N: its height above the floor (4b)
                const high = /^(.+?)\s+up\s+(\d+(?:\.\d+)?\s*(?:m|ft|feet|foot|metres?|meters?)?)$/i.exec(rest);
                if (high) {
                    const thing = this.b.findThing(did, place.id, high[1]!);
                    const y = lengthOf(high[2]!, units);
                    if (!thing) {
                        return r('build.thing.unknown', { name: unquote(high[1]!) });
                    }
                    if (null === y) {
                        return r('build.usage.move');
                    }
                    const at = (thing.data.at ?? point(0, 0)) as Point;
                    return { op: 'move', thing: thing.id, at: { x: at.x, y, z: at.z } };
                }
                const { head, tail, up } = splitAt(rest);
                const thing = this.b.findThing(did, place.id, head);
                if (!thing) {
                    return head ? r('build.thing.unknown', { name: unquote(head) }) : r('build.usage.move');
                }
                if (!tail) {
                    return r('build.usage.move');
                }
                return { op: 'move', thing: thing.id, near: tail, ...(up ? { up } : {}) };
            }
            case 'turn': {
                const to = /^(.*?)\s+(?:to|toward|towards|to face)\s+(.+)$/i.exec(rest);
                if (to) {
                    const thing = this.b.findThing(did, place.id, to[1]!);
                    if (!thing) {
                        return r('build.thing.unknown', { name: unquote(to[1]!) });
                    }
                    return { op: 'move', thing: thing.id, toward: to[2]! };
                }
                const words = rest.split(/\s+/);
                for (const n of [2, 1]) {
                    if (words.length > n) {
                        const f = facingFrom(words.slice(-n).join(' '));
                        if (null !== f) {
                            const text = words.slice(0, -n).join(' ');
                            const thing = this.b.findThing(did, place.id, text);
                            if (!thing) {
                                return r('build.thing.unknown', { name: unquote(text) });
                            }
                            return { op: 'move', thing: thing.id, facing: snap15(f) };
                        }
                    }
                }
                return r('build.usage.turn');
            }
            case 'tilt': {
                //  /tilt THING forward|back|left|right N, or level (step 5b)
                const lv = /^(.+?)\s+(?:level|upright|straight)$/i.exec(rest);
                const by = /^(.+?)\s+(forwards?|back(?:wards?)?|left|right)(?:\s+(-?\d+)(?:\s*(?:°|degrees?))?)?$/i.exec(rest);
                const found = lv ?? by;
                if (!found) {
                    return r('build.usage.tilt');
                }
                const thing = this.b.findThing(did, place.id, found[1]!);
                if (!thing) {
                    return r('build.thing.unknown', { name: unquote(found[1]!) });
                }
                if (lv) {
                    return { op: 'move', thing: thing.id, tilt: { forward: 0, side: 0 } };
                }
                const was = (thing.data.tilt as Tilt | undefined) ?? { forward: 0, side: 0 };
                const n = by![3] ? Number(by![3]) : 15;
                const way = by![2]!.toLowerCase();
                const tilt = /^forward/.test(way)
                    ? { forward: n, side: was.side }
                    : /^back/.test(way)
                      ? { forward: -n, side: was.side }
                      : 'right' === way
                        ? { forward: was.forward, side: n }
                        : { forward: was.forward, side: -n };
                return { op: 'move', thing: thing.id, tilt };
            }
            case 'describe': {
                const m = /^(\S+)\s+([\s\S]+)$/.exec(rest);
                if (m && 'here' === m[1]!.toLowerCase()) {
                    return { op: 'set', here: true, description: m[2]!.trim() };
                }
                const found = this.b.thingAndRest(did, place.id, rest);
                return found ? { op: 'set', thing: found.thing.id, description: found.rest } : r('build.usage.describe');
            }
            case 'rename': {
                //  /rename here "NAME": the place itself
                const here = /^here\s+(.+)$/i.exec(rest.trim());
                if (here) {
                    return { op: 'set', here: true, title: unquote(here[1]!) };
                }
                const found = this.b.thingAndRest(did, place.id, rest);
                return found ? { op: 'set', thing: found.thing.id, title: unquote(found.rest) } : r('build.usage.rename');
            }
            case 'write': {
                const found = this.b.thingAndRest(did, place.id, rest, 'sign');
                return found ? { op: 'set', thing: found.thing.id, text: found.rest } : r('build.usage.write');
            }
            case 'remove': {
                //  /remove THING, or /remove THING but keep what's on it
                const whole = this.b.findThing(did, place.id, rest);
                const kept = whole ? null : /^(.+?),?\s+(?:but\s+)?keep(?:ing)?\s+(?:the rest|what['\u2019]?s (?:on|under) it)$/i.exec(rest);
                const thing = whole ?? (kept && this.b.findThing(did, place.id, kept[1]!));
                if (!thing) {
                    return rest ? r('build.thing.unknown', { name: unquote(kept?.[1] ?? rest) }) : r('build.usage.remove');
                }
                return { op: 'remove', thing: thing.id, ...(kept ? { keep: true } : {}) };
            }
            case 'clone': {
                const thing = this.b.findThing(did, place.id, rest);
                if (!thing) {
                    return rest ? r('build.thing.unknown', { name: unquote(rest) }) : r('build.usage.clone');
                }
                return { op: 'clone', thing: thing.id };
            }
            case 'put': {
                //  /put THING under THING; /put THING out, /take THING out
                const out = /^(.+?)\s+out$/i.exec(rest);
                const lone = out && this.b.findThing(did, place.id, out[1]!);
                if (lone) {
                    return { op: 'under', things: [lone.id], out: true };
                }
                let unknown = '';
                for (const m of rest.matchAll(/\s+(?:under|onto|on|into|in)\s+/gi)) {
                    const [a, b] = [rest.slice(0, m.index), rest.slice(m.index + m[0].length)];
                    const [thing, top] = [this.b.findThing(did, place.id, a), this.b.findThing(did, place.id, b)];
                    if (thing && top) {
                        return { op: 'under', things: [thing.id], to: top.id };
                    }
                    unknown ||= thing ? b : a;
                }
                return unknown ? r('build.thing.unknown', { name: unquote(unknown) }) : r('build.usage.put');
            }
            case 'removed':
                return { op: 'removed' };
            case 'restore':
                return { op: 'restore', name: unquote(rest) };
            case 'group': {
                //  /group as reading corner: lamp, chair; /group copy: lamp, chair; /group turn 90: ...; /group move 2 m east: ...
                const m = /^(as|copy|remove|turn|move)\b\s*([^:]*):\s*(.+)$/i.exec(rest);
                const act = m?.[1]!.toLowerCase();
                const how = m?.[2]!.trim() ?? '';
                const things: string[] = [];
                for (const name of (m?.[3] ?? '').split(',').map(x => x.trim()).filter(Boolean)) {
                    const thing = this.b.findThing(did, place.id, name);
                    if (!thing) {
                        return r('build.group.unknown', { name: unquote(name) });
                    }
                    things.push(thing.id);
                }
                if ('as' === act && how) {
                    return { op: 'group', act: 'join', title: unquote(how), things };
                }
                if (('copy' === act || 'remove' === act) && !how) {
                    return { op: 'group', act, things };
                }
                if ('turn' === act && /^-?\d{1,3}$/.test(how)) {
                    return { op: 'group', act: 'move', turn: Number(how), things };
                }
                const go = 'move' === act ? /^(.+?)\s+(\S+)$/.exec(how) : null;
                const far = go && lengthOf(go[1]!, units);
                const way = go && facingFrom(go[2]!);
                if (far && null !== way) {
                    const a = (way * Math.PI) / 180;
                    return { op: 'group', act: 'move', by: { x: cm(far * Math.sin(a)), z: cm(-far * Math.cos(a)) }, things };
                }
                return r('build.usage.group');
            }
            case 'dynamic': {
                const said = rest.trim().toLowerCase();
                return 'on' === said || 'off' === said ? { op: 'dynamic', on: 'on' === said } : r('build.usage.dynamic');
            }
            case 'board': {
                //  /board NAME here, /board NAME loose
                const m = /^(\S+)\s+(here|loose)$/i.exec(unquote(rest).trim());
                return m ? { op: 'board', name: m[1]!, ...('loose' === m[2]!.toLowerCase() ? { remove: true } : {}) } : r('build.usage.board');
            }
            case 'start': {
                //  /start here [facing WAY], /start none
                const m = /^(?:(none)|here(?:\s+facing\s+(\S+))?)$/i.exec(rest.trim());
                const facing = m?.[2] ? facingFrom(m[2]) : undefined;
                if (!m || null === facing) {
                    return r('build.usage.start');
                }
                return m[1] ? { op: 'start', remove: true } : { op: 'start', ...(undefined !== facing ? { facing } : {}) };
            }
            case 'feature': {
                const m = /^(.*?)(?:\s+(remove))?$/i.exec(rest);
                const fname = plainName(unquote(m?.[1] ?? ''));
                if (!fname || !FeatureNameRe.test(fname)) {
                    return r('build.usage.feature');
                }
                return { op: 'feature', name: fname, ...(m?.[2] ? { remove: true } : {}) };
            }
            case 'size': {
                //  a thing's own size again
                const own = /^(.+?)\s+own$/i.exec(rest);
                if (own && 'here' !== own[1]!.toLowerCase()) {
                    const thing = this.b.findThing(did, place.id, own[1]!);
                    return thing ? { op: 'facts', thing: thing.id, ownSize: true } : r('build.thing.unknown', { name: unquote(own[1]!) });
                }
                //  a thing's (step 5b): WIDTH by HEIGHT by DEPTH
                const three = /^(.+?)\s+(\d+(?:\.\d+)?\s*[a-z'"]*)\s+(?:by|x)\s+(\d+(?:\.\d+)?\s*[a-z'"]*)\s+(?:by|x)\s+(\d+(?:\.\d+)?\s*[a-z'"]*)$/i.exec(rest);
                if (three && 'here' !== three[1]!.toLowerCase()) {
                    const thing = this.b.findThing(did, place.id, three[1]!);
                    if (!thing) {
                        return r('build.thing.unknown', { name: unquote(three[1]!) });
                    }
                    const [x, y, z] = [three[2]!, three[3]!, three[4]!].map(v => lengthOf(v, units));
                    if (null == x || null == y || null == z) {
                        return r('build.usage.sizeThing');
                    }
                    return { op: 'facts', thing: thing.id, size: { x, y, z } };
                }
                const m = /^here\s+(.+?)\s+(?:by|x)\s+(.+?)(?:\s+(?:high|tall)\s+(.+))?$/i.exec(rest);
                const x = m ? lengthOf(m[1]!, units) : null;
                const z = m ? lengthOf(m[2]!, units) : null;
                const h = m?.[3] ? lengthOf(m[3], units) : undefined;
                if (!m || null === x || null === z || null === h) {
                    return r('build.usage.size');
                }
                return { op: 'size', x, z, ...(undefined !== h ? { height: h } : {}) };
            }
            case 'dig': {
                const m = /^(\S+)\s+(.+?)(?:\s+(\S+(?:\s*(?:m|ft|feet|foot|metres?|meters?))?)\s+(?:by|x)\s+(\S+(?:\s*(?:m|ft|feet|foot|metres?|meters?))?))?$/i.exec(rest);
                if (!m) {
                    return r('build.usage.dig');
                }
                const x = m[3] ? lengthOf(m[3], units) : 12;
                const z = m[4] ? lengthOf(m[4], units) : 8;
                const titleText = unquote(m[2]!);
                if (!titleText || null === x || null === z) {
                    return r('build.usage.dig');
                }
                //  "/dig north 5 by 4": a size, not a name; it needs one
                const sized = /^(\S+)\s+(?:by|x)\s+(\S+)$/i.exec(titleText);
                if (!/^["“]/.test(m[2]!.trim()) && sized && null !== lengthOf(sized[1]!, units) && null !== lengthOf(sized[2]!, units)) {
                    return r('build.dig.noName', { way: m[1]!.toLowerCase(), size: titleText });
                }
                return { op: 'dig', exit: m[1]!.toLowerCase(), title: titleText, x, z };
            }
            case 'gate':
                return this.parseGate(rest, place, units, t);
            case 'exit': {
                const add = /^add\s+(.+?)\s+to\s+(.+?)(?:\s+back\s+(.+))?$/i.exec(rest);
                const remove = /^remove\s+(.+)$/i.exec(rest);
                if (add) {
                    const to = this.b.placeNamed(unquote(add[2]!));
                    if (!to) {
                        return r('build.place.unknown', { name: unquote(add[2]!) });
                    }
                    return { op: 'exit', name: unquote(add[1]!).toLowerCase(), to: to.id, ...(add[3] ? { back: unquote(add[3]).toLowerCase() } : {}) };
                }
                if (remove) {
                    return { op: 'exit', name: unquote(remove[1]!).toLowerCase(), remove: true };
                }
                //  /exit rename OLD NEW
                const renaming = /^rename\s+("[^"]+"|\S+)\s+(?:to\s+)?("[^"]+"|.+)$/i.exec(rest.trim());
                if (renaming) {
                    return { op: 'exit', name: unquote(renaming[1]!).toLowerCase(), rename: unquote(renaming[2]!).toLowerCase() };
                }
                return r('build.usage.exit');
            }
            case 'undig': {
                //  /undig WAY: the place that way, and its door, gone
                return rest.trim() ? { op: 'undig', exit: rest.trim().toLowerCase() } : r('build.usage.undig');
            }
            case 'builders': {
                if (!rest) {
                    return { op: 'builders' };
                }
                const sets = await this.setsFrom(rest, t, false);
                return isReply(sets) ? sets : { op: 'builders', sets };
            }
            case 'moderators': {
                if (!rest) {
                    return { op: 'moderators' };
                }
                const sets = await this.setsFrom(rest, t, false);
                return isReply(sets) ? sets : { op: 'moderators', sets };
            }
        }
        return r('build.unknown', { name });
    }

    //  A draft command's line, as its edit
    //  /gate [NAME] to PLACE, or /gate NAME and what to change of it
    private parseGate(rest: string, place: Place, units: UnitSystem | undefined, t: T): EditOp | EditReply {
        const r = replier(t);
        const usage = r('build.usage.gate');
        const make = /^(?:(.+?)\s+)?to\s+(.+)$/i.exec(rest);
        const change = /^(.+?)\s+(remove|size|wall|frame|fill|colour|color|opacity|moves|inset|round|see|window|title)\b\s*(.*)$/i.exec(rest);
        if (!change) {
            return make ? { op: 'gate', to: unquote(make[2]!), ...(make[1] ? { name: unquote(make[1]) } : {}) } : usage;
        }
        const op: EditOp = { op: 'gate', name: unquote(change[1]!).toLowerCase() };
        const what = change[2]!.toLowerCase();
        const value = change[3]!.trim();
        //  a library name, then perhaps its number: neon torii 2
        const numbered = /^(.+?)\s+(\d{1,2})$/.exec(value);
        const named = { name: unquote(numbered ? numbered[1]! : value), ...(numbered ? { variant: Number(numbered[2]) } : {}) };
        const onOff = /^(on|off)$/i.test(value) ? 'on' === value.toLowerCase() : null;
        switch (what) {
            case 'remove':
                return value ? usage : { ...op, remove: true };
            case 'size': {
                const [w, h] = value.split(/\s+(?:by|x)\s+/i).map(v => lengthOf(v, units));
                return w && h ? { ...op, width: w, height: h } : usage;
            }
            case 'wall': {
                const m = /^(\S+)(?:\s+at\s+(-?)\s*(.+))?$/i.exec(value);
                const o = outlineOf(place.size);
                const wall = (m?.[1] ?? '').toLowerCase();
                const along = m?.[3] ? lengthOf(m[3], units) : 0;
                if (!m || !o.has(wall) || null === along) {
                    return usage;
                }
                const half = o.halfOf(wall);
                const s = o.spot(wall, Math.max(-half, Math.min(half, m[2] ? -along : along)));
                return { ...op, at: { x: s.x, z: s.z } };
            }
            case 'frame':
                return named.name ? { ...op, look: named.name, ...(named.variant ? { variant: named.variant } : {}) } : usage;
            case 'fill':
                return named.name ? { ...op, fill: named.name, ...(named.variant ? { variant: named.variant } : {}) } : usage;
            case 'colour':
            case 'color':
                return value ? { ...op, colour: value } : usage;
            case 'opacity': {
                const n = Number(value.replace(/%$/, ''));
                return value && Number.isFinite(n) ? { ...op, opacity: n } : usage;
            }
            case 'moves':
                return value ? { ...op, moves: value } : usage;
            case 'inset': {
                const m = lengthOf(value, units);
                return null === m ? usage : { ...op, inset: m };
            }
            case 'round':
                return null === onOff ? usage : { ...op, round: onOff };
            case 'see':
                return null === onOff ? usage : { ...op, see: onOff };
            case 'window':
                return null === onOff ? usage : { ...op, pass: !onOff };
            default:
                return value ? { ...op, title: unquote(value) } : usage;
        }
    }

    async parseDraft(name: string, rest: string, t: T): Promise<EditOp | EditReply> {
        if ('share' === name || 'team' === name) {
            const sets = await this.setsFrom(rest, t, true);
            return isReply(sets) ? sets : { op: name, sets };
        }
        if ('keep' === name) {
            const k = /^(mine|theirs|both)\s+(.+)$/i.exec(rest.trim());
            return k ? { op: 'keep', which: k[1]!.toLowerCase(), name: unquote(k[2]!) } : said('draft.keep.usage', t('draft.keep.usage'));
        }
        return { op: name };
    }

    //  Sets of people as typed: groups, DIDs and @handles (looked up), or
    //  "none"; |check|ed as sets as they're read
    private async setsFrom(rest: string, t: T, check: boolean): Promise<string[] | EditReply> {
        const words = rest.split(/[\s,]+/).filter(Boolean);
        const sets: string[] = [];
        if (1 === words.length && 'none' === words[0]!.toLowerCase()) {
            return sets;
        }
        for (const w of words) {
            if (w.startsWith('@')) {
                if (!this.b.deps.resolveHandle) {
                    return said('build.handles.no', t('build.handles.no'));
                }
                sets.push(await this.b.deps.resolveHandle(w.slice(1)));
            } else {
                if (check) {
                    parseSet(w);
                }
                sets.push(w);
            }
        }
        return sets;
    }
}
