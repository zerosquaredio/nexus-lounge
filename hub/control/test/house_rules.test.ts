import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HouseRules, houseRulesOf, MaxHouseRules } from '../src/house_rules.ts';
import { Registry } from '../src/registry.ts';
import { draftConfig } from './helpers.ts';

describe("a place's house rules (H48 step 7)", () => {
    it('cleans what is given, and keeps it short', () => {
        assert.equal(houseRulesOf('  Be kind.\r\nNo spam.\u0007 '), 'Be kind.\nNo spam.');
        assert.equal(houseRulesOf('a\n\n\n\nb'), 'a\n\nb');
        assert.equal(houseRulesOf('   '), null);
        assert.equal(houseRulesOf(42), null);
        assert.equal(Array.from(houseRulesOf('x'.repeat(5000))!).length, MaxHouseRules);
    });

    it('remembers who agreed to which wording, and asks again when it changes', () => {
        const config = draftConfig({ domain: 'hub.test', database: ':memory:' });
        const registry = new Registry(':memory:', config.registration);
        const rules = new HouseRules(registry.db);
        assert.equal(rules.agreed('did:plc:a', 'garden', 'Be kind.'), false);
        rules.agree('did:plc:a', 'garden', 'Be kind.');
        assert.equal(rules.agreed('did:plc:a', 'garden', 'Be kind.'), true);
        assert.equal(rules.agreed('did:plc:a', 'garden', 'Be kind. No spam.'), false, 'new wording');
        assert.equal(rules.agreed('did:plc:a', 'shed', 'Be kind.'), false, 'another place');
        rules.forget('did:plc:a');
        assert.equal(rules.agreed('did:plc:a', 'garden', 'Be kind.'), false);
    });
});
