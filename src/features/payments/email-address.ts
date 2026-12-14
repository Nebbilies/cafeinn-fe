/**
 * R6: an address shaped `local@domain.tld`: no whitespace, exactly one `@` with text before it, and
 * a dot inside the domain with text on both sides. The same rule as before, checked with string
 * scans instead of a backtracking regular expression, so any input is answered in linear time.
 * BH06's form and the fixture store share it; the backend remains the authority.
 */
export function isEmailAddress(value: string): boolean {
  if (/\s/.test(value)) return false;
  const at = value.indexOf('@');
  if (at <= 0 || at !== value.lastIndexOf('@')) return false;
  const domain = value.slice(at + 1);
  const dot = domain.indexOf('.', 1);
  return dot > 0 && dot < domain.length - 1;
}
