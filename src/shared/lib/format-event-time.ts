const timeZone = 'Asia/Ho_Chi_Minh';

export function formatEventRange(startsAt: string, endsAt: string, language: string) {
  const locale = language === 'en' ? 'en-GB' : 'vi-VN';
  const date = new Intl.DateTimeFormat(locale, { timeZone, day: '2-digit', month: '2-digit', year: 'numeric' });
  const time = new Intl.DateTimeFormat(locale, { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  return {
    startDate: date.format(start),
    endDate: date.format(end),
    startTime: time.format(start),
    endTime: time.format(end),
  };
}

export function formatEventRange(startsAt: string, endsAt: string, language: string) {
  const locale = language === 'en' ? 'en-GB' : 'vi-VN';
  const date = new Intl.DateTimeFormat(locale, { timeZone, day: '2-digit', month: '2-digit', year: 'numeric' });
  const time = new Intl.DateTimeFormat(locale, { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  return {
    startDate: date.format(start),
    endDate: date.format(end),
    startTime: time.format(start),
    endTime: time.format(end),
  };
}
