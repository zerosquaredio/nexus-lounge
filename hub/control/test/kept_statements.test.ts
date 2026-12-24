import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KeptStatements } from '../src/kept_statements.ts';

test('a statement is prepared once and answers as a new one would', () => {
    const db = new KeptStatements(':memory:');
    db.exec('CREATE TABLE t (a INTEGER, b TEXT)');
    const put = db.prepare('INSERT INTO t VALUES (?, ?)');
    assert.equal(db.prepare('INSERT INTO t VALUES (?, ?)'), put);
    put.run(1, 'one');
    put.run(2, 'two');
    const ask = () => db.prepare('SELECT * FROM t WHERE a >= ? ORDER BY a');
    assert.equal(ask().all(1).length, 2);
    //  asked again from within its own answers
    const pairs = (ask().all(1) as { a: number }[]).map(r => (ask().get(r.a) as { b: string }).b);
    assert.deepEqual(pairs, ['one', 'two']);
    //  a failed one can be used again
    db.exec('CREATE UNIQUE INDEX u ON t (a)');
    assert.throws(() => put.run(1, 'again'));
    put.run(3, 'three');
    //  a column added later is seen
    db.exec('ALTER TABLE t ADD COLUMN c TEXT');
    assert.deepEqual({ ...(ask().get(3) as object) }, { a: 3, b: 'three', c: null });
    assert.throws(() => ask().iterate(1), /prepareAlone/);
    assert.equal([...db.prepareAlone('SELECT * FROM t').iterate()].length, 3);
    db.close();
});

test('a statement kept back does not hold up a write or a change of tables', () => {
    const db = new KeptStatements(':memory:');
    db.exec('CREATE TABLE t (a INTEGER)');
    db.exec('INSERT INTO t VALUES (1), (2), (3)');
    db.prepare('SELECT a FROM t').get();
    db.exec('BEGIN');
    db.prepare('DELETE FROM t WHERE a = ?').run(1);
    db.exec('COMMIT');
    db.exec('DROP TABLE t');
    db.close();
});

test('no more are kept than the most, the last used among them', () => {
    const db = new KeptStatements(':memory:');
    const first = db.prepare('SELECT 0 AS n');
    for (let i = 1; i < 3000; ++i) {
        db.prepare(`SELECT ${i} AS n`);
        assert.equal(db.prepare('SELECT 0 AS n'), first);
    }
    assert.ok(db.keptCount <= 1500);
    db.close();
});
