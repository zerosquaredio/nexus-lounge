//  Galleries (H47, build_galleries.md): a gallery tree read from files,
//  its includes expanded in order, its show settings layered, and every
//  value and path held to its bounds, with notes rather than refusals

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { galleryPath, MaxGalleryDepth, readGallery, type GalleryModel } from '../src/gallery.ts';

//  a folder of gallery files: { "path": "text" }
function tree(files: Record<string, string>): { dir: string; done(): void } {
    const dir = mkdtempSync(join(tmpdir(), 'gallery-'));
    for (const [path, text] of Object.entries(files)) {
        mkdirSync(join(dir, path, '..'), { recursive: true });
        writeFileSync(join(dir, path), text);
    }
    return { dir, done: () => rmSync(dir, { recursive: true, force: true }) };
}
const models = (items: { kind: string }[]): GalleryModel[] => items.filter((i): i is GalleryModel => 'model' === i.kind);

describe('galleries', () => {
    it('reads a tree in order, its includes where they stand, show layered', () => {
        const t = tree({
            'gallery.hjson': `{
  format: 1
  title: Top
  # everything dark, unless said otherwise
  show: { backdrop: "#000000", glow: 1 }
  items: [
    { heading: "First", show: { glow: 2 } }
    {
      model: a.glb
      title: A
      for: [ "thing", "show" ]
    }
    { include: "decks/gallery.hjson", heading: "Decks" }
    {
      model: c.vrm
      title: C
      for: look
      options: { Build: "Slim" }
    }
  ]
}`,
            'decks/gallery.hjson': `{
  title: Decks
  show: { zoom: 0.8 }
  items: [
    {
      model: hover/b.glb
      title: B
      for: deck
      kind: hovering
      height: 0.18
      show: { backdrop: "#112233" }
      credit: { by: "Someone", url: "https://example.org/b", licence: "CC-BY-4.0", changes: "" }
    }
  ]
}`,
        });
        try {
            const g = readGallery(join(t.dir, 'gallery.hjson'));
            assert.deepEqual(g.notes, []);
            assert.equal(g.files.length, 2);
            assert.deepEqual(
                g.items.map(i => ('heading' === i.kind ? `# ${i.heading}` : i.title)),
                ['# First', 'A', '# Decks', 'B', 'C']
            );
            //  how deep each heading is: an include's at the depth of the file
            //  including it, the included file's own one deeper
            assert.deepEqual(
                g.items.flatMap(i => ('heading' === i.kind ? [[i.heading, i.level]] : [])),
                [['First', 0], ['Decks', 0]]
            );
            const [a, b, c] = models(g.items);
            assert.deepEqual(a!.show, { backdrop: '#000000', glow: 2 }, "the heading's over the file's");
            assert.deepEqual(a!.for, ['thing', 'show']);
            //  the included file's show over the including file's, and the
            //  model's own over both
            assert.deepEqual(b!.show, { backdrop: '#112233', glow: 2, zoom: 0.8 });
            assert.equal(galleryPath(g, b!.model), 'decks/hover/b.glb', 'paths relative to the file written in');
            assert.equal(b!.deck, 'hovering');
            assert.equal(b!.height, 0.18);
            assert.deepEqual(b!.credit, { by: 'Someone', url: 'https://example.org/b', licence: 'CC-BY-4.0' });
            //  after the include, the heading before it goes on
            assert.deepEqual(c!.show, { backdrop: '#000000', glow: 2 });
            assert.deepEqual(c!.options, { Build: 'Slim' });
            assert.deepEqual(c!.for, ['look']);
        } finally {
            t.done();
        }
    });

    it('takes a heading from the included file where the include gives none', () => {
        const t = tree({
            'gallery.hjson': `{ title: Top, items: [ { include: "x/gallery.hjson" } ] }`.replace(/, /g, '\n'),
            'x/gallery.hjson': `{\n title: Category X\n items: [ { model: "m.glb", title: "M" } ]\n}`,
        });
        try {
            const g = readGallery(join(t.dir, 'gallery.hjson'));
            assert.deepEqual(g.items.map(i => ('heading' === i.kind ? i.heading : i.title)), ['Category X', 'M']);
        } finally {
            t.done();
        }
    });

    it('notes what it leaves out, and reads the rest', () => {
        const t = tree({
            'gallery.hjson': `{
  title: Top
  colour: blue
  items: [
    {
      model: ../outside.glb
      title: Outside
    }
    {
      model: /etc/passwd.glb
      title: Absolute
    }
    {
      model: https://example.org/x.glb
      title: Address
    }
    {
      model: notamodel.txt
      title: Text
    }
    {
      model: ok.glb
      title: OK
      height: 50
      facing: 12
      for: [ "look", "fly" ]
      rating: spicy
      words: Shiny, title: oops
      wobble: 3
      show: { glow: 9, view: "upside", backdrop: "red" }
    }
    { heading: "H", model: "x.glb" }
    "just words"
    { include: "missing.hjson" }
    { include: "broken.hjson" }
    { include: "gallery.hjson" }
  ]
}`,
            'broken.hjson': '{ items: [ { model: x.glb, title: X } ] }',
        });
        try {
            const g = readGallery(join(t.dir, 'gallery.hjson'));
            const kept = models(g.items);
            assert.deepEqual(kept.map(m => m.title), ['OK']);
            const ok = kept[0]!;
            assert.equal(ok.height, undefined);
            assert.equal(ok.facing, 12);
            assert.deepEqual(ok.for, ['look']);
            assert.equal(ok.rating, 'general');
            assert.deepEqual(ok.show, {});
            const said = g.notes.join('\n');
            for (const want of [
                /not known, so not read: colour/,
                /"\.\.\/outside\.glb" is outside the gallery's folder/,
                /"\/etc\/passwd\.glb" isn't a path inside the gallery/,
                /"https:\/\/example\.org\/x\.glb" isn't a path inside the gallery/,
                /isn't a \.glb or \.vrm file/,
                /height isn't a number from 0\.1 to 10/,
                /for "fly" isn't one of/,
                /rating isn't one of/,
                /words "Shiny, title: oops" looks as if it ran on past its end/,
                /not known, so not read: wobble/,
                /show\.glow isn't a number from 0 to 3/,
                /show\.view isn't one of/,
                /show\.backdrop "red" isn't a colour/,
                /should be one of a heading, a model or an include/,
                /missing\.hjson: not there/,
                /broken\.hjson: can't be read/,
                /gallery\.hjson: already included above/,
            ]) {
                assert.match(said, want);
            }
        } finally {
            t.done();
        }
    });

    it('stops includes nested too deep, and keeps references as they are', () => {
        const files: Record<string, string> = {};
        let path = 'gallery.hjson';
        for (let i = 0; i <= MaxGalleryDepth + 1; i++) {
            const next = `d${i}/gallery.hjson`;
            files[path] = `{\n title: Level ${i}\n items: [\n  { include: "${next}" }\n  {\n   model: m${i}.glb\n   title: M${i}\n  }\n ]\n}`;
            path = `${path.replace(/gallery\.hjson$/, '')}${next}`;
        }
        files[path] = `{ title: Last }`;
        files['refs/gallery.hjson'] = `{
  items: [
    {
      model: hash:${'a'.repeat(64)}
      title: By hash
    }
    {
      model: library:cyberdeck - hovering 1#2
      title: By name
    }
  ]
}`;
        const t = tree(files);
        try {
            const g = readGallery(join(t.dir, 'gallery.hjson'));
            const titles = models(g.items).map(m => m.title);
            assert.ok(titles.includes(`M${MaxGalleryDepth}`), 'as deep as allowed');
            assert.ok(!titles.includes(`M${MaxGalleryDepth + 1}`), 'no deeper');
            assert.match(g.notes.join('\n'), new RegExp(`nested past ${MaxGalleryDepth} deep`));
            const r = readGallery(join(t.dir, 'refs/gallery.hjson'));
            assert.deepEqual(models(r.items).map(m => galleryPath(r, m.model)), [`hash:${'a'.repeat(64)}`, 'library:cyberdeck - hovering 1#2']);
        } finally {
            t.done();
        }
    });

    it('refuses a top file it cannot read at all', () => {
        const t = tree({ 'swallowed.hjson': '{\n tags: [ cyber ]\n}', 'bad.hjson': '{ items: [ ', 'later.hjson': '{ format: 2 }', 'list.hjson': '[ 1, 2 ]' });
        try {
            assert.throws(() => readGallery(join(t.dir, 'none.hjson')), /Can't read/);
            assert.throws(() => readGallery(join(t.dir, 'bad.hjson')), /isn't a gallery/);
            assert.throws(() => readGallery(join(t.dir, 'swallowed.hjson')), /quote each word/);
            assert.throws(() => readGallery(join(t.dir, 'later.hjson')), /later format \(2\)/);
            assert.throws(() => readGallery(join(t.dir, 'list.hjson')), /isn't a gallery/);
        } finally {
            t.done();
        }
    });

    it('reads the template and the worked example without a note', () => {
        for (const file of ['../../docs/templates/gallery.hjson', '../../docs/templates/gallery-example/gallery.hjson']) {
            const g = readGallery(file);
            assert.deepEqual(g.notes, [], file);
        }
        const g = readGallery('../../docs/templates/gallery-example/gallery.hjson');
        assert.equal(models(g.items).length, 8);
        assert.equal(g.files.length, 4);
    });
});
