/**
 * Wire shapes. The transport is swappable precisely because nothing here knows
 * about it: these are pure encode and decode over plain objects.
 */

import { SyncError } from '../errors.js';
import { decodeOp, encodeOp } from '../ops/op.js';

export const PROTOCOL = 'awase/1';

export function encodePushRequest(ops) {
  return { protocol: PROTOCOL, ops: ops.map(encodeOp) };
}

export function decodePushRequest(body) {
  assertProtocol(body);
  if (!Array.isArray(body.ops)) throw new SyncError('op_invalid', 'push needs an ops array');
  return body.ops.map(decodeOp);
}

export function encodePushResponse({ cursor, accepted, duplicates }) {
  return {
    protocol: PROTOCOL,
    cursor,
    accepted: accepted.map((op) => op.id),
    duplicates: [...duplicates],
  };
}

export function decodePushResponse(body) {
  assertProtocol(body);
  return {
    cursor: body.cursor,
    accepted: body.accepted ?? [],
    duplicates: body.duplicates ?? [],
  };
}

export function encodePullResponse({ cursor, ops, remaining }) {
  return { protocol: PROTOCOL, cursor, remaining, ops: ops.map(encodeOp) };
}

export function decodePullResponse(body) {
  assertProtocol(body);
  if (!Array.isArray(body.ops)) throw new SyncError('op_invalid', 'pull returned no ops array');
  return { cursor: body.cursor, remaining: body.remaining ?? 0, ops: body.ops.map(decodeOp) };
}

function assertProtocol(body) {
  if (body === null || typeof body !== 'object') {
    throw new SyncError('op_invalid', 'message must be an object');
  }
  if (body.protocol !== PROTOCOL) {
    throw new SyncError('op_invalid', `unknown protocol ${JSON.stringify(body.protocol)}`, {
      expected: PROTOCOL,
    });
  }
}
