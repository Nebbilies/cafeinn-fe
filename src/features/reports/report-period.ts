export const cafeTimeZone = 'Asia/Ho_Chi_Minh';

export function currentPeriod(now = new Date()) {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: cafeTimeZone }).format(now);
  return { from: today.slice(0, 7) + '-01T00:00', to: today + 'T23:59' };
}

export function periodParams(period: { from: string; to: string }) {
  if (!period.from || !period.to || period.from > period.to) return null;
  return new URLSearchParams({
    from: period.from + ':00+07:00',
    to: period.to + ':59.999+07:00',
  });
}
