import { drawerInput, type DrawerInput } from './schemas/shift-live.schema.ts';

export function drawerAttemptKey(employeeId: number) {
  return 'cafeinn:drawer-attempt:' + employeeId;
}

export function readDrawerAttempt(raw: string | null, employeeId: number): DrawerInput | null {
  if (raw === null) return null;
  try {
    const record = JSON.parse(raw);
    if (record?.employeeId !== employeeId) return null;
    const parsed = drawerInput.safeParse(record.input);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
