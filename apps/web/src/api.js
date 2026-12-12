/**
 * The only place the console talks to the service. Every call returns
 * `{ ok, data }` or `{ ok: false, error: { code, what, why, fix } }`, so a
 * screen never has to guess what to show when something fails.
 */

const BASE = import.meta.env?.VITE_AWASE_API ?? 'http://127.0.0.1:4200/api';

async function call(path, { method = 'GET', body } = {}) {
  let response;
  try {
    response = await fetch(BASE + path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (cause) {
    return {
      ok: false,
      error: {
        code: 'service_unreachable',
        what: 'The service did not answer',
        why: String(cause.message ?? cause),
        fix: `Start it with npm run serve. The console is pointed at ${BASE}.`,
      },
    };
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      error: {
        code: payload?.error ?? 'unknown',
        what: payload?.message ?? `The service answered ${response.status}`,
        why: payload?.detail ? JSON.stringify(payload.detail) : '',
        fix: response.status === 404 ? 'Check the document id.' : 'Read the service log.',
      },
    };
  }
  return { ok: true, data: payload };
}

export const api = {
  health: () => call('/health'),
  schema: () => call('/schema'),
  documents: () => call('/documents'),
  document: (id) => call(`/documents/${encodeURIComponent(id)}`),
  convergence: (id, { orders = 128, seed = 1 } = {}) =>
    call(`/documents/${encodeURIComponent(id)}/convergence?orders=${orders}&seed=${seed}`),
  replicas: () => call('/replicas'),
  metrics: () => call('/metrics'),
  push: (ops) => call('/ops', { method: 'POST', body: { protocol: 'awase/1', ops } }),
};

export { BASE };
