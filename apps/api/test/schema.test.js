import assert from 'node:assert/strict';
import { test } from 'node:test';

import { compileSchema } from '../src/schema/compile.js';
import { FIELD_KINDS, REGISTER_VALUE_TYPES } from '../src/schema/types.js';
import { boardSchema, catalogSchema } from './_fixture.js';

function schemaWith(fields) {
  return {
    name: 'probe',
    revision: 1,
    documents: { thing: { fields: { exists: { type: 'presence' }, ...fields } } },
  };
}

test('the shipped schemas compile with every field accounted for', () => {
  assert.deepEqual([...boardSchema.types.keys()].sort(), ['card', 'column']);
  assert.deepEqual(boardSchema.type('card').order, [
    'column',
    'due',
    'exists',
    'labels',
    'notes',
    'pinned',
    'title',
    'weight',
  ]);
  assert.equal(boardSchema.type('card').presence.name, 'exists');
  assert.deepEqual([...catalogSchema.types.keys()].sort(), ['item', 'shelf']);
});

test('a field type outside the declared vocabulary does not compile', () => {
  assert.throws(
    () => compileSchema(schemaWith({ votes: { type: 'counter' } })),
    (error) => {
      assert.equal(error.code, 'schema_invalid');
      assert.match(error.message, /unknown field type "counter"/);
      assert.deepEqual(error.detail.known, FIELD_KINDS);
      return true;
    },
  );
});

test('a value type outside the declared vocabulary does not compile', () => {
  assert.throws(
    () => compileSchema(schemaWith({ amount: { type: 'register', of: 'decimal' } })),
    (error) => {
      assert.match(error.message, /unknown value type "decimal"/);
      assert.deepEqual(error.detail.known, REGISTER_VALUE_TYPES);
      return true;
    },
  );
});

test('a document with no presence field does not compile', () => {
  assert.throws(
    () =>
      compileSchema({
        name: 'probe',
        revision: 1,
        documents: { thing: { fields: { title: { type: 'register', of: 'text' } } } },
      }),
    /declares no presence field/,
  );
});

test('two presence fields on one document do not compile', () => {
  assert.throws(
    () => compileSchema(schemaWith({ also_exists: { type: 'presence' } })),
    /declares two presence fields/,
  );
});

test('a map of maps does not compile: a map holds registers', () => {
  assert.throws(
    () =>
      compileSchema(
        schemaWith({ nested: { type: 'map', of: { type: 'map', of: { type: 'register', of: 'text' } } } }),
      ),
    /a map holds registers/,
  );
});

test('an enum with repeated or non-text values does not compile', () => {
  assert.throws(
    () => compileSchema(schemaWith({ state: { type: 'register', of: 'enum', values: ['a', 'a'] } })),
    /enum values repeat/,
  );
  assert.throws(
    () => compileSchema(schemaWith({ state: { type: 'register', of: 'enum', values: [1, 2] } })),
    /enum values must be text/,
  );
  assert.throws(
    () => compileSchema(schemaWith({ state: { type: 'register', of: 'enum', values: [] } })),
    /non-empty values array/,
  );
});

test('resolve splits a map path and rejects what is not addressable', () => {
  const resolved = boardSchema.resolve('card', 'labels/urgent');
  assert.equal(resolved.field.name, 'labels');
  assert.equal(resolved.key, 'urgent');

  const plain = boardSchema.resolve('card', 'title');
  assert.equal(plain.field.kind, 'register');
  assert.equal(plain.key, null);

  assert.throws(() => boardSchema.resolve('card', 'labels'), /needs a key/);
  assert.throws(() => boardSchema.resolve('card', 'title/extra'), /takes no key/);
  assert.throws(() => boardSchema.resolve('card', 'invented'), /unknown field "invented"/);
  assert.throws(() => boardSchema.resolve('card', `labels/${'k'.repeat(33)}`), /not addressable/);
  assert.throws(() => boardSchema.resolve('ghost', 'title'), /unknown document type "ghost"/);
});

test('declared bounds are what the validator checks', () => {
  const card = boardSchema.type('card');
  assert.equal(card.fields.get('weight').value.check(50), null);
  assert.match(card.fields.get('weight').value.check(101), /outside 0\.\.100/);
  assert.match(card.fields.get('weight').value.check(1.5), /not a safe integer/);
  assert.equal(card.fields.get('weight').value.check(null), null, 'null clears a register');
  assert.match(card.fields.get('title').value.check('x'.repeat(281)), /longer than 280/);
  assert.match(card.fields.get('column').value.check('elsewhere'), /not one of intake\|/);
  assert.equal(card.fields.get('pinned').value.check(true), null);
  assert.match(card.fields.get('pinned').value.check('yes'), /not a boolean/);
});

test('a schema missing its name or revision does not compile', () => {
  assert.throws(() => compileSchema({ revision: 1, documents: {} }), /schema name must match/);
  assert.throws(
    () => compileSchema({ name: 'probe', revision: 0, documents: {} }),
    /revision must be a positive integer/,
  );
  assert.throws(
    () => compileSchema({ name: 'probe', revision: 1, documents: {} }),
    /declares no document types/,
  );
});
