/**
 * Runs the profile workload through the service and reports what it produced.
 * Then replays it with every replica synchronising in a different order and
 * reports whether the replicas agreed.
 */

import { Replica } from '../client/replica.js';
import { localTransport } from '../client/transport.js';
import { drain } from '../client/session.js';
import { canonicalBytes } from '../merge/document.js';
import { flag, profileFromArgv } from '../config/profile.js';
import { generate, generator } from '../workload/generator.js';
import { MemoryStore } from '../store/memoryStore.js';
import { report } from '../metrics/metadata.js';

const argv = process.argv.slice(2);
const profile = profileFromArgv(argv);
const seed = Number(flag(argv, 'seed', profile.workload.seed));
const readers = Number(flag(argv, 'readers', 4));

const workload = generate({
  schema: profile.schema,
  type: profile.documentType,
  ...profile.workload,
  seed,
});

const store = new MemoryStore(profile.schema, { workspace: profile.workspace });
const { accepted } = store.accept(workload.ops);

process.stdout.write(`workload for profile ${profile.name}, seed ${seed}\n`);
process.stdout.write(`  replicas          ${workload.replicas.length}\n`);
process.stdout.write(`  documents         ${workload.documents.length}\n`);
process.stdout.write(`  ops accepted      ${accepted.length}\n`);
process.stdout.write(`  withdrawn         ${workload.withdrawn.length}\n`);
process.stdout.write(
  `  offline stretches ${Object.keys(workload.offline).join(', ') || 'none'}\n\n`,
);

const metadata = report(store);
process.stdout.write(`  state bytes       ${metadata.stateBytes}\n`);
process.stdout.write(`  op bytes          ${metadata.opBytes}\n`);
process.stdout.write(`  bytes per doc     ${metadata.bytesPerDocument}\n\n`);

const random = generator(seed ^ 0x5f3759df);
const fingerprints = new Map();

for (let i = 0; i < readers; i += 1) {
  const replica = new Replica(profile.schema, `reader-${String(i + 1).padStart(2, '0')}`, {
    now: () => 1764000000000 + 10000000,
  });
  const limit = 1 + Math.floor(random() * 64);
  await drain(replica, localTransport(store), { limit, maxRounds: 1000 });
  for (const doc of replica.documentIds()) {
    const bytes = canonicalBytes(replica.documents.get(doc));
    if (!fingerprints.has(doc)) fingerprints.set(doc, new Set());
    fingerprints.get(doc).add(bytes);
  }
  process.stdout.write(`  reader ${i + 1} synchronised at page size ${limit}, cursor ${replica.cursor}\n`);
}

const disagreed = [...fingerprints.entries()].filter(([, set]) => set.size > 1);
process.stdout.write(`\n  documents compared ${fingerprints.size}\n`);
process.stdout.write(`  documents agreed   ${fingerprints.size - disagreed.length}\n`);
for (const [doc] of disagreed) process.stdout.write(`  disagreed on ${doc}\n`);

process.exitCode = disagreed.length === 0 ? 0 : 1;
