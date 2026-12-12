/**
 * An instance profile names the schema, the workspace and the workload
 * defaults. Nothing under `src` reads the domain: adding one is a profile and
 * a schema, both data.
 */

import { readFileSync } from 'node:fs';

import { AwaseError } from '../errors.js';
import { compileSchema } from '../schema/compile.js';

const PROFILE_DIR = new URL('../../../../profiles/', import.meta.url);
const SCHEMA_DIR = new URL('../../../../schemas/', import.meta.url);

function readJson(url, kind, name) {
  try {
    return JSON.parse(readFileSync(url, 'utf8'));
  } catch (cause) {
    throw new AwaseError(`unknown_${kind}`, `cannot read ${kind} ${name}`, {
      name,
      path: url.pathname,
      cause: cause.message,
    });
  }
}

export function loadProfile(name = 'board') {
  const doc = readJson(new URL(`${name}.json`, PROFILE_DIR), 'profile', name);
  for (const field of ['name', 'workspace', 'schema', 'documentType']) {
    if (typeof doc[field] !== 'string' || doc[field].length === 0) {
      throw new AwaseError('schema_invalid', `profile ${name} needs a ${field}`, { name, field });
    }
  }
  const schema = compileSchema(readJson(new URL(`${doc.schema}.json`, SCHEMA_DIR), 'schema', doc.schema));
  schema.type(doc.documentType);

  return Object.freeze({
    name: doc.name,
    workspace: doc.workspace,
    documentType: doc.documentType,
    port: doc.port ?? 4200,
    sync: Object.freeze({ pageLimit: doc.sync?.pageLimit ?? 500 }),
    workload: Object.freeze({
      seed: doc.workload?.seed ?? 1,
      replicas: doc.workload?.replicas ?? 5,
      documents: doc.workload?.documents ?? 40,
      editsPerReplica: doc.workload?.editsPerReplica ?? 60,
      offlineWindows: doc.workload?.offlineWindows ?? 2,
    }),
    schema,
  });
}

export function profileFromArgv(argv = process.argv.slice(2)) {
  const named = argv.find((arg) => arg.startsWith('--profile='));
  return loadProfile(named ? named.slice('--profile='.length) : 'board');
}

export function flag(argv, name, fallback) {
  const found = argv.find((arg) => arg.startsWith(`--${name}=`));
  if (!found) return fallback;
  const raw = found.slice(name.length + 3);
  const asNumber = Number(raw);
  return Number.isFinite(asNumber) && raw.trim() !== '' ? asNumber : raw;
}
