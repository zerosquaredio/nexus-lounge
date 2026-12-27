//  The models on nodes someone may open, as a gallery (resource_node.md
//  §5.5): /me/models, a chooser (chooser_page.ts) that only shows. Their
//  own nodes' first, then what others' nodes share with them; each with
//  the picture beside it on its node where there's one, turning on the
//  stage when picked, and linked to its own page (/node/model/<hash>).
//  Nothing is fetched from a node until a model is picked.

import { Chooser, type Choice } from './chooser_page.ts';
import type { NodeModel } from './node_files.ts';

export const ModelsPath = '/me/models';

//  a file's size in words: KB under a megabyte, else MB to a tenth
const sizeOf = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`);

export const ModelsChooser = new Chooser({ path: null, field: '', choose: '', chosen: '', current: '' });

//  in the order they're laid out without a gallery: one's own nodes first,
//  then by node, folder and name (numbers counted as numbers)
const words = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));

//  The choices: each model, named by its file, with where it is and its
//  size, in node and folder order
export function modelChoices(models: NodeModel[], did: string): Choice[] {
    const sorted = [...models].sort(
        (a, b) =>
            Number(b.owner === did) - Number(a.owner === did) ||
            words(a.node, b.node) ||
            words(folderOf(a.path), folderOf(b.path)) ||
            words(a.path, b.path)
    );
    return sorted.map(m => {
        const file = m.path.split('/').pop() ?? m.path;
        const where = m.owner === did ? `on your node ${m.node}` : `shared with you from ${m.node}`;
        return {
            value: m.sha256,
            title: file.replace(/\.(glb|vrm)$/i, ''),
            words: `${m.path}, ${sizeOf(m.size)}, ${where}`,
            ...(m.picture ? { picture: `/node/files/${m.picture}` } : {}),
            ...(m.credit ? { credit: m.credit } : {}),
            ...(m.description ? { description: m.description } : {}),
            model: `/node/files/${m.sha256}`,
            open: `/node/model/${m.sha256}`,
            current: false,
        };
    });
}

//  |choices| (as modelChoices made them, perhaps fewer) with a heading at
//  the first of each node's folder: the folder's name, where it is, and its
//  place in the tree of folders (the node, then each folder down), which
//  the page's folder tree is made from. What a node's own gallery doesn't
//  list is laid out so, and all of it where there's no gallery. |said|:
//  what each node says of its folders, by path
export function folderHeadings(choices: Choice[], models: NodeModel[], did: string, said: ReadonlyMap<string, Record<string, string>> = new Map()): Choice[] {
    const bySha = new Map(models.map(m => [m.sha256, m] as [string, NodeModel]));
    let last: string | null = null;
    return choices.map(c => {
        const m = bySha.get(c.value);
        if (!m) {
            return c;
        }
        const folder = folderOf(m.path);
        const key = `${m.node}\n${folder}`;
        if (key === last) {
            return c;
        }
        last = key;
        const where = m.owner === did ? `on your node ${m.node}` : `shared with you from ${m.node}`;
        const words = said.get(m.node)?.[folder];
        return {
            ...c,
            heading: {
                title: folder.split('/').pop() || m.node,
                about: `${folder || 'its top folder'}, ${where}${'string' === typeof words ? `. ${words}` : ''}`,
                path: [m.node, ...(folder ? folder.split('/') : [])],
            },
        };
    });
}
