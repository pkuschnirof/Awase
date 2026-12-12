/** Pattern matching for the HTTP edge. `:name` captures one path segment. */

export function createRouter() {
  const routes = [];

  function add(method, pattern, handler) {
    const segments = pattern.split('/').filter(Boolean);
    routes.push({ method, segments, handler });
  }

  return {
    get: (pattern, handler) => add('GET', pattern, handler),
    post: (pattern, handler) => add('POST', pattern, handler),

    match(method, pathname) {
      const parts = pathname.split('/').filter(Boolean);
      for (const route of routes) {
        if (route.method !== method || route.segments.length !== parts.length) continue;
        const params = {};
        let matched = true;
        for (const [i, segment] of route.segments.entries()) {
          if (segment.startsWith(':')) {
            params[segment.slice(1)] = decodeURIComponent(parts[i]);
          } else if (segment !== parts[i]) {
            matched = false;
            break;
          }
        }
        if (matched) return { handler: route.handler, params };
      }
      return null;
    },
  };
}
