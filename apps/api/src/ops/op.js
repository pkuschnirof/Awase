/**
 * An operation is the unit of replication: immutable, self-describing, and
 * addressed by `id` so receiving it twice is receiving it once.
 */

import { OpError } from '../errors.js';
import { compareStamps, decodeStamp, encodeStamp } from '../hlc.js';
import { documentType, parseOpId } from '../ids.js';

export const OP_KINDS = ['set', 'presence'];
export const PRESENCE_STATES = ['live', 'gone'];

export function setOp({ id, doc, path, value, stamp }) {
  return Object.freeze({ id, doc, kind: 'set', path, value, stamp });
}

export function presenceOp({ id, doc, state, stamp }) {
  return Object.freeze({ id, doc, kind: 'presence', state, stamp });
}

/** Checks an op against the schema. Throws rather than dropping: a silently ignored op is a lost edit. */
export function validateOp(schema, op) {
  if (op === null || typeof op !== 'object') throw new OpError('op must be an object');
  if (!OP_KINDS.includes(op.kind)) {
    throw new OpError(`unknown op kind ${JSON.stringify(op.kind)}`, { known: OP_KINDS });
  }
  if (typeof op.doc !== 'string' || op.doc.length === 0) {
    throw new OpError('op needs a document id', { id: op.id });
  }
  if (typeof op.id !== 'string') throw new OpError('op needs an id', { doc: op.doc });
  parseOpId(op.id);
  if (op.stamp === null || typeof op.stamp !== 'object') {
    throw new OpError('op needs a stamp', { id: op.id });
  }
  const { replica } = parseOpId(op.id);
  if (op.stamp.replica !== replica) {
    throw new OpError('op id and stamp disagree on the replica', {
      id: op.id,
      stamp: encodeStamp(op.stamp),
    });
  }

  const type = documentType(op.doc);
  schema.type(type);

  if (op.kind === 'presence') {
    if (!PRESENCE_STATES.includes(op.state)) {
      throw new OpError(`unknown presence state ${JSON.stringify(op.state)}`, {
        id: op.id,
        known: PRESENCE_STATES,
      });
    }
    return presenceOp(op);
  }

  const { field } = schema.resolve(type, op.path);
  if (field.kind === 'presence') {
    throw new OpError('presence is changed with a presence op, not a set', { id: op.id });
  }
  const problem = field.value.check(op.value);
  if (problem) {
    throw new OpError(`value for ${op.path} is ${problem}`, {
      id: op.id,
      path: op.path,
      expected: field.value.of,
    });
  }
  return setOp(op);
}

/** Stamp order, then op id, so a sort over a set of ops is total. */
export function compareOps(a, b) {
  const byStamp = compareStamps(a.stamp, b.stamp);
  if (byStamp !== 0) return byStamp;
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

export function encodeOp(op) {
  const base = { id: op.id, doc: op.doc, kind: op.kind, stamp: encodeStamp(op.stamp) };
  if (op.kind === 'presence') return { ...base, state: op.state };
  return { ...base, path: op.path, value: op.value };
}

export function decodeOp(wire) {
  const stamp = decodeStamp(wire.stamp);
  if (wire.kind === 'presence') {
    return presenceOp({ id: wire.id, doc: wire.doc, state: wire.state, stamp });
  }
  return setOp({ id: wire.id, doc: wire.doc, path: wire.path, value: wire.value, stamp });
}
