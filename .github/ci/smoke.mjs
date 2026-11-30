// Smoke test (run by .github/workflows/checks.yml): serves the repo like GitHub Pages does, opens every page in
// headless Chromium (desktop and phone size), and fails on:
//   - uncaught JavaScript errors on the page (what a visitor would hit as a broken button or blank screen)
//   - local files that fail to load (404 script, image, icon …)
// Signed-out only: it never signs in and never posts anything. The pages do load their usual public data
// (a handful of Supabase requests per page per run), like one visitor would.
// Usage: node .github/ci/smoke.mjs   (locally it uses the installed Microsoft Edge if Playwright's Chromium is missing)
import http from 'node:http';
import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

const ROOT = process.cwd();
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.txt': 'text/plain', '.css': 'text/css', '.webmanifest': 'application/manifest+json' };
const SKIP = ['admin.html', 'admin_light.html', 'unsubscribe.html']; // admin needs an admin sign-in; unsubscribe needs a token in the link

// Static server with GitHub Pages' clean URLs (/faq → faq.html, / → index.html)
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  let f = normalize(join(ROOT, p));
  if (!f.startsWith(ROOT)) { res.writeHead(403).end(); return; }
  if (!existsSync(f) && existsSync(f + '.html')) f += '.html';
  if (!existsSync(f) || statSync(f).isDirectory()) { res.writeHead(404).end('not found'); return; }
  res.writeHead(200, { 'content-type': TYPES[extname(f)] || 'application/octet-stream' }).end(readFileSync(f));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;

let browser;
try { browser = await chromium.launch(); }
catch (e) { if (process.env.CI) throw e; browser = await chromium.launch({ channel: 'msedge' }); }

const pages = readdirSync(ROOT).filter((f) => f.endsWith('.html') && !SKIP.includes(f)).sort((a, b) => (a === 'index.html' ? -1 : b === 'index.html' ? 1 : a.localeCompare(b)));
const viewports = [{ name: 'desktop', width: 1366, height: 900 }, { name: 'phone', width: 390, height: 844, isMobile: true, hasTouch: true }];
const problems = [];

for (const vp of viewports) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch, serviceWorkers: 'block' });
  for (const name of pages) {
    const page = await ctx.newPage();
    const found = [];
    page.on('pageerror', (e) => found.push(`uncaught error: ${String(e.message || e).split('\n')[0]}`));
    page.on('response', (r) => { if (r.url().startsWith(origin) && r.status() >= 400) found.push(`${r.status()} ${r.url().slice(origin.length)}`); });
    page.on('requestfailed', (r) => { if (r.url().startsWith(origin)) found.push(`failed to load ${r.url().slice(origin.length)}`); });
    try {
      await page.goto(`${origin}/${name}`, { waitUntil: 'load', timeout: 30000 });
      await page.waitForTimeout(4000); // let start-up code, the map and deferred scripts run
    } catch (e) { found.push(`page didn't load: ${String(e.message).split('\n')[0]}`); }
    await page.close();
    for (const f of [...new Set(found)]) problems.push({ page: name, vp: vp.name, msg: f });
    console.log(`${found.length ? '✗' : '✓'} ${name} (${vp.name})${found.length ? ': ' + [...new Set(found)].join(' | ') : ''}`);
  }
  await ctx.close();
}
await browser.close();
server.close();

const gh = !!process.env.GITHUB_ACTIONS;
for (const p of problems) if (gh) console.log(`::error file=${p.page}::${p.vp}: ${p.msg}`);
if (process.env.GITHUB_STEP_SUMMARY) {
  const { appendFileSync } = await import('node:fs');
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Smoke test: ${problems.length} problem(s) on ${pages.length} pages × ${viewports.length} screen sizes\n\n` +
    (problems.length ? '| Page | Screen | Problem |\n|---|---|---|\n' + problems.map((p) => `| ${p.page} | ${p.vp} | ${p.msg.replace(/\|/g, '\\|')} |`).join('\n') + '\n' : 'All pages loaded without errors.\n'));
}
console.log(`Smoke test: ${problems.length} problem(s)`);
process.exit(problems.length ? 1 : 0);
