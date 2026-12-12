import assert from 'node:assert/strict';
import { test } from 'node:test';

import { canonicalBytes } from '../src/merge/document.js';
import { foldInEveryOrder } from '../src/merge/convergence.js';
import { curve, formatCurve, report } from '../src/metrics/metadata.js';
import { MemoryStore } from '../src/store/memoryStore.js';
import { generate } from '../src/workload/generator.js';
import { boardSchema, catalogSchema } from './_fixture.js';

const SMALL = { replicas: 3, documents: 6, editsPerReplica: 12, offlineWindows: 1 };

test('the same seed produces the same operations, op for op', () => {
  const first = generate({ schema: boardSchema, seed: 4242, ...SMALL });
  const second = generate({ schema: boardSchema, seed: 4242, ...SMALL });
  assert.equal(first.ops.length, second.ops.length);
  assert.deepEqual(
    first.ops.map((op) => op.id),
    second.ops.map((op) => op.id),
  );
  assert.deepEqual(first.ops, second.ops);
  assert.deepEqual(first.withdrawn, second.withdrawn);
});

test('a different seed produces a different workload', () => {
  const a = generate({ schema: boardSchema, seed: 1, ...SMALL });
  const b = generate({ schema: boardSchema, seed: 2, ...SMALL });
  assert.notDeepEqual(
    a.ops.map((op) => `${op.doc}${op.path ?? op.state}`),
    b.ops.map((op) => `${op.doc}${op.path ?? op.state}`),
  );
});

test('the workload contains the awkward cases rather than only the comfortable ones', () => {
  const workload = generate({ schema: boardSchema, seed: 20261212, replicas: 5, documents: 40, editsPerReplica: 60, offlineWindows: 2 });
  assert.ok(workload.withdrawn.length > 0, 'something is withdrawn while others still edit it');
  assert.equal(Object.keys(workload.offline).length, 2, 'two replicas work a stretch offline');

  const mapWrites = workload.ops.filter((op) => op.kind === 'set' && op.path.includes('/'));
  assert.ok(mapWrites.length > 0, 'map keys are exercised');

  const byStamp = new Map();
  for (const op of workload.ops) {
    const slot = `${op.stamp.wall}:${op.stamp.counter}`;
    byStamp.set(slot, (byStamp.get(slot) ?? 0) + 1);
  }
  assert.ok([...byStamp.values()].some((n) => n > 1), 'some writes share an instant and a counter');
});

test('every document of a generated workload folds to one state in any order', () => {
  const workload = generate({ schema: boardSchema, seed: 777, replicas: 4, documents: 10, editsPerReplica: 20 });
  const store = new MemoryStore(boardSchema, { workspace: 'folded' });
  store.accept(workload.ops);

  let folds = 0;
  for (const doc of store.documentIds()) {
    const result = foldInEveryOrder(boardSchema, doc, store.logFor(doc).list(), {
      orders: 40,
      seed: 3,
    });
    assert.deepEqual(result.divergences, [], `${doc} disagreed`);
    folds += result.orders;
  }
  assert.ok(folds > 400, 'the check is over many folds, not a sample');
});

test('a workload generated against another profile schema works unchanged', () => {
  const workload = generate({ schema: catalogSchema, type: 'item', seed: 9, ...SMALL });
  const store = new MemoryStore(catalogSchema, { workspace: 'catalog' });
  const { accepted } = store.accept(workload.ops);
  assert.equal(accepted.length, workload.ops.length);
  assert.ok(store.documentIds().every((id) => id.startsWith('item:')));
});

test('the metadata report splits state from the operations held behind it', () => {
  const workload = generate({ schema: boardSchema, seed: 11, ...SMALL });
  const store = new MemoryStore(boardSchema, { workspace: 'measured' });
  store.accept(workload.ops);

  const measured = report(store);
  assert.equal(measured.documents, 6);
  assert.equal(measured.ops, workload.ops.length);
  assert.equal(measured.totalBytes, measured.stateBytes + measured.opBytes);
  for (const doc of measured.perDocument) {
    assert.ok(doc.stateShare > 0 && doc.stateShare <= 1);
    assert.ok(doc.bytesPerOp > 0);
  }
});

test('the curve reports a row per slice and never loses an op', () => {
  const workload = generate({ schema: boardSchema, seed: 13, ...SMALL });
  const rows = curve(boardSchema, workload.ops, { points: 4 });
  assert.ok(rows.length >= 4);
  assert.equal(rows.at(-1).ops, workload.ops.length);
  for (let i = 1; i < rows.length; i += 1) {
    assert.ok(rows[i].ops > rows[i - 1].ops, 'each slice holds more than the one before');
    assert.ok(rows[i].opBytes >= rows[i - 1].opBytes);
  }
  assert.match(formatCurve(rows), /ops\s+docs\s+state bytes/);
});

test('replaying a workload into two stores gives two identical stores', () => {
  const workload = generate({ schema: boardSchema, seed: 55, ...SMALL });
  const forward = new MemoryStore(boardSchema, { workspace: 'forward' });
  const backward = new MemoryStore(boardSchema, { workspace: 'backward' });
  forward.accept(workload.ops);
  backward.accept([...workload.ops].reverse());

  assert.deepEqual(forward.documentIds(), backward.documentIds());
  for (const doc of forward.documentIds()) {
    assert.equal(
      canonicalBytes(forward.logFor(doc).state),
      canonicalBytes(backward.logFor(doc).state),
      `${doc} differs between the two orders`,
    );
  }
});
