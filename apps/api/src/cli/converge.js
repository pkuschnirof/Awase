/**
 * Folds every document of the profile workload in many delivery orders and
 * reports the orders that did not agree, with the sequence that produced them.
 */

import { foldInEveryOrder } from '../merge/convergence.js';
import { flag, profileFromArgv } from '../config/profile.js';
import { generate } from '../workload/generator.js';
import { MemoryStore } from '../store/memoryStore.js';

const argv = process.argv.slice(2);
const profile = profileFromArgv(argv);
const orders = Number(flag(argv, 'orders', 200));
const seed = Number(flag(argv, 'seed', profile.workload.seed));

const workload = generate({
  schema: profile.schema,
  type: profile.documentType,
  ...profile.workload,
  seed,
});
const store = new MemoryStore(profile.schema, { workspace: profile.workspace });
store.accept(workload.ops);

process.stdout.write(`folding ${store.documentIds().length} documents in ${orders + 2} orders each\n\n`);

let folds = 0;
let largest = { doc: null, ops: 0 };
const divergences = [];

for (const doc of store.documentIds()) {
  const log = store.logFor(doc);
  const result = foldInEveryOrder(profile.schema, doc, log.list(), { orders, seed });
  folds += result.orders;
  if (log.size > largest.ops) largest = { doc, ops: log.size };
  if (result.divergences.length > 0) divergences.push({ doc, ...result });
}

process.stdout.write(`  folds performed   ${folds}\n`);
process.stdout.write(`  ops in the widest ${largest.ops} (${largest.doc})\n`);
process.stdout.write(`  documents agreed  ${store.documentIds().length - divergences.length}\n`);

for (const divergence of divergences) {
  process.stdout.write(`\n  ${divergence.doc} disagreed in ${divergence.divergences.length} orders\n`);
  const first = divergence.divergences[0];
  process.stdout.write(`    expected ${first.expected}, got ${first.actual}\n`);
  process.stdout.write(`    delivery order: ${first.sequence.join(' ')}\n`);
}

process.exitCode = divergences.length === 0 ? 0 : 1;
