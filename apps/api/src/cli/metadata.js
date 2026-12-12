/**
 * Reports what the workspace costs to hold as the workload accumulates: bytes
 * of state, bytes of operations behind it, and the total per document.
 */

import { curve, formatCurve, report } from '../metrics/metadata.js';
import { flag, profileFromArgv } from '../config/profile.js';
import { generate } from '../workload/generator.js';
import { MemoryStore } from '../store/memoryStore.js';

const argv = process.argv.slice(2);
const profile = profileFromArgv(argv);
const points = Number(flag(argv, 'points', 10));
const rounds = Number(flag(argv, 'rounds', 1));

const ops = [];
for (let round = 0; round < rounds; round += 1) {
  const workload = generate({
    schema: profile.schema,
    type: profile.documentType,
    ...profile.workload,
    seed: profile.workload.seed + round,
    startWall: 1764000000000 + round * 86400000,
  });
  ops.push(...workload.ops);
}

process.stdout.write(`profile ${profile.name}, ${rounds} round(s), ${ops.length} ops\n\n`);
process.stdout.write(`${formatCurve(curve(profile.schema, ops, { points, workspace: profile.workspace }))}\n\n`);

const store = new MemoryStore(profile.schema, { workspace: profile.workspace });
store.accept(ops);
const final = report(store);

const widest = [...final.perDocument].sort((a, b) => b.opBytes - a.opBytes).slice(0, 5);
process.stdout.write('widest documents by operations held\n');
for (const doc of widest) {
  process.stdout.write(
    `  ${doc.doc.padEnd(14)} ops ${String(doc.ops).padStart(5)}  state ${String(doc.stateBytes).padStart(6)}  ops ${String(doc.opBytes).padStart(7)}  state share ${(doc.stateShare * 100).toFixed(1)}%\n`,
  );
}
