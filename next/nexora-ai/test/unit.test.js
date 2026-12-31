import test from 'node:test';
import assert from 'node:assert';
import { markdown, highlight } from '../public/js/markdown.js';
import { checkFile, rateLimit, str } from '../lib/http.js';
import { parseTrendsRss, parseJson } from '../lib/providers.js';

test('markdown escapes HTML and blocks script links', () => {
  const out = markdown('<img src=x onerror=alert(1)> [a](javascript:alert(1)) [q](https://a.com/"onmouseover="x)\n```\n<script>\n```');
  assert.ok(!/<img|<script|href="javascript|"onmouseover=/.test(out));
});
test('highlighter keeps text intact', () => {
  const src = 'const u = "http://x.com"; // hi';
  const text = highlight(src).replace(/<[^>]+>/g, '').replace(/&quot;/g, '"');
  assert.equal(text, src);
});
test('uploads are checked by content', () => {
  assert.equal(checkFile({ name: 'a.exe', data: Buffer.from('89504e470d0a', 'hex').toString('base64') }).mime, 'image/png');
  assert.throws(() => checkFile({ name: 'a.png', data: Buffer.from([0, 1, 2, 3]).toString('base64') }));
});
test('rate limit and validation', () => {
  rateLimit('k', 1);
  assert.throws(() => rateLimit('k', 1), /Too many/);
  assert.throws(() => str('', 'x', 5));
});
test('parsers', () => {
  assert.equal(parseTrendsRss('<item><title>A &amp; B</title></item>')[0].title, 'A & B');
  assert.deepEqual(parseJson('```json\n{"a":1}\n```'), { a: 1 });
});
