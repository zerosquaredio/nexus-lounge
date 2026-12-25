//  The files on one's own node moved, renamed, deleted and put back from its
//  page (/node, hub plan H55), and folders made. The node does it (its
//  manage.ts; node 1.10), in the folders its owner allowed there, and holds
//  to it that nothing is replaced and that what's deleted can be put back;
//  the hub asks for it in its owner's name, and says how it went. Tags for
//  many files at once too (node 1.11), wherever they are on the node.

import type { HubConfig } from './config.ts';
import { Limiter } from './limiter.ts';
import { fileTag } from './node_about.ts';
import type { Arranged, NodeFiles } from './node_files.ts';
import { NodePagePath } from './node_page.ts';
import type { Registry } from './registry.ts';

//  the most in one form, and from one person in an hour
export const MaxItems = 200;
const PerHour = 600;
//  the most of an address given to the things in it (a node is asked more
//  than once for the rest)
const MaxQuery = 9000;

export interface NodeArrangesDeps {
    config: Pick<HubConfig, 'nodes'>;
    registry: Registry;
    files: NodeFiles;
    now?: () => number;
}

//  The part of the page to go back to, from what it said of itself
export function backTo(said: string | null): string {
    const from = new URLSearchParams((said ?? '').slice(0, 2000));
    const q = new URLSearchParams();
    for (const k of ['in', 'find', 'tag', 'page', 'bin', 'file']) {
        if (from.has(k)) {
            q.set(k, from.get(k)!);
        }
    }
    return `${NodePagePath}${q.size ? `?${q}` : ''}#files`;
}

const last = (path: string) => path.split('/').pop()!;
const things = (n: number) => `${n} thing${1 === n ? '' : 's'}`;

//  The first few that failed, by name, and why
const someOf = (failed: { path: string; why: string }[], called: (path: string) => string) =>
    `${failed.slice(0, 5).map(f => `${called(f.path)} (${f.why})`).join('; ')}${failed.length > 5 ? `; and ${failed.length - 5} more` : ''}`;

export class NodeArranges {
    private deps: NodeArrangesDeps;
    private limit: Limiter;

    constructor(deps: NodeArrangesDeps) {
        this.deps = deps;
        this.limit = new Limiter(PerHour, 60 * 60 * 1000, deps.now ?? Date.now);
    }

    //  |did|'s |form| done, how it went kept for their next page; where to go
    async take(did: string, form: URLSearchParams): Promise<string> {
        let back = backTo(form.get('back'));
        const say = (ok: boolean, text: string) => {
            this.deps.files.note(did, { ok, text });
            return back;
        };
        const { config, registry, files } = this.deps;
        const node = config.nodes.enabled ? registry.leavesOf(did).find(l => 'node' === l.kind && l.sysopDid === did) : null;
        if (!node || 'active' !== node.state) {
            return say(false, 'You have no node here.');
        }
        if (!node.connected) {
            return say(false, 'Your node isn’t connected, so nothing was changed. Try again once it is.');
        }
        const what = form.get('do') ?? '';
        const paths = [...new Set(form.getAll('item'))].filter(p => p && p.length <= 1024);
        const to = (form.get('to') ?? '').slice(0, 1024);
        const name = (form.get('name') ?? '').trim().slice(0, 200);
        if (!['folder', 'rename', 'move', 'delete', 'restore', 'tag', 'untag'].includes(what)) {
            return say(false, 'That wasn’t understood.');
        }
        if ('folder' !== what && !paths.length) {
            return say(false, 'Choose some files or folders first, by the boxes beside them.');
        }
        if (paths.length > MaxItems) {
            return say(false, `That’s more than ${MaxItems} at once: choose fewer.`);
        }
        if ('move' === what && !to) {
            return say(false, 'Choose which folder to move them to.');
        }
        if (['folder', 'rename'].includes(what) && !name) {
            return say(false, 'Give it a name.');
        }
        const tags = [...new Set((form.get('tags') ?? '').slice(0, 2000).split(/[,\n]/).map(fileTag).filter(Boolean))].slice(0, 20);
        const tagging = 'tag' === what || 'untag' === what;
        if (tagging && !tags.length) {
            return say(false, 'Write a tag first, or a few with commas between.');
        }
        if (!this.limit.allow(did)) {
            return say(false, 'Too many changes in an hour. Try again later.');
        }
        if (tagging) {
            let tagged = 0;
            const failed: { path: string; why: string }[] = [];
            for (const some of inQueries(paths)) {
                const r = await files.tagMany(node, [...tags.map((t): [string, string] => ['tag' === what ? 'add' : 'remove', t]), ...some.map((p): [string, string] => ['path', p])]);
                if ('why' in r) {
                    failed.push({ path: 1 === some.length ? some[0]! : 'the rest', why: r.why });
                    break;
                }
                tagged += r.tagged;
                failed.push(...r.failed);
            }
            if (tagged) {
                await files.readList(node);
            }
            const those = `${1 === tags.length ? 'the tag' : 'the tags'} ${tags.join(', ')}`;
            const on = `${tagged} file${1 === tagged ? '' : 's'}`;
            return say(!failed.length, [...(tagged ? ['tag' === what ? `Added ${those} to ${on}.` : `Took ${those} off ${on}.`] : []), ...(failed.length ? [`Not done: ${someOf(failed, last)}.`] : [])].join(' '));
        }
        const said: [string, string][] = [['do', what], ...('move' === what || 'folder' === what ? [['to', to] as [string, string]] : []), ...('folder' === what || 'rename' === what ? [['name', name] as [string, string]] : [])];
        const done: Arranged[] = [];
        const failed: { path: string; why: string }[] = [];
        for (const some of 'folder' === what ? [[]] : inQueries(paths)) {
            const r = await files.arrange(node, [...said, ...some.map((p): [string, string] => ['path', p])]);
            if ('why' in r) {
                failed.push(...(some.length ? some : [to]).map(path => ({ path, why: r.why })));
                //  the rest would go the same way
                break;
            }
            done.push(...r.done);
            failed.push(...r.failed);
        }
        if (done.length) {
            await files.readList(node);
        }
        const now = done[0]?.now;
        if ('folder' === what && now) {
            back = backTo(new URLSearchParams({ in: now }).toString());
        }
        if ('rename' === what && now) {
            //  the page shown was of what had the old name
            const was = new URLSearchParams(form.get('back') ?? '');
            for (const k of ['in', 'file']) {
                if (was.get(k) === paths[0]) {
                    was.set(k, now);
                }
            }
            back = backTo(was.toString());
        }
        return say(!failed.length, this.words(what, to, done, failed, paths.length));
    }

    private words(what: string, to: string, done: Arranged[], failed: { path: string; why: string }[], asked: number): string {
        //  (what's in the bin is asked for by its number there)
        const called = (p: string) => ('restore' === what ? 'one of them' : last(p));
        const out: string[] = [];
        if (done.length) {
            const one = 1 === done.length ? called(done[0]!.path) : things(done.length);
            const now = done[0]!.now ?? '';
            const pictures = done.filter(d => d.picture).length;
            const along = !pictures ? '' : 1 === done.length ? ', and its picture with it' : `, and ${1 === pictures ? 'a model’s picture' : `${pictures} models’ pictures`} with them`;
            out.push(
                'folder' === what
                    ? `Made the folder ${last(now)}.`
                    : 'rename' === what
                      ? `${one} is now called ${last(now)}${along}.`
                      : 'move' === what
                        ? `Moved ${one} to ${to}${along}.`
                        : 'delete' === what
                          ? `Moved ${one} to the bin on your node${along}. You can put ${1 === done.length ? 'it' : 'them'} back from there.`
                          : 1 === done.length
                            ? `Put ${last(now)} back in ${now.split('/').slice(0, -1).join('/')}.`
                            : `Put ${one} back.`
            );
            const renamed = 'move' === what ? done.filter(d => d.now && last(d.now) !== last(d.path)) : [];
            if (renamed.length) {
                out.push(`The name was taken, so ${renamed.slice(0, 5).map(d => `${last(d.path)} became ${last(d.now!)}`).join(', ')}${renamed.length > 5 ? `, and ${renamed.length - 5} more likewise` : ''}.`);
            }
        }
        if (failed.length) {
            out.push(
                `${1 === asked ? 'Not done' : `${things(Math.max(asked - done.length, failed.length))} not done`}: ${someOf(failed, called)}.`
            );
        }
        return out.join(' ');
    }
}

//  |paths| in as many askings as they need
export function inQueries(paths: readonly string[]): string[][] {
    const out: string[][] = [];
    let room = 0;
    for (const p of paths) {
        const size = encodeURIComponent(p).length + 6;
        if (!out.length || size > room) {
            out.push([]);
            room = MaxQuery;
        }
        out.at(-1)!.push(p);
        room -= size;
    }
    return out;
}
