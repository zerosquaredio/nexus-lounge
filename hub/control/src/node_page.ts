//  "Your node" (/node, hub plan H55): what a node is, how to run one, and
//  the files on one's own, as folders. HTML: the folder shown is in the
//  address (?in=art/sketches; ?find= and ?tag= look through all of them), so a list of thousands is sent a page at a
//  time. Its one script puts files in the folder shown (node_upload.ts),
//  where the node takes them.

import { sizeText } from './board_files.ts';
import { esc } from './html.ts';
import { fileTag } from './node_about.ts';
import type { NodeFile } from './node_files.ts';
import { NodeUploadPath, NodeUploadScriptPath } from './node_upload.ts';

export const NodePagePath = '/node';
//  what one says of a file, and of a tag (node_describe.ts)
export const DescribePath = '/node/describe';
export const HideTagPath = '/node/hide-tag';
//  the node's own settings page, on its owner's computer
export const NodeSettingsUrl = 'http://localhost:8831/';
const Guide = 'https://github.com/zerosquaredio/nexus-lounge/blob/master/node/README.md';
//  what the node takes (its files.ts AddedKinds; a test compares them)
export const NodeAccepts =
    '.png,.jpg,.jpeg,.webp,.txt,.md,.hjson,.ans,.glb,.vrm,.opus,.ogg,.kokoro,.wasm,.ts,.json,' +
    '.gltf,.bin,.fbx,.obj,.mtl,.stl,.ply,.dae,.blend,.ktx2,.hdr,.exr,.tga,.vrma,.bvh,.wav,.mp3,.flac';
//  files on a page
export const PerPage = 100;

export const NodePageStyle = `
.node-how { display: flex; gap: var(--s3); align-items: stretch; margin: var(--s4) 0; padding: 0; list-style: none; }
.node-how li { flex: 1; text-align: center; }
.node-how li.to { flex: 0 0 2.5rem; align-self: center; color: var(--accent); font-size: var(--t-2xl); }
.node-how svg { width: 5.5rem; height: 5.5rem; fill: none; stroke: var(--accent); stroke-width: 2.5; stroke-linejoin: round; stroke-linecap: round; }
.node-how svg .soft { stroke: var(--dim); }
.node-how svg .fill { fill: var(--accent); stroke: none; }
.node-how strong { display: block; }
@media (max-width: 34rem) {
  .node-how { flex-direction: column; }
  .node-how li:not(.to) { display: grid; grid-template-columns: 4.5rem 1fr; gap: 0 var(--s3); text-align: left; align-items: center; }
  .node-how svg { width: 4.5rem; height: 4.5rem; grid-row: 1 / 3; }
  .node-how strong { align-self: end; } .node-how span { align-self: start; }
  .node-how li.to { flex: none; transform: rotate(90deg); line-height: 1; } }
.node-more details { border-top: 1px solid var(--line); padding: var(--s2) 0; }
.node-more details:last-of-type { border-bottom: 1px solid var(--line); }
.node-more summary { cursor: pointer; font-weight: 600; }
#node-add.over { outline: 2px dashed var(--accent); outline-offset: 2px; } #node-add h3 { margin-top: 0; }
#node-add-list { overflow-wrap: anywhere; }
section.panel { margin: var(--s4) 0; } section.panel h2 { margin-top: 0; } section.panel > :last-child { margin-bottom: 0; }
.node-files td { overflow-wrap: anywhere; }
.node-files td:nth-child(2) { overflow-wrap: normal; }
.node-files .n { white-space: nowrap; text-align: right; }
.node-files small, .node-tags { font-size: var(--t-sm); } .node-tags > * { display: inline-block; margin-right: var(--s2); }
.node-find { display: flex; flex-wrap: wrap; gap: var(--s2); align-items: center; } .node-find input { flex: 0 1 18rem; min-width: 0; } .node-find > * { margin: 0; }
.node-files .edit { font-size: var(--t-sm); margin-left: var(--s2); }
h3.node-one { overflow-wrap: anywhere; } form.node-one :is(input, textarea) { width: 100%; max-width: 30rem; box-sizing: border-box; }
.node-files .kind { display: inline-block; width: 1.6em; }
`;

const Computer = `<svg viewBox="0 0 64 64" aria-hidden="true"><rect x="6" y="10" width="52" height="34" rx="3"/><path d="M24 54h16M32 44v10" class="soft"/><path d="M20 22h8l3 3h13v12H20z"/></svg>`;
const HubSign = `<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="9"/><circle cx="32" cy="32" r="3" class="fill"/><path d="M32 23V10M39.800 36.500l11 6.500M24.200 36.500l-11 6.500" class="soft"/><circle cx="32" cy="7" r="3"/><circle cx="54" cy="45" r="3"/><circle cx="10" cy="45" r="3"/></svg>`;
const World = `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M6 50l12-22h28l12 22z" class="soft"/><path d="M32 12l9 5v10l-9 5-9-5V17zM23 17l9 5 9-5M32 22v10"/><circle cx="18" cy="38" r="3" class="fill"/><path d="M14 48c0-7 8-7 8 0"/><circle cx="46" cy="38" r="3" class="fill"/><path d="M42 48c0-7 8-7 8 0"/></svg>`;

//  What a node is: a picture, a few words, and more for whoever wants it
export function aboutNodes(): string {
    return `<style>${NodePageStyle}</style>
<p>A node is a small program that runs on your own computer. It brings your files into the shared world, without uploading them all somewhere else first.</p>
<ol class="node-how">
<li>${Computer}<strong>Your computer</strong><span class="dim">Your files stay here, in the folders you choose.</span></li>
<li class="to" aria-hidden="true">&#8644;</li>
<li>${HubSign}<strong>The hub</strong><span class="dim">Asks your node for a file when it’s needed.</span></li>
<li class="to" aria-hidden="true">&#8644;</li>
<li>${World}<strong>The shared world</strong><span class="dim">Your files open here: for you alone, unless you share a folder.</span></li>
</ol>`;
}

//  |how|: with the picture among it, for a page that hasn't it at the top
export function moreAboutNodes(how = false): string {
    return `<section class="node-more"><h2>More about nodes</h2>${how ? `
<details><summary>How does it work?</summary>${aboutNodes()}</details>` : ''}
<details><summary>What can I do with one?</summary>
<ul><li>Open your pictures, text, ANSI art and 3D models from inside the world.</li>
<li>Play your own music on a room’s radio, where the hub’s admin allows it.</li>
<li>Follow news feeds and webcams, fetched by your computer.</li>
<li>Show files from your Dropbox.</li></ul></details>
<details><summary>What can the hub see?</summary>
<p>Only the folders you list, and the files in them: their names, sizes and contents. Hidden files, shortcuts and everything else on your computer are left out. Your computer connects out to the hub, so nothing on it is opened to the internet.</p>
<p>The hub keeps copies of files that have been opened, and of small ones, so that they still open while your computer is off. Remove a file from your folder and its copy goes too, soon after your node next connects. Remove the node and all its copies go.</p></details>
<details><summary>Can the hub change my files?</summary>
<p>No. You can add files to your node from this page, on any device you’re signed in on, but only to folders you’ve allowed on the node itself. Your node takes only the kinds of file the world uses that way, and never replaces or deletes one. Titles and tags you give files here are kept on your node beside them, and the files stay as they are. An object’s program runs only if you name it in the node’s settings, shut in so that it can’t reach your files.</p></details>
<details><summary>Who else can see my files?</summary>
<p>No one, to begin with: they’re shown to you alone. You can share a folder with people you name, or with anyone signed in, in the node’s own settings. The hub’s admin decides which nodes may share.</p></details>
<details><summary>Does my computer have to stay on?</summary>
<p>No. While it’s off, files the hub has a copy of still open, and the rest wait until your node is back.</p></details>
<p><a href="${Guide}" rel="noopener">The full guide</a> covers every setting.</p></section>`;
}

//  How to get one running, as it is now: by hand
export function installNode(): string {
    return `<section class="panel"><h2>Install it</h2>
<p>There’s no installer yet, so for now it’s set up by hand: you’ll need to be at ease with a command line. It runs on Windows, Mac and Linux, with <a href="https://nodejs.org/" rel="noopener">Node.js</a> 24 or newer.</p>
<p><a href="${Guide}" rel="noopener">Follow the setup guide</a></p></section>`;
}

//  The node's own settings, on this computer: the hub can't see or change them
export function nodeSettings(): string {
    return `<section class="panel"><h2>Settings</h2>
<p>Your folders, sharing and accounts are set on your own computer, not on the hub.</p>
<p><a href="${NodeSettingsUrl}" rel="noreferrer noopener" target="_blank">Open my node’s settings</a> <span class="dim">(only on the computer it runs on, while it’s running)</span></p>
<p class="hint">The first time in a browser, use the link the node shows when it starts, or open the file <code>open-settings.html</code> in its data folder (<code>node-data</code>). After that the browser is remembered.</p></section>`;
}

const Kinds: Record<string, [string, string]> = {
    image: ['▣', 'picture'],
    text: ['≡', 'text'],
    ansi: ['▓', 'ANSI art'],
    model: ['◆', '3D model'],
    audio: ['♪', 'music'],
    voice: ['◖', 'voice'],
};

interface Shown {
    //  folders in the one shown, each with all that's under it
    folders: { name: string; files: number; size: number }[];
    files: NodeFile[];
}

//  What's in |folder| ("" for the top), of |files| as the node listed them;
//  null when nothing is under it
//  (|empty|: folders to show though nothing is in them)
export function inFolder(files: readonly NodeFile[], folder: string, empty: readonly string[] = []): Shown | null {
    const start = folder ? `${folder}/` : '';
    const folders = new Map<string, { name: string; files: number; size: number }>();
    const here: NodeFile[] = [];
    for (const f of files) {
        //  a site's picture is shown with its site, not as a file
        if (!f.path.startsWith(start) || f.path.startsWith('@sites/')) {
            continue;
        }
        const rest = f.path.slice(start.length);
        const slash = rest.indexOf('/');
        if (slash < 0) {
            here.push(f);
            continue;
        }
        const name = rest.slice(0, slash);
        const sub = folders.get(name) ?? { name, files: 0, size: 0 };
        sub.files++;
        sub.size += f.size;
        folders.set(name, sub);
    }
    for (const name of folder ? [] : empty) {
        if (!folders.has(name)) {
            folders.set(name, { name, files: 0, size: 0 });
        }
    }
    if (folder && !folders.size && !here.length && !empty.includes(folder)) {
        return null;
    }
    const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'en', { numeric: true });
    const named = here.map(f => ({ name: f.path.slice(start.length), f })).sort(byName);
    return { folders: [...folders.values()].sort(byName), files: named.map(x => x.f) };
}

export interface Adds {
    folders: readonly string[];
    maxMB: number;
    connected: boolean;
    //  tags hidden everywhere; none given where the node takes no corrections
    hidden?: readonly string[] | null;
}

//  Adding files to |folder|, from any device its owner is signed in on
function addFiles(folder: string, { folders, maxMB, connected }: Adds): string {
    if (!maxMB || folder.startsWith('@')) {
        return '';
    }
    if (!folders.length) {
        return '<p class="hint">To add files from here, first allow it for a folder in your node’s own settings, on the computer it runs on.</p>';
    }
    if (!folder) {
        return `<p class="hint">You can add files to ${folders.map(f => `<a href="${esc(link(f))}">${esc(f)}</a>`).join(', ')}: open the folder first.</p>`;
    }
    if (!folders.includes(folder.split('/')[0]!)) {
        return '<p class="hint">Your node doesn’t take files into this folder. You can allow it in the node’s own settings, on the computer it runs on.</p>';
    }
    if (!connected) {
        return '<p class="hint">You can add files here once your node is connected.</p>';
    }
    return `<section id="node-add" class="panel" data-to="${NodeUploadPath}" data-in="${esc(folder)}" data-max="${maxMB}"><h3>Add files to ${esc(folder)}</h3>
<p><label for="node-add-files">Choose files, or drop them here</label><br><input id="node-add-files" type="file" multiple accept="${NodeAccepts}"></p>
<p class="hint">Pictures, text, ANSI art, models, animations, sounds, voices, and objects’ programs (.wasm, .ts, .json), up to ${maxMB} MB each. No zips: unpack them first. They go through the hub to your computer. Nothing there is ever replaced: a name that’s taken gets a number.</p>
<ul id="node-add-list"></ul><p id="node-add-said" role="status"></p>
<noscript><p class="warn">Adding files needs this page’s script.</p></noscript></section>
<script src="${NodeUploadScriptPath}" defer></script>`;
}

const folderTitle = (name: string) => ('@dropbox' === name ? 'Dropbox' : name);
const link = (folder: string, page = 1, looking: Looking = {}) => {
    const q = new URLSearchParams();
    if (folder) {
        q.set('in', folder);
    }
    for (const [k, v] of Object.entries(looking)) {
        q.set(k, v);
    }
    if (page > 1) {
        q.set('page', String(page));
    }
    return `${NodePagePath}${q.size ? `?${q}` : ''}#files`;
};
const count = (n: number) => `${n.toLocaleString('en')} file${1 === n ? '' : 's'}`;

//  What's being looked for, over every folder
type Looking = { find?: string; tag?: string };
//  how many of the commonest tags are offered
const TagsShown = 24;

//  Those of |files| with every word of |find| in their name, folders, title,
//  maker or tags, and the tag |tag|
export function findFiles(files: readonly NodeFile[], { find = '', tag = '' }: Looking): NodeFile[] {
    const words = find.toLowerCase().split(/\s+/).filter(Boolean);
    return files.filter(f => {
        if (f.path.startsWith('@sites/') || (tag && !f.about?.tags.includes(tag))) {
            return false;
        }
        const said = [f.path, f.about?.title, f.about?.by, f.about?.licence, ...(f.about?.tags ?? [])].join('\n').toLowerCase();
        return words.every(w => said.includes(w));
    });
}

const tagLinks = (tags: readonly string[]) => tags.map(t => `<a href="${esc(link('', 1, { tag: t }))}">${esc(t)}</a>`).join(' ');

//  The search box, and the tags most of the files have
function finder(files: readonly NodeFile[], { find = '' }: Looking): string {
    const uses = new Map<string, number>();
    for (const t of files.flatMap(f => f.about?.tags ?? [])) {
        uses.set(t, (uses.get(t) ?? 0) + 1);
    }
    const common = [...uses].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'en')).slice(0, TagsShown);
    return `<form class="node-find" role="search" action="${NodePagePath}#files"><label for="node-find">Find a file</label> <input id="node-find" type="search" name="find" maxlength="100" value="${esc(find)}"><button>Find</button></form>
${common.length ? `<p class="node-tags">Tags: ${common.map(([t, n]) => `<span><a href="${esc(link('', 1, { tag: t }))}">${esc(t)}</a> <span class="dim">${n}</span></span>`).join(' ')}</p>` : ''}`;
}

export const nodeFileLink = (path: string, saved = false) => `${NodePagePath}?${new URLSearchParams({ file: path, ...(saved ? { saved: '1' } : {}) })}#files`;
export const nodeTagLink = (tag: string) => link('', 1, tag ? { tag } : {});

//  whether what's said of |f| can be changed (Dropbox's files aren't yet)
const mayDescribe = (f: NodeFile, adds: Adds) => !!adds.hidden && !f.path.startsWith('@');

const tagForm = (tag: string, act: 'hide' | 'show', words: string) =>
    `<form class="inline" method="post" action="${HideTagPath}"><input type="hidden" name="tag" value="${esc(tag)}"><input type="hidden" name="do" value="${act}"><button class="small">${words}</button></form>`;

//  One file, and what its owner may say of it
function oneFile(f: NodeFile, adds: Adds, saved: boolean): string {
    const at = f.path.lastIndexOf('/');
    const a = f.about ?? { tags: [] };
    const field = (name: 'title' | 'by' | 'licence', label: string, max: number) =>
        `<p><label for="file-${name}">${label}</label><br><input id="file-${name}" name="${name}" maxlength="${max}" value="${esc(a[name] ?? '')}"><input type="hidden" name="was-${name}" value="${esc(a[name] ?? '')}"></p>`;
    const tags = esc(a.tags.join(', '));
    const who = `<input type="hidden" name="file" value="${esc(f.path)}"><input type="hidden" name="sha256" value="${f.sha256}">`;
    return `<nav aria-label="Folder"><a href="${link('')}">All folders</a>${at > 0 ? ` / <a href="${esc(link(f.path.slice(0, at)))}">${esc(f.path.slice(0, at))}</a>` : ''}</nav>
${saved ? '<p class="notice ok" role="status">Saved on your node.</p>' : ''}
<h3 class="node-one">${esc(f.path.slice(at + 1))}</h3>
<p class="dim">${Kinds[f.form ?? '']?.[1] ?? 'file'} · ${sizeText(f.size)}${a.triangles ? ` · ${a.triangles.toLocaleString('en')} triangles` : ''}${a.clips ? ` · ${a.clips} movement${1 === a.clips ? '' : 's'}` : ''}</p>
${
    !mayDescribe(f, adds)
        ? '<p class="hint">Its details can’t be changed from here: the node’s program needs an update, or it has only just connected.</p>'
        : `<form method="post" action="${DescribePath}" class="node-one">${who}
${field('title', 'Title', 120)}
${field('by', 'Made by', 120)}
${field('licence', 'Licence', 40)}
<p><label for="file-tags">Tags, with commas between</label><br><textarea id="file-tags" name="tags" rows="3" maxlength="2000">${tags}</textarea><input type="hidden" name="was-tags" value="${tags}"></p>
<p class="hint">Empty a title, maker or licence to go back to what the file or its CREDITS.md says. This is kept on your node; the file itself isn’t changed.</p>
<p><button class="primary">Save</button></p></form>
${a.own ? `<form method="post" action="${DescribePath}">${who}<input type="hidden" name="reset" value="1"><p><button>Undo all my changes to this file</button></p></form>` : ''}`
}`;
}

//  What a file is, under its name
function described(f: NodeFile): string {
    const a = f.about;
    if (!a) {
        return '';
    }
    const facts = [
        a.title && esc(a.title),
        a.by && `by ${esc(a.by)}`,
        a.licence && esc(a.licence),
        a.triangles && `${a.triangles.toLocaleString('en')} triangles`,
        a.clips && `${a.clips} movement${1 === a.clips ? '' : 's'}`,
    ].filter(Boolean);
    return `${facts.length ? `<br><small class="dim">${facts.join(' · ')}</small>` : ''}${a.tags.length ? `<br><span class="node-tags">${tagLinks(a.tags)}</span>` : ''}`;
}

//  The files on a node, a folder at a time, or those looked for
//  (|adds|: which folders its owner may add to from here, the largest file
//  in MB, and whether the node is there to take them)
export function nodeFilesView(files: readonly NodeFile[], query: URLSearchParams, adds: Adds = { folders: [], maxMB: 0, connected: false }): string {
    const find = (query.get('find') ?? '').trim().slice(0, 100);
    const tag = fileTag(query.get('tag'));
    const one = query.get('file');
    const file = one ? files.find(f => f.path === one) : null;
    if (file) {
        return oneFile(file, adds, query.has('saved'));
    }
    const looking: Looking = { ...(find ? { find } : {}), ...(tag ? { tag } : {}) };
    const found = find || tag ? findFiles(files, looking) : null;
    const asked = found ? '' : (query.get('in') ?? '').slice(0, 2000);
    const shown = inFolder(files, asked, adds.folders);
    const folder = shown ? asked : '';
    const top = shown ?? inFolder(files, '', adds.folders)!;
    if (!folder && !top.folders.length && !top.files.length) {
        return '';
    }
    const { folders, files: here } = found ? { folders: [], files: found } : top;
    const pages = Math.max(1, Math.ceil(here.length / PerPage));
    const page = Math.min(pages, Math.max(1, Math.floor(Number(query.get('page'))) || 1));
    const parts = folder ? folder.split('/') : [];
    const way = [
        parts.length ? `<a href="${link('')}">All folders</a>` : 'All folders',
        ...parts.map((p, i) =>
            i === parts.length - 1 ? `<strong>${esc(folderTitle(p))}</strong>` : `<a href="${esc(link(parts.slice(0, i + 1).join('/')))}">${esc(folderTitle(p))}</a>`
        ),
    ].join(' / ');
    const rows = [
        ...(1 === page ? folders : []).map(
            f =>
                `<tr><td><span class="kind" aria-hidden="true">📁</span><a href="${esc(link(folder ? `${folder}/${f.name}` : f.name))}">${esc(folderTitle(f.name))}</a></td><td>${count(f.files)}</td><td class="n">${sizeText(f.size)}</td></tr>`
        ),
        ...here.slice((page - 1) * PerPage, page * PerPage).map(f => {
            const at = f.path.lastIndexOf('/');
            const name = esc(f.path.slice(at + 1));
            const where = found && at > 0 ? `<br><small>in <a href="${esc(link(f.path.slice(0, at)))}">${esc(f.path.slice(0, at).replace(/^@dropbox/, 'Dropbox'))}</a></small>` : '';
            const edit = mayDescribe(f, adds) ? ` <a class="edit" href="${esc(nodeFileLink(f.path))}" aria-label="Edit the details of ${name}">Edit</a>` : '';
            const [sign, kind] = Kinds[f.form ?? ''] ?? ['·', 'file'];
            //  a voice or a track isn't a page of its own
            const opens = f.form && !f.problem && 'voice' !== f.form && 'audio' !== f.form;
            const open = 'model' === f.form ? `/node/model/${f.sha256}` : `/node/files/${f.sha256}`;
            return `<tr><td><span class="kind" aria-hidden="true">${sign}</span>${opens ? `<a href="${open}">${name}</a>` : name}${edit}${where}${described(f)}</td><td>${kind}${f.problem ? `<br><span class="dim">Can’t be opened: ${esc(f.problem)}</span>` : ''}</td><td class="n">${sizeText(f.size)}</td></tr>`;
        }),
    ].join('\n');
    const turn =
        pages > 1
            ? `<p>${page > 1 ? `<a href="${esc(link(folder, page - 1, looking))}">Previous</a> · ` : ''}Page ${page} of ${pages}${page < pages ? ` · <a href="${esc(link(folder, page + 1, looking))}">Next</a>` : ''}</p>`
            : '';
    return `${shown && !one ? '' : one ? '<p class="warn">That file isn’t on your node now.</p>' : '<p class="warn">That folder isn’t on your node now.</p>'}
${finder(files, looking)}
${
    found
        ? `<p role="status">${count(found.length)}${tag ? ` tagged <strong>${esc(tag)}</strong>` : ''}${find ? ` with “${esc(find)}”` : ''}. <a href="${link('')}">All folders</a></p>`
        : `<nav aria-label="Folder">${way}</nav>`
}
<table class="node-files"><thead><tr><th scope="col">Name</th><th scope="col">Kind</th><th scope="col" class="n">Size</th></tr></thead>
<tbody>${rows || `<tr><td colspan="3" class="dim">${found ? 'Nothing found.' : 'Nothing in it yet.'}</td></tr>`}</tbody></table>
${turn}
${tag && adds.hidden ? `<p>${adds.hidden.includes(tag) ? `You’ve hidden this tag. ${tagForm(tag, 'show', 'Show it again')}` : tagForm(tag, 'hide', `Hide the tag “${esc(tag)}” everywhere`)}</p>` : ''}
${!found && !folder && adds.hidden?.length ? `<details><summary>Hidden tags (${adds.hidden.length})</summary><ul>${adds.hidden.map(t => `<li>${esc(t)} ${tagForm(t, 'show', 'Show again')}</li>`).join('')}</ul></details>` : ''}
${found ? '' : addFiles(folder, adds)}`;
}
