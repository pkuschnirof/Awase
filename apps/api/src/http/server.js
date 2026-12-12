/**
 * The HTTP surface over one workspace. The sync endpoints carry the wire shapes
 * from `sync/protocol.js` unchanged, so the in-process transport and this one
 * speak the same language.
 */

import { createServer } from 'node:http';

import { AwaseError, HTTP_STATUS_BY_CODE } from '../errors.js';
import { Registry } from '../metrics/registry.js';
import { report } from '../metrics/metadata.js';
import { project } from '../merge/document.js';
import { foldInEveryOrder } from '../merge/convergence.js';
import { createRouter } from './router.js';
import {
  decodePushRequest,
  encodePullResponse,
  encodePushResponse,
  PROTOCOL,
} from '../sync/protocol.js';
import { sortedEntries } from '../sync/versionVector.js';

const MAX_BODY_BYTES = 4 * 1024 * 1024;

function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new AwaseError('body_too_large', `body over ${MAX_BODY_BYTES} bytes`));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

export function buildRoutes(store, metrics) {
  const router = createRouter();

  router.get('/api/health', () => ({
    status: 200,
    body: { protocol: PROTOCOL, workspace: store.workspace, cursor: store.cursor },
  }));

  router.get('/api/schema', () => ({
    status: 200,
    body: {
      name: store.schema.name,
      revision: store.schema.revision,
      documents: [...store.schema.types.keys()].sort().map((name) => {
        const type = store.schema.type(name);
        return {
          type: name,
          fields: type.order.map((field) => {
            const decl = type.fields.get(field);
            return {
              name: field,
              kind: decl.kind,
              of: decl.value?.of ?? null,
              values: decl.value?.values ?? null,
            };
          }),
        };
      }),
    },
  }));

  router.get('/api/documents', () => {
    const documents = store.documentIds().map((id) => {
      const log = store.logFor(id);
      const view = project(store.schema, log.state);
      return {
        id,
        type: log.type,
        visible: view !== null,
        ops: log.size,
        value: view,
      };
    });
    return { status: 200, body: { cursor: store.cursor, documents } };
  });

  router.get('/api/documents/:id', ({ params }) => {
    const log = store.logFor(params.id);
    return {
      status: 200,
      body: {
        id: log.doc,
        type: log.type,
        value: project(store.schema, log.state),
        canonical: log.canonical(),
        footprint: log.footprint(),
      },
    };
  });

  router.get('/api/documents/:id/ops', ({ params }) => {
    const log = store.logFor(params.id);
    return {
      status: 200,
      body: { id: log.doc, ops: log.list().map((op) => ({ id: op.id, kind: op.kind })) },
    };
  });

  router.get('/api/documents/:id/convergence', ({ params, query }) => {
    const log = store.logFor(params.id);
    const orders = Math.min(Number(query.get('orders') ?? 64), 2000);
    const seed = Number(query.get('seed') ?? 1);
    const result = foldInEveryOrder(store.schema, log.doc, log.list(), { orders, seed });
    metrics.add('convergence_checks');
    return {
      status: 200,
      body: {
        id: log.doc,
        orders: result.orders,
        fingerprint: result.fingerprint,
        divergences: result.divergences,
      },
    };
  });

  router.post('/api/ops', async ({ body }) => {
    const ops = decodePushRequest(body);
    const result = store.accept(ops);
    metrics.add('ops_accepted', result.accepted.length);
    metrics.add('ops_duplicate', result.duplicates.length);
    metrics.add('pushes');
    return { status: 200, body: encodePushResponse(result) };
  });

  router.get('/api/ops', ({ query }) => {
    const from = Number(query.get('from') ?? 0);
    const limit = Math.min(Number(query.get('limit') ?? 500), 5000);
    const page = store.since(from, limit);
    metrics.add('pulls');
    metrics.add('ops_served', page.ops.length);
    return { status: 200, body: encodePullResponse(page) };
  });

  router.get('/api/replicas', () => ({
    status: 200,
    body: {
      cursor: store.cursor,
      replicas: sortedEntries(store.vector).map(([replica, counter]) => ({ replica, ops: counter })),
    },
  }));

  router.get('/api/metrics', () => ({
    status: 200,
    body: { counters: metrics.snapshot(), metadata: report(store) },
  }));

  return router;
}

export function createApp(store, { metrics = new Registry() } = {}) {
  const router = buildRoutes(store, metrics);

  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost');
    const matched = router.match(request.method, url.pathname);

    response.setHeader('access-control-allow-origin', '*');
    response.setHeader('access-control-allow-headers', 'content-type');
    if (request.method === 'OPTIONS') {
      response.writeHead(204).end();
      return;
    }

    if (!matched) {
      response.writeHead(404, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: 'not_found', path: url.pathname }));
      return;
    }

    try {
      const raw = request.method === 'POST' ? await readBody(request) : null;
      const body = raw ? JSON.parse(raw) : null;
      const result = await matched.handler({ params: matched.params, query: url.searchParams, body });
      response.writeHead(result.status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(result.body));
    } catch (error) {
      const code = error instanceof AwaseError ? error.code : 'internal';
      const status = HTTP_STATUS_BY_CODE[code] ?? (error instanceof AwaseError ? 400 : 500);
      metrics.add(`error_${code}`);
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(
        JSON.stringify({ error: code, message: error.message, detail: error.detail ?? null }),
      );
    }
  });

  return { server, metrics, store };
}
