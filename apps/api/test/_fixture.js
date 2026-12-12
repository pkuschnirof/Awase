/** Shared helpers. Nothing here is random: a failing run is replayed from its seed. */

import { readFileSync } from 'node:fs';

import { createClock } from '../src/hlc.js';
import { opId } from '../src/ids.js';
import { presenceOp, setOp } from '../src/ops/op.js';
import { compileSchema } from '../src/schema/compile.js';

const SCHEMA_DIR = new URL('../../../schemas/', import.meta.url);

export function loadSchema(name) {
  return compileSchema(JSON.parse(readFileSync(new URL(`${name}.json`, SCHEMA_DIR), 'utf8')));
}

export const boardSchema = loadSchema('board');
export const catalogSchema = loadSchema('catalog');

export const EPOCH = 1764000000000;

/** A clock whose wall time advances only when told to, so stamps are reproducible. */
export function steppedClock(replica, start = EPOCH, step = 0) {
  let wall = start;
  const clock = createClock(replica, () => wall);
  return {
    clock,
    advance(by = step || 1) {
      wall += by;
      return wall;
    },
    at(value) {
      wall = value;
      return wall;
    },
  };
}

/**
 * A writer stands in for a replica that is producing edits: it hands out op ids
 * in sequence and keeps its clock ahead of everything it has observed.
 */
export function makeWriter(replica, start = EPOCH) {
  const stepped = steppedClock(replica, start);
  let counter = 0;
  return {
    replica,
    advance: stepped.advance,
    at: stepped.at,
    set(doc, path, value) {
      counter += 1;
      return setOp({ id: opId(replica, counter), doc, path, value, stamp: stepped.clock.tick() });
    },
    presence(doc, state) {
      counter += 1;
      return presenceOp({ id: opId(replica, counter), doc, state, stamp: stepped.clock.tick() });
    },
    observe(op) {
      stepped.clock.observe(op.stamp);
      return op;
    },
  };
}

/** Deterministic 32-bit generator, so a scenario is identified by its seed alone. */
export function seeded(seed) {
  let state = seed >>> 0 || 1;
  return function next() {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 0x100000000;
  };
}

export function shuffle(items, random) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
