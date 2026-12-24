import { z } from 'zod';
import type { ShiftActor } from './shift-write.ts';

const storageKey = 'cafeinn:live-shifts:close-target';
const record = z.object({ scope: z.string(), shiftId: z.int().positive() });

// The server session ID survives a reload but changes on login. Older responses
// can use the existing login marker. A generation alone is local to this page.
function closeScope(actor: ShiftActor) {
  const session = actor.sessionId ? 'server:' + actor.sessionId
    : actor.loginMarker ? 'login:' + actor.loginMarker : 'page:' + actor.sessionGeneration;
  return actor.id + ':' + session;
}

export function readCloseTarget(actor: ShiftActor, storage?: Pick<Storage, 'getItem'>): number | null {
  try {
    const raw = (storage ?? sessionStorage).getItem(storageKey);
    const parsed = record.safeParse(raw === null ? null : JSON.parse(raw));
    return parsed.success && parsed.data.scope === closeScope(actor) ? parsed.data.shiftId : null;
  } catch {
    return null;
  }
}

export function rememberCloseTarget(actor: ShiftActor, shiftId: number | null, storage?: Pick<Storage, 'setItem' | 'removeItem'>) {
  try {
    const target = storage ?? sessionStorage;
    if (shiftId === null) target.removeItem(storageKey);
    else target.setItem(storageKey, JSON.stringify({ scope: closeScope(actor), shiftId }));
  } catch {
    // The mounted workspace still holds its own target.
  }
}
