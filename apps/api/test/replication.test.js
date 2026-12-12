import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Replica } from '../src/client/replica.js';
import { localTransport } from '../src/client/transport.js';
import { drain, exchange } from '../src/client/session.js';
import { canonicalBytes } from '../src/merge/document.js';
import { MemoryStore } from '../src/store/memoryStore.js';
import { compare } from '../src/sync/versionVector.js';
import { EPOCH, boardSchema } from './_fixture.js';

function walled(start) {
  let wall = start;
  return {
    now: () => wall,
    advance(by) {
      wall += by;
      return wall;
    },
  };
}

function world(names, { store = new MemoryStore(boardSchema, { workspace: 'board' }) } = {}) {
  const replicas = names.map((name, i) => {
    const clock = walled(EPOCH + i * 10);
    const replica = new Replica(boardSchema, name, { now: clock.now });
    return { replica, clock, transport: localTransport(store) };
  });
  return { store, replicas };
}

test('two replicas that have both synced hold the same bytes for every document', async () => {
  const { store, replicas } = world(['alpha', 'beta']);
  const [a, b] = replicas;

  const card = a.replica.create('card', 'k1');
  a.replica.set(card, 'title', 'first pass');
  a.replica.set(card, 'column', 'intake');
  await drain(a.replica, a.transport);

  await drain(b.replica, b.transport);
  assert.equal(b.replica.read(card).title, 'first pass');

  b.clock.advance(5000);
  b.replica.set(card, 'title', 'second pass');
  b.replica.set(card, 'labels/urgent', true);
  await drain(b.replica, b.transport);
  await drain(a.replica, a.transport);

  assert.equal(canonicalBytes(a.replica.documents.get(card)), canonicalBytes(b.replica.documents.get(card)));
  assert.equal(a.replica.read(card).title, 'second pass');
  assert.deepEqual(a.replica.read(card).labels, { urgent: true });
  assert.equal(store.cursor, 5, 'three ops from alpha, two from beta');
});

test('a replica that worked offline converges on reconnect, and so does everyone else', async () => {
  const { replicas } = world(['alpha', 'beta', 'gamma']);
  const [a, b, c] = replicas;

  const card = a.replica.create('card', 'shared');
  a.replica.set(card, 'title', 'agreed starting point');
  a.replica.set(card, 'weight', 3);
  await drain(a.replica, a.transport);
  await drain(b.replica, b.transport);
  await drain(c.replica, c.transport);

  c.transport.disconnect();
  c.clock.advance(1000);
  c.replica.set(card, 'title', 'edited while away');
  c.replica.set(card, 'notes/offline', 'written with no connection');
  assert.equal(c.replica.pending().length, 2);

  b.clock.advance(60000);
  b.replica.set(card, 'weight', 44);
  await drain(b.replica, b.transport);
  await drain(a.replica, a.transport);

  await assert.rejects(() => exchange(c.replica, c.transport), /disconnected/);
  assert.equal(c.replica.read(card).title, 'edited while away', 'local edits are readable offline');

  c.transport.reconnect();
  await drain(c.replica, c.transport);
  await drain(a.replica, a.transport);
  await drain(b.replica, b.transport);

  const bytes = replicas.map((r) => canonicalBytes(r.replica.documents.get(card)));
  assert.equal(new Set(bytes).size, 1, 'all three agree');
  const view = a.replica.read(card);
  assert.equal(view.weight, 44, 'beta wrote weight at the greater stamp');
  assert.equal(view.title, 'edited while away');
  assert.deepEqual(view.notes, { offline: 'written with no connection' });
});

test('pushing the same ops twice is accepted once', async () => {
  const { store, replicas } = world(['alpha']);
  const [a] = replicas;
  const card = a.replica.create('card', 'repeat');
  a.replica.set(card, 'title', 'sent twice');
  const ops = a.replica.pending();

  const first = await a.transport.push(ops);
  const second = await a.transport.push(ops);
  assert.deepEqual(first.duplicates, []);
  assert.equal(first.accepted.length, 2);
  assert.deepEqual(second.accepted, []);
  assert.equal(second.duplicates.length, 2);
  assert.equal(store.cursor, 2);
});

test('a one-op page size reaches the same state as a single large page', async () => {
  const { store, replicas } = world(['alpha', 'beta', 'gamma']);
  const [a, b, c] = replicas;
  for (const [i, holder] of [a, b, c].entries()) {
    const card = holder.replica.create('card', `c${i}`);
    holder.clock.advance(100 * (i + 1));
    holder.replica.set(card, 'title', `card from ${holder.replica.replica}`);
    holder.replica.set(card, 'weight', i * 5);
    await drain(holder.replica, holder.transport);
  }

  const wide = new Replica(boardSchema, 'wide', { now: () => EPOCH + 999999 });
  const narrow = new Replica(boardSchema, 'narrow', { now: () => EPOCH + 999999 });
  await drain(wide, localTransport(store), { limit: 500 });
  await drain(narrow, localTransport(store), { limit: 1 });

  assert.equal(wide.cursor, store.cursor);
  assert.equal(narrow.cursor, store.cursor);
  for (const doc of wide.documentIds()) {
    assert.equal(
      canonicalBytes(narrow.documents.get(doc)),
      canonicalBytes(wide.documents.get(doc)),
      `document ${doc} differs between page sizes`,
    );
  }
});

test('a cursor past the end of the stream is refused rather than answered empty', () => {
  const { store } = world(['alpha']);
  assert.throws(() => store.since(5), /past the end/);
  assert.throws(() => store.since(-1), /not a position/);
});

test('a replica that has pushed is ahead of one that has not', async () => {
  const { replicas } = world(['alpha', 'beta']);
  const [a, b] = replicas;
  const card = a.replica.create('card', 'vectors');
  a.replica.set(card, 'title', 'alpha wrote this');
  await drain(a.replica, a.transport);

  assert.equal(compare(a.replica.summary(), b.replica.summary()), 'ahead');
  await drain(b.replica, b.transport);
  assert.equal(compare(a.replica.summary(), b.replica.summary()), 'equal');

  b.clock.advance(1000);
  b.replica.set(card, 'weight', 9);
  assert.equal(compare(a.replica.summary(), b.replica.summary()), 'behind');
});
