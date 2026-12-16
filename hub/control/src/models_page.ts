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

//  The choices: each model, named by its file, with where it is and its size
export function modelChoices(models: NodeModel[], did: string): Choice[] {
    return models.map(m => {
        const file = m.path.split('/').pop() ?? m.path;
        const where = m.owner === did ? `on your node ${m.node}` : `shared with you from ${m.node}`;
        return {
            value: m.sha256,
            title: file.replace(/\.glb$/i, ''),
            words: `${m.path}, ${sizeOf(m.size)}, ${where}`,
            ...(m.picture ? { picture: `/node/files/${m.picture}` } : {}),
            model: `/node/files/${m.sha256}`,
            open: `/node/model/${m.sha256}`,
            current: false,
        };
    });
}
