//  "Your node" (/node, hub plan H55): what a node is, how to run one, and
//  the files on one's own, as folders. HTML: the folder shown is in the
//  address (?in=art/sketches; ?find= and ?tag= look through all of them), so a list of thousands is sent a page at a
//  time. A model shows the picture beside it on the node, which has then no
//  line of its own, and turns in 3D in a small window under it. Its scripts
//  do that and choose files (NodeFilesScript), and put files in the folder
//  shown (node_upload.ts), where the node takes them.

import { sizeText } from './board_files.ts';
import { esc } from './html.ts';
import { creditLinks, fileTag, MaxChanges, MaxDescription } from './node_about.ts';
import { ViewerStyle } from './model_files.ts';
import { picturesBeside, type NodeFile, type NodeKeeping } from './node_files.ts';
import { pageScript } from './page_script.ts';
import { NodeUploadPath, NodeUploadScriptPath } from './node_upload.ts';

export const NodePagePath = '/node';
//  what one says of a file, and of a tag (node_describe.ts)
export const DescribePath = '/node/describe';
export const HideTagPath = '/node/hide-tag';
//  its files moved, renamed, deleted (node_arrange.ts)
export const ArrangePath = '/node/arrange';
export const NodeFilesScriptPath = '/node/files.js';
export const NodeFilesScript = pageScript(['node_files.js', 'node_models.js'], null);
//  the node's own settings page, on its owner's computer
export const NodeSettingsUrl = 'http://localhost:8831/';
const Docs = 'https://github.com/zerosquaredio/nexus-lounge/blob/master';
//  running one, and using this page
export const Guide = `${Docs}/node/README.md`;
const PageGuide = `${Docs}/docs/user/your_node.md`;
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
.node-files th { white-space: nowrap; min-width: 4.5rem; }
.node-files th.c { min-width: 0; }
.node-files td:nth-last-child(2) { overflow-wrap: normal; }
.node-files .n { white-space: nowrap; text-align: right; }
.node-files small, .node-tags { font-size: var(--t-sm); } .node-tags > * { display: inline-block; margin-right: var(--s2); }
.node-find { display: flex; flex-wrap: wrap; gap: var(--s2); align-items: center; } .node-find input { flex: 0 1 18rem; min-width: 0; } .node-find > * { margin: 0; }
.node-files .c { width: 1.8rem; } .node-files .c input { width: 1.2rem; height: 1.2rem; margin: 0; }
.node-do { display: flex; flex-wrap: wrap; gap: var(--s2); align-items: center; } .node-do > * { margin: 0; } .node-do label:first-child { flex-basis: 100%; } .node-do select { max-width: 100%; }
.node-do [hidden] { display: none; }
.node-files .edit { font-size: var(--t-sm); margin-left: var(--s2); }
h3.node-one { overflow-wrap: anywhere; } form.node-one :is(input, textarea) { width: 100%; max-width: 30rem; box-sizing: border-box; }
.node-files .kind { display: inline-block; width: 1.6em; }
.node-with { display: flex; gap: var(--s3); align-items: flex-start; } .node-with > :last-child { flex: 1; min-width: 0; }
@media (max-width: 34rem) { .node-with { flex-direction: column; gap: var(--s1); } }
.node-pic { position: relative; flex: none; display: block; width: 6.5rem; aspect-ratio: 1; border: 1px solid var(--line); border-radius: var(--radius); overflow: hidden; background: #111; color: #ddd; }
.node-pic.large { width: min(16rem, 100%); } .node-pic img { display: block; width: 100%; height: 100%; object-fit: contain; }
.node-pic span { position: absolute; right: 0; bottom: 0; padding: .1rem .4rem; background: #000c; color: #fff; font-size: var(--t-sm); }
.node-pic:hover, .node-pic[aria-expanded="true"] { outline: 2px solid var(--accent); }
.node-3d { max-width: 28rem; padding: var(--s2); border: 1px solid var(--accent); border-radius: var(--radius); margin: var(--s2) 0; }
.node-3d header { display: flex; gap: var(--s2); align-items: center; justify-content: space-between; margin-bottom: var(--s2); } .node-3d header strong { overflow-wrap: anywhere; min-width: 0; } .node-3d p { margin: 0; }
${ViewerStyle}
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
<p>Only where you’ve allowed it, folder by folder, on the node itself, and only when you ask on this page, on any device you’re signed in on. You can add files, of the kinds the world uses; and move, rename and delete them. Nothing is ever replaced, and what you delete goes to a bin on your computer, which only you can empty, there. Titles and tags you give files here are kept on your node beside them, and the files stay as they are. An object’s program runs only if you name it in the node’s settings, shut in so that it can’t reach your files.</p></details>
<details><summary>Who else can see my files?</summary>
<p>No one, to begin with: they’re shown to you alone. You can share a folder with people you name, or with anyone signed in, in the node’s own settings. The hub’s admin decides which nodes may share.</p></details>
<details><summary>Does my computer have to stay on?</summary>
<p>No. While it’s off, files the hub has a copy of still open, and the rest wait until your node is back.</p></details>
<p><a href="${PageGuide}" rel="noopener">How to use this page</a> goes through finding, adding and tidying your files. <a href="${Guide}" rel="noopener">The node’s own guide</a> covers every setting.</p></section>`;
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
    for (const path of empty) {
        const name = path.startsWith(start) ? path.slice(start.length).split('/')[0]! : '';
        if (name && !folders.has(name)) {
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

export interface Adds extends Partial<NodeKeeping> {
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
//  maker, description or tags, and the tag |tag|
export function findFiles(files: readonly NodeFile[], { find = '', tag = '' }: Looking): NodeFile[] {
    const words = find.toLowerCase().split(/\s+/).filter(Boolean);
    return files.filter(f => {
        if (f.path.startsWith('@sites/') || (tag && !f.about?.tags.includes(tag))) {
            return false;
        }
        const said = [f.path, f.about?.title, f.about?.by, f.about?.licence, f.about?.description, ...(f.about?.tags ?? [])].join('\n').toLowerCase();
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

//  Which of |files| is the picture of the model |f|
const picturesIn = (files: readonly NodeFile[]) => picturesBeside(files.filter(f => 'image' === f.form && !f.problem && !f.path.startsWith('@')));

//  A model by its |picture|: a link to its own page, which node_models.js
//  has open it in 3D here, under this
const shown3d = (f: NodeFile, picture: NodeFile | undefined, large = false) =>
    `<a class="node-pic${large ? ' large' : ''}" href="/node/model/${f.sha256}" data-model="/node/files/${f.sha256}" data-name="${esc(f.path.split('/').pop()!)}" aria-label="Show ${esc(f.path.split('/').pop()!)} in 3D (${sizeText(f.size)})">${picture ? `<img src="/node/files/${picture.sha256}" alt="" loading="lazy" decoding="async">` : ''}<span aria-hidden="true">3D</span></a>`;
const PageScript = `<script src="${NodeFilesScriptPath}" defer></script>`;

//  One file, and what its owner may say of it
function oneFile(f: NodeFile, adds: Adds, saved: boolean, picture?: NodeFile): string {
    const at = f.path.lastIndexOf('/');
    const a = f.about ?? { tags: [] };
    const field = (name: 'title' | 'by' | 'licence' | 'source', label: string, max: number) =>
        `<p><label for="file-${name}">${label}</label><br><input id="file-${name}" name="${name}" maxlength="${max}" value="${esc(a[name] ?? '')}"><input type="hidden" name="was-${name}" value="${esc(a[name] ?? '')}"></p>`;
    const tags = esc(a.tags.join(', '));
    const who = `<input type="hidden" name="file" value="${esc(f.path)}"><input type="hidden" name="sha256" value="${f.sha256}">`;
    return `<nav aria-label="Folder"><a href="${link('')}">All folders</a>${at > 0 ? ` / <a href="${esc(link(f.path.slice(0, at)))}">${esc(f.path.slice(0, at))}</a>` : ''}</nav>
${saved ? '<p class="notice ok" role="status">Saved on your node.</p>' : ''}
<h3 class="node-one">${esc(f.path.slice(at + 1))}</h3>
<p class="dim">${Kinds[f.form ?? '']?.[1] ?? 'file'} · ${sizeText(f.size)}${a.triangles ? ` · ${a.triangles.toLocaleString('en')} triangles` : ''}${a.clips ? ` · ${a.clips} movement${1 === a.clips ? '' : 's'}` : ''}</p>
${'model' === f.form && !f.problem ? `<div>${shown3d(f, picture, true)}</div>${picture ? `<p class="hint">Its picture is <a href="${esc(nodeFileLink(picture.path))}">${esc(picture.path.slice(at + 1))}</a>, and goes with it when it’s moved, renamed or deleted.</p>` : ''}${PageScript}` : ''}
${
    !mayDescribe(f, adds)
        ? '<p class="hint">Its details can’t be changed from here: the node’s program needs an update, or it has only just connected.</p>'
        : `<form method="post" action="${DescribePath}" class="node-one">${who}
${field('title', 'Title', 120)}
${field('by', 'Made by', 120)}
${field('licence', 'Licence', 40)}${a.licenceUrl ? `
<p class="hint">It links to ${esc(a.licenceUrl)}. For another Creative Commons licence, write its version too, such as CC BY 4.0, and it’s linked by itself.</p>` : ''}
${adds.credits ? field('source', 'Where it’s from (a web address)', 500) : ''}${adds.credits && a.sources ? `\n<p class="hint">It’s made from ${a.sources.length} works, each linked where it’s shown: ${creditLinks({ sources: a.sources })}. Another address here takes the place of them all.</p>` : ''}
${adds.describes ? `<p><label for="file-description">What it is</label><br><textarea id="file-description" name="description" rows="3" maxlength="${MaxDescription}">${esc(a.description ?? '')}</textarea><input type="hidden" name="was-description" value="${esc(a.description ?? '')}"></p>` : ''}
${adds.credits ? `<p><label for="file-changes">What was changed in it</label><br><textarea id="file-changes" name="changes" rows="3" maxlength="${MaxChanges}">${esc(a.changes ?? '')}</textarea><input type="hidden" name="was-changes" value="${esc(a.changes ?? '')}"></p>` : ''}
<p><label for="file-tags">Tags, with commas between</label><br><textarea id="file-tags" name="tags" rows="3" maxlength="2000">${tags}</textarea><input type="hidden" name="was-tags" value="${tags}"></p>
<p class="hint">Empty any of these but the tags to go back to what the file or its CREDITS.md says. This is kept on your node; the file itself isn’t changed. Whoever may see the file sees ${adds.describes ? 'these' : 'its title, maker and licence'} too, but not its tags.</p>
<p><button class="primary">Save</button></p></form>
${a.own ? `<form method="post" action="${DescribePath}">${who}<input type="hidden" name="reset" value="1"><p><button>Undo all my changes to this file</button></p></form>` : ''}`
}`;
}

//  whether what's at |path| may be moved, renamed and deleted from here
const mayArrange = (path: string, adds: Adds) => adds.connected && path.includes('/') && !!adds.manages?.includes(path.split('/')[0]!);

//  and given tags, with others or a whole folder
const mayTag = (path: string, adds: Adds) => adds.connected && !!adds.tagsMany && !path.startsWith('@');

//  A form of ArrangePath's, sent back to |back|
const arrangeForm = (back: string, act: string, fields: Record<string, string>, inside: string) =>
    `<form method="post" action="${ArrangePath}"><input type="hidden" name="do" value="${act}"><input type="hidden" name="back" value="${esc(back)}">${Object.entries(fields)
        .map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`)
        .join('')}${inside}</form>`;

const renameForm = (path: string, back: string) =>
    `<details><summary>Rename or delete ${esc(path.split('/').pop()!)}</summary>
${arrangeForm(back, 'rename', { item: path }, `<p><label for="node-name">New name</label><br><input id="node-name" name="name" maxlength="120" required value="${esc(path.split('/').pop()!)}"> <button>Rename</button></p>`)}
${arrangeForm(path.split('/').slice(0, -1).length ? new URLSearchParams({ in: path.split('/').slice(0, -1).join('/') }).toString() : '', 'delete', { item: path }, '<p><button>Move it to the bin</button></p>')}</details>`;

//  What to do with those chosen in the list
function chosen(files: readonly NodeFile[], adds: Adds, moves: boolean): string {
    const all = '<p class="node-do"><label hidden><input type="checkbox" id="node-all"> Choose all of these</label></p>';
    //  (first, so that Enter in the box is Add)
    const tags = adds.tagsMany
        ? '<p class="node-do"><label for="node-tags">Tags for those chosen, and for all that’s in a folder chosen</label> <input id="node-tags" name="tags" maxlength="400" placeholder="cyberpunk, robot"> <button name="do" value="tag">Add</button> <button name="do" value="untag">Take off</button></p>'
        : '';
    if (!moves) {
        return all + tags;
    }
    const places = new Set(adds.manages);
    for (const path of [...files.map(f => f.path.split('/').slice(0, -1).join('/')), ...(adds.empty ?? [])]) {
        const parts = path.split('/');
        if (adds.manages!.includes(parts[0]!)) {
            parts.forEach((_, i) => places.add(parts.slice(0, i + 1).join('/')));
        }
    }
    const options = [...places]
        .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
        .slice(0, 2000)
        .map(p => `<option value="${esc(p)}">${esc(p)}${adds.shared?.includes(p.split('/')[0]!) ? ' (others can see it)' : ''}</option>`);
    return `${all}${tags}<p class="node-do"><label for="node-to">Move those chosen to</label> <select id="node-to" name="to"><option value="">a folder…</option>${options.join('')}</select> <button name="do" value="move">Move</button> <button name="do" value="delete">Move them to the bin</button></p>`;
}

function newFolder(folder: string, back: string, adds: Adds): string {
    return folder && adds.connected && adds.manages?.includes(folder.split('/')[0]!)
        ? `<details><summary>New folder in ${esc(folder)}</summary>${arrangeForm(back, 'folder', { to: folder }, '<p><label for="node-new">Its name</label><br><input id="node-new" name="name" maxlength="120" required> <button>Make it</button></p>')}</details>`
        : '';
}

//  What was deleted, to put back
function binView(adds: Adds): string {
    const rows = (adds.bin ?? []).map(
        b => `<tr><td><strong>${esc(b.path.split('/').pop()!)}</strong>${b.folder ? ` <small>(a folder, ${count(b.files)})</small>` : ''}<br><small>from ${esc(b.path.split('/').slice(0, -1).join('/'))}</small></td><td>${esc(b.at.slice(0, 16).replace('T', ' '))}</td><td class="n">${sizeText(b.size)}</td><td>${adds.connected ? arrangeForm('bin=1', 'restore', { item: b.id }, `<button class="small" aria-label="Put back ${esc(b.path.split('/').pop()!)}">Put back</button>`) : ''}</td></tr>`
    );
    return `<nav aria-label="Folder"><a href="${link('')}">All folders</a> / <strong>Bin</strong></nav>
${rows.length ? `<table class="node-files"><thead><tr><th scope="col">Name</th><th scope="col">Deleted (UTC)</th><th scope="col" class="n">Size</th><th></th></tr></thead><tbody>${rows.join('\n')}</tbody></table>` : '<p>Nothing is in it.</p>'}
<p class="hint">It’s on your node, and stays until you empty it on the node’s own settings page.${rows.length >= 100 ? ' Only the latest 100 are shown.' : ''}</p>`;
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
        creditLinks(a),
        a.triangles && `${a.triangles.toLocaleString('en')} triangles`,
        a.clips && `${a.clips} movement${1 === a.clips ? '' : 's'}`,
    ].filter(Boolean);
    return `${a.description ? `<br>${esc(a.description)}` : ''}${facts.length ? `<br><small class="dim">${facts.join(' · ')}</small>` : ''}${a.tags.length ? `<br><span class="node-tags">${tagLinks(a.tags)}</span>` : ''}`;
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
        return oneFile(file, adds, query.has('saved'), 'model' === file.form ? picturesIn(files)(file) : undefined) + (mayArrange(file.path, adds) ? renameForm(file.path, new URLSearchParams({ file: file.path }).toString()) : '');
    }
    if (query.has('bin') && adds.manages?.length) {
        return binView(adds);
    }
    const looking: Looking = { ...(find ? { find } : {}), ...(tag ? { tag } : {}) };
    const found = find || tag ? findFiles(files, looking) : null;
    const asked = found ? '' : (query.get('in') ?? '').slice(0, 2000);
    const empty = [...adds.folders, ...(adds.manages ?? []), ...(adds.empty ?? [])];
    const shown = inFolder(files, asked, empty);
    const folder = shown ? asked : '';
    const top = shown ?? inFolder(files, '', empty)!;
    if (!folder && !top.folders.length && !top.files.length) {
        return '';
    }
    const { folders, files: all } = found ? { folders: [], files: found } : top;
    //  a model's picture is shown with it, not again as a file
    const pictureOf = picturesIn(files);
    const isShown = (f: NodeFile) => 'model' === f.form && !f.problem && !f.path.startsWith('@');
    const beside = new Set(all.filter(isShown).map(pictureOf));
    const here = all.filter(f => !beside.has(f));
    const pages = Math.max(1, Math.ceil(here.length / PerPage));
    const page = Math.min(pages, Math.max(1, Math.floor(Number(query.get('page'))) || 1));
    const parts = folder ? folder.split('/') : [];
    const way = [
        parts.length ? `<a href="${link('')}">All folders</a>` : 'All folders',
        ...parts.map((p, i) =>
            i === parts.length - 1 ? `<strong>${esc(folderTitle(p))}</strong>` : `<a href="${esc(link(parts.slice(0, i + 1).join('/')))}">${esc(folderTitle(p))}</a>`
        ),
    ].join(' / ');
    //  this very list, to come back to
    const back = new URLSearchParams({ ...(folder ? { in: folder } : {}), ...looking, ...(page > 1 ? { page: String(page) } : {}) }).toString();
    const listed = here.slice((page - 1) * PerPage, page * PerPage);
    const under = (name: string) => (folder ? `${folder}/${name}` : name);
    const each = [...listed.map(f => f.path), ...(1 === page ? folders.map(f => under(f.name)) : [])];
    //  what its CREDITS.md says of a folder, as |put| puts it
    const folderSaid = (path: string, put: (words: string) => string) => (adds.folderWords?.has(path) ? put(esc(adds.folderWords.get(path)!)) : '');
    const moves = each.some(p => mayArrange(p, adds));
    const some = moves || each.some(p => mayTag(p, adds));
    const box = (path: string, name: string) => (some ? `<td class="c">${mayArrange(path, adds) || mayTag(path, adds) ? `<input type="checkbox" name="item" value="${esc(path)}" aria-label="Choose ${esc(name)}">` : ''}</td>` : '');
    const rows = [
        ...(1 === page ? folders : []).map(
            f =>
                `<tr>${box(under(f.name), f.name)}<td><span class="kind" aria-hidden="true">📁</span><a href="${esc(link(under(f.name)))}">${esc(folderTitle(f.name))}</a>${folderSaid(under(f.name), (w: string) => `<br><small class="dim">${w}</small>`)}</td><td>${count(f.files)}</td><td class="n">${sizeText(f.size)}</td></tr>`
        ),
        ...listed.map(f => {
            const at = f.path.lastIndexOf('/');
            const name = esc(f.path.slice(at + 1));
            const where = found && at > 0 ? `<br><small>in <a href="${esc(link(f.path.slice(0, at)))}">${esc(f.path.slice(0, at).replace(/^@dropbox/, 'Dropbox'))}</a></small>` : '';
            const edit = mayDescribe(f, adds) ? ` <a class="edit" href="${esc(nodeFileLink(f.path))}" aria-label="Edit the details of ${name}">Edit</a>` : '';
            const [sign, kind] = Kinds[f.form ?? ''] ?? ['·', 'file'];
            //  a voice or a track isn't a page of its own
            const opens = f.form && !f.problem && 'voice' !== f.form && 'audio' !== f.form;
            const open = 'model' === f.form ? `/node/model/${f.sha256}` : `/node/files/${f.sha256}`;
            const said = `${opens ? `<a href="${open}">${name}</a>` : name}${edit}${where}${described(f)}`;
            const cell = isShown(f) ? `<div class="node-with">${shown3d(f, pictureOf(f))}<div>${said}</div></div>` : `<span class="kind" aria-hidden="true">${sign}</span>${said}`;
            return `<tr>${box(f.path, f.path.slice(at + 1))}<td>${cell}</td><td>${kind}${f.problem ? `<br><span class="dim">Can’t be opened: ${esc(f.problem)}</span>` : ''}</td><td class="n">${sizeText(f.size)}</td></tr>`;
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
        ? `<p role="status">${count(here.length)}${tag ? ` tagged <strong>${esc(tag)}</strong>` : ''}${find ? ` with “${esc(find)}”` : ''}. <a href="${link('')}">All folders</a></p>`
        : `<nav aria-label="Folder">${way}</nav>${folderSaid(folder, w => `<p>${w}</p>`)}`
}
${some ? `<form method="post" action="${ArrangePath}"><input type="hidden" name="back" value="${esc(back)}">` : ''}<table class="node-files"><thead><tr>${some ? '<th class="c"></th>' : ''}<th scope="col">Name</th><th scope="col">Kind</th><th scope="col" class="n">Size</th></tr></thead>
<tbody>${rows || `<tr><td colspan="3" class="dim">${found ? 'Nothing found.' : 'Nothing in it yet.'}</td></tr>`}</tbody></table>${some ? `
${chosen(files, adds, moves)}</form>` : ''}${some || listed.some(isShown) ? PageScript : ''}
${turn}
${tag && adds.hidden ? `<p>${adds.hidden.includes(tag) ? `You’ve hidden this tag. ${tagForm(tag, 'show', 'Show it again')}` : tagForm(tag, 'hide', `Hide the tag “${esc(tag)}” everywhere`)}</p>` : ''}
${!found && !folder && adds.hidden?.length ? `<details><summary>Hidden tags (${adds.hidden.length})</summary><ul>${adds.hidden.map(t => `<li>${esc(t)} ${tagForm(t, 'show', 'Show again')}</li>`).join('')}</ul></details>` : ''}
${found ? '' : `${newFolder(folder, back, adds)}${mayArrange(folder, adds) ? renameForm(folder, back) : ''}${addFiles(folder, adds)}`}
${adds.bin?.length ? `<p><a href="${NodePagePath}?bin=1#files">Bin</a> <span class="dim">${adds.bin.length}</span></p>` : ''}`;
}
