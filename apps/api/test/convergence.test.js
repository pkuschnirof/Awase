import assert from 'node:assert/strict';
import { test } from 'node:test';

import { canonicalBytes, materialize, project } from '../src/merge/document.js';
import { compareStates, foldInEveryOrder } from '../src/merge/convergence.js';
import { EPOCH, boardSchema, makeWriter, seeded, shuffle } from './_fixture.js';

/**
 * Three replicas editing one card with no coordination. The wall offsets are
 * what make the intended winner of each field explicit rather than incidental.
 */
function concurrentEdits() {
  const doc = 'card:k7';
  const alpha = makeWriter('alpha', EPOCH);
  const beta = makeWriter('beta', EPOCH + 1000);
  const gamma = makeWriter('gamma', EPOCH + 2000);

  const ops = [
    alpha.presence(doc, 'live'),
    alpha.set(doc, 'title', 'intake form'),
    alpha.set(doc, 'column', 'intake'),
    beta.set(doc, 'title', 'intake form revised'),
    beta.set(doc, 'weight', 8),
    beta.set(doc, 'labels/urgent', true),
    gamma.set(doc, 'column', 'active'),
    gamma.set(doc, 'labels/urgent', false),
    gamma.set(doc, 'notes/handoff', 'waiting on the upstream feed'),
  ];
  alpha.at(EPOCH + 3000);
  ops.push(alpha.set(doc, 'weight', 13));
  return { doc, ops };
}

test('every delivery order of concurrent edits folds to the same bytes', () => {
  const { doc, ops } = concurrentEdits();
  const result = foldInEveryOrder(boardSchema, doc, ops, { orders: 256, seed: 20261212 });
  assert.deepEqual(result.divergences, []);
  assert.equal(result.orders, 258, 'stamp order, its reverse, and 256 shuffles');
});

test('a thousand shuffles over a larger edit set agree, and the fold is idempotent', () => {
  const doc = 'card:wide';
  const writers = ['alpha', 'beta', 'gamma', 'delta', 'epsilon'].map((r, i) =>
    makeWriter(r, EPOCH + i * 37),
  );
  const ops = [writers[0].presence(doc, 'live')];
  const random = seeded(99);
  for (let round = 0; round < 24; round += 1) {
    for (const writer of writers) {
      writer.advance(1 + Math.floor(random() * 50));
      const pick = Math.floor(random() * 4);
      if (pick === 0) ops.push(writer.set(doc, 'title', `title r${round} ${writer.replica}`));
      else if (pick === 1) ops.push(writer.set(doc, 'weight', (round * 7) % 101));
      else if (pick === 2) ops.push(writer.set(doc, `labels/l${round % 5}`, round % 2 === 0));
      else ops.push(writer.set(doc, `notes/n${round % 3}`, `note ${round}`));
    }
  }

  const result = foldInEveryOrder(boardSchema, doc, ops, { orders: 1000, seed: 7 });
  assert.deepEqual(result.divergences, []);
  assert.equal(result.orders, 1002);

  const once = canonicalBytes(materialize(boardSchema, doc, ops));
  const twice = canonicalBytes(materialize(boardSchema, doc, [...ops, ...ops]));
  assert.equal(twice, once, 'delivering the whole set a second time changes nothing');
});

test('a replica fed the set in arbitrary chunks lands where a replica fed it at once lands', () => {
  const { doc, ops } = concurrentEdits();
  const random = seeded(31337);
  const full = materialize(boardSchema, doc, ops);

  for (let trial = 0; trial < 100; trial += 1) {
    const order = shuffle(ops, random);
    const delivered = [];
    let cursor = 0;
    while (cursor < order.length) {
      const size = 1 + Math.floor(random() * 3);
      delivered.push(...order.slice(cursor, cursor + size));
      cursor += size;
      materialize(boardSchema, doc, delivered);
    }
    const arrived = materialize(boardSchema, doc, delivered);
    const comparison = compareStates(arrived, full);
    assert.deepEqual(comparison.differences, []);
    assert.equal(comparison.equal, true);
  }
});

test('a partial set that is missing the winning write reports which path differs', () => {
  const { doc, ops } = concurrentEdits();
  const full = materialize(boardSchema, doc, ops);
  const withoutLastWeight = materialize(
    boardSchema,
    doc,
    ops.filter((op) => !(op.kind === 'set' && op.path === 'weight' && op.value === 13)),
  );
  const comparison = compareStates(withoutLastWeight, full);
  assert.equal(comparison.equal, false);
  assert.deepEqual(comparison.differences, [{ path: 'weight', left: 8, right: 13 }]);
});

test('delete wins however late the live op arrives', () => {
  const doc = 'card:gone';
  const alpha = makeWriter('alpha', EPOCH);
  const beta = makeWriter('beta', EPOCH + 500);
  const create = alpha.presence(doc, 'live');
  const title = alpha.set(doc, 'title', 'to be withdrawn');
  const remove = beta.presence(doc, 'gone');
  beta.advance(60000);
  const recreate = beta.presence(doc, 'live');

  assert.equal(
    remove.stamp.wall < recreate.stamp.wall,
    true,
    'the live op carries the greater stamp, and still loses',
  );

  const orders = [
    [create, title, remove, recreate],
    [recreate, remove, title, create],
    [remove, recreate, create, title],
    [create, recreate, title, remove],
  ];
  for (const order of orders) {
    const state = materialize(boardSchema, doc, order);
    assert.equal(state.presence.state, 'gone');
    assert.equal(project(boardSchema, state), null, 'a withdrawn document projects as absent');
  }
});

test('the projection reports the value written at the greatest stamp', () => {
  const { doc, ops } = concurrentEdits();
  const view = project(boardSchema, materialize(boardSchema, doc, ops));
  assert.equal(view.weight, 13, 'alpha wrote last');
  assert.equal(view.title, 'intake form revised');
  assert.equal(view.column, 'active');
  assert.deepEqual(view.labels, { urgent: false });
  assert.deepEqual(view.notes, { handoff: 'waiting on the upstream feed' });
  assert.equal(view.due, null, 'a field nobody wrote has no value');
  assert.equal(view.pinned, null);
});

test('two writes at the same instant and counter resolve by replica id, not by arrival', () => {
  const doc = 'card:tie';
  const owner = makeWriter('owner', EPOCH - 1000);
  const alpha = makeWriter('alpha', EPOCH);
  const zeta = makeWriter('zeta', EPOCH);
  const create = owner.presence(doc, 'live');
  const fromAlpha = alpha.set(doc, 'title', 'from alpha');
  const fromZeta = zeta.set(doc, 'title', 'from zeta');

  assert.equal(fromAlpha.stamp.wall, fromZeta.stamp.wall);
  assert.equal(fromAlpha.stamp.counter, fromZeta.stamp.counter);

  const forward = project(boardSchema, materialize(boardSchema, doc, [create, fromAlpha, fromZeta]));
  const backward = project(
    boardSchema,
    materialize(boardSchema, doc, [create, fromZeta, fromAlpha]),
  );
  assert.equal(forward.title, 'from zeta');
  assert.equal(backward.title, 'from zeta');
});
