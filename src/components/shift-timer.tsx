"use client";
import { useEffect, useState } from "react";
import { lengthOf, toMin, type DayHours } from "@/lib/hours";

const cairo = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", weekday: "short", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const hms = (s: number) => `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${String(Math.floor(s) % 60).padStart(2, "0")}`;
const label = (t: string) => { const h = Number(t.slice(0, 2)), m = t.slice(3, 5); return `${h % 12 || 12}${m === "00" ? "" : `:${m}`} ${h < 12 ? "ص" : "م"}`; };
function useNow() {
  const [now, set] = useState<number | null>(null); // فاضي على السيرفر عشان الساعة ماتختلفش
  useEffect(() => { set(Date.now()); const id = setInterval(() => set(Date.now()), 1000); return () => clearInterval(id); }, []);
  return now;
}
/** باقي قد إيه على القفل. بعد الميعاد بيعد وقت إضافي لو فيه زبون في الآخر، ومابيقفلش حاجة. */
export function shiftState(hours: DayHours[], now: number) {
  const p = Object.fromEntries(cairo.formatToParts(now).map((x) => [x.type, x.value])), dow = DAYS.indexOf(p.weekday), sec = Number(p.hour) * 3600 + Number(p.minute) * 60 + Number(p.second);
  const span = (d: number) => { const s = toMin(hours[d].start) * 60; return { s, e: s + lengthOf(hours[d]) * 60 }; };
  const y = span((dow + 6) % 7), t = span(dow);
  // بعد نص الليل بساعتين لسه تبع وردية امبارح لو كانت قافلة متأخر
  if (sec + 86400 < y.e + 2 * 3600) return { at: sec + 86400 - y.s, len: y.e - y.s, start: hours[(dow + 6) % 7].start, end: hours[(dow + 6) % 7].end };
  return { at: sec - t.s, len: t.e - t.s, start: hours[dow].start, end: hours[dow].end };
}
export function ShiftTimer({ hours, since }: { hours: DayHours[]; since: number | null }) {
  const now = useNow();
  if (now === null) return <div className="h-[4.1rem]" />;
  const { at, len, start, end } = shiftState(hours, now), left = len - at;
  const [title, value, tone] = at < 0 ? ["المحل بيفتح", label(start), ""] : left > 0 ? [`القفل ${label(end)}، باقي`, hms(left), left <= 1800 ? "text-[#f2c230]" : ""] : left > -3 * 3600 ? ["وقت إضافي بعد القفل", `+${hms(-left)}`, "text-[#f2c230]"] : ["المحل قفل", label(end), ""];
  return (
    <div className="px-3 py-1.5 text-[.85rem] text-[#d9b9c8]" role="timer" aria-label={`${title} ${value}`}>
      <div className="flex items-baseline justify-between gap-2"><span>{title}</span><b className={`n font-head text-base font-semibold ${tone || "text-white"}`} dir="ltr">{value}</b></div>
      <div className="mt-1 h-1 overflow-hidden rounded-full bg-[#ffffff26]"><div className="h-full bg-[#f2c230]" style={{ width: `${Math.min(100, Math.max(0, (at / len) * 100))}%` }} /></div>
      {since !== null && <div className="mt-1 flex justify-between"><span>انت شغال من</span><span className="n" dir="ltr">{hms(Math.max(0, (now - since) / 1000))}</span></div>}
    </div>
  );
}
export function Worked({ from, to, live }: { from: number; to: number | null; live: boolean }) {
  const now = useNow(), end = to ?? (live ? now : null);
  return end === null ? null : <span dir="ltr">{hms(Math.max(0, (end - from) / 1000)).replace(/:\d\d$/, to ? "" : "$&")}</span>;
}
