/**
 * A workload is a committed generator, not a captured dump: the same seed
 * produces the same operations, so a figure is reproduced without shipping
 * data. It includes the awkward cases from the start -- replicas that work
 * offline for a stretch, edits that land on the same field within the same
 * millisecond, and documents that are withdrawn while someone is still
 * editing them.
 */

import { createClock } from '../hlc.js';
import { documentId, opId } from '../ids.js';
import { presenceOp, setOp } from '../ops/op.js';

const WORDS = [
  'intake',
  'review',
  'handoff',
  'blocked',
  'estimate',
  'followup',
  'triage',
  'archive',
  'migration',
  'rollout',
];

export function generator(seed) {
  let state = seed >>> 0 || 1;
  return function next() {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 0x100000000;
  };
}

function pick(random, items) {
  return items[Math.floor(random() * items.length)];
}

/**
 * Builds the op stream of a whole session across `replicas`. Returns the ops in
 * the order their replicas produced them, which is *not* a delivery order:
 * every consumer is free to deliver them in any order at all.
 */
export function generate({
  schema,
  seed = 1,
  replicas = 5,
  documents = 40,
  editsPerReplica = 60,
  offlineWindows = 2,
  startWall = 1764000000000,
  type = 'card',
} = {}) {
  const random = generator(seed);
  const docType = schema.type(type);
  const fields = docType.order
    .map((name) => docType.fields.get(name))
    .filter((f) => f.kind !== 'presence');

  const names = Array.from({ length: replicas }, (_, i) => `replica-${String(i + 1).padStart(2, '0')}`);
  const walls = new Map(names.map((n, i) => [n, startWall + i * 7]));
  const clocks = new Map(names.map((n) => [n, createClock(n, () => walls.get(n))]));
  const counters = new Map(names.map((n) => [n, 0]));

  const docs = Array.from({ length: documents }, (_, i) => documentId(type, `d${i + 1}`));
  const ops = [];
  const withdrawn = new Set();

  function nextId(replica) {
    counters.set(replica, counters.get(replica) + 1);
    return opId(replica, counters.get(replica));
  }

  for (const [index, doc] of docs.entries()) {
    const owner = names[index % names.length];
    walls.set(owner, walls.get(owner) + 1);
    ops.push(
      presenceOp({ id: nextId(owner), doc, state: 'live', stamp: clocks.get(owner).tick() }),
    );
  }

  const offline = new Map();
  for (let i = 0; i < offlineWindows; i += 1) {
    const replica = pick(random, names);
    const from = Math.floor(random() * editsPerReplica * 0.6);
    offline.set(replica, { from, to: from + Math.floor(editsPerReplica * 0.3) });
  }

  for (let round = 0; round < editsPerReplica; round += 1) {
    for (const replica of names) {
      const window = offline.get(replica);
      const away = window && round >= window.from && round < window.to;
      walls.set(replica, walls.get(replica) + (away ? 0 : 1 + Math.floor(random() * 90)));

      const doc = pick(random, docs);
      const roll = random();

      if (roll > 0.985 && !withdrawn.has(doc)) {
        withdrawn.add(doc);
        ops.push(
          presenceOp({
            id: nextId(replica),
            doc,
            state: 'gone',
            stamp: clocks.get(replica).tick(),
          }),
        );
        continue;
      }

      const field = pick(random, fields);
      const path = field.kind === 'map' ? `${field.name}/${pick(random, WORDS)}` : field.name;
      ops.push(
        setOp({
          id: nextId(replica),
          doc,
          path,
          value: valueFor(field, random),
          stamp: clocks.get(replica).tick(),
        }),
      );
    }
  }

  return {
    seed,
    replicas: names,
    documents: docs,
    withdrawn: [...withdrawn].sort(),
    offline: Object.fromEntries(offline),
    ops,
  };
}

function valueFor(field, random) {
  const spec = field.value;
  switch (spec.of) {
    case 'text':
      return `${pick(random, WORDS)} ${Math.floor(random() * 10000)}`.slice(0, spec.max);
    case 'enum':
      return pick(random, spec.values);
    case 'boolean':
      return random() > 0.5;
    case 'instant':
      return 1764000000000 + Math.floor(random() * 86400000);
    default: {
      const min = Math.max(spec.min, 0);
      const max = Math.min(spec.max, min + 100);
      return min + Math.floor(random() * (max - min + 1));
    }
  }
}
