// Loads the site's real js/ files into a sandbox so unit tests can call their functions.
// The files are classic browser scripts that share one global scope (js/README.md), so this runs them in one
// vm context, in the order given, with a stand-in page: every DOM call returns a harmless dummy element.
// Only for testing pure logic (no page, no Supabase): anything that needs the real page belongs in the smoke test.
//
//   const yd = load(['core-config.js', 'core-ui.js']);   // paths relative to js/
//   yd.esc('<b>')                                        // any top-level function or const by name
//   load([...], { now: '2026-11-29T12:00:00-05:00' })     // freeze Date.now() / new Date() for date rules
//   load([...], { setup: ctx => { ctx.sb = fakeSupabase; } }) // add or replace globals before the files run
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Dates and times are checked as a Toronto member would see them, on any machine (CI runs in UTC)
process.env.TZ = 'America/Toronto';

const JS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'js');

// A do-nothing element: any property is another dummy, any call returns a dummy.
function dummy() {
  const fn = function () { return proxy; };
  const proxy = new Proxy(fn, {
    get(_, k) {
      if (k === Symbol.toPrimitive) return () => '';
      if (k === 'length') return 0;
      if (k === Symbol.iterator) return function* () {};
      if (k === 'then') return undefined; // not a promise
      return proxy;
    },
    set() { return true; },
    apply() { return proxy; },
  });
  return proxy;
}

export function load(files, opts = {}) {
  const store = new Map();
  const localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), clear: () => store.clear() };
  const el = dummy();
  const document = {
    getElementById: () => el, querySelector: () => el, querySelectorAll: () => [], createElement: () => dummy(),
    addEventListener() {}, removeEventListener() {}, body: el, head: el, documentElement: el,
    visibilityState: 'visible', cookie: '',
  };
  const ctx = {
    console: opts.quiet === false ? console : { log() {}, warn() {}, error() {}, info() {} },
    document, localStorage, sessionStorage: localStorage,
    navigator: { language: 'en-CA', languages: ['en-CA'], userAgent: 'node-test', onLine: true },
    location: { href: 'https://yoodle.ca/', origin: 'https://yoodle.ca', protocol: 'https:', host: 'yoodle.ca', pathname: '/', search: '', hash: '' },
    history: { replaceState() {}, pushState() {} },
    matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
    addEventListener() {}, removeEventListener() {},
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    requestAnimationFrame: () => 0, fetch: async () => ({ ok: false, json: async () => ({}) }),
    URL, URLSearchParams, TextEncoder, crypto: globalThis.crypto, Intl,
  };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  if (opts.setup) opts.setup(ctx);
  vm.createContext(ctx);
  if (opts.now) {
    // Freeze the clock for date rules: Date.now() and new Date() (no args) return this moment
    vm.runInContext(`(() => { const T = ${JSON.stringify(new Date(opts.now).getTime())}; const D = Date;
      class FD extends D { constructor(...a) { super(...(a.length ? a : [T])); } static now() { return T; } }
      globalThis.Date = FD; })();`, ctx);
  }
  for (const f of files) vm.runInContext(readFileSync(join(JS, f), 'utf8'), ctx, { filename: 'js/' + f });
  // Top-level let/const/class aren't properties of the global object, so look names up by evaluating them
  return new Proxy({}, { get: (_, name) => vm.runInContext(String(name), ctx) });
}
