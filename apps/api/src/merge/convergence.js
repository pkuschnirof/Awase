/**
 * Conformance harness. Folding one set of operations in many delivery orders
 * must produce one canonical form; this reports the orders that did not.
 */

import { fingerprint } from '../canonical.js';
import { canonicalBytes, materialize } from './document.js';

/** Deterministic 32-bit generator: a divergence is reproduced from its seed. */
export function generator(seed) {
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

export function permute(items, random) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Folds `ops` in `orders` distinct shuffles plus the stamp order and the reverse
 * of it. Returns the canonical form every order agreed on, and every order that
 * disagreed with it.
 */
export function foldInEveryOrder(schema, doc, ops, { orders = 64, seed = 1 } = {}) {
  const random = generator(seed);
  const reference = canonicalBytes(materialize(schema, doc, ops));
  const divergences = [];
  let checked = 1;

  const extra = [[...ops].reverse()];
  for (let i = 0; i < orders; i += 1) extra.push(permute(ops, random));

  for (const [index, order] of extra.entries()) {
    const bytes = canonicalBytes(materialize(schema, doc, order));
    checked += 1;
    if (bytes !== reference) {
      divergences.push({
        order: index,
        sequence: order.map((op) => op.id),
        expected: fingerprint(reference),
        actual: fingerprint(bytes),
      });
    }
  }

  return { doc, reference, fingerprint: fingerprint(reference), orders: checked, divergences };
}

/**
 * Two replicas hold the same state when the canonical forms match. Reports the
 * first path that differs, because a fingerprint alone does not say what moved.
 */
export function compareStates(left, right) {
  const leftBytes = canonicalBytes(left);
  const rightBytes = canonicalBytes(right);
  if (leftBytes === rightBytes) return { equal: true, differences: [] };

  const differences = [];
  const paths = new Set([...left.registers.keys(), ...right.registers.keys()]);
  for (const path of [...paths].sort()) {
    const a = left.registers.get(path) ?? null;
    const b = right.registers.get(path) ?? null;
    const sameValue = JSON.stringify(a?.value ?? null) === JSON.stringify(b?.value ?? null);
    const sameOrigin = (a?.origin ?? null) === (b?.origin ?? null);
    if (!sameValue || !sameOrigin) {
      differences.push({ path, left: a?.value ?? null, right: b?.value ?? null });
    }
  }
  if ((left.presence?.state ?? null) !== (right.presence?.state ?? null)) {
    differences.push({
      path: 'presence',
      left: left.presence?.state ?? null,
      right: right.presence?.state ?? null,
    });
  }
  return { equal: false, differences };
}
