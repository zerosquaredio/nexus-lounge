import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import {
    argsOf,
    formatMessage,
    formatQuantity,
    LocalesDir,
    MessageError,
    parseMessage,
    readLocale,
    Strings,
    unitSystemOf,
} from '../src/strings.ts';

const fmt = (lang: string, text: string, args = {}) => formatMessage(lang, parseMessage(text), args);
const file = (code: string, messages: Record<string, string>, authors: string[] = []) =>
    JSON.stringify({ localeCode: code, authors, messages });

test('plain text, arguments, and quotes as ICU has them', () => {
    assert.equal(fmt('en', 'Hello'), 'Hello');
    assert.equal(fmt('en', 'Hello, {name}!', { name: 'Ana' }), 'Hello, Ana!');
    assert.equal(fmt('en', "It''s {name}'s", { name: 'Ana' }), "It's Ana's");
    assert.equal(fmt('en', "Type '{'name'}' here"), 'Type {name} here');
    //  a missing argument shows its name, so a gap is visible, not blank
    assert.equal(fmt('en', 'Hello, {name}'), 'Hello, {name}');
});

test('numbers and plurals follow each language', () => {
    assert.equal(fmt('en', '{n, number} people', { n: 12345 }), '12,345 people');
    assert.equal(fmt('de', '{n, number} Leute', { n: 12345 }), '12.345 Leute');
    const items = 'Saving {n, plural, =0 {nothing} one {# item} other {# items}}...';
    assert.equal(fmt('en', items, { n: 0 }), 'Saving nothing...');
    assert.equal(fmt('en', items, { n: 1 }), 'Saving 1 item...');
    assert.equal(fmt('en', items, { n: 1200 }), 'Saving 1,200 items...');
    //  Polish has more forms than English: the runtime's rules choose
    const pl = '{n, plural, one {# plik} few {# pliki} many {# plików} other {# pliku}}';
    assert.equal(fmt('pl', pl, { n: 1 }), '1 plik');
    assert.equal(fmt('pl', pl, { n: 3 }), '3 pliki');
    assert.equal(fmt('pl', pl, { n: 5 }), '5 plików');
});

test('choices, and the order of parts left to each language', () => {
    const said = '{who} {mood, select, glad {smiles} other {nods}} at {whom}';
    assert.equal(fmt('en', said, { who: 'Ana', mood: 'glad', whom: 'Bo' }), 'Ana smiles at Bo');
    assert.equal(fmt('en', said, { who: 'Ana', mood: 'tired', whom: 'Bo' }), 'Ana nods at Bo');
    //  a language may put the parts in another order (settings_ui.md §11)
    assert.equal(fmt('ja', '{whom}に{who}が会釈', { who: 'Ana', whom: 'Bo' }), 'BoにAnaが会釈');
});

test("quantities in the reader's units (decision 7)", () => {
    assert.equal(unitSystemOf('en'), 'imperial');
    assert.equal(unitSystemOf('en-us'), 'imperial');
    assert.equal(unitSystemOf('en-gb'), 'metric');
    assert.equal(unitSystemOf('de'), 'metric');
    assert.equal(formatQuantity('en-gb', 3, 'metre'), '3 m');
    assert.equal(formatQuantity('en', 3, 'metre'), '9.8 ft');
    assert.equal(formatQuantity('en', 3, 'metre', 'metric'), '3 m');
    assert.equal(formatQuantity('en', 20, 'celsius'), '68°F');
    assert.equal(formatQuantity('de', 20, 'celsius'), '20 °C');
    assert.equal(formatQuantity('en', 100, 'kilometre-per-hour'), '62.1 mph');
    assert.equal(fmt('en-gb', 'Height {h, quantity, metre}', { h: 2.25 }), 'Height 2.3 m');
});

test('broken messages are refused, saying why', () => {
    for (const bad of ['{name', 'a } b', '{n, plural, one {x}}', '{n, quantity, furlong}', '{n, colour}', "'{x"]) {
        assert.throws(() => parseMessage(bad), MessageError, bad);
    }
    assert.deepEqual(
        [...argsOf(parseMessage('{a} {n, plural, one {{b}} other {#}} {h, quantity, metre}'))],
        [
            ['a', 'text'],
            ['n', 'plural'],
            ['b', 'text'],
            ['h', 'quantity'],
        ]
    );
});

test('a language falls back to English, string by string, and bad strings are left out', () => {
    const strings = new Strings(
        new Map([
            ['en', file('en', { hi: 'Hello, {name}', bye: 'Goodbye', n: '{n, plural, one {# thing} other {# things}}' })],
            [
                'fr',
                file('fr', {
                    hi: 'Bonjour, {name}',
                    n: '{n, plural, one {# chose} other {# choses}}',
                    bye: 'Au revoir {extra}',
                    nope: 'Pas en anglais',
                }),
            ],
            ['xx_bad', file('xx_bad', {})],
        ])
    );
    assert.equal(strings.t('fr', 'hi', { name: 'Ana' }), 'Bonjour, Ana');
    assert.equal(strings.t('fr', 'n', { n: 2 }), '2 choses');
    //  takes an argument English's doesn't: left out, English instead
    assert.equal(strings.t('fr', 'bye'), 'Goodbye');
    assert.equal(strings.t('de', 'bye'), 'Goodbye');
    assert.equal(strings.t('fr', 'unknown.key'), 'unknown.key');
    assert.deepEqual(strings.problems.sort(), [
        "fr.json: bye takes {extra}, which English's doesn't",
        "fr.json: nope isn't one of English's",
        'xx_bad.json: not a language code',
    ]);
    assert.throws(() => new Strings(new Map([['fr', file('fr', {})]])), /en\.json is missing/);
    assert.throws(() => new Strings(new Map([['en', file('en', { a: '{oops' })]])), MessageError);
    assert.throws(() => readLocale('de', file('fr', {}), null), /localeCode must be "de"/);
});

test("choosing a language: asked, then the browser's, then English", () => {
    const strings = new Strings(
        new Map([
            ['en', file('en', { a: 'A' })],
            ['fr', file('fr', { a: 'A' })],
            ['pt-br', file('pt-br', { a: 'A' })],
        ])
    );
    assert.equal(strings.choose([], undefined), 'en');
    assert.equal(strings.choose([], 'de-DE,fr;q=0.8,en;q=0.5'), 'fr');
    assert.equal(strings.choose([], 'fr;q=0.2, de, en;q=0.9'), 'en');
    assert.equal(strings.choose([], 'fr-CA'), 'fr');
    assert.equal(strings.choose([], 'pt'), 'pt-br');
    assert.equal(strings.choose(['fr'], 'pt-BR'), 'fr');
    assert.equal(strings.choose(['klingon'], 'pt-BR'), 'pt-br');
    assert.equal(strings.choose([], 'fr;q=0'), 'en');
});

test("the hub's own files are valid, and every key the code uses is English's", () => {
    const strings = Strings.fromDir(LocalesDir);
    assert.deepEqual(strings.problems, []);
    const src = fileURLToPath(new URL('../src/', import.meta.url));
    const used = new Set<string>();
    for (const name of readdirSync(src).filter(n => n.endsWith('.ts'))) {
        const code = readFileSync(join(src, name), 'utf8');
        for (const m of code.matchAll(/\bt\((?:req|lang|undefined)[^,]*, '([a-zA-Z0-9.]+)'/g)) used.add(m[1]!);
        for (const m of code.matchAll(/<!--hub:t:([a-zA-Z0-9.]+)-->/g)) used.add(m[1]!);
        for (const m of code.matchAll(/\['(nav\.[a-zA-Z]+)', /g)) used.add(m[1]!);
        //  a module's own t('key', ...) (building.ts)
        for (const m of code.matchAll(/\bt\('([a-z][a-zA-Z0-9.]+)'/g)) used.add(m[1]!);
    }
    assert.ok(used.size >= 10, `found ${used.size} keys in use`);
    for (const key of used) assert.ok(strings.has(key), `${key} is used but not in en.json`);
});
