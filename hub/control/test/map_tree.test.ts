//  What's in a place as a tree (web/pages/map_tree.js, H56): how a model's
//  parts lie under each other, and their being asked for once. How it's shown,
//  on the page and in a headset, is tried in a browser.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import vm from 'node:vm';

const has = { parts: [{ n: 0, name: 'body' }, { n: 4, name: 'door', under: 0 }, { n: 5, name: 'handle', under: 4 }, { n: 7, name: 'lamp' }] };

function page() {
    const asked: any[] = [];
    const p: any = vm.createContext({ partings: {}, partingKey: (t: any) => (t.model ? t.model.url : ''), edit: (m: any, then: any) => asked.push({ m, then }), state: { entities: new Map() } });
    for (const f of ['map_tree.js', 'map_under.js']) {
        vm.runInContext(readFileSync(new URL(`../web/pages/${f}`, import.meta.url), 'utf8'), p);
    }
    return { p, asked };
}
const plain = (v: unknown) => JSON.parse(JSON.stringify(v));

describe('the tree of a place', () => {
    it('puts each part under the one it is on, those taken off and all on them left out', () => {
        const { p } = page();
        const rows = (parts?: any) => plain(p.partsTree({ parts }, has)).map((x: any) => [x.p.name, x.depth, x.on, x.off]);
        assert.deepEqual(rows(), [['body', 0, 1, false], ['door', 1, 1, false], ['handle', 2, 0, false], ['lamp', 0, 0, false]]);
        assert.deepEqual(rows({ 4: { gone: true } }), [['body', 0, 0, false], ['door', 1, 0, true], ['handle', 2, 0, true], ['lamp', 0, 0, false]]);
        assert.deepEqual(plain(p.partWay(has, 5)).map((x: any) => x.name), ['body', 'door', 'handle']);
        assert.deepEqual(plain(p.partWay(has, 99)), []);
    });

    it('asks the hub for a model\'s parts once, tells all who wait, and asks again only when told to', () => {
        const { p, asked } = page();
        const t = { id: 'built:i7', kind: 'decoration', model: { url: 'a' } };
        let heard = 0;
        const then = () => heard++;
        assert.equal(p.partingOf(t, then), null);
        assert.equal(p.partingOf(t, then), null);
        assert.deepEqual([asked.length, asked[0].m.thing], [1, 'i7']);
        asked[0].then({ ok: false, said: 'No.' });
        assert.deepEqual([heard, p.partingWhy.a], [2, 'No.']);
        assert.equal(p.partingOf(t, then), null);
        assert.equal(asked.length, 1);
        p.partingOf(t, then, true);
        asked[1].then({ ok: true, parting: has });
        assert.deepEqual([heard, p.partingWhy.a, p.partingOf(t, then) === has], [3, undefined, true]);
        //  an avatar, a wall and a thing with no model have none to ask for
        for (const no of [{ kind: 'figure', figure: {}, model: { url: 'b' } }, { kind: 'partition', model: { url: 'b' } }, { kind: 'sign' }]) {
            assert.equal(p.partingOf(no, then), null);
        }
        assert.equal(asked.length, 2);
    });

    it('lists only what is built in that place, by name, numbers in order', () => {
        const { p } = page();
        const add = (id: string, more: object) => p.state.entities.set(id, { id, type: 'built', zone: 'zone:a', kind: 'seat', ...more });
        add('1', { title: 'screen 10' });
        add('2', { title: 'Screen 2' });
        add('3', {});
        add('4', { title: 'a lamp', zone: 'zone:b' });
        add('5', { title: 'Ana', type: 'person' });
        assert.deepEqual(plain(p.thingsHere({ id: 'zone:a' })).map((t: any) => p.titleOf(t)), ['Screen 2', 'screen 10', 'seat']);
    });

    it('has what is under a thing in it, the way down to it, and how many go with it', () => {
        const { p } = page();
        const add = (id: string, more: object) => p.state.entities.set(id, { id, type: 'built', zone: 'zone:a', kind: 'seat', title: id, ...more });
        p.state.entities.set('zone:a', { id: 'zone:a', type: 'zone' });
        add('desk', {});
        add('lamp', { under: 'desk' });
        add('bulb', { under: 'lamp' });
        add('cup', { under: 'desk' });
        //  under one not here (carried off, or not this viewer's to see): on its own
        add('chair', { under: 'gone' });
        const tree = p.underTree(p.thingsHere({ id: 'zone:a' }));
        const ids = (l: any) => plain(l).map((t: any) => t.id ?? t);
        assert.deepEqual([ids(tree.tops), ids(tree.kids.desk), ids(tree.kids.lamp)], [['chair', 'desk'], ['cup', 'lamp'], ['bulb']]);
        assert.deepEqual([ids(p.overIt('bulb')), ids(p.overIt('chair'))], [['desk', 'lamp'], []]);
        assert.deepEqual([p.goAlong(['desk']), p.goAlong(['desk', 'lamp']), p.goAlong(['chair', 'lamp']), p.goAlong(['cup'])], [3, 2, 1, 0]);
    });
});

describe('what was removed lately', () => {
    it('is shown nowhere, and fails at nothing, before the hub has said what is there', () => {
        const { p } = page();
        const box = { setAttribute: () => {}, hidden: false };
        Object.assign(p, { state: null, building: { on: false }, html: () => box, underView: () => {}, shownZone: () => assert.fail('no place to ask of yet') });
        p.showRemoved();
        assert.equal(box.hidden, true);
    });
});
