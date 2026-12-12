/** A register holds the value written at the greatest stamp. */

import { compareStamps } from '../hlc.js';

export function emptyRegister() {
  return null;
}

/**
 * Picks between the held entry and an incoming one. Commutative, associative
 * and idempotent over entries, which is what lets a log be folded in any order.
 */
export function mergeRegister(held, incoming) {
  if (held === null) return incoming;
  if (incoming === null) return held;
  const order = compareStamps(held.stamp, incoming.stamp);
  if (order > 0) return held;
  if (order < 0) return incoming;
  return held.origin <= incoming.origin ? held : incoming;
}

export function registerEntry(value, stamp, origin) {
  return Object.freeze({ value, stamp, origin });
}
