import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareCsvDownload } from '../src/shared/api/download-csv.ts';

test('CSV downloads add the UTF-8 BOM missing from backend exports without changing data bytes', async () => {
  const bytes = Buffer.from('"employee_name","amount"\r\n"Nguyễn Minh",9007199254740993\r\n', 'utf8');
  const download = await prepareCsvDownload(new Blob([bytes], { type: 'text/csv;charset=utf-8' }));
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), bytes]));
});

test('a backend CSV with a BOM is preserved without a duplicate marker', async () => {
  const bytes = Buffer.from('\uFEFF"name"\r\n"Nguyễn Minh"\r\n', 'utf8');
  const source = new Blob([bytes], { type: 'text/csv;charset=utf-8' });
  const download = await prepareCsvDownload(source);
  assert.equal(download, source);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), bytes);
});
