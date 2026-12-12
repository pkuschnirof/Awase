import assert from 'node:assert/strict';
import { test } from 'node:test';

import { stamp } from '../src/hlc.js';
import { documentId, opId, parseOpId } from '../src/ids.js';
import { compareOps, decodeOp, encodeOp, presenceOp, setOp, validateOp } from '../src/ops/op.js';
import { EPOCH, boardSchema, makeWriter } from './_fixture.js';

test('an op id names its replica and its position on that replica', () => {
  assert.equal(opId('alpha', 7), 'alpha/7');
  assert.deepEqual(parseOpId('alpha/7'), { replica: 'alpha', counter: 7 });
  assert.throws(() => parseOpId('alpha'), /malformed op id/);
  assert.throws(() => parseOpId('alpha/0'), /malformed op id counter/);
  assert.throws(() => parseOpId('alpha/x'), /malformed op id counter/);
});

test('an id that is not addressable is refused at construction', () => {
  assert.throws(() => opId('Alpha', 1), /replica id must match/);
  assert.throws(() => opId('a', 1), /replica id must match/);
  assert.throws(() => documentId('card', 'Has Spaces'), /document id must match/);
  assert.equal(documentId('card', 'k-7'), 'card:k-7');
});

test('a value the schema does not allow is refused rather than stored', () => {
  const writer = makeWriter('alpha');
  assert.throws(
    () => validateOp(boardSchema, writer.set('card:k1', 'weight', 900)),
    (error) => {
      assert.equal(error.code, 'op_invalid');
      assert.match(error.message, /value for weight is outside 0\.\.100/);
      assert.equal(error.detail.expected, 'integer');
      return true;
    },
  );
  assert.throws(
    () => validateOp(boardSchema, writer.set('card:k1', 'column', 'archive')),
    /value for column is not one of/,
  );
});

test('an op addressing a field or type the schema does not declare is refused', () => {
  const writer = makeWriter('alpha');
  assert.throws(() => validateOp(boardSchema, writer.set('card:k1', 'votes', 1)), /unknown field/);
  assert.throws(() => validateOp(boardSchema, writer.set('ghost:k1', 'title', 'x')), /unknown document type/);
});

test('presence is changed with a presence op, not by writing the field', () => {
  const writer = makeWriter('alpha');
  assert.throws(
    () => validateOp(boardSchema, writer.set('card:k1', 'exists', true)),
    /presence is changed with a presence op/,
  );
  assert.throws(
    () => validateOp(boardSchema, writer.presence('card:k1', 'maybe')),
    /unknown presence state "maybe"/,
  );
});

test('an op whose id and stamp disagree on the replica is refused', () => {
  const forged = setOp({
    id: 'alpha/1',
    doc: 'card:k1',
    path: 'title',
    value: 'x',
    stamp: stamp(EPOCH, 0, 'beta'),
  });
  assert.throws(() => validateOp(boardSchema, forged), /id and stamp disagree on the replica/);
});

test('an op survives the round trip through its wire form', () => {
  const writer = makeWriter('alpha');
  const set = validateOp(boardSchema, writer.set('card:k1', 'labels/urgent', true));
  const presence = validateOp(boardSchema, writer.presence('card:k1', 'gone'));
  for (const op of [set, presence]) {
    const back = decodeOp(encodeOp(op));
    assert.deepEqual(back, op);
  }
  assert.equal(typeof encodeOp(set).stamp, 'string', 'the wire form carries an encoded stamp');
});

test('op order is total: stamp first, then id', () => {
  const a = presenceOp({ id: 'alpha/1', doc: 'card:k1', state: 'live', stamp: stamp(1, 0, 'alpha') });
  const b = presenceOp({ id: 'alpha/2', doc: 'card:k1', state: 'gone', stamp: stamp(1, 0, 'alpha') });
  const c = presenceOp({ id: 'zeta/1', doc: 'card:k1', state: 'live', stamp: stamp(2, 0, 'zeta') });
  assert.equal(compareOps(a, b), -1);
  assert.equal(compareOps(b, c), -1);
  assert.equal(compareOps(a, a), 0);
  assert.deepEqual([c, b, a].sort(compareOps).map((op) => op.id), ['alpha/1', 'alpha/2', 'zeta/1']);
});

test('a malformed op is refused with a code the HTTP edge can map', () => {
  assert.throws(() => validateOp(boardSchema, null), /op must be an object/);
  assert.throws(() => validateOp(boardSchema, { kind: 'merge' }), /unknown op kind "merge"/);
  assert.throws(() => validateOp(boardSchema, { kind: 'set' }), /op needs a document id/);
  assert.throws(
    () => validateOp(boardSchema, { kind: 'set', doc: 'card:k1', id: 'alpha/1' }),
    /op needs a stamp/,
  );
});
