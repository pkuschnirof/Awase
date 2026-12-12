import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  compareStamps,
  createClock,
  decodeStamp,
  encodeStamp,
  stamp,
  stampEquals,
} from '../src/hlc.js';

test('a stamp from one replica is strictly increasing even when the wall stands still', () => {
  let wall = 1000;
  const clock = createClock('alpha', () => wall);
  const first = clock.tick();
  const second = clock.tick();
  const third = clock.tick();
  assert.equal(compareStamps(first, second), -1);
  assert.equal(compareStamps(second, third), -1);
  assert.deepEqual(
    [first.counter, second.counter, third.counter],
    [0, 1, 2],
    'the counter carries the order the wall cannot',
  );
});

test('a wall that steps backwards does not move a stamp backwards', () => {
  let wall = 5000;
  const clock = createClock('alpha', () => wall);
  const before = clock.tick();
  wall = 1;
  const after = clock.tick();
  assert.equal(compareStamps(before, after), -1);
  assert.equal(after.wall, 5000, 'the clock holds at the greatest wall it has issued');
});

test('observing a stamp from the future puts this replica past it', () => {
  let wall = 1000;
  const clock = createClock('alpha', () => wall);
  const remote = stamp(9000, 4, 'zeta');
  const next = clock.observe(remote);
  assert.equal(compareStamps(remote, next), -1);
  assert.equal(compareStamps(next, clock.tick()), -1);
});

test('observing the same stamp twice is not a step backwards', () => {
  let wall = 1000;
  const clock = createClock('alpha', () => wall);
  const remote = stamp(4000, 2, 'zeta');
  const once = clock.observe(remote);
  const twice = clock.observe(remote);
  assert.equal(compareStamps(once, twice), -1);
});

test('two replicas at the same instant and counter are ordered by replica id', () => {
  const a = stamp(100, 0, 'alpha');
  const b = stamp(100, 0, 'beta');
  assert.equal(compareStamps(a, b), -1);
  assert.equal(compareStamps(b, a), 1);
  assert.equal(compareStamps(a, a), 0);
  assert.ok(!stampEquals(a, b));
});

test('the encoded form sorts the way the stamps order', () => {
  const stamps = [
    stamp(1000, 0, 'beta'),
    stamp(1000, 0, 'alpha'),
    stamp(999, 12, 'zeta'),
    stamp(1000, 1, 'alpha'),
  ];
  const byCompare = [...stamps].sort(compareStamps).map(encodeStamp);
  const byString = stamps.map(encodeStamp).sort();
  assert.deepEqual(byString, byCompare);
});

test('a stamp survives the round trip through its encoded form', () => {
  const original = stamp(1764000000123, 7, 'replica-04');
  assert.ok(stampEquals(decodeStamp(encodeStamp(original)), original));
});
