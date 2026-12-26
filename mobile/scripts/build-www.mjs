// Builds mobile/www: the web bundle shipped inside the iOS/Android app (and zipped as a live update by app-bundle.yml).
// It copies the same files the GitHub Pages deploy publishes (.github/workflows/deploy.yml):
// everything in the repo root except the folders below. Files are copied as-is (not minified)
// so the app is easy to debug. Minifying can be added later to match the site.
// Usage (from mobile/): npm run build:www
import { cpSync, rmSync, mkdirSync, readdirSync, statSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..', '..');
const out = resolve(here, '..', 'www');

// Not part of the published site (keep in step with the tar --exclude list in deploy.yml)
const EXCLUDE = new Set(['.git', '.github', 'docs', 'supabase', 'mobile', 'node_modules', '.vscode', '.claude', '.well-known', 'CNAME']);

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

let files = 0;
for (const name of readdirSync(repoRoot)) {
  if (EXCLUDE.has(name)) continue;
  const src = join(repoRoot, name);
  cpSync(src, join(out, name), { recursive: true });
  files += statSync(src).isDirectory() ? readdirSync(src, { recursive: true }).length : 1;
}
// Photos in chats are left out of the app for 1.2 (Rhea, 26 Dec 2026: not in this store review; planned for the next version).
// The website keeps them. Everything else calls js/chat-photos.js only if it's there; a photo message shows as "📷 Photo".
// To bring them back: delete this block.
const page = join(out, 'index.html');
let html = readFileSync(page, 'utf8');
for (const part of [/<script src="js\/chat-photos\.js[^>]*><\/script>\r?\n?/, /[ \t]*<button type="button" id="cp-btn"[\s\S]*?<\/button>\r?\n?/]) {
  if (!part.test(html)) throw new Error(`Photos in chats: ${part} not found in index.html; update this block`);
  html = html.replace(part, '');
}
html = html.replace('aria-label="Add a plan or photo"', 'aria-label="Add a plan"');
writeFileSync(page, html);
rmSync(join(out, 'js', 'chat-photos.js'));
files--;

console.log(`www built: ${files} files from ${repoRoot} -> ${out}`);
