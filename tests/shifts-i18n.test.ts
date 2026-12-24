import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const view = await import('../src/features/shifts/shift-view.ts');
const { shiftErrorCodes, shiftErrorKey } = await import('../src/features/shifts/api/shifts.queries.ts');
const { ShiftError } = await import('../src/features/shifts/api/shift-error.ts');
const { backlogEntrySchema, backlogKindSchema } = await import('../src/features/shifts/schemas/shift.schema.ts');

type Tree = { [key: string]: string | Tree };
const load = (locale: string): Tree => JSON.parse(readFileSync(new URL(`../src/shared/i18n/locales/${locale}/shifts.json`, import.meta.url), 'utf8'));

function leaves(tree: Tree, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    if (typeof value === 'string') out.set(`${prefix}${key}`, value);
    else for (const [child, text] of leaves(value, `${prefix}${key}.`)) out.set(child, text);
  }
  return out;
}
const vi = leaves(load('vi'));
const en = leaves(load('en'));
const placeholders = (text: string) => [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((match) => match[1]).sort();
const assertKey = (key: string) => {
  assert.ok(vi.has(key), `vi is missing ${key}`);
  assert.ok(en.has(key), `en is missing ${key}`);
};

test('Vietnamese and English define the same shift keys with the same placeholders', () => {
  assert.deepEqual([...vi.keys()].sort(), [...en.keys()].sort());
  for (const [key, text] of vi) {
    assert.deepEqual(placeholders(text), placeholders(en.get(key)!), `placeholders differ for ${key}`);
    if (key !== 'live.orderWork' && key !== 'live.rentalWork') {
      assert.ok(!text.includes('·') && !en.get(key)!.includes('·'), `middle dot in ${key}`);
    }
    assert.ok(text.trim() && en.get(key)!.trim(), `${key} is empty`);
  }
});

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

test('every literal key the shifts feature translates exists in both languages', () => {
  const used = new Set<string>();
  for (const file of files(fileURLToPath(new URL('../src/features/shifts/', import.meta.url)))) {
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(/\bt\(\s*'([A-Za-z][\w.]*)'/g)) used.add(match[1]);
    for (const match of source.matchAll(/Key: '([A-Za-z][\w.]*)'/g)) used.add(match[1]);
  }
  assert.ok(used.size > 35, `only ${used.size} keys found`);
  used.forEach(assertKey);
});

test('every kind, state and error code has a text in both languages', () => {
  for (const kind of backlogKindSchema.options) assertKey(view.backlogKindKey(kind));
  for (const option of backlogEntrySchema.options) {
    const { kind, state } = option.shape;
    for (const value of state.options) assertKey(view.backlogStateKey({ kind: kind.value, state: value } as never));
  }
  for (const code of [...shiftErrorCodes, 'UNKNOWN_CODE']) assertKey(shiftErrorKey(new ShiftError(409, code)));
  for (const key of [view.explanationError(''), view.explanationError('x'.repeat(256))]) assertKey(key!);
});


test('live Vietnamese text preserves UTF-8 accents and both locale handover rows use middle dots', () => {
  for (const [key, value] of vi) {
    if (key.startsWith('live.')) assert.doesNotMatch(value, /[?�]/, key);
  }
  assert.equal(vi.get('live.forbidden'), 'Bạn không có quyền quản lý ca.');
  assert.equal(vi.get('live.orderWork'), 'Đã thu {{collected}} · Còn thu {{remaining}} · Còn chế biến {{units}}');
  assert.equal(vi.get('live.rentalWork'), 'Đã thu {{collected}} · Còn thu {{remaining}}');
  assert.equal(en.get('live.orderWork'), 'Collected {{collected}} · Due {{remaining}} · Preparation {{units}}');
  assert.equal(en.get('live.rentalWork'), 'Collected {{collected}} · Due {{remaining}}');
});
