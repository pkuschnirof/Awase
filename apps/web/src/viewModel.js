/**
 * Everything the console computes from a service response lives here, so the
 * screens hold markup and this holds the arithmetic that can be checked.
 */

export function summariseDocuments(payload) {
  const documents = payload?.documents ?? [];
  const visible = documents.filter((d) => d.visible);
  const withdrawn = documents.filter((d) => !d.visible);
  const byType = new Map();
  for (const doc of documents) {
    const entry = byType.get(doc.type) ?? { type: doc.type, documents: 0, ops: 0 };
    entry.documents += 1;
    entry.ops += doc.ops;
    byType.set(doc.type, entry);
  }
  return {
    cursor: payload?.cursor ?? 0,
    total: documents.length,
    visible: visible.length,
    withdrawn: withdrawn.length,
    ops: documents.reduce((sum, d) => sum + d.ops, 0),
    types: [...byType.values()].sort((a, b) => (a.type < b.type ? -1 : 1)),
  };
}

/** The documents holding the most operations: where the cost of the workspace sits. */
export function heaviest(payload, limit = 10) {
  return [...(payload?.documents ?? [])]
    .sort((a, b) => b.ops - a.ops || (a.id < b.id ? -1 : 1))
    .slice(0, limit);
}

export function fieldRows(document) {
  const value = document?.value;
  if (!value) return [];
  const rows = [];
  for (const [name, held] of Object.entries(value)) {
    if (name === 'id' || name === 'type') continue;
    if (held !== null && typeof held === 'object') {
      const keys = Object.entries(held).sort(([a], [b]) => (a < b ? -1 : 1));
      if (keys.length === 0) {
        rows.push({ path: name, value: null, kind: 'map', keys: 0 });
        continue;
      }
      for (const [key, inner] of keys) {
        rows.push({ path: `${name}/${key}`, value: inner, kind: 'map', keys: keys.length });
      }
      continue;
    }
    rows.push({ path: name, value: held, kind: 'register', keys: 0 });
  }
  return rows.sort((a, b) => (a.path < b.path ? -1 : 1));
}

/** Pairs each field with the stamp that wrote it, taken from the canonical form. */
export function provenanceRows(document) {
  const registers = document?.canonical?.registers ?? {};
  return Object.entries(registers)
    .map(([path, held]) => {
      const [wall, counter, ...replica] = held.stamp.split('.');
      return {
        path,
        value: held.value,
        wall: Number(wall),
        counter: Number(counter),
        replica: replica.join('.'),
      };
    })
    .sort((a, b) => (a.path < b.path ? -1 : 1));
}

export function metadataRows(metrics) {
  const metadata = metrics?.metadata;
  if (!metadata) return [];
  return [
    { label: 'documents', value: metadata.documents },
    { label: 'operations held', value: metadata.ops },
    { label: 'state bytes', value: metadata.stateBytes },
    { label: 'operation bytes', value: metadata.opBytes },
    { label: 'total bytes', value: metadata.totalBytes },
    { label: 'bytes per document', value: metadata.bytesPerDocument },
  ];
}

/** The share of held bytes that a reader of the document actually needs. */
export function stateShare(metrics) {
  const metadata = metrics?.metadata;
  if (!metadata || metadata.totalBytes === 0) return 0;
  return metadata.stateBytes / metadata.totalBytes;
}

export function replicaRows(payload) {
  const replicas = payload?.replicas ?? [];
  const total = replicas.reduce((sum, r) => sum + r.ops, 0);
  return replicas
    .map((r) => ({ ...r, share: total === 0 ? 0 : r.ops / total }))
    .sort((a, b) => b.ops - a.ops || (a.replica < b.replica ? -1 : 1));
}

export function convergenceVerdict(result) {
  if (!result) return { state: 'unknown', detail: 'not checked' };
  if (result.divergences?.length > 0) {
    const first = result.divergences[0];
    return {
      state: 'diverged',
      detail: `${result.divergences.length} of ${result.orders} orders disagreed`,
      sequence: first.sequence,
      expected: first.expected,
      actual: first.actual,
    };
  }
  return {
    state: 'agreed',
    detail: `${result.orders} orders folded to ${result.fingerprint}`,
  };
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return '--';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} kB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatShare(share) {
  return `${(share * 100).toFixed(1)}%`;
}
