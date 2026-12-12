import assert from 'node:assert/strict';
import { test } from 'node:test';

import { project } from '../src/merge/document.js';
import { MemoryStore } from '../src/store/memoryStore.js';
import { compare, covers, fromOps, merge, totalOps } from '../src/sync/versionVector.js';
import { EPOCH, boardSchema, makeWriter } from './_fixture.js';

function populated() {
  const store = new MemoryStore(boardSchema, { workspace: 'board' });
  const alpha = makeWriter('alpha', EPOCH);
  const beta = makeWriter('beta', EPOCH + 100);
  const ops = [
    alpha.presence('card:a', 'live'),
    alpha.set('card:a', 'title', 'from alpha'),
    beta.presence('card:b', 'live'),
    beta.set('card:b', 'title', 'from beta'),
    beta.set('card:b', 'weight', 4),
  ];
  store.accept(ops);
  return { store, ops, alpha, beta };
}

test('the stream numbers ops in the order the service accepted them', () => {
  const { store } = populated();
  assert.equal(store.cursor, 5);
  assert.deepEqual(store.documentIds(), ['card:a', 'card:b']);

  const page = store.since(0, 2);
  assert.equal(page.ops.length, 2);
  assert.equal(page.cursor, 2);
  assert.equal(page.remaining, 3);

  const rest = store.since(page.cursor, 500);
  assert.equal(rest.ops.length, 3);
  assert.equal(rest.remaining, 0);
});

test('a cursor at the end of the stream answers an empty page, not an error', () => {
  const { store } = populated();
  const page = store.since(store.cursor);
  assert.deepEqual(page.ops, []);
  assert.equal(page.remaining, 0);
  assert.equal(page.cursor, store.cursor);
});

test('an op the store already holds is reported as a duplicate and not re-appended', () => {
  const { store, ops } = populated();
  const again = store.accept(ops);
  assert.deepEqual(again.accepted, []);
  assert.equal(again.duplicates.length, 5);
  assert.equal(store.cursor, 5);
});

test('a document nobody has written is not invented on read', () => {
  const { store } = populated();
  assert.throws(
    () => store.logFor('card:missing'),
    (error) => {
      assert.equal(error.code, 'unknown_document');
      return true;
    },
  );
  assert.equal(store.logFor('card:a').size, 2);
});

test('an op for a type the schema does not declare does not reach the stream', () => {
  const { store } = populated();
  const writer = makeWriter('gamma');
  assert.throws(() => store.accept([writer.set('ghost:x', 'title', 'x')]), /unknown document type/);
  assert.equal(store.cursor, 5, 'a refused batch leaves the stream where it was');
});

test('the footprint splits what a reader needs from the operations held behind it', () => {
  const { store } = populated();
  const footprint = store.footprint();
  assert.equal(footprint.documents, 2);
  assert.equal(footprint.ops, 5);
  assert.ok(footprint.stateBytes > 0);
  assert.ok(footprint.opBytes > footprint.stateBytes, 'five ops carry more than the state they leave');
  assert.deepEqual(
    footprint.perDocument.map((d) => d.doc),
    ['card:a', 'card:b'],
  );
});

test('the store vector names every replica that has written and how far', () => {
  const { store } = populated();
  assert.deepEqual({ ...store.vector }, { alpha: 2, beta: 3 });
  assert.equal(totalOps(store.vector), 5);
  assert.equal(covers(store.vector, 'alpha/2'), true);
  assert.equal(covers(store.vector, 'alpha/3'), false);
  assert.equal(covers(store.vector, 'gamma/1'), false);
});

test('vector comparison distinguishes behind from concurrent', () => {
  const left = { alpha: 3, beta: 1 };
  const right = { alpha: 3, beta: 1 };
  assert.equal(compare(left, right), 'equal');
  assert.equal(compare({ alpha: 4, beta: 1 }, right), 'ahead');
  assert.equal(compare({ alpha: 2, beta: 1 }, right), 'behind');
  assert.equal(compare({ alpha: 4, beta: 0 }, right), 'concurrent');
  assert.deepEqual({ ...merge({ alpha: 4, beta: 0 }, right) }, { alpha: 4, beta: 1 });
});

test('a vector built from ops matches the one the store accumulated', () => {
  const { store, ops } = populated();
  assert.deepEqual(fromOps(ops), store.vector);
});

test('the store projects what a reader of the workspace sees', () => {
  const { store } = populated();
  const a = project(boardSchema, store.logFor('card:a').state);
  assert.equal(a.title, 'from alpha');
  assert.equal(a.weight, null);
  const b = project(boardSchema, store.logFor('card:b').state);
  assert.equal(b.weight, 4);
});
