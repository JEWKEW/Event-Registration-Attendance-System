import type { Express } from 'express';

export interface MountedRoute {
  method: string;
  path: string;
}

function normalizePath(prefix: string, routePath: string): string {
  const combined = `${prefix}/${routePath}`.replace(/\/+/g, '/');
  if (combined.length > 1 && combined.endsWith('/')) {
    return combined.slice(0, -1);
  }
  return combined;
}

function extractMountPrefix(regexp: RegExp): string {
  if (!regexp || regexp.fast_slash) {
    return '';
  }
  // Express 4 mount regexps look like: /^\/api\/events\/?(?=\/|$)/i
  const source = regexp.source
    .replace(/^\^/, '')
    .replace(/\\\/\?\(\?=\\\/\|\$\)$/, '')
    .replace(/\(\?=\\\/\|\$\)$/, '')
    .replace(/\\\//g, '/')
    .replace(/\$$/, '');
  return source === '/' ? '' : source;
}

function walkStack(stack: any[], prefix: string, seen: Set<string>, out: MountedRoute[]): void {
  for (const layer of stack) {
    if (layer.route && layer.route.path) {
      const routePaths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
      const methods = Object.keys(layer.route.methods || {}).filter((m) => layer.route.methods[m]);

      for (const rp of routePaths) {
        if (typeof rp !== 'string') continue;
        const fullPath = normalizePath(prefix, rp);
        if (!fullPath.startsWith('/api/')) continue;

        for (const m of methods) {
          const method = m.toUpperCase();
          const key = `${method} ${fullPath}`;
          if (!seen.has(key)) {
            seen.add(key);
            out.push({ method, path: fullPath });
          }
        }
      }
    } else if (layer.name === 'router' && layer.handle && Array.isArray(layer.handle.stack)) {
      const mountPrefix = extractMountPrefix(layer.regexp);
      const nextPrefix = mountPrefix ? normalizePath(prefix, mountPrefix) : prefix;
      walkStack(layer.handle.stack, nextPrefix, seen, out);
    }
  }
}

/**
 * Introspects an Express 4 application's router stack and returns a sorted,
 * deduplicated list of all mounted `/api/*` routes.
 */
export function extractMountedApiRoutes(app: Express): MountedRoute[] {
  const router = (app as any)._router;
  if (!router || !Array.isArray(router.stack)) {
    return [];
  }
  const seen = new Set<string>();
  const out: MountedRoute[] = [];
  walkStack(router.stack, '', seen, out);
  return out.sort((a, b) => `${a.method} ${a.path}`.localeCompare(`${b.method} ${b.path}`));
}
