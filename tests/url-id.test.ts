import assert from 'node:assert/strict';
import test from 'node:test';

const { parsePositiveId } = await import('../src/shared/utils/url-id.ts');

test('a URL id is any positive safe integer in plain digits', () => {
  for (const [value, id] of [['1', 1], ['12', 12], ['1234567890', 1_234_567_890], [String(Number.MAX_SAFE_INTEGER), Number.MAX_SAFE_INTEGER]] as const) {
    assert.equal(parsePositiveId(value), id, value);
  }
  for (const value of [null, '', '0', '-1', '+1', '01', '1.5', '1e3', ' 1', 'abc', '9007199254740992', '99999999999999999999']) {
    assert.equal(parsePositiveId(value), null, String(value));
  }
});
