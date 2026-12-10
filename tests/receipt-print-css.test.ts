import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// R5, D14: the print stylesheet. A browser drops an invalid `@page` declaration without a word,
// so the page size is checked here against the CSS Paged Media grammar.
const css = readFileSync(new URL('../src/features/payments/components/receipt-print.module.css', import.meta.url), 'utf8');

const length = String.raw`\d+(?:\.\d+)?(?:mm|cm|in|pt|pc|px|q)`;
const pageSize = String.raw`(?:a5|a4|a3|b5|b4|jis-b5|jis-b4|letter|legal|ledger)`;
const validSize = new RegExp(String.raw`^(?:auto|${length}(?: ${length})?|(?:${pageSize})(?: (?:portrait|landscape))?|(?:portrait|landscape)(?: ${pageSize})?)$`, 'i');

test('R5: the receipt @page size is valid CSS and the receipt keeps the 72 mm printable width', () => {
  const page = /@page\s*\{([^}]*)\}/.exec(css);
  assert.ok(page, 'the stylesheet has an @page rule');
  const size = /(?:^|;)\s*size:\s*([^;]+?)\s*(?:;|$)/.exec(page[1]);
  assert.ok(size, 'the @page rule sets a size');
  assert.match(size[1], validSize);
  assert.match(css, /\.printCopy\s*\{[^}]*width:\s*72mm/);
});
