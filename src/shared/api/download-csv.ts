export async function prepareCsvDownload(blob: Blob): Promise<Blob> {
  const prefix = new Uint8Array(await blob.slice(0, 3).arrayBuffer());
  if (prefix[0] === 0xef && prefix[1] === 0xbb && prefix[2] === 0xbf) return blob;
  return new Blob(['\uFEFF', blob], { type: 'text/csv;charset=utf-8' });
}

export async function downloadCsv(blob: Blob, filename: string, isCurrent: () => boolean = () => true) {
  const prepared = await prepareCsvDownload(blob);
  // Preparing the BOM is asynchronous: recheck access immediately before download.
  if (!isCurrent()) return;
  const link = document.createElement('a');
  const url = URL.createObjectURL(prepared);
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
