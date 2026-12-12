//  Each hub's rules for boards' looks (build_asset_levels.md decision 7,
//  step 4): the levels required, what happens to a look without them or
//  over budget, stricter in the hub's common places

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DefaultRules, missingLevels, ruledOut, rulesFor } from '../src/levels.ts';
import { makeConfig } from '../src/config.ts';
import { manifest, protocolPage } from '../src/protocols.ts';

const model = (levels: string[], icon = false) => ({ levels: Object.fromEntries(levels.map(l => [l, {}])), ...(icon ? { icon: {} } : {}) });

test('the default rules are lenient: words required (always met for now), gaps filled, over budget reported', () => {
    assert.deepEqual(DefaultRules, { required: ['text'], missing: 'fill', overBudget: 'report' });
    assert.deepEqual(missingLevels(DefaultRules, 'model', model(['3d'])), []);
    assert.equal(ruledOut(DefaultRules, 'model', model(['3d']), ['500,000 triangles, over 3D\'s 150,000 for a person']), null);
});

test('the levels a look lacks, of those its kind can be made for', () => {
    const rules = { required: ['text', 'map', '3d-low', 'ansi'] as const, missing: 'refuse', overBudget: 'report' } as never;
    //  a model's slot: map is its picture beside it; ANSI isn't a model's
    assert.deepEqual(missingLevels(rules, 'model', model(['3d'])), ['map', '3d-low']);
    assert.deepEqual(missingLevels(rules, 'model', model(['3d', '3d-low'], true)), []);
    //  a floor's picture: no 3d-low asked of it beyond what pictures may be
    assert.deepEqual(missingLevels(rules, 'picture', model(['3d'])), ['map', '3d-low']);
});

test('refused where the hub says so, and why', () => {
    const strict = { required: ['3d-low'], missing: 'refuse', overBudget: 'refuse' } as const;
    assert.match(ruledOut({ ...strict, required: [...strict.required] }, 'model', model(['3d']), [])!, /no version for 3D Low, which this hub requires/);
    assert.match(ruledOut({ ...strict, required: [] }, 'model', model(['3d']), ['too many triangles'])!, /over this hub's budget \(too many triangles\)/);
    assert.equal(ruledOut({ ...strict, required: [...strict.required], missing: 'fill', overBudget: 'report' }, 'model', model(['3d']), ['x']), null);
});

test('stricter in the common places: people, boards\' doors and stands', () => {
    const rules = { ...DefaultRules, shared: { required: ['map' as const], missing: 'refuse' as const } };
    assert.equal(rulesFor(rules, 'person').missing, 'refuse');
    assert.equal(rulesFor(rules, 'door').missing, 'refuse');
    assert.equal(rulesFor(rules, 'object').missing, 'fill');
    assert.equal(rulesFor(rules, 'room').missing, 'fill');
    assert.deepEqual(rulesFor(DefaultRules, 'person'), { required: ['text'], missing: 'fill', overBudget: 'report' });
});

test('the admin sets them in hub.json; refused when wrong; said in the public manifest and /protocol', () => {
    const config = makeConfig({ domain: 'hub.test', assets: { levels: { rules: { required: ['text', '3d-low'], missing: 'refuse', shared: { overBudget: 'refuse' } } } } });
    assert.deepEqual(config.assets.levels.rules.required, ['text', '3d-low']);
    assert.equal(config.assets.levels.rules.overBudget, 'report', 'what isn\'t said stays the default');
    assert.throws(() => makeConfig({ domain: 'hub.test', assets: { levels: { rules: { required: ['4d'] } } } }), /required is a list of levels/);
    assert.throws(() => makeConfig({ domain: 'hub.test', assets: { levels: { rules: { missing: 'maybe' } } } }), /missing is "fill" or "refuse"/);
    assert.throws(() => makeConfig({ domain: 'hub.test', assets: { levels: { rules: { shared: { overBudget: 'warn' } } } } }), /shared\.overBudget is "report" or "refuse"/);
    const m = manifest(config) as { boards: { levels: { rules: { missing: string } } } };
    assert.equal(m.boards.levels.rules.missing, 'refuse');
    const page = protocolPage(config);
    assert.match(page, /each look must have its <code>3d-low<\/code> version, or it is refused/);
    assert.match(page, /In the hub's own common places \(people's looks, a board's door and stand\): .*is refused/);
});
