/**
 * What a workspace costs to hold, in bytes, split between the state a reader
 * needs and the operation set behind it. Both are reported per document and in
 * total, and the curve reports them against the number of ops applied.
 */

import { MemoryStore } from '../store/memoryStore.js';

export function report(store) {
  const footprint = store.footprint();
  const perDocument = footprint.perDocument.map((d) => ({
    ...d,
    bytesPerOp: d.ops === 0 ? 0 : Math.round(d.opBytes / d.ops),
    stateShare: d.opBytes + d.stateBytes === 0 ? 0 : d.stateBytes / (d.opBytes + d.stateBytes),
  }));
  return {
    workspace: footprint.workspace,
    documents: footprint.documents,
    ops: footprint.ops,
    stateBytes: footprint.stateBytes,
    opBytes: footprint.opBytes,
    totalBytes: footprint.stateBytes + footprint.opBytes,
    bytesPerDocument:
      footprint.documents === 0
        ? 0
        : Math.round((footprint.stateBytes + footprint.opBytes) / footprint.documents),
    perDocument,
  };
}

/**
 * Replays a workload in slices and reports the footprint at each one, so the
 * shape of the growth is a table rather than a single figure.
 */
export function curve(schema, ops, { points = 8, workspace = 'curve' } = {}) {
  const store = new MemoryStore(schema, { workspace });
  const step = Math.max(1, Math.floor(ops.length / points));
  const rows = [];
  for (let applied = 0; applied < ops.length; applied += step) {
    store.accept(ops.slice(applied, applied + step));
    const current = report(store);
    rows.push({
      ops: current.ops,
      documents: current.documents,
      stateBytes: current.stateBytes,
      opBytes: current.opBytes,
      totalBytes: current.totalBytes,
      bytesPerDocument: current.bytesPerDocument,
    });
  }
  return rows;
}

export function formatCurve(rows) {
  const header = ['ops', 'docs', 'state bytes', 'op bytes', 'total', 'bytes/doc'];
  const widths = header.map((h) => h.length);
  const body = rows.map((r) => [
    String(r.ops),
    String(r.documents),
    String(r.stateBytes),
    String(r.opBytes),
    String(r.totalBytes),
    String(r.bytesPerDocument),
  ]);
  for (const row of body) {
    row.forEach((cell, i) => {
      widths[i] = Math.max(widths[i], cell.length);
    });
  }
  const line = (cells) => cells.map((c, i) => c.padStart(widths[i])).join('  ');
  return [line(header), line(widths.map((w) => '-'.repeat(w))), ...body.map(line)].join('\n');
}
