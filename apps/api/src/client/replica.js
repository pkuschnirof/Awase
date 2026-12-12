/**
 * A local replica. Edits apply to local state immediately and queue in the
 * outbox; nothing here waits for the service, so the same code runs with the
 * connection up or down.
 */

import { canonicalise, applyOp, emptyDocument, project } from '../merge/document.js';
import { createClock } from '../hlc.js';
import { assertReplicaId, documentId, opId } from '../ids.js';
import { presenceOp, setOp, validateOp } from '../ops/op.js';
import { fromOps, merge as mergeVectors, observe } from '../sync/versionVector.js';

export class Replica {
  constructor(schema, replica, { now = Date.now } = {}) {
    this.schema = schema;
    this.replica = assertReplicaId(replica);
    this.clock = createClock(replica, now);
    this.counter = 0;
    this.documents = new Map();
    this.outbox = [];
    this.vector = Object.create(null);
    this.cursor = 0;
  }

  nextOpId() {
    this.counter += 1;
    return opId(this.replica, this.counter);
  }

  stateFor(doc) {
    let state = this.documents.get(doc);
    if (!state) {
      state = emptyDocument(doc);
      this.documents.set(doc, state);
    }
    return state;
  }

  queue(op) {
    const validated = validateOp(this.schema, op);
    applyOp(this.schema, this.stateFor(validated.doc), validated);
    observe(this.vector, validated.id);
    this.outbox.push(validated);
    return validated;
  }

  create(type, key) {
    const doc = documentId(type, key);
    this.queue(presenceOp({ id: this.nextOpId(), doc, state: 'live', stamp: this.clock.tick() }));
    return doc;
  }

  set(doc, path, value) {
    return this.queue(setOp({ id: this.nextOpId(), doc, path, value, stamp: this.clock.tick() }));
  }

  remove(doc) {
    return this.queue(
      presenceOp({ id: this.nextOpId(), doc, state: 'gone', stamp: this.clock.tick() }),
    );
  }

  /** Applies ops from elsewhere and keeps this replica's clock past them. */
  integrate(ops) {
    let applied = 0;
    for (const raw of ops) {
      const op = validateOp(this.schema, raw);
      if (op.stamp.replica === this.replica) continue;
      this.clock.observe(op.stamp);
      applyOp(this.schema, this.stateFor(op.doc), op);
      observe(this.vector, op.id);
      applied += 1;
    }
    return applied;
  }

  /** Drops from the outbox the ops the service has confirmed it holds. */
  retire(ids) {
    const held = new Set(ids);
    const before = this.outbox.length;
    this.outbox = this.outbox.filter((op) => !held.has(op.id));
    return before - this.outbox.length;
  }

  pending() {
    return [...this.outbox];
  }

  read(doc) {
    const state = this.documents.get(doc);
    return state ? project(this.schema, state) : null;
  }

  canonical(doc) {
    const state = this.documents.get(doc);
    return state ? canonicalise(state) : null;
  }

  documentIds() {
    return [...this.documents.keys()].sort();
  }

  /** Every op this replica holds, for a state-based comparison against a peer. */
  summary() {
    return mergeVectors(this.vector, fromOps(this.outbox));
  }
}
