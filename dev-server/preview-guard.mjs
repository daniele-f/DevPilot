import { createServer, request as httpRequest } from 'node:http';

export function previewWorkspaceMutation(method, path) {
  return !['GET', 'HEAD'].includes(method)
    && /^\/api\/(?:items|projects)\/[^/]+\/(?:codex(?:\/|$)|fork$|planning\/(?:preview|publish|resolve|ci-fix|ci-recheck|candidate-ci)(?:\/|$))/.test(path);
}

export function previewIntegrationRequest(path) {
  return path === '/mcp' || path.startsWith('/.well-known/')
    || path.startsWith('/api/codex/stats/')
    || ['/authorize', '/token', '/register', '/revoke', '/oauth/consent'].includes(path)
    || /^\/api\/projects\/[^/]+\/codex\/models$/.test(path)
    || /^\/api\/projects\/[^/]+\/git-stashes(?:\/|$)/.test(path)
    || /^\/api\/projects\/[^/]+\/planning\/commits\//.test(path)
    || /^\/api\/(?:connections(?:\/|$)|projects\/[^/]+\/connections(?:\/|$))/.test(path);
}

// This gateway belongs to the host launcher, not the selected (possibly older)
// worktree. Snapshot APIs must not launch agents using live machine credentials.
export async function startPreviewGuard(target, { rewrites } = {}) {
  const server = createServer((request, response) => {
    const path = new URL(request.url, target).pathname;
    const rewrite = path.match(/^\/api\/projects\/([^/]+)\/codex\/rewrite(\/cancel)?$/);
    if (request.method === 'POST' && rewrite && rewrites) {
      void rewrites.handle(request, response, rewrite[1], !!rewrite[2]);
      return;
    }
    if (previewWorkspaceMutation(request.method, path) || previewIntegrationRequest(path)
      || (request.method !== 'GET' && path.startsWith('/api/auth/'))) {
      response.writeHead(403, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify({ error: 'Agent and workspace actions are disabled in previews. Use the main workspace.' }));
      return;
    }
    const upstream = httpRequest(new URL(request.url, target), {
      method: request.method, headers: { ...request.headers, host: new URL(target).host },
    }, result => {
      response.writeHead(result.statusCode, result.headers);
      result.pipe(response);
    });
    upstream.on('error', () => { if (!response.headersSent) response.writeHead(502); response.end(); });
    response.on('close', () => upstream.destroy());
    request.pipe(upstream);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
      server.closeAllConnections();
    }),
  };
}
