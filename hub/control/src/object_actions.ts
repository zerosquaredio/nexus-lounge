//  Actions on live objects (build_object_actions.md): what a program's
//  manifest says people may do with its objects, and the hub's checks of a
//  request to do one, before the object's program decides what follows.
//
//  An action has a name, a label for its button, at most eight arguments
//  of the kinds value types have (a number within limits, text of a
//  length, a choice, yes or no), and who may use it: anyone in the world,
//  anyone in the object's place, anyone near it, or its owner.

export type ArgSpec =
    | { kind: 'number'; min: number; max: number }
    | { kind: 'text'; maxLength: number }
    | { kind: 'choice'; of: string[] }
    | { kind: 'boolean' };

//  handlers: a mob's keeper and those its record names (build_mobs.md §9)
//  listed: those the object's own record names for that action, as sets
//  of people (build_groups.md stage 3); never in a program's manifest
export type Who = 'anyone' | 'here' | 'near' | 'owner' | 'handlers' | 'listed';
export const Whos: Who[] = ['anyone', 'here', 'near', 'owner', 'handlers'];

//  What every mob has, given by the hub, not its program (build_mobs.md
//  §9): for its handlers, its keeper and the hub's moderators
export const MobActions: ActionSpec[] = [
    { name: 'home', label: 'Send home', args: {}, who: 'handlers', say: '{by} sends {object} home' },
    {
        name: 'go',
        label: 'Send to a place',
        args: { place: { kind: 'text', maxLength: 40 } },
        who: 'handlers',
        say: '{by} sends {object} to {place}',
    },
    {
        name: 'reset',
        label: 'Reset',
        args: {},
        who: 'handlers',
        confirm: 'Send it home and start it afresh? It forgets what it was doing.',
        say: '{by} resets {object}',
    },
];
export const MobActionNames = new Set(MobActions.map(a => a.name));

export interface ActionSpec {
    name: string;
    label: string;
    args: Record<string, ArgSpec>;
    who: Who;
    //  a question a view asks first
    confirm?: string;
    //  a line said in the object's place when it's done, filled from {by}
    //  (who did it), {object} (its title) and its arguments: "{by} moves {move}"
    say?: string;
}

export type ActionArgs = Record<string, number | string | boolean>;

export const MaxActions = 16;
export const MaxArgs = 8;
//  the most one argument may carry, and all of them
export const MaxArgChars = 200;
export const MaxArgsBytes = 1024;
//  what a program may say when it refuses
export const MaxRefusal = 120;
//  an action's line, as declared and as said
export const MaxSay = 120;
export const MaxSaid = 200;
//  a placeholder in an action's line
const PlaceholderRe = /\{([^{}]*)\}/g;
//  numbers an argument's limits may reach
const Big = 1e15;
const NameRe = /^[a-z][a-z0-9-]{0,23}$/;
const ArgNameRe = /^[a-zA-Z][a-zA-Z0-9]{0,23}$/;
const WordRe = /^[a-z0-9][a-z0-9-]{0,23}$/;

const obj = (v: unknown): Record<string, unknown> =>
    v && 'object' === typeof v && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

//  Text shown to everyone, as chat cleans it: no control or direction
//  characters, spaces run together, cut to |max| characters
export function plainText(v: string, max: number): string {
    const plain = v
        .replace(/(?!‍)[\p{Cc}\p{Cf}]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return Array.from(plain).slice(0, max).join('').trim();
}

function argSpecOf(value: unknown): ArgSpec | null {
    const a = obj(value);
    switch (a.kind) {
        case 'number': {
            const { min, max } = a;
            if (
                'number' !== typeof min ||
                'number' !== typeof max ||
                !Number.isFinite(min) ||
                !Number.isFinite(max) ||
                min > max ||
                Math.abs(min) > Big ||
                Math.abs(max) > Big
            ) {
                return null;
            }
            return { kind: 'number', min, max };
        }
        case 'text': {
            const n = a.maxLength;
            return Number.isInteger(n) && (n as number) >= 1 && (n as number) <= MaxArgChars
                ? { kind: 'text', maxLength: n as number }
                : null;
        }
        case 'choice': {
            const of = a.of;
            if (
                !Array.isArray(of) ||
                !of.length ||
                of.length > 16 ||
                of.some(w => 'string' !== typeof w || !WordRe.test(w)) ||
                new Set(of).size !== of.length
            ) {
                return null;
            }
            return { kind: 'choice', of: of as string[] };
        }
        case 'boolean':
            return { kind: 'boolean' };
        default:
            return null;
    }
}

//  A manifest's actions, or null if it has some the hub can't take (so the
//  program isn't taken either): at most 16, each named once
export function actionsOf(value: unknown): ActionSpec[] | null {
    if (undefined === value) {
        return [];
    }
    if (!Array.isArray(value) || value.length > MaxActions) {
        return null;
    }
    const out: ActionSpec[] = [];
    for (const item of value) {
        const a = obj(item);
        const name = a.name;
        if ('string' !== typeof name || !NameRe.test(name) || out.some(o => o.name === name)) {
            return null;
        }
        if (!Whos.includes(a.who as Who)) {
            return null;
        }
        const label = 'string' === typeof a.label ? plainText(a.label, 40) : '';
        const confirm = 'string' === typeof a.confirm ? plainText(a.confirm, 80) : '';
        const say = 'string' === typeof a.say ? plainText(a.say, MaxSay) : '';
        const given = undefined === a.args ? {} : a.args;
        if (!given || 'object' !== typeof given || Array.isArray(given)) {
            return null;
        }
        const entries = Object.entries(given as Record<string, unknown>);
        if (entries.length > MaxArgs) {
            return null;
        }
        const args: Record<string, ArgSpec> = {};
        for (const [argName, spec] of entries) {
            const checked = ArgNameRe.test(argName) ? argSpecOf(spec) : null;
            if (!checked) {
                return null;
            }
            args[argName] = checked;
        }
        //  a line names only who, the object, and its own arguments
        for (const [, word] of say.matchAll(PlaceholderRe)) {
            if ('by' !== word && 'object' !== word && !Object.hasOwn(args, word!)) {
                return null;
            }
        }
        out.push({
            name,
            label: label || name,
            args,
            who: a.who as Who,
            ...(confirm ? { confirm } : {}),
            ...(say ? { say } : {}),
        });
    }
    return out;
}

//  What a request's arguments are, as the action declares them: names it
//  doesn't declare are dropped, and a value that doesn't fit is refused,
//  saying why. A number may come as text (from a command or a form)
export function checkArgs(action: ActionSpec, given: unknown): { args: ActionArgs } | { refused: string } {
    const g = obj(given);
    const args: ActionArgs = {};
    for (const [name, spec] of Object.entries(action.args)) {
        if (!Object.hasOwn(g, name) || undefined === g[name] || null === g[name] || '' === g[name]) {
            continue;
        }
        const v = g[name];
        switch (spec.kind) {
            case 'number': {
                const n =
                    'number' === typeof v
                        ? v
                        : 'string' === typeof v && v.length <= 40
                          ? Number(v.trim())
                          : NaN;
                if (!Number.isFinite(n) || n < spec.min || n > spec.max) {
                    return { refused: `"${name}" must be a number from ${spec.min} to ${spec.max}.` };
                }
                args[name] = n;
                break;
            }
            case 'text': {
                if ('string' !== typeof v || Array.from(v).length > Math.min(spec.maxLength, MaxArgChars)) {
                    return { refused: `"${name}" must be text of at most ${spec.maxLength} characters.` };
                }
                const text = plainText(v, spec.maxLength);
                if (text) {
                    args[name] = text;
                }
                break;
            }
            case 'choice': {
                const word = 'string' === typeof v ? v.trim().toLowerCase() : '';
                if (!spec.of.includes(word)) {
                    return { refused: `"${name}" must be one of: ${spec.of.join(', ')}.` };
                }
                args[name] = word;
                break;
            }
            case 'boolean': {
                const yes = true === v || 'true' === v || 'yes' === v || 'on' === v;
                const no = false === v || 'false' === v || 'no' === v || 'off' === v;
                if (!yes && !no) {
                    return { refused: `"${name}" must be yes or no.` };
                }
                args[name] = yes;
                break;
            }
        }
    }
    if (Buffer.byteLength(JSON.stringify(args)) > MaxArgsBytes) {
        return { refused: 'That is more than an action can carry.' };
    }
    return { args };
}

//  How a view says who may use an action, of an object called |title|
export function whoWords(who: Who, title: string): string {
    switch (who) {
        case 'anyone':
            return 'anyone in the world';
        case 'here':
            return `anyone in the same place as ${title}`;
        case 'near':
            return `anyone standing near ${title}`;
        case 'owner':
            return `${title}'s owner`;
        case 'handlers':
            return `${title}'s handlers`;
        case 'listed':
            return `those ${title}'s owner names`;
    }
}

//  An action's line, when it declares one, as said once it's done: its
//  placeholders filled, an argument not given left out, cleaned as chat is
export function sayLine(action: ActionSpec, by: string, object: string, args: ActionArgs): string | null {
    if (!action.say) {
        return null;
    }
    const filled = action.say.replace(PlaceholderRe, (_, word: string) => {
        if ('by' === word) {
            return by;
        }
        if ('object' === word) {
            return object;
        }
        const v = args[word];
        return undefined === v ? '' : 'boolean' === typeof v ? (v ? 'yes' : 'no') : String(v);
    });
    return plainText(filled, MaxSaid) || null;
}
