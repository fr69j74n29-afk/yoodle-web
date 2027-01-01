// Site checks for yoodle-web (run by .github/workflows/checks.yml; works locally too: node .github/ci/check-site.mjs).
// The site has no build step or bundler, so these checks catch the mistakes that would otherwise only show up on yoodle.ca.
// Lives in .github/ so the deploy never publishes it.
//
// Errors (fail the check):
//   - JavaScript that doesn't parse: js/*.js, root *.js, and inline <script> blocks in every .html page
//   - <script src> pointing at a local file that doesn't exist, or the same script loaded twice on one page
//   - invalid JSON (*.json at the root), and app-version.json that the app can't use
//   - SQL migrations: a new table without row level security; a SECURITY DEFINER function without a fixed search_path
//   - changed lines with `debugger`
//   - with a base commit (BASE_SHA, set on pull requests and pushes): a changed js/*.js file whose ?v= wasn't bumped
//     in the page that loads it (js/README.md rule: without it, browsers and the iOS app keep the old file)
// Warnings (shown, don't fail): unreferenced js files, console.log added, text boxes under 16px (js/README.md),
// destructive SQL (drop / truncate / type change), new tables without a REVOKE, migration file names, big files.
//
// Usage: node .github/ci/check-site.mjs [--base <git sha>]   (or env BASE_SHA)
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import vm from 'node:vm';

const errors = [], warnings = [];
const err = (file, line, msg) => errors.push({ file, line, msg });
const warn = (file, line, msg) => warnings.push({ file, line, msg });
const read = (f) => readFileSync(f, 'utf8');
const lineOf = (text, index) => text.slice(0, index).split('\n').length;
const argBase = process.argv.indexOf('--base') >= 0 ? process.argv[process.argv.indexOf('--base') + 1] : '';
let base = argBase || process.env.BASE_SHA || '';
if (/^0+$/.test(base)) base = ''; // first push of a branch
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
if (base) { try { git('cat-file', '-e', base + '^{commit}'); } catch { warn('', 0, `base ${base} not found; checks that compare with it were skipped`); base = ''; } }

const rootFiles = readdirSync('.').filter((f) => statSync(f).isFile());
const pages = rootFiles.filter((f) => f.endsWith('.html'));
const jsFiles = [...readdirSync('js').filter((f) => f.endsWith('.js')).map((f) => 'js/' + f), ...rootFiles.filter((f) => f.endsWith('.js'))];

// ---- 1. JavaScript parses ----
function parses(code, file, line0) {
  try { new vm.Script(code, { filename: file }); }
  catch (e) {
    const m = /:(\d+)/.exec(String(e.stack).split('\n')[0]);
    err(file, line0 + (m ? parseInt(m[1], 10) - 1 : 0), 'JavaScript syntax error: ' + e.message);
  }
}
for (const f of jsFiles) parses(read(f), f, 1);
for (const p of pages) {
  const html = read(p);
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    const attrs = m[1];
    if (/\bsrc\s*=/.test(attrs)) continue;
    const type = (/\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs) || [])[1] || '';
    if (type && !/javascript/i.test(type)) continue; // JSON-LD etc.
    parses(m[2], p, lineOf(html, m.index + m[0].indexOf('>') + 1));
  }
}

// ---- 2. Script tags point at real files, no duplicates; which js files are used ----
const referenced = new Set();
const scriptTags = {}; // page -> [{file, v, line}]
for (const p of pages) {
  const html = read(p);
  const re = /<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi;
  let m; const seen = new Map(); scriptTags[p] = [];
  while ((m = re.exec(html))) {
    const src = m[1];
    if (/^(https?:)?\/\//i.test(src)) {
      // npm CDNs: pin an exact version, or a new release (or a hijacked "latest") reaches every visitor unreviewed
      if (/\/\/(cdn\.jsdelivr\.net\/npm|unpkg\.com)\//i.test(src) && !/@\d+\.\d+\.\d+/.test(src))
        err(p, lineOf(html, m.index), `${src}: pin an exact version (e.g. @2.118.0), not a range or "latest"`);
      continue;
    }
    const [path, query = ''] = src.replace(/^\.?\//, '').split('?');
    const v = (/(?:^|&)v=([^&]+)/.exec(query) || [])[1] || '';
    const line = lineOf(html, m.index);
    referenced.add(path);
    scriptTags[p].push({ file: path, v, line });
    if (!existsSync(path)) err(p, line, `<script src="${src}">: ${path} doesn't exist`);
    if (seen.has(path)) err(p, line, `${path} is loaded twice on this page (also line ${seen.get(path)})`);
    else seen.set(path, line);
  }
}
for (const f of jsFiles) {
  if (!f.startsWith('js/')) continue;
  if (referenced.has(f)) continue;
  const used = [...pages, ...jsFiles].some((x) => x !== f && read(x).includes(f.slice(3)));
  if (!used) warn(f, 1, 'not loaded by any page (unused file?)');
}

// ---- 3. JSON files ----
for (const f of rootFiles.filter((x) => x.endsWith('.json'))) {
  let j;
  try { j = JSON.parse(read(f)); } catch (e) { err(f, 1, 'invalid JSON: ' + e.message); continue; }
  if (f !== 'app-version.json') continue;
  // Read by the iOS/Android app (js/native-app.js on mobile-app; yoodle-docs app/capacitor-build.md §2.7)
  const ver = /^\d+(\.\d+){1,2}$/;
  const cmp = (a, b) => { const x = a.split('.'), y = b.split('.'); for (let i = 0; i < 3; i++) { const d = (+x[i] || 0) - (+y[i] || 0); if (d) return d; } return 0; };
  for (const k of ['min', 'min_ios', 'min_android', 'latest', 'latest_ios', 'latest_android']) if (j[k] != null && !ver.test(j[k])) err(f, 1, `"${k}" must look like 1.0 or 1.0.0, got ${JSON.stringify(j[k])}`);
  if (ver.test(j.min || '') && ver.test(j.latest || '') && cmp(j.min, j.latest) > 0) err(f, 1, `"min" ${j.min} is above "latest" ${j.latest} (the app ignores it; probably a typo)`);
  // Nobody may be forced to a version their store doesn't have (min_<store> / latest_<store>, else the shared one, as js/native-app.js reads them)
  for (const s of ['ios', 'android']) {
    const min = j['min_' + s] || j.min, latest = j['latest_' + s] || j.latest;
    if (ver.test(min || '') && (!ver.test(latest || '') || cmp(min, latest) > 0)) err(f, 1, `${s}: minimum ${min} is above the newest version in that store (${latest || 'none given'})`);
  }
  // Older apps read only "min", on both stores
  for (const s of ['ios', 'android']) if (ver.test(j.min || '') && ver.test(j['latest_' + s] || '') && cmp(j.min, j['latest_' + s]) > 0) err(f, 1, `"min" ${j.min} is above "latest_${s}" ${j['latest_' + s]}: older apps on that store would be locked out`);
  // Older apps read only "latest", on both stores: above either store's version it announces an update that isn't there
  for (const k of ['latest_ios', 'latest_android']) if (ver.test(j[k] || '') && ver.test(j.latest || '') && cmp(j.latest, j[k]) > 0) err(f, 1, `"latest" ${j.latest} is above "${k}" ${j[k]}: keep "latest" at the lower of the two stores`);
  if (j.store && j.store.ios && !/^https:\/\/apps\.apple\.com\/.*id\d+/.test(j.store.ios)) err(f, 1, 'store.ios must be an https://apps.apple.com/…/id<number> link');
  if (j.bundle != null) {
    const b = j.bundle;
    if (!ver.test(b.version || '') || (b.version || '').split('.').length !== 3) err(f, 1, 'bundle.version must be <major>.<minor>.<run>, e.g. 1.0.7');
    if (!/^https:\/\/github\.com\/[^/]+\/yoodle-web\/releases\/download\/bundle-[\d.]+\/bundle\.zip$/.test(b.url || '')) err(f, 1, 'bundle.url must be a yoodle-web release asset …/releases/download/bundle-<version>/bundle.zip');
    else if (!b.url.includes('/bundle-' + b.version + '/')) err(f, 1, `bundle.url is for a different version than bundle.version ${b.version}`);
    if (!/^[0-9a-f]{64}$/.test(b.checksum || '')) err(f, 1, 'bundle.checksum must be the 64-character sha256 from the workflow summary');
    if (b.min_native && !ver.test(b.min_native)) err(f, 1, 'bundle.min_native must look like 1.0');
  }
}

// ---- 4. SQL migrations ----
const sqlFiles = existsSync('supabase/migrations') ? readdirSync('supabase/migrations').filter((f) => f.endsWith('.sql')).map((f) => 'supabase/migrations/' + f) : [];
const changed = base ? git('diff', '--name-only', '--diff-filter=AMR', base, 'HEAD').split('\n').filter(Boolean) : null;
const sqlToCheck = changed ? sqlFiles.filter((f) => changed.includes(f)) : sqlFiles;
for (const f of sqlToCheck) {
  const raw = read(f);
  const sql = raw.replace(/--[^\n]*/g, (s) => ' '.repeat(s.length)); // drop comments, keep positions
  const low = sql.toLowerCase();
  if (!/^supabase\/migrations\/\d{8}_\d{3}_[a-z0-9_]+\.sql$/.test(f)) warn(f, 1, 'migration file names follow YYYYMMDD_NNN_short_name.sql');
  const tre = /create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?"?([a-z0-9_]+)"?/gi;
  let m;
  while ((m = tre.exec(sql))) {
    const t = m[1].toLowerCase(), line = lineOf(raw, m.index);
    if (!new RegExp(`alter\\s+table\\s+(?:if\\s+exists\\s+)?(?:only\\s+)?(?:public\\.)?"?${t}"?\\s+enable\\s+row\\s+level\\s+security`).test(low))
      err(f, line, `table ${t}: no "alter table ${t} enable row level security" in this migration (without it every member can read and write it)`);
    if (!new RegExp(`revoke[\\s\\S]*?on\\s+(?:table\\s+)?(?:public\\.)?"?${t}"?[\\s\\S]*?from[\\s\\S]*?(anon|authenticated)`).test(low))
      warn(f, line, `table ${t}: no REVOKE from anon/authenticated. This project's default privileges grant them every new table; check the RLS policies are what you want`);
  }
  // Each function: SECURITY DEFINER needs a fixed search_path (otherwise a caller can shadow tables/functions it uses)
  const fre = /create\s+(?:or\s+replace\s+)?function\s+([a-z0-9_."]+)/gi;
  const starts = []; while ((m = fre.exec(sql))) starts.push({ i: m.index, name: m[1] });
  starts.forEach((s, k) => {
    const chunk = low.slice(s.i, k + 1 < starts.length ? starts[k + 1].i : low.length);
    const head = chunk.split(/\$[a-z_]*\$/)[0] + (chunk.split(/\$[a-z_]*\$/).slice(-1)[0] || ''); // attributes before and after the body
    if (/security\s+definer/.test(head) && !/set\s+search_path/.test(head)) err(f, lineOf(raw, s.i), `function ${s.name}: SECURITY DEFINER without "set search_path = public" (or similar)`);
  });
  const dre = /\b(drop\s+table|drop\s+column|truncate\b|alter\s+column\s+[a-z0-9_"]+\s+(?:set\s+data\s+)?type)/gi;
  while ((m = dre.exec(sql))) warn(f, lineOf(raw, m.index), `destructive change (${m[1].replace(/\s+/g, ' ')}): make sure the old site/app code still works during the deploy, and write down the rollback`);
}

// ---- 5. Changed lines (needs a base) ----
if (base) {
  const diff = git('diff', '-U0', '--no-color', base, 'HEAD', '--', '*.js', '*.html');
  let file = '', line = 0;
  for (const l of diff.split('\n')) {
    if (l.startsWith('+++ ')) { file = l.slice(6); continue; }
    const h = /^@@ -\S+ \+(\d+)/.exec(l); if (h) { line = parseInt(h[1], 10); continue; }
    if (!l.startsWith('+') || l.startsWith('+++')) continue;
    const add = l.slice(1);
    if (/(^|[;{\s])debugger\s*;?/.test(add) && !/\/\/.*debugger/.test(add)) err(file, line, 'debugger statement');
    if (/\bconsole\.log\(/.test(add)) warn(file, line, 'console.log added (leftover debug output? the site uses console.warn("[log] …") on purpose)');
    if (/<(input|textarea|select)\b/i.test(add)) {
      const fs = /font(?:-size)?\s*:\s*[^;"]*?(\d+(?:\.\d+)?)px/i.exec(add);
      if (fs && parseFloat(fs[1]) < 16) warn(file, line, `text box with font-size ${fs[1]}px: iPhone Safari zooms the page under 16px (js/README.md)`);
    }
    line++;
  }
  // ?v= bumps: a changed js file must get a new ?v= on every page that loads it
  for (const f of changed.filter((x) => /^js\/[^/]+\.js$/.test(x))) {
    let wasThere = true; try { git('cat-file', '-e', `${base}:${f}`); } catch { wasThere = false; }
    if (!wasThere) continue; // new file: its tag is new too
    for (const p of pages) {
      const now = (scriptTags[p] || []).find((t) => t.file === f);
      if (!now) continue;
      let old = ''; try { old = git('show', `${base}:${p}`); } catch { continue; }
      const om = new RegExp(`<script\\b[^>]*src\\s*=\\s*["'](?:\\./)?${f.replace(/[.]/g, '\\.')}(?:\\?([^"']*))?["']`, 'i').exec(old);
      const oldV = om ? ((/(?:^|&)v=([^&]+)/.exec(om[1] || '') || [])[1] || '') : null;
      if (oldV !== null && oldV === now.v) err(p, now.line, `${f} changed but its ?v= is still ${now.v || '(none)'}: bump it (e.g. ?v=${new Date().toISOString().slice(0, 10).replace(/-/g, '')}a) so browsers and the iOS app load the new file`);
    }
  }
  // ?v= going backwards on any page = the page was probably edited from an old copy and undoes newer work
  // (happened with dafcd81 "contact us, ver2", fixed by 90c30a6)
  for (const p of pages) {
    if (!changed.includes(p)) continue;
    let old = ''; try { old = git('show', `${base}:${p}`); } catch { continue; }
    const oldV = {}; const re = /<script\b[^>]*\bsrc\s*=\s*["'](?:\.\/)?([^"'?]+)\?[^"']*?\bv=([^"'&]+)/gi; let m;
    while ((m = re.exec(old))) oldV[m[1]] = m[2];
    const back = (scriptTags[p] || []).filter((t) => t.v && oldV[t.file] && t.v < oldV[t.file]);
    for (const t of back) err(p, t.line, `${t.file}?v= went back from ${oldV[t.file]} to ${t.v}. Was ${p} edited from an old copy? That undoes newer changes`);
  }
  for (const f of changed) { try { const s = statSync(f).size; if (s > 1024 * 1024) warn(f, 1, `big file (${(s / 1048576).toFixed(1)} MB): it's published to yoodle.ca and shipped in the app`); } catch {} }
}

// ---- Report ----
const gh = !!process.env.GITHUB_ACTIONS;
const esc = (s) => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
for (const [list, kind] of [[errors, 'error'], [warnings, 'warning']]) for (const e of list) {
  if (gh) console.log(`::${kind} file=${e.file},line=${e.line || 1}::${esc(e.msg)}`);
  else console.log(`${kind.toUpperCase()} ${e.file}${e.line ? ':' + e.line : ''}  ${e.msg}`);
}
const summary = `Site checks: ${errors.length} error(s), ${warnings.length} warning(s)` + (base ? ` (compared with ${base.slice(0, 7)})` : ' (no base commit: ?v= and changed-line checks skipped)');
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) {
  const rows = [...errors.map((e) => ['❌', e]), ...warnings.map((e) => ['⚠️', e])].map(([i, e]) => `| ${i} | \`${e.file}${e.line ? ':' + e.line : ''}\` | ${e.msg.replace(/\|/g, '\\|')} |`);
  const out = `### ${summary}\n\n` + (rows.length ? '| | Where | What |\n|---|---|---|\n' + rows.join('\n') + '\n' : 'All good.\n');
  (await import('node:fs')).appendFileSync(process.env.GITHUB_STEP_SUMMARY, out);
}
process.exit(errors.length ? 1 : 0);
