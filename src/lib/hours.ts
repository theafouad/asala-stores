/** مواعيد المحل: 0 الأحد … 6 السبت. النهاية قبل البداية = بعد نص الليل */
export type DayHours = { start: string; end: string };
export const DEFAULT_HOURS: DayHours[] = Array.from({ length: 7 }, (_, d) => (d === 5 ? { start: "15:00", end: "23:00" } : { start: "10:30", end: d === 4 ? "23:00" : "22:30" }));

export const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const lengthOf = (h: DayHours) => { const n = toMin(h.end) - toMin(h.start); return n > 0 ? n : n + 1440; };
export const dowOf = (day: string) => new Date(day + "T00:00:00Z").getUTCDay();
export function shiftFor(e: { followShop: boolean; shiftStart: string; shiftEnd: string }, day: string, hours: DayHours[]): DayHours {
  return e.followShop ? hours[dowOf(day)] : { start: e.shiftStart.slice(0, 5), end: e.shiftEnd.slice(0, 5) };
}
