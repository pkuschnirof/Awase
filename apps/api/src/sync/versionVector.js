/**
 * A version vector summarises what a replica holds as one counter per origin
 * replica. It is what a client sends to ask for the rest, and its size is what
 * the metadata report measures.
 */

import { parseOpId } from '../ids.js';

export function emptyVector() {
  return Object.create(null);
}

export function fromOps(ops) {
  const vector = emptyVector();
  for (const op of ops) observe(vector, op.id);
  return vector;
}

export function observe(vector, opIdText) {
  const { replica, counter } = parseOpId(opIdText);
  if (!(replica in vector) || vector[replica] < counter) vector[replica] = counter;
  return vector;
}

/** True when `vector` already accounts for the op. Contiguity per replica is the server's job. */
export function covers(vector, opIdText) {
  const { replica, counter } = parseOpId(opIdText);
  return replica in vector && vector[replica] >= counter;
}

export function merge(left, right) {
  const out = emptyVector();
  for (const [replica, counter] of Object.entries(left)) out[replica] = counter;
  for (const [replica, counter] of Object.entries(right)) {
    if (!(replica in out) || out[replica] < counter) out[replica] = counter;
  }
  return out;
}

export function compare(left, right) {
  let leftAhead = false;
  let rightAhead = false;
  for (const replica of new Set([...Object.keys(left), ...Object.keys(right)])) {
    const a = left[replica] ?? 0;
    const b = right[replica] ?? 0;
    if (a > b) leftAhead = true;
    if (b > a) rightAhead = true;
  }
  if (leftAhead && rightAhead) return 'concurrent';
  if (leftAhead) return 'ahead';
  if (rightAhead) return 'behind';
  return 'equal';
}

export function totalOps(vector) {
  let sum = 0;
  for (const counter of Object.values(vector)) sum += counter;
  return sum;
}

export function sortedEntries(vector) {
  return Object.entries(vector).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}
