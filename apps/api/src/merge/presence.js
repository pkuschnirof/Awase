/**
 * Presence is delete-wins: once a document is gone it stays gone, whatever
 * stamp a later `live` carries. That keeps the merge independent of arrival
 * order without any record of what a replica had already seen.
 */

import { compareStamps } from '../hlc.js';

export function emptyPresence() {
  return null;
}

export function presenceEntry(state, stamp, origin) {
  return Object.freeze({ state, stamp, origin });
}

export function mergePresence(held, incoming) {
  if (held === null) return incoming;
  if (incoming === null) return held;
  if (held.state !== incoming.state) {
    return held.state === 'gone' ? held : incoming;
  }
  const order = compareStamps(held.stamp, incoming.stamp);
  if (order > 0) return held;
  if (order < 0) return incoming;
  return held.origin <= incoming.origin ? held : incoming;
}

export function isVisible(presence) {
  return presence !== null && presence.state === 'live';
}
