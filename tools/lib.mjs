// Shared helpers: a tiny static server for the repo folder, and headless Chromium via Playwright.
// Playwright is not a project dependency: we use the globally installed copy and the Chromium
// build already in ~/Library/Caches/ms-playwright (override with PW_CORE / PW_CHROME).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.css': 'text/css' };
export function serve(port = 0) {
  return new Promise((res) => {
    const srv = http.createServer((req, rsp) => {
      const p = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
      if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { rsp.writeHead(404); rsp.end('not found'); return; }
      rsp.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' });
      fs.createReadStream(p).pipe(rsp);
    });
    srv.listen(port, '127.0.0.1', () => res({ srv, url: `http://127.0.0.1:${srv.address().port}` }));
  });
}

function findPlaywright() {
  const cands = [process.env.PW_CORE, '/opt/homebrew/lib/node_modules/@playwright/cli/node_modules/playwright-core/index.mjs', '/opt/homebrew/lib/node_modules/@playwright/mcp/node_modules/playwright-core/index.mjs', '/opt/homebrew/lib/node_modules/playwright-core/index.mjs'];
  return cands.find((c) => c && fs.existsSync(c));
}
function findChrome() {
  if (process.env.PW_CHROME) return process.env.PW_CHROME;
  const base = path.join(os.homedir(), 'Library/Caches/ms-playwright');
  const dirs = fs.existsSync(base) ? fs.readdirSync(base).filter((d) => d.startsWith('chromium_headless_shell-')).sort().reverse() : [];
  for (const d of dirs) { const p = path.join(base, d, 'chrome-headless-shell-mac-arm64/chrome-headless-shell'); if (fs.existsSync(p)) return p; }
  return undefined;
}
export async function browser() {
  const { chromium } = await import(findPlaywright());
  return chromium.launch({ executablePath: findChrome(), args: ['--disable-web-security', '--font-render-hinting=none'] });
}
export async function monitorPage(b, url, plate, query = '') {
  const page = await b.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => console.error('[page]', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.error('[console]', m.text()); });
  await page.goto(`${url}/monitor/index.html?plate=${plate}${query}`);
  const info = await page.evaluate(() => window.ready);
  return { page, info };
}
export async function grab(page) { // PNG bytes of the canvas, exactly 1080×1350
  const b64 = await page.evaluate(() => document.getElementById('frame').toDataURL('image/png').split(',')[1]);
  return Buffer.from(b64, 'base64');
}
