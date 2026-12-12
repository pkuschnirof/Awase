import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  convergenceVerdict,
  fieldRows,
  formatBytes,
  formatShare,
  heaviest,
  metadataRows,
  provenanceRows,
  replicaRows,
  stateShare,
  summariseDocuments,
} from '../src/viewModel.js';

const documents = {
  cursor: 42,
  documents: [
    { id: 'card:b', type: 'card', visible: true, ops: 7, value: { id: 'card:b', type: 'card' } },
    { id: 'card:a', type: 'card', visible: true, ops: 7, value: { id: 'card:a', type: 'card' } },
    { id: 'card:c', type: 'card', visible: false, ops: 2, value: null },
    { id: 'column:x', type: 'column', visible: true, ops: 3, value: { id: 'column:x', type: 'column' } },
  ],
};

test('the summary counts what is visible apart from what was withdrawn', () => {
  const summary = summariseDocuments(documents);
  assert.equal(summary.cursor, 42);
  assert.equal(summary.total, 4);
  assert.equal(summary.visible, 3);
  assert.equal(summary.withdrawn, 1);
  assert.equal(summary.ops, 19);
  assert.deepEqual(summary.types, [
    { type: 'card', documents: 3, ops: 16 },
    { type: 'column', documents: 1, ops: 3 },
  ]);
});

test('an empty response summarises to zeroes rather than throwing', () => {
  const summary = summariseDocuments(null);
  assert.deepEqual(summary, { cursor: 0, total: 0, visible: 0, withdrawn: 0, ops: 0, types: [] });
});

test('the heaviest documents break ties by id, so the order does not flicker', () => {
  assert.deepEqual(
    heaviest(documents, 3).map((d) => d.id),
    ['card:a', 'card:b', 'column:x'],
  );
});

test('map fields become one row per key, and an empty map keeps a row of its own', () => {
  const rows = fieldRows({
    value: {
      id: 'card:a',
      type: 'card',
      title: 'intake',
      weight: 3,
      labels: { urgent: true, later: false },
      notes: {},
    },
  });
  assert.deepEqual(rows, [
    { path: 'labels/later', value: false, kind: 'map', keys: 2 },
    { path: 'labels/urgent', value: true, kind: 'map', keys: 2 },
    { path: 'notes', value: null, kind: 'map', keys: 0 },
    { path: 'title', value: 'intake', kind: 'register', keys: 0 },
    { path: 'weight', value: 3, kind: 'register', keys: 0 },
  ]);
});

test('a withdrawn document has no field rows', () => {
  assert.deepEqual(fieldRows({ value: null }), []);
  assert.deepEqual(fieldRows(null), []);
});

test('provenance takes the writing replica apart from the stamp', () => {
  const rows = provenanceRows({
    canonical: {
      registers: {
        title: { value: 'intake', stamp: '001764000000000.000003.replica-02' },
        weight: { value: 9, stamp: '001764000000500.000000.replica-01' },
      },
    },
  });
  assert.deepEqual(rows, [
    { path: 'title', value: 'intake', wall: 1764000000000, counter: 3, replica: 'replica-02' },
    { path: 'weight', value: 9, wall: 1764000000500, counter: 0, replica: 'replica-01' },
  ]);
});

test('the metadata rows carry every figure the service reported', () => {
  const metrics = {
    metadata: {
      documents: 40,
      ops: 340,
      stateBytes: 20083,
      opBytes: 43772,
      totalBytes: 63855,
      bytesPerDocument: 1596,
    },
  };
  assert.deepEqual(metadataRows(metrics), [
    { label: 'documents', value: 40 },
    { label: 'operations held', value: 340 },
    { label: 'state bytes', value: 20083 },
    { label: 'operation bytes', value: 43772 },
    { label: 'total bytes', value: 63855 },
    { label: 'bytes per document', value: 1596 },
  ]);
  assert.equal(formatShare(stateShare(metrics)), '31.5%');
  assert.equal(stateShare(null), 0);
  assert.deepEqual(metadataRows(null), []);
});

test('replica rows carry each replica share of the operations held', () => {
  const rows = replicaRows({
    replicas: [
      { replica: 'replica-02', ops: 30 },
      { replica: 'replica-01', ops: 70 },
    ],
  });
  assert.deepEqual(rows, [
    { replica: 'replica-01', ops: 70, share: 0.7 },
    { replica: 'replica-02', ops: 30, share: 0.3 },
  ]);
  assert.deepEqual(replicaRows({ replicas: [] }), []);
});

test('the convergence verdict reports the order that disagreed, not just that one did', () => {
  assert.deepEqual(convergenceVerdict(null), { state: 'unknown', detail: 'not checked' });
  assert.deepEqual(convergenceVerdict({ orders: 130, fingerprint: 'abc0000000000001', divergences: [] }), {
    state: 'agreed',
    detail: '130 orders folded to abc0000000000001',
  });
  const diverged = convergenceVerdict({
    orders: 130,
    divergences: [
      { order: 4, sequence: ['alpha/2', 'alpha/1'], expected: 'aaaa', actual: 'bbbb' },
      { order: 9, sequence: ['alpha/1', 'alpha/2'], expected: 'aaaa', actual: 'cccc' },
    ],
  });
  assert.equal(diverged.state, 'diverged');
  assert.equal(diverged.detail, '2 of 130 orders disagreed');
  assert.deepEqual(diverged.sequence, ['alpha/2', 'alpha/1']);
});

test('byte formatting changes unit without changing magnitude', () => {
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 kB');
  assert.equal(formatBytes(5 * 1024 * 1024), '5.00 MB');
  assert.equal(formatBytes(Number.NaN), '--');
});
