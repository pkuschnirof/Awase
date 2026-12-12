/** Identifier construction. Every id is derived, never random: a run replays. */

const REPLICA_PATTERN = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const DOCUMENT_PATTERN = /^[a-z0-9][a-z0-9:-]{1,78}[a-z0-9]$/;

export function assertReplicaId(value) {
  if (typeof value !== 'string' || !REPLICA_PATTERN.test(value)) {
    throw new TypeError(`replica id must match ${REPLICA_PATTERN}: ${String(value)}`);
  }
  return value;
}

export function assertDocumentId(value) {
  if (typeof value !== 'string' || !DOCUMENT_PATTERN.test(value)) {
    throw new TypeError(`document id must match ${DOCUMENT_PATTERN}: ${String(value)}`);
  }
  return value;
}

/** `<replica>/<counter>`, unique per replica without coordination. */
export function opId(replica, counter) {
  return `${assertReplicaId(replica)}/${counter}`;
}

export function parseOpId(id) {
  const slash = id.lastIndexOf('/');
  if (slash < 1) throw new TypeError(`malformed op id: ${id}`);
  const counter = Number(id.slice(slash + 1));
  if (!Number.isSafeInteger(counter) || counter < 1) {
    throw new TypeError(`malformed op id counter: ${id}`);
  }
  return { replica: id.slice(0, slash), counter };
}

/** `<type>:<key>`, so a document id states its shape. */
export function documentId(type, key) {
  return assertDocumentId(`${type}:${key}`);
}

export function documentType(id) {
  const colon = id.indexOf(':');
  return colon < 0 ? id : id.slice(0, colon);
}
