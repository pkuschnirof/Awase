/**
 * Hybrid logical clock. A stamp is `{ wall, counter, replica }` and the triple
 * is a total order. `observe` keeps a replica ahead of every stamp it has seen,
 * so causality implies stamp order within what a replica has received.
 */

import { assertReplicaId } from './ids.js';

export function stamp(wall, counter, replica) {
  return Object.freeze({ wall, counter, replica });
}

/** Total order: wall, then counter, then replica id. Never returns 0 for distinct replicas. */
export function compareStamps(a, b) {
  if (a.wall !== b.wall) return a.wall < b.wall ? -1 : 1;
  if (a.counter !== b.counter) return a.counter < b.counter ? -1 : 1;
  if (a.replica === b.replica) return 0;
  return a.replica < b.replica ? -1 : 1;
}

export function stampEquals(a, b) {
  return a.wall === b.wall && a.counter === b.counter && a.replica === b.replica;
}

/** `<wall>.<counter>.<replica>` with fixed-width fields, so string order matches stamp order. */
export function encodeStamp(s) {
  return `${String(s.wall).padStart(15, '0')}.${String(s.counter).padStart(6, '0')}.${s.replica}`;
}

export function decodeStamp(text) {
  const parts = text.split('.');
  if (parts.length < 3) throw new TypeError(`malformed stamp: ${text}`);
  const [wall, counter, ...rest] = parts;
  return stamp(Number(wall), Number(counter), rest.join('.'));
}

export function createClock(replica, now = Date.now) {
  assertReplicaId(replica);
  let lastWall = 0;
  let counter = 0;

  return {
    replica,

    /** Next stamp for a local operation. Strictly increasing on this replica. */
    tick() {
      const wall = Math.max(now(), lastWall);
      counter = wall === lastWall ? counter + 1 : 0;
      lastWall = wall;
      return stamp(wall, counter, replica);
    },

    /** Advance past a received stamp. Idempotent and commutative over a set of stamps. */
    observe(received) {
      const wall = Math.max(now(), lastWall, received.wall);
      if (wall === lastWall && wall === received.wall) {
        counter = Math.max(counter, received.counter) + 1;
      } else if (wall === received.wall) {
        counter = received.counter + 1;
      } else if (wall === lastWall) {
        counter += 1;
      } else {
        counter = 0;
      }
      lastWall = wall;
      return stamp(wall, counter, replica);
    },

    peek() {
      return stamp(lastWall, counter, replica);
    },
  };
}
