import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { folderHeadings, modelChoices, ModelsChooser } from '../src/models_page.ts';
import { arrangeByGalleries } from '../src/gallery_pages.ts';
import type { NodeModel } from '../src/node_files.ts';

const me = 'did:plc:me';
const model = (node: string, path: string, owner = me): NodeModel => ({
    node,
    owner,
    path,
    sha256: Buffer.from(`${node}/${path}`).toString('hex').padEnd(64, '0').slice(0, 64),
    size: 1000,
    picture: null,
});

describe('/me/models laid out by folder', () => {
    const models = [
        model('cybernode', 'test/glb_models/stages/pad 10.glb'),
        model('cybernode', 'test/glb_models/stages/pad 9.glb'),
        model('othernode', 'share/robot.glb', 'did:plc:other'),
        model('cybernode', 'test/avatars/oni.vrm'),
        model('cybernode', 'top.glb'),
        model('cybernode', 'test/glb_models/rooms/bedrooms/bed.glb'),
    ];

    it("puts one's own nodes first, then each node's folders and their models in order, numbers as numbers", () => {
        const order = modelChoices(models, me).map(c => c.title);
        assert.deepEqual(order, ['top', 'oni', 'bed', 'pad 9', 'pad 10', 'robot']);
    });

    it('heads each folder with its name, where it is, and its place in the tree', () => {
        const headed = folderHeadings(modelChoices(models, me), models, me);
        const heads = headed.filter(c => c.heading).map(c => c.heading);
        assert.deepEqual(
            heads.map(h => h!.title),
            ['cybernode', 'avatars', 'bedrooms', 'stages', 'share']
        );
        assert.deepEqual(heads[3], { title: 'stages', about: 'test/glb_models/stages, on your node cybernode', path: ['cybernode', 'test', 'glb_models', 'stages'] });
        assert.deepEqual(heads[0]!.path, ['cybernode']);
        assert.equal(heads[4]!.about, 'share, shared with you from othernode');
    });

    it('says of each what it is and whose, and of a folder what its node says of it', () => {
        const [robot] = [{ ...model('othernode', 'share/robot.glb', 'did:plc:other'), credit: 'Robot by "Dee", CC-BY', description: 'It <walks>', source: 'https://x.test/r', licenceUrl: 'https://x.test/l', changes: 'made <small>' }];
        const said = new Map([['othernode', { share: 'Machines of the street' }], ['cybernode', { share: 'not this one' }]]);
        const headed = folderHeadings(modelChoices([robot!], me), [robot!], me, said);
        assert.equal(headed[0]!.heading!.about, 'share, shared with you from othernode. Machines of the street');
        const html = ModelsChooser.page('', headed);
        assert.match(html, / data-credit="Robot by &quot;Dee&quot;, CC-BY" data-description="It &lt;walks&gt;"/);
        assert.match(html, /hidden> \(<a href="https:\/\/x\.test\/r"[^>]*>its source<\/a>, <a href="https:\/\/x\.test\/l"[^>]*>its licence<\/a>\)<br><span class="dim">This copy: made &lt;small&gt;/);
    });

    it("keeps a node gallery's own order and headings first, the rest under their folders (not More)", () => {
        const choices = modelChoices(models, me);
        const bed = choices.find(c => 'bed' === c.title)!;
        const kept = [
            {
                title: 'My gallery',
                items: [{ kind: 'model' as const, look: { ref: `hash:${bed.value}` }, title: 'The bedroom', for: [], rating: 'general' as const, show: {} }],
            },
        ];
        const out = arrangeByGalleries(kept as never, null, choices, look => ('ref' in look ? look.ref.slice(5) : null), 0, rest => folderHeadings(rest, models, me));
        assert.equal(out[0]!.title, 'The bedroom');
        assert.equal(out[0]!.heading!.title, 'My gallery');
        assert.ok(!out.some(c => 'More' === c.heading?.title));
        assert.deepEqual(
            out.filter(c => c.heading).map(c => c.heading!.title),
            ['My gallery', 'cybernode', 'avatars', 'stages', 'share']
        );
    });

    it('draws the folder tree over the strip, and the strip over the stage', () => {
        const html = ModelsChooser.page('<p>Intro</p>', folderHeadings(modelChoices(models, me), models, me));
        const tree = html.indexOf('class="chooser-tree"');
        const strip = html.indexOf('<ul class="chooser-strip">');
        const stage = html.indexOf('id="chooser-stage"');
        assert.ok(tree > 0 && tree < strip && strip < stage);
        //  hidden until the page's script shows it; All first, with every section
        assert.match(html, /<nav class="chooser-tree" aria-label="Folders" hidden><ul><li><button type="button" data-sections="0,1,2,3,4" aria-pressed="false">All <span class="dim">\(6\)<\/span><\/button>/);
        //  a folder holding only a folder folded into one line, naming the sections below it
        assert.match(html, /data-sections="1,2,3"[^>]*>test <span class="dim">\(4\)<\/span>/);
        assert.match(html, /data-sections="2,3"[^>]*>glb_models <span class="dim">\(3\)<\/span>/);
        assert.match(html, /data-sections="2"[^>]*>rooms \/ bedrooms <span class="dim">\(1\)<\/span>/);
        assert.match(html, /data-sections="4"[^>]*>othernode \/ share <span class="dim">\(1\)<\/span>/);
    });

    it('draws no tree for one section or none', () => {
        const one = [model('cybernode', 'test/a.glb'), model('cybernode', 'test/b.glb')];
        assert.doesNotMatch(ModelsChooser.page('', folderHeadings(modelChoices(one, me), one, me)), /chooser-tree"/);
        assert.doesNotMatch(ModelsChooser.page('', modelChoices(one, me)), /chooser-tree"/);
    });
});
