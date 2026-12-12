import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { createApp } from '../src/http/server.js';
import { drain } from '../src/client/session.js';
import { httpTransport } from '../src/client/transport.js';
import { Replica } from '../src/client/replica.js';
import { MemoryStore } from '../src/store/memoryStore.js';
import { canonicalBytes } from '../src/merge/document.js';
import { EPOCH, boardSchema, makeWriter } from './_fixture.js';

let app;
let base;

before(async () => {
  const store = new MemoryStore(boardSchema, { workspace: 'board' });
  const alpha = makeWriter('alpha', EPOCH);
  store.accept([
    alpha.presence('card:seed', 'live'),
    alpha.set('card:seed', 'title', 'seeded by the fixture'),
    alpha.set('card:seed', 'column', 'active'),
    alpha.set('card:seed', 'labels/urgent', true),
  ]);
  app = createApp(store);
  await new Promise((resolve) => app.server.listen(0, resolve));
  base = `http://localhost:${app.server.address().port}`;
});

after(() => {
  app.server.close();
});

async function getJson(path) {
  const response = await fetch(`${base}${path}`);
  return { status: response.status, body: await response.json() };
}

test('health reports the protocol and the cursor', async () => {
  const { status, body } = await getJson('/api/health');
  assert.equal(status, 200);
  assert.equal(body.protocol, 'awase/1');
  assert.equal(body.workspace, 'board');
  assert.equal(body.cursor, 4);
});

test('the schema endpoint reports the declared vocabulary', async () => {
  const { body } = await getJson('/api/schema');
  assert.equal(body.name, 'board');
  const card = body.documents.find((d) => d.type === 'card');
  const column = card.fields.find((f) => f.name === 'column');
  assert.equal(column.kind, 'register');
  assert.deepEqual(column.values, ['intake', 'active', 'blocked', 'closed']);
  const labels = card.fields.find((f) => f.name === 'labels');
  assert.equal(labels.kind, 'map');
  assert.equal(labels.of, 'boolean');
});

test('a document reports its value, its canonical form and its footprint', async () => {
  const { body } = await getJson('/api/documents/card:seed');
  assert.equal(body.value.title, 'seeded by the fixture');
  assert.deepEqual(body.value.labels, { urgent: true });
  assert.equal(body.canonical.presence.state, 'live');
  assert.equal(body.footprint.ops, 4);
});

test('a document nobody wrote answers 404 with a code', async () => {
  const { status, body } = await getJson('/api/documents/card:nowhere');
  assert.equal(status, 404);
  assert.equal(body.error, 'unknown_document');
});

test('a cursor past the end of the stream answers 409', async () => {
  const { status, body } = await getJson('/api/ops?from=99');
  assert.equal(status, 409);
  assert.equal(body.error, 'cursor_expired');
});

test('a value the schema refuses answers 422 and does not reach the stream', async () => {
  const writer = makeWriter('beta', EPOCH + 50);
  const bad = writer.set('card:seed', 'weight', 9001);
  const response = await fetch(`${base}/api/ops`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      protocol: 'awase/1',
      ops: [{ id: bad.id, doc: bad.doc, kind: 'set', path: 'weight', value: 9001, stamp: '000001764000000050.000000.beta' }],
    }),
  });
  assert.equal(response.status, 422);
  const body = await response.json();
  assert.equal(body.error, 'op_invalid');

  const after = await getJson('/api/health');
  assert.equal(after.body.cursor, 4, 'the refused op left the cursor where it was');
});

test('a replica over HTTP reaches the same bytes as the service holds', async () => {
  const replica = new Replica(boardSchema, 'over-http', { now: () => EPOCH + 60000 });
  const transport = httpTransport(base);
  await drain(replica, transport, { limit: 2 });

  assert.equal(replica.cursor, 4);
  const served = await getJson('/api/documents/card:seed');
  assert.deepEqual(replica.canonical('card:seed'), served.body.canonical);

  replica.set('card:seed', 'weight', 21);
  replica.set('card:seed', 'notes/http', 'written over the wire');
  await drain(replica, transport);

  const updated = await getJson('/api/documents/card:seed');
  assert.equal(updated.body.value.weight, 21);
  assert.deepEqual(updated.body.value.notes, { http: 'written over the wire' });
  assert.equal(replica.pending().length, 0, 'the outbox retired what the service confirmed');
  assert.equal(
    canonicalBytes(replica.documents.get('card:seed')),
    canonicalBytes(app.store.logFor('card:seed').state),
  );
});

test('the convergence endpoint folds a document in many orders and reports agreement', async () => {
  const { body } = await getJson('/api/documents/card:seed/convergence?orders=128&seed=5');
  assert.equal(body.orders, 130);
  assert.deepEqual(body.divergences, []);
  assert.match(body.fingerprint, /^[0-9a-f]{16}$/);
});

test('replicas and metrics report what the service has handled', async () => {
  const replicas = await getJson('/api/replicas');
  assert.ok(replicas.body.replicas.some((r) => r.replica === 'alpha'));

  const metrics = await getJson('/api/metrics');
  assert.ok(metrics.body.counters.pulls > 0);
  assert.ok(metrics.body.counters.ops_accepted > 0);
  assert.ok(metrics.body.counters.error_op_invalid > 0);
  assert.equal(metrics.body.metadata.workspace, 'board');
  assert.ok(metrics.body.metadata.totalBytes > 0);
});

test('an unknown path answers 404 rather than the nearest match', async () => {
  const { status, body } = await getJson('/api/invented');
  assert.equal(status, 404);
  assert.equal(body.error, 'not_found');
});
