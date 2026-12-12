/**
 * Transports. Both satisfy the same two-method contract, so a scenario written
 * against the in-process one runs unchanged over HTTP.
 */

import { SyncError } from '../errors.js';
import {
  decodePullResponse,
  decodePushRequest,
  decodePushResponse,
  encodePullResponse,
  encodePushRequest,
  encodePushResponse,
} from '../sync/protocol.js';

/** Calls the store directly, still through the wire shapes. */
export function localTransport(store, { onBlocked = null } = {}) {
  let blocked = false;
  return {
    get blocked() {
      return blocked;
    },
    /** Models a replica that is offline: every exchange fails until it is let back on. */
    disconnect() {
      blocked = true;
    },
    reconnect() {
      blocked = false;
    },
    async push(ops) {
      if (blocked) {
        if (onBlocked) onBlocked('push');
        throw new SyncError('offline', 'transport is disconnected');
      }
      const result = store.accept(decodePushRequest(encodePushRequest(ops)));
      return decodePushResponse(encodePushResponse(result));
    },
    async pull(cursor, limit) {
      if (blocked) {
        if (onBlocked) onBlocked('pull');
        throw new SyncError('offline', 'transport is disconnected');
      }
      return decodePullResponse(encodePullResponse(store.since(cursor, limit)));
    },
  };
}

export function httpTransport(base, { fetchImpl = fetch } = {}) {
  const root = base.replace(/\/$/, '');
  return {
    async push(ops) {
      const response = await fetchImpl(`${root}/api/ops`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(encodePushRequest(ops)),
      });
      if (!response.ok) {
        throw new SyncError('push_failed', `push answered ${response.status}`, {
          status: response.status,
        });
      }
      return decodePushResponse(await response.json());
    },
    async pull(cursor, limit) {
      const response = await fetchImpl(`${root}/api/ops?from=${cursor}&limit=${limit}`);
      if (!response.ok) {
        throw new SyncError('pull_failed', `pull answered ${response.status}`, {
          status: response.status,
        });
      }
      return decodePullResponse(await response.json());
    },
  };
}
