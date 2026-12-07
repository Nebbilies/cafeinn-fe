// Clock times of orders in Vietnam time (Asia/Ho_Chi_Minh), whatever the device time zone.

const clockFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

/** "20:42" or, with seconds, "20:42:00". */
export function vietnamClock(instant: string | number | Date, withSeconds = false): string {
  const parts = Object.fromEntries(clockFormatter.formatToParts(new Date(instant)).map((part) => [part.type, part.value]));
  return withSeconds ? `${parts.hour}:${parts.minute}:${parts.second}` : `${parts.hour}:${parts.minute}`;
}
