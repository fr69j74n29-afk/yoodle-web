// Cross-file global-name check (run by .github/workflows/checks.yml after npm ci in .github/ci).
// The js/ files are classic scripts that share ONE global scope (js/README.md). If two files declare the same
// top-level let/const/class name, or one uses let/const/class and another var/function, the browser throws
// "Identifier 'x' has already been declared" and the second file doesn't run at all. ESLint checks one file at a
// time, so it can't see this. Two top-level functions/vars with the same name don't throw: the later one silently
// replaces the earlier one. That's reported as a warning.
// Pages checked: every .html page, with the scripts it loads, in its own order (inline scripts included).
import { readFileSync, readdirSync } from 'node:fs';
import { parse } from 'espree';

const errors = [], warnings = [];
const pages = readdirSync('.').filter((f) => f.endsWith('.html'));
const lineOf = (t, i) => t.slice(0, i).split('\n').length;

function topLevel(code) {
  const ast = parse(code, { ecmaVersion: 2022, sourceType: 'script', loc: true });
  const out = [];
  for (const n of ast.body) {
    if (n.type === 'FunctionDeclaration' && n.id) out.push({ name: n.id.name, kind: 'function', line: n.loc.start.line });
    else if (n.type === 'ClassDeclaration' && n.id) out.push({ name: n.id.name, kind: 'class', line: n.loc.start.line });
    else if (n.type === 'VariableDeclaration') for (const d of n.declarations) for (const id of names(d.id)) out.push({ name: id, kind: n.kind, line: d.loc.start.line });
  }
  return out;
}
function names(p) {
  if (!p) return [];
  if (p.type === 'Identifier') return [p.name];
  if (p.type === 'ObjectPattern') return p.properties.flatMap((x) => names(x.value || x.argument));
  if (p.type === 'ArrayPattern') return p.elements.flatMap(names);
  if (p.type === 'RestElement') return names(p.argument);
  if (p.type === 'AssignmentPattern') return names(p.left);
  return [];
}

for (const page of pages) {
  const html = readFileSync(page, 'utf8');
  const seen = new Map(); // name -> {kind, where}
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    const attrs = m[1];
    const type = (/\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs) || [])[1] || '';
    if (type && !/javascript/i.test(type)) continue; // modules have their own scope; JSON-LD isn't code
    const src = (/\bsrc\s*=\s*["']([^"']+)["']/i.exec(attrs) || [])[1];
    let code, file, line0;
    if (src) {
      if (/^(https?:)?\/\//i.test(src)) continue;
      file = src.replace(/^\.?\//, '').split('?')[0];
      try { code = readFileSync(file, 'utf8'); } catch { continue; } // check-site.mjs reports missing files
      line0 = 0;
    } else { code = m[2]; file = page; line0 = lineOf(html, m.index + m[0].indexOf('>') + 1) - 1; }
    let decls;
    try { decls = topLevel(code); } catch { continue; } // check-site.mjs reports syntax errors
    for (const d of decls) {
      const where = `${file}:${line0 + d.line}`;
      const prev = seen.get(d.name);
      const lexical = (k) => k === 'let' || k === 'const' || k === 'class';
      if (prev && prev.file !== file) {
        if (lexical(d.kind) || lexical(prev.kind))
          errors.push({ file, line: line0 + d.line, msg: `"${d.name}" is declared at the top level in both ${prev.where} (${prev.kind}) and here (${d.kind}). On ${page} the browser stops this whole file with "Identifier '${d.name}' has already been declared"` });
        else warnings.push({ file, line: line0 + d.line, msg: `"${d.name}" (${d.kind}) is also defined in ${prev.where}; on ${page} this later one replaces it` });
      }
      if (!prev) seen.set(d.name, { kind: d.kind, where, file });
    }
  }
}

const dedupe = (l) => [...new Map(l.map((e) => [e.file + e.line + e.msg.split(' On ')[0], e])).values()];
const gh = !!process.env.GITHUB_ACTIONS;
const esc = (s) => String(s).replace(/%/g, '%25').replace(/\n/g, '%0A');
for (const [list, kind] of [[dedupe(errors), 'error'], [dedupe(warnings), 'warning']]) for (const e of list)
  console.log(gh ? `::${kind} file=${e.file},line=${e.line}::${esc(e.msg)}` : `${kind.toUpperCase()} ${e.file}:${e.line}  ${e.msg}`);
console.log(`Global names: ${dedupe(errors).length} error(s), ${dedupe(warnings).length} warning(s)`);
process.exit(errors.length ? 1 : 0);
