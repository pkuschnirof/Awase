import assert from 'node:assert/strict';
import { test } from 'node:test';

import { byteLength, encode, fingerprint } from '../src/canonical.js';

test('key order in the source object does not reach the canonical form', () => {
  const left = { b: 1, a: 2, c: { z: 3, y: 4 } };
  const right = { c: { y: 4, z: 3 }, a: 2, b: 1 };
  assert.equal(encode(left), encode(right));
  assert.equal(encode(left), '{"a":2,"b":1,"c":{"y":4,"z":3}}');
});

test('array order does reach the canonical form', () => {
  assert.notEqual(encode([1, 2]), encode([2, 1]));
});

test('a value with no canonical form is refused rather than coerced', () => {
  assert.throws(() => encode(1.5), /non-integer number/);
  assert.throws(() => encode(Number.NaN), /non-finite number/);
  assert.throws(() => encode(Number.POSITIVE_INFINITY), /non-finite number/);
  assert.throws(() => encode(undefined), /undefined has no canonical form/);
  assert.throws(() => encode(() => 1), /no canonical form for function/);
});

test('an undefined property is absent, not encoded as null', () => {
  assert.equal(encode({ a: 1, b: undefined }), '{"a":1}');
  assert.notEqual(encode({ a: 1, b: undefined }), encode({ a: 1, b: null }));
});

test('text is escaped, so a quote in a value cannot forge structure', () => {
  assert.equal(encode({ 'a"b': 'c}d' }), '{"a\\"b":"c}d"}');
  assert.notEqual(encode({ a: '1,b:2' }), encode({ a: '1', b: 2 }));
});

test('the fingerprint agrees with the canonical form and differs on one bit of input', () => {
  assert.equal(fingerprint({ a: 1, b: 2 }), fingerprint({ b: 2, a: 1 }));
  assert.notEqual(fingerprint({ a: 1 }), fingerprint({ a: 2 }));
  assert.match(fingerprint({ a: 1 }), /^[0-9a-f]{16}$/);
});

test('characters outside the single-byte range still change the fingerprint', () => {
  assert.notEqual(fingerprint('convergencia'), fingerprint('convergência'));
  assert.notEqual(fingerprint('ab'), fingerprint('ba'));
});

test('byte length counts the encoded form, not the object', () => {
  assert.equal(byteLength({ a: 1 }), '{"a":1}'.length);
  assert.equal(byteLength('plain'), 5);
});
