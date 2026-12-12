/**
 * The operation set of one document, addressed by op id so an op delivered
 * twice is stored once. State is folded on demand and cached against the op
 * count, because every write invalidates it.
 */

import { byteLength, encode } from '../canonical.js';
import { encodeOp } from '../ops/op.js';
import { canonicalise, emptyDocument, applyOp } from '../merge/document.js';
import { documentType } from '../ids.js';

export class DocumentLog {
  constructor(schema, doc) {
    this.schema = schema;
    this.doc = doc;
    this.type = documentType(doc);
    schema.type(this.type);
    this.ops = new Map();
    this.state = emptyDocument(doc);
    this.applied = 0;
  }

  /** Returns true when the op was new to this log. */
  add(op) {
    if (this.ops.has(op.id)) return false;
    applyOp(this.schema, this.state, op);
    this.ops.set(op.id, op);
    this.applied += 1;
    return true;
  }

  has(opIdText) {
    return this.ops.has(opIdText);
  }

  get size() {
    return this.ops.size;
  }

  list() {
    return [...this.ops.values()];
  }

  canonical() {
    return canonicalise(this.state);
  }

  /**
   * Bytes held for this document, split into the state a reader needs and the
   * operation set kept behind it.
   */
  footprint() {
    const state = byteLength(canonicalise(this.state));
    let ops = 0;
    for (const op of this.ops.values()) ops += byteLength(encode(encodeOp(op)));
    return { doc: this.doc, ops: this.ops.size, stateBytes: state, opBytes: ops };
  }
}
