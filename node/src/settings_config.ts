//  The parts of the settings page that change the node's config file (plan
//  H55): its folders, who may read each, where copies sent to it go, and
//  which programs run on it. settings.ts guards the page and passes on only
//  the owner's own posts; what's here writes the file (config_file.ts) and
//  has the running node take it up. No scripts: each part is a plain form.

import { lstat, readdir, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { ConfigError, FolderNameRe, type Folder, type NodeConfig, type ShareRule } from './config.ts';
import { differences, type ConfigFile, type RawConfig } from './config_file.ts';
import { esc } from './html.ts';
import type { Manager } from './manage.ts';
import { findPerson, PersonError } from './people.ts';

export interface ConfigPagesDeps {
    //  the running node's, changed by |apply|
    config: NodeConfig;
    file: ConfigFile;
    //  have the running node take up what the file now says
    apply: (next: NodeConfig) => void;
    //  how its folders are: files listed in each, and what went wrong
    folders: () => { counts: Map<string, number>; problems: string[]; looking: boolean };
    //  its screens' programs, as the hub is told of them
    programs: () => { name: string; problem: string | null; compute: { steps: number; share: number } }[];
    //  what was deleted from the hub's page (manage.ts)
    bin?: Pick<Manager, 'binSize' | 'emptyBins'>;
    find?: typeof findPerson;
    home?: string;
}

//  What a change couldn't be made for, said on the page
export class ChangeError extends Error {}

export const saysWhy = (e: unknown): string | null =>
    e instanceof ChangeError || e instanceof ConfigError || e instanceof PersonError ? e.message : null;

const MaxPeople = 100;
//  the most folders the chooser shows of one
const MaxChoices = 500;

//  Is |path| at |parent|, or below it?
function within(path: string, parent: string): boolean {
    const rel = relative(parent, path);
    return '' === rel || (!isAbsolute(rel) && '..' !== rel && !rel.startsWith(`..${sep}`));
}

const real = (path: string) => realpath(path).catch(() => resolve(path));

//  Why |path| shouldn't be one of the node's folders, or null: everything in
//  a folder is listed, so not a whole drive or home folder, nor one holding
//  the node's own files (its password on the hub, its sign-ins)
export async function whyNotFolder(path: string, own: { files: string[]; dataDir: string; home: string }): Promise<string | null> {
    if (!isAbsolute(path)) {
        return 'Give the folder’s whole path, like D:\\Art or /home/ana/art.';
    }
    try {
        const s = await lstat(path);
        if (s.isSymbolicLink()) {
            return 'That’s a link to a folder: give the folder itself.';
        }
        if (!s.isDirectory()) {
            return 'That’s a file, not a folder.';
        }
    } catch {
        return 'There’s no folder there, or the node can’t open it.';
    }
    const at = await real(path);
    if (dirname(at) === at) {
        return 'That’s a whole drive: choose a folder in it.';
    }
    if (within(await real(own.home), at)) {
        return 'That holds your whole home folder: choose a folder in it.';
    }
    const dataDir = await real(own.dataDir);
    if (within(at, dataDir)) {
        return 'That’s where the node keeps its own files.';
    }
    for (const f of [dataDir, ...own.files]) {
        if (within(await real(f), at)) {
            return 'That holds the node’s own files, its password on the hub among them: choose a folder without them.';
        }
    }
    return null;
}

//  A short name for |path| that none of |taken| has
export function folderName(path: string, taken: string[]): string {
    const stem = (basename(path).replace(/[^A-Za-z0-9 _.-]/g, '-').replace(/^[^A-Za-z0-9]+/, '') || 'folder').slice(0, 36).trim();
    let name = stem;
    for (let n = 2; taken.includes(name); n++) {
        name = `${stem} ${n}`;
    }
    return name;
}

//  Who may read |folder|, its rules taken together
export function sharedWith(rules: ShareRule[], folder: string): { anyone: boolean; people: { did: string; name?: string }[] } {
    const mine = rules.filter(r => r.folder === folder);
    const people = new Map<string, { did: string; name?: string }>();
    for (const r of mine) {
        for (const did of 'anyone' === r.who ? [] : r.who) {
            people.set(did, { did, ...(r.names?.[did] ? { name: r.names[did] } : {}) });
        }
    }
    return { anyone: mine.some(r => 'anyone' === r.who), people: [...people.values()] };
}

const listOf = (raw: RawConfig, key: string): Record<string, unknown>[] => (Array.isArray(raw[key]) ? (raw[key] as Record<string, unknown>[]) : []);

function setRules(raw: RawConfig, folder: string, rule: Record<string, unknown> | null): void {
    const rules = listOf(raw, 'rules').filter(r => r?.resource !== `folder:${folder}`);
    if (rule) {
        rules.push({ ...rule, resource: `folder:${folder}`, do: ['read'] });
    }
    if (rules.length) {
        raw.rules = rules;
    } else {
        delete raw.rules;
    }
}

const wholeNumber = (v: string | null) => (/^\d{1,9}$/.test(v?.trim() ?? '') ? Number(v) : NaN);

export class ConfigPages {
    private deps: ConfigPagesDeps;

    constructor(deps: ConfigPagesDeps) {
        this.deps = deps;
    }

    //  The page's parts, in order
    sections(): string {
        return this.waiting() + this.foldersPart() + this.binPart() + this.inboxPart() + this.programsPart();
    }

    //  Below the rest: the file itself
    filePart(): string {
        const { file } = this.deps;
        return (
            `<section><h2>The config file</h2><p class="dim">All of this is kept in <code>${esc(file.file)}</code>, which you can also change yourself.</p>` +
            '<form method="post" action="/config/read"><p><button>Read it again</button> <span class="dim">After changing it yourself.</span></p></form>' +
            (file.canUndo
                ? '<form method="post" action="/config/undo"><p><button>Undo the last change made here</button> <span class="dim">Puts the file back as it was before it.</span></p></form>'
                : '') +
            '</section>'
        );
    }

    //  What the file says that the running node doesn't do yet
    private waiting(): string {
        try {
            const { live, restart } = differences(this.deps.config, this.deps.file.read());
            return (
                (live.length ? '<p class="warn">The config file was changed by hand. Press “Read it again”, at the end of this page, to use it.</p>' : '') +
                (restart.length ? `<p class="warn">Start the node again to use what changed in the config file: ${restart.map(esc).join(', ')}.</p>` : '')
            );
        } catch (e) {
            return `<p class="warn">The config file has a mistake, so nothing can be changed here until it’s put right. The node carries on as it was. ${esc((e as Error).message)}</p>`;
        }
    }

    private foldersPart(): string {
        const { config } = this.deps;
        const { counts, problems, looking } = this.deps.folders();
        const one = (f: Folder): string => {
            const { anyone, people } = sharedWith(config.rules, f.name);
            const n = counts.get(f.name) ?? 0;
            const who = anyone ? 'anyone signed in to the hub' : people.length ? `you and ${people.length} other${1 === people.length ? '' : 's'}` : 'only you';
            const wrong = problems.filter(p => p.startsWith(`${f.name}: `) || p.startsWith(`${f.name}/`)).slice(0, 3);
            const hidden = `<input type="hidden" name="folder" value="${esc(f.name)}">`;
            const radio = (value: string, on: boolean, says: string) =>
                `<label><input type="radio" name="who" value="${value}"${on ? ' checked' : ''}> ${says}</label>`;
            return (
                `<div class="folder"><h3>${esc(f.name)}</h3><p class="dim path">${esc(f.path)}</p>` +
                `<p>${n} file${1 === n ? '' : 's'}${looking ? ' <span class="dim">(looking through your folders now)</span>' : ''}. Who can see them: <strong${anyone || people.length ? ' class="shared"' : ''}>${who}</strong>.</p>` +
                wrong.map(p => `<p class="warn">${esc(p)}</p>`).join('') +
                `<details><summary>Change who can see it</summary><form method="post" action="/folders/share">${hidden}` +
                radio('me', !anyone && !people.length, 'Only me') +
                radio('people', !anyone && people.length > 0, 'Me and these people:') +
                '<div class="in">' +
                people
                    .map(p => `<label><input type="checkbox" name="person" value="${esc(p.did)}" checked> ${esc(p.name ?? p.did)}${p.name ? ` <span class="dim did">${esc(p.did)}</span>` : ''}</label>`)
                    .join('') +
                '<label>Add people, by handle, one to a line<br><textarea name="add" rows="2" placeholder="ana.example" spellcheck="false" autocapitalize="off"></textarea></label></div>' +
                radio('anyone', anyone, 'Anyone signed in to the hub') +
                '<p><button class="go">Save</button></p><p class="dim">Others see it only where the hub’s admin lets your node share.</p></form></details>' +
                `<details><summary>${f.uploads ? 'You can add files to it from the hub’s page' : 'Add files to it from the hub’s page'}</summary><form method="post" action="/folders/uploads">${hidden}` +
                `<p>${f.uploads ? 'Files you add on “Your node”, on the hub, are put in this folder.' : 'The node only reads this folder now. Allow it, and files you add on “Your node”, on the hub, are put in it.'} Only you can add them, and they never replace a file. Whoever can see the folder sees them.</p>` +
                `<input type="hidden" name="allow" value="${f.uploads ? '' : 'yes'}"><p><button>${f.uploads ? 'Stop allowing it' : 'Allow it'}</button></p></form></details>` +
                `<details><summary>${f.manage ? 'You can move, rename and delete its files from the hub’s page' : 'Move, rename and delete its files from the hub’s page'}</summary><form method="post" action="/folders/manage">${hidden}` +
                `<p>Only you can, on “Your node”, from any device you’re signed in on. Nothing is ever replaced, and what you delete goes to a bin in this folder, on this computer. Only this page can empty it.</p>` +
                `<input type="hidden" name="allow" value="${f.manage ? '' : 'yes'}"><p><button>${f.manage ? 'Stop allowing it' : 'Allow it'}</button></p></form></details>` +
                `<details><summary>Stop showing this folder</summary><form method="post" action="/folders/remove">${hidden}` +
                '<p>It leaves your node and the hub. The files on your computer aren’t touched.</p><p><button>Stop showing it</button></p></form></details></div>'
            );
        };
        return (
            '<section><h2>Folders</h2><p class="dim">Everything in these folders shows on your node, new files within seconds. </p>' +
            (config.folders.length ? config.folders.map(one).join('') : '<p>None yet.</p>') +
            '<h3>Add a folder</h3><p><a class="button" href="/folders/choose">Choose a folder…</a></p>' +
            '<details><summary>Or type its path</summary>' +
            this.addForm('', '') +
            '</details></section>'
        );
    }

    private addForm(path: string, name: string): string {
        return (
            '<form method="post" action="/folders/add">' +
            (path
                ? `<input type="hidden" name="path" value="${esc(path)}">`
                : '<p><label>Path<br><input class="wide" name="path" required spellcheck="false" autocomplete="off"></label></p>') +
            `<p><label>Name on your node <span class="dim">(optional)</span><br><input name="name" maxlength="40" value="${esc(name)}" autocomplete="off"></label></p>` +
            '<p><button class="go">Add this folder</button> <span class="dim">Only you see it, until you share it.</span></p></form>'
        );
    }

    private binPart(): string {
        const { things, size } = this.deps.bin?.binSize ?? { things: 0, size: 0 };
        if (!things) {
            return '';
        }
        return (
            `<section><h2>Bin</h2><p>${things} thing${1 === things ? '' : 's'} you deleted from the hub’s page, ${(size / 1024 / 1024).toFixed(1)} MB. You can put any of them back there.</p>` +
            '<details><summary>Empty the bin</summary><form method="post" action="/bin/empty"><p>They’re deleted from this computer for good.</p><p><button>Delete them for good</button></p></form></details></section>'
        );
    }

    private inboxPart(): string {
        const { config } = this.deps;
        const option = (value: string, says: string, on: boolean) => `<option value="${esc(value)}"${on ? ' selected' : ''}>${esc(says)}</option>`;
        return (
            '<section><h2>Copies sent to you</h2><p class="dim">When you ask the hub for a copy of a file someone shares with you, your node keeps it in this folder. It never replaces a file already there.</p>' +
            '<form method="post" action="/inbox"><p><label>Put them in <select name="inbox">' +
            option('', 'nowhere: take no copies', !config.inbox) +
            config.folders.map(f => option(f.name, f.name, config.inbox === f.name)).join('') +
            `</select></label></p><p><label>The largest file to take, here or in any folder <input class="num" name="mb" type="number" min="1" max="4096" value="${Math.round(config.receiveBytes / 1024 / 1024)}" required> MB</label></p>` +
            '<p><button>Save</button></p></form></section>'
        );
    }

    private programsPart(): string {
        const { config } = this.deps;
        const now = new Map(this.deps.programs().map(p => [p.name, p]));
        const screens = config.sites.filter(s => 'screen' === s.kind && s.program);
        const head = '<section><h2>Programs that run here</h2><p class="dim">A screen in a room can show what a program on your computer works out. Each program is shut in: it can’t open your files or the network, and it runs only while someone is in the room.</p>';
        if (!screens.length) {
            return `${head}<p>None. <span class="dim">Screens and their programs are listed in the config file.</span></p></section>`;
        }
        const one = (name: string, program: string) => {
            const p = now.get(name);
            const stopped = config.compute.stopped.includes(name);
            const how = stopped
                ? 'stopped'
                : p?.problem
                  ? `<span class="warn">${esc(p.problem)}</span>`
                  : p?.compute.steps
                    ? `ran ${p.compute.steps} time${1 === p.compute.steps ? '' : 's'} in the last minute, using ${(p.compute.share * 100).toFixed(p.compute.share < 0.1 ? 1 : 0)}% of what a run may`
                    : 'not running now';
            return (
                `<input type="hidden" name="shown" value="${esc(name)}"><label><input type="checkbox" name="run" value="${esc(name)}"${stopped ? '' : ' checked'}> ` +
                `${esc(name)} <span class="dim">${esc(program)}: ${how}</span></label>`
            );
        };
        return (
            `${head}<form method="post" action="/compute"><p>Let these run:</p>${screens.map(s => one(s.name, s.program!)).join('')}` +
            `<p><label>Wait at least <input class="num" name="every" type="number" min="2" max="3600" value="${config.compute.everySeconds}" required> seconds between runs</label></p>` +
            '<p><button>Save</button></p></form></section>'
        );
    }

    //  The folders on this computer, to pick one from: |at| one's path, or
    //  "" for where to start. A page in a browser can't open the system's own
    //  chooser and be told the path, so the node shows its own. Not over the
    //  network ("\\server\..."): only opening one tells that server who you are
    async choose(at: string): Promise<string> {
        const link = (path: string, says: string) => `<li><a href="/folders/choose?at=${encodeURIComponent(path)}">${esc(says)}</a></li>`;
        const home = this.deps.home ?? homedir();
        const back = '<p><a href="/">Back to the settings</a></p>';
        if (!at) {
            const drives =
                'win32' === process.platform
                    ? (
                          await Promise.all(
                              [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(async l => {
                                  const drive = `${l}:\\`;
                                  return stat(drive).then(() => drive, () => null);
                              })
                          )
                      ).filter(d => null !== d)
                    : ['/'];
            return `<h1>Choose a folder</h1><section><ul class="pick">${link(home, `Your home folder (${home})`)}${drives.map(d => link(d, d)).join('')}</ul></section>${back}`;
        }
        if (!isAbsolute(at) || /^[\\/]{2}/.test(at) || at.includes('\0')) {
            throw new ChangeError('That isn’t a folder on this computer.');
        }
        const path = resolve(at);
        let inside: string[];
        try {
            inside = (await readdir(path, { withFileTypes: true }))
                .filter(e => e.isDirectory() && !/^[.$]/.test(e.name))
                .map(e => e.name)
                .sort((a, b) => a.localeCompare(b));
        } catch {
            throw new ChangeError('The node can’t open that folder.');
        }
        const up = dirname(path);
        const why = await this.whyNot(path);
        return (
            `<h1>Choose a folder</h1><section><p class="path"><strong>${esc(path)}</strong></p>` +
            (why ? `<p class="dim">${esc(why)}</p>` : this.addForm(path, folderName(path, this.deps.config.folders.map(f => f.name)))) +
            `<h3>Folders in it</h3><ul class="pick">${link(up === path ? '' : up, '↑ up')}` +
            inside.slice(0, MaxChoices).map(n => link(join(path, n), n)).join('') +
            `</ul>${inside.length ? '' : '<p class="dim">None.</p>'}${inside.length > MaxChoices ? `<p class="dim">Only the first ${MaxChoices} are shown.</p>` : ''}</section>${back}`
        );
    }

    private whyNot(path: string): Promise<string | null> {
        const { config, file } = this.deps;
        return whyNotFolder(path, {
            files: [file.file, ...(config.direct ? [config.direct.tokenFile] : [])],
            dataDir: config.dataDir,
            home: this.deps.home ?? homedir(),
        });
    }

    //  A post to one of these parts: what was done, to say on the page, or
    //  null where |path| isn't one of them
    async post(path: string, form: URLSearchParams): Promise<string | null> {
        const { file } = this.deps;
        const change = (edit: (raw: RawConfig) => void) => this.deps.apply(file.change(edit));
        switch (path) {
            case '/folders/add': {
                //  (Windows' "Copy as path" puts quotes around it)
                const typed = (form.get('path') ?? '').trim().replace(/^"(.*)"$/, '$1');
                const why = await this.whyNot(typed);
                if (why) {
                    throw new ChangeError(why);
                }
                const at = resolve(typed);
                let name = (form.get('name') ?? '').trim();
                if (name && !FolderNameRe.test(name)) {
                    throw new ChangeError('A folder’s name has letters, digits, spaces and _ . - only, up to 40, and starts with a letter or digit.');
                }
                change(raw => {
                    const folders = listOf(raw, 'folders');
                    const names = folders.map(f => String(f?.name));
                    name ||= folderName(at, names);
                    if (names.includes(name)) {
                        throw new ChangeError(`There’s a folder named ${name} already: give this one another name.`);
                    }
                    raw.folders = [...folders, { name, path: at.replace(/\\/g, '/') }];
                    //  (a name used before brings no one it was shared with)
                    setRules(raw, name, null);
                });
                return `${name} is added. Its files show once the node has looked through them.`;
            }
            case '/folders/remove': {
                const name = this.folderIn(form);
                change(raw => {
                    raw.folders = listOf(raw, 'folders').filter(f => f?.name !== name);
                    setRules(raw, name, null);
                    if (raw.inbox === name) {
                        delete raw.inbox;
                    }
                });
                return `${name} isn’t shown any more.`;
            }
            case '/folders/manage':
            case '/folders/uploads': {
                const key = '/folders/manage' === path ? 'manage' : 'uploads';
                const name = this.folderIn(form);
                const allow = 'yes' === form.get('allow');
                change(raw => {
                    for (const f of listOf(raw, 'folders').filter(f => f?.name === name)) {
                        if (allow) {
                            f[key] = true;
                        } else {
                            delete f[key];
                        }
                    }
                });
                if ('manage' === key) {
                    return allow ? `You can move, rename and delete ${name}’s files from the hub’s page.` : `${name}’s files can’t be moved, renamed or deleted from the hub’s page.`;
                }
                return allow ? `You can add files to ${name} from the hub’s page.` : `${name} takes no files from the hub’s page.`;
            }
            case '/bin/empty':
                await this.deps.bin?.emptyBins();
                return 'The bin is empty.';
            case '/folders/share':
                return this.share(form, change);
            case '/inbox': {
                const inbox = form.get('inbox') ?? '';
                const mb = wholeNumber(form.get('mb'));
                change(raw => {
                    if (inbox) {
                        raw.inbox = inbox;
                    } else {
                        delete raw.inbox;
                    }
                    raw.receiveMB = mb;
                });
                return inbox ? `Copies sent to you go into ${inbox}.` : 'Your node takes no copies.';
            }
            case '/compute': {
                const shown = form.getAll('shown');
                const run = form.getAll('run');
                change(raw => {
                    const before = (raw.compute ?? {}) as Record<string, unknown>;
                    const others = (Array.isArray(before.stopped) ? (before.stopped as string[]) : []).filter(n => !shown.includes(n));
                    raw.compute = { ...before, stopped: [...others, ...shown.filter(n => !run.includes(n))], everySeconds: wholeNumber(form.get('every')) };
                });
                return 'Saved.';
            }
            case '/config/read':
                this.deps.apply(file.read());
                return 'The config file was read again.';
            case '/config/undo':
                if (!file.canUndo) {
                    throw new ChangeError('There’s nothing to undo.');
                }
                this.deps.apply(file.undo());
                return 'The last change is undone.';
            default:
                return null;
        }
    }

    private folderIn(form: URLSearchParams): string {
        const name = form.get('folder') ?? '';
        if (!this.deps.config.folders.some(f => f.name === name)) {
            throw new ChangeError('That folder isn’t one of your node’s any more.');
        }
        return name;
    }

    private async share(form: URLSearchParams, change: (edit: (raw: RawConfig) => void) => void): Promise<string> {
        const folder = this.folderIn(form);
        const who = form.get('who');
        if ('me' === who) {
            change(raw => setRules(raw, folder, null));
            return `Only you can see ${folder}.`;
        }
        if ('anyone' === who) {
            change(raw => setRules(raw, folder, { who: 'anyone' }));
            return `Anyone signed in to the hub can see ${folder}.`;
        }
        if ('people' !== who) {
            throw new ChangeError('Choose who can see it.');
        }
        const kept = form.getAll('person');
        const added = [...new Set((form.get('add') ?? '').split(/[\s,;]+/).filter(Boolean))];
        if (kept.length + added.length > MaxPeople) {
            throw new ChangeError(`A folder can be shared with up to ${MaxPeople} people.`);
        }
        const names = new Map(sharedWith(this.deps.config.rules, folder).people.map(p => [p.did, p.name]));
        //  all found before anything is written: one that isn't leaves it as it was
        for (const p of await Promise.all(added.map(a => (this.deps.find ?? findPerson)(a)))) {
            kept.push(p.did);
            names.set(p.did, p.handle ?? names.get(p.did));
        }
        const dids = [...new Set(kept)];
        if (!dids.length) {
            throw new ChangeError('Name someone to share it with, or choose “Only me”.');
        }
        const said = Object.fromEntries(dids.flatMap(d => (names.get(d) ? [[d, names.get(d)!]] : [])));
        change(raw => setRules(raw, folder, { who: dids, ...(Object.keys(said).length ? { names: said } : {}) }));
        return `You and ${dids.length} other${1 === dids.length ? '' : 's'} can see ${folder}.`;
    }
}
