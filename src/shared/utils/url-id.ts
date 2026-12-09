/**
 * A record id from the URL: a positive integer in plain decimal digits that a JavaScript number
 * holds exactly (≤ `Number.MAX_SAFE_INTEGER`). Anything else (none, zero, a sign, a fraction,
 * leading zeros, an unsafe size) is null.
 */
export function parsePositiveId(value: string | null): number | null {
  if (value === null || !/^[1-9]\d*$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) ? id : null;
}
