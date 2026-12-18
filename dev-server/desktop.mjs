import { randomBytes } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { enableLauncherRestart, personalMcpInstaller, startLocalServer } from './server.mjs';

const port = process.argv.includes('--dev') ? 14244 : 14243;
const origin = 'http://127.0.0.1:' + port;
const watching = process.argv.includes('--dev') && process.connected;
const web = new URL(watching ? '../dist/desktop/browser/' : './web/', import.meta.url);
const assets = new Set(await readdir(web));
const types = { js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml',
  html: 'text/html', woff2: 'font/woff2', png: 'image/png' };
const ticket = randomBytes(32).toString('hex');
const cookie = 'devpilot_desktop=' + randomBytes(32).toString('hex');
let pending = true;

async function desktopRequest(req, res, url) {
  const path = url.pathname;
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Frame-Options', 'DENY');
  if ('http://' + req.headers.host !== origin || (req.headers.origin && req.headers.origin !== origin))
    throw Object.assign(new Error('Invalid desktop origin.'), { status: 403 });
  if (pending && req.method === 'GET' && path === '/launch/' + ticket) {
    pending = false;
    res.writeHead(303, { Location: '/', 'Set-Cookie': cookie + '; HttpOnly; SameSite=Strict; Path=/' });
    res.end();
    return true;
  }
  // Existing machine clients authenticate separately with their MCP bearer tokens.
  if (path === '/mcp') return false;
  if (!req.headers.cookie?.split(/;\s*/).includes(cookie))
    throw Object.assign(new Error('Open DevPilot Desktop to access this workspace.'), { status: 403 });
  if (path.startsWith('/api/') || path.startsWith('/.well-known/') ||
      ['/authorize', '/register', '/token', '/revoke', '/oauth/consent'].includes(path)) return false;
  const name = path === '/' || !path.includes('.') ? 'index.html' : path.slice(1);
  const mime = types[name.split('.').at(-1)];
  if (req.method !== 'GET' || !(watching ? (await readdir(web)).includes(name) : assets.has(name)) || typeof mime !== 'string') {
    res.writeHead(404).end();
    return true;
  }
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; object-src 'none'; frame-ancestors 'none'; base-uri 'self'");
  res.setHeader('Content-Type', mime);
  res.end(await readFile(new URL(name, web)));
  return true;
}

const server = await startLocalServer({
  port, browserOrigin: origin, desktopRequest, installMcp: personalMcpInstaller(),
  migrateDesktopDrafts: !watching || process.argv.includes('--fresh-launch'),
});
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  await server.close();
  process.exit(0);
}
if (watching) enableLauncherRestart(server);
process.stdin.once('end', close);
if (process.stdin.readableEnded) void close();
process.stdin.resume();
process.once('SIGTERM', close);
process.once('SIGINT', close);
console.log(server.url + '/launch/' + ticket);
