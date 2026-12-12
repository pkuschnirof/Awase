/**
 * Folds a set of operations into document state. Every step is a merge of
 * commutative entries, so the fold does not depend on the order of the input
 * and two replicas holding the same set of ops hold the same state.
 */

import { encode } from '../canonical.js';
import { encodeStamp } from '../hlc.js';
import { documentType } from '../ids.js';
import { validateOp } from '../ops/op.js';
import { mergePresence, presenceEntry, isVisible } from './presence.js';
import { mergeRegister, registerEntry } from './register.js';

export function emptyDocument(doc) {
  return { doc, type: documentType(doc), presence: null, registers: new Map() };
}

export function applyOp(schema, state, rawOp) {
  const op = validateOp(schema, rawOp);
  if (op.doc !== state.doc) {
    throw new Error(`op ${op.id} addresses ${op.doc}, not ${state.doc}`);
  }
  if (op.kind === 'presence') {
    state.presence = mergePresence(state.presence, presenceEntry(op.state, op.stamp, op.id));
    return state;
  }
  const held = state.registers.get(op.path) ?? null;
  state.registers.set(op.path, mergeRegister(held, registerEntry(op.value, op.stamp, op.id)));
  return state;
}

export function materialize(schema, doc, ops) {
  const state = emptyDocument(doc);
  for (const op of ops) applyOp(schema, state, op);
  return state;
}

/** Full state with stamps, for comparing two replicas byte for byte. */
export function canonicalise(state) {
  const registers = {};
  for (const [path, entry] of state.registers) {
    registers[path] = { value: entry.value, stamp: encodeStamp(entry.stamp) };
  }
  return {
    doc: state.doc,
    type: state.type,
    presence: state.presence
      ? { state: state.presence.state, stamp: encodeStamp(state.presence.stamp) }
      : null,
    registers,
  };
}

export function canonicalBytes(state) {
  return encode(canonicalise(state));
}

/** The shape a reader of the document sees: values only, map fields regrouped. */
export function project(schema, state) {
  if (!isVisible(state.presence)) return null;
  const type = schema.type(state.type);
  const out = { id: state.doc, type: state.type };
  for (const name of type.order) {
    const field = type.fields.get(name);
    if (field.kind === 'presence') continue;
    if (field.kind === 'register') {
      const entry = state.registers.get(name) ?? null;
      out[name] = entry ? entry.value : null;
      continue;
    }
    const keys = {};
    const prefix = `${name}/`;
    for (const [path, entry] of state.registers) {
      if (path.startsWith(prefix)) keys[path.slice(prefix.length)] = entry.value;
    }
    out[name] = keys;
  }
  return out;
}
