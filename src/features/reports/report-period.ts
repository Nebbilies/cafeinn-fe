import { z } from 'zod';

export const cafeTimeZone = 'Asia/Ho_Chi_Minh';
const instant = z.iso.datetime({ offset: true });
const minute = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const minTimestamp = 1_000;
const maxTimestamp = Date.parse('2038-01-19T03:14:07.000Z');

function supportedTimestamp(value: number) {
  return value >= minTimestamp && value <= maxTimestamp;
}

export function currentPeriod(now = new Date()) {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: cafeTimeZone }).format(now);
  return { from: today.slice(0, 7) + '-01T00:00', to: today + 'T23:59' };
}

export function periodParams(
  period: { from: string; to: string },
  { inclusiveEnd = false, maxDays, allowOpenRange = false }: {
    inclusiveEnd?: boolean; maxDays?: number; allowOpenRange?: boolean;
  } = {},
) {
  const params = new URLSearchParams();
  for (const boundary of ['from', 'to'] as const) {
    const value = period[boundary];
    if (value === '' && allowOpenRange) continue;
    if (!minute.test(value) || !instant.safeParse(value + ':00+07:00').success) return null;
  }
  const start = period.from ? Date.parse(period.from + ':00+07:00') : undefined;
  const end = period.to ? Date.parse(period.to + ':00+07:00') + 60_000 : undefined;
  if (start !== undefined) {
    if (!supportedTimestamp(start)) return null;
    params.set('from', period.from + ':00+07:00');
  }
  if (end !== undefined) {
    if (!supportedTimestamp(end - (inclusiveEnd ? 1 : 0))) return null;
    const localEnd = new Date(end - (inclusiveEnd ? 1 : 0) + 7 * 3_600_000).toISOString();
    params.set('to', localEnd.slice(0, inclusiveEnd ? 23 : 19) + '+07:00');
  }
  if (start !== undefined && end !== undefined) {
    const duration = end - start;
    if (duration <= 0 || (maxDays !== undefined && duration > maxDays * 86_400_000)) return null;
  }
  // The UI includes the selected end minute. Collections and audit use an
  // exclusive upper bound; operational metrics use an inclusive one.
  return params;
}
