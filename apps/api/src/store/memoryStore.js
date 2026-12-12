/**
 * Authoritative store for one workspace. Every accepted op takes the next
 * sequence number, and a client reads the stream by cursor, so a client cannot
 * hold op n without holding everything before it.
 */

import { AwaseError } from '../errors.js';
import { DocumentLog } from '../log/documentLog.js';
import { validateOp } from '../ops/op.js';
import { observe } from '../sync/versionVector.js';

export class MemoryStore {
  constructor(schema, { workspace = 'default' } = {}) {
    this.schema = schema;
    this.workspace = workspace;
    this.stream = [];
    this.documents = new Map();
    this.seen = new Set();
    this.vector = Object.create(null);
  }

  get cursor() {
    return this.stream.length;
  }

  logFor(doc, { create = false } = {}) {
    let log = this.documents.get(doc);
    if (!log) {
      if (!create) {
        throw new AwaseError('unknown_document', `no document ${doc}`, { doc });
      }
      log = new DocumentLog(this.schema, doc);
      this.documents.set(doc, log);
    }
    return log;
  }

  /**
   * Appends ops that are new to this workspace. Returns the cursor reached and
   * the ops that were already held, which a client uses to retire its outbox.
   */
  accept(rawOps) {
    const accepted = [];
    const duplicates = [];
    for (const raw of rawOps) {
      const op = validateOp(this.schema, raw);
      if (this.seen.has(op.id)) {
        duplicates.push(op.id);
        continue;
      }
      const log = this.logFor(op.doc, { create: true });
      log.add(op);
      this.seen.add(op.id);
      observe(this.vector, op.id);
      this.stream.push(op);
      accepted.push(op);
    }
    return { cursor: this.cursor, accepted, duplicates };
  }

  /** The slice after `from`, capped at `limit`. */
  since(from, limit = 500) {
    if (!Number.isSafeInteger(from) || from < 0) {
      throw new AwaseError('cursor_expired', `cursor ${from} is not a position in the stream`, {
        from,
      });
    }
    if (from > this.stream.length) {
      throw new AwaseError('cursor_expired', `cursor ${from} is past the end of the stream`, {
        from,
        cursor: this.cursor,
      });
    }
    const slice = this.stream.slice(from, from + limit);
    return { ops: slice, cursor: from + slice.length, remaining: this.stream.length - (from + slice.length) };
  }

  documentIds() {
    return [...this.documents.keys()].sort();
  }

  footprint() {
    const docs = this.documentIds().map((id) => this.documents.get(id).footprint());
    const totals = docs.reduce(
      (acc, d) => ({
        ops: acc.ops + d.ops,
        stateBytes: acc.stateBytes + d.stateBytes,
        opBytes: acc.opBytes + d.opBytes,
      }),
      { ops: 0, stateBytes: 0, opBytes: 0 },
    );
    return { workspace: this.workspace, documents: docs.length, ...totals, perDocument: docs };
  }
}
