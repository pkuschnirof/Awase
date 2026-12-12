/** Starts the service on the profile port, seeded with the profile workload. */

import { createApp } from '../http/server.js';
import { flag, profileFromArgv } from '../config/profile.js';
import { generate } from '../workload/generator.js';
import { MemoryStore } from '../store/memoryStore.js';

const argv = process.argv.slice(2);
const profile = profileFromArgv(argv);
const port = Number(flag(argv, 'port', profile.port));
const seedWorkload = flag(argv, 'seed', 'yes') !== 'no';

const store = new MemoryStore(profile.schema, { workspace: profile.workspace });

if (seedWorkload) {
  const workload = generate({ schema: profile.schema, type: profile.documentType, ...profile.workload });
  const { accepted } = store.accept(workload.ops);
  process.stdout.write(
    `seeded ${accepted.length} ops over ${workload.documents.length} documents from ${workload.replicas.length} replicas (seed ${workload.seed})\n`,
  );
}

const { server } = createApp(store);
server.listen(port, () => {
  process.stdout.write(`awase ${profile.name} on http://localhost:${port}\n`);
  for (const route of [
    'GET  /api/health',
    'GET  /api/schema',
    'GET  /api/documents',
    'GET  /api/documents/:id',
    'GET  /api/documents/:id/convergence?orders=&seed=',
    'GET  /api/ops?from=&limit=',
    'POST /api/ops',
    'GET  /api/replicas',
    'GET  /api/metrics',
  ]) {
    process.stdout.write(`     ${route}\n`);
  }
});
