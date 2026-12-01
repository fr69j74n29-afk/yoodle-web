// Escaping: what stops a member's text (name, job title, message) from running as code on someone else's screen.
// esc()     → for text inside HTML and "double-quoted" attributes
// escJs()   → for text inside onclick="doThing('…')" (a JS string inside an HTML attribute)
// linkify() → turns links in already-escaped text into <a> tags
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { load } from '../load.mjs';

const yd = load(['core-config.js', 'core-ui.js']);

// Names and messages people could really type, including attacks
const NASTY = [
  "O'Brien",
  'Say "hi"',
  'back\\slash',
  'two\nlines',
  '</script><img src=x onerror=alert(1)>',
  "'); alert(1); ('",
  '"><svg onload=alert(1)>',
  '&lt;not a tag&gt;',
  'émilie 🏡',
];

// What the browser does with an attribute value: decode the entities esc() produces
const htmlDecode = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

test('esc: turns the HTML special characters into entities', () => {
  assert.equal(yd.esc('<b>&"x"</b>'), '&lt;b&gt;&amp;&quot;x&quot;&lt;/b&gt;');
  assert.equal(yd.esc('&lt;'), '&amp;lt;', '& is escaped first, so existing entities show as typed');
  assert.equal(yd.esc(42), '42');
});

test('esc: text can never close a double-quoted attribute or open a tag', () => {
  for (const s of NASTY) {
    const out = yd.esc(s);
    assert.ok(!out.includes('"') && !out.includes('<') && !out.includes('>'), `unsafe output for ${JSON.stringify(s)}: ${out}`);
    assert.equal(htmlDecode(out), String(s), 'the member still sees exactly what they typed');
  }
});

test("esc: leaves ' alone, so it must not be used inside '…' (that's what escJs is for)", () => {
  assert.equal(yd.esc("O'Brien"), "O'Brien");
});

test('escJs: any name passed through onclick="f(\'…\')" arrives unchanged and runs no code', () => {
  for (const name of NASTY) {
    const attr = `pick('${yd.escJs(name)}')`;                 // as written in the HTML
    assert.ok(!attr.includes('"'), 'cannot close the onclick="…" attribute');
    const js = htmlDecode(attr);                             // what the browser runs on click
    const got = [];
    vm.runInNewContext(js, { pick: (x) => got.push(x), alert: () => assert.fail(`code ran for ${JSON.stringify(name)}`) });
    assert.deepEqual(got, [name], `round trip failed for ${JSON.stringify(name)}`);
  }
});

test('linkify: links http, https and www (www gets https://)', () => {
  const out = yd.linkify(yd.esc('see https://yoodle.ca/faq and www.example.com/a'));
  assert.match(out, /<a href="https:\/\/yoodle\.ca\/faq"/);
  assert.match(out, /<a href="https:\/\/www\.example\.com\/a"/);
});

test('linkify: keeps query strings (escaped &amp;) in one link', () => {
  const out = yd.linkify(yd.esc('https://x.com/?a=1&b=2'));
  assert.match(out, /href="https:\/\/x\.com\/\?a=1&amp;b=2"/);
});

test('linkify: never links javascript: or data: URLs', () => {
  for (const s of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<script>alert(1)</script>']) {
    assert.ok(!/<a /.test(yd.linkify(yd.esc(s))), `linked ${s}`);
  }
});

test("linkify: a link can't break out of its href (quotes and tags stay escaped)", () => {
  for (const s of ['https://x.com/"onmouseover="alert(1)', 'https://x.com/<script>alert(1)</script>', "https://x.com/'onclick='alert(1)"]) {
    const out = yd.linkify(yd.esc(s));
    const hrefs = [...out.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
    for (const h of hrefs) assert.ok(!/[<>"]/.test(h), `href broke out for ${s}: ${h}`);
    assert.ok(!out.includes('<script'), `live script tag in ${out}`);
    assert.ok(!/<a [^>]*\son\w+=/i.test(out), `event handler inside the <a> tag in ${out}`);
  }
});
