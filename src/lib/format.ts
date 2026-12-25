export const TZ = "Africa/Cairo";
const L = "ar-EG-u-nu-latn";
const money0 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const money2 = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const num = (n: number) => money0.format(n);
/** قرش ← نص بالجنيه */
export const amount = (p: number) => (p % 100 === 0 ? money0 : money2).format(p / 100);
export const egp = (p: number) => `${p < 0 ? "\u200e-" : ""}${amount(Math.abs(p))} ج.م`;
/** من غير كسور، للأرقام الكبيرة */
export const egpRound = (p: number) => `${p < 0 ? "\u200e-" : ""}${money0.format(Math.abs(p) / 100)} ج.م`;
export const pct = (n: number) => `${Math.round(n * 10) / 10}%`;

const dtf = new Intl.DateTimeFormat(L, { timeZone: TZ, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const tf = new Intl.DateTimeFormat(L, { timeZone: TZ, hour: "numeric", minute: "2-digit" });
const df = new Intl.DateTimeFormat(L, { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
const dsf = new Intl.DateTimeFormat(L, { timeZone: "UTC", day: "numeric", month: "short" });
const wf = new Intl.DateTimeFormat(L, { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
const mf = new Intl.DateTimeFormat(L, { timeZone: "UTC", month: "long", year: "numeric" });
const iso = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const hm = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });

export const dateTime = (d: Date) => dtf.format(d);
export const clock = (d: Date) => tf.format(d);
export const clock24 = (d: Date) => hm.format(d);
/** أيام بصيغة YYYY-MM-DD */
export const day = (s: string) => df.format(new Date(s + "T00:00:00Z"));
export const dayShort = (s: string) => dsf.format(new Date(s + "T00:00:00Z"));
export const dayLong = (s: string) => wf.format(new Date(s + "T00:00:00Z"));
export const monthName = (m: string) => mf.format(new Date(m + "-01T00:00:00Z"));
export const today = () => iso.format(new Date());
export const addDays = (s: string, n: number) => {
  const d = new Date(s + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const minutes = (m: number) => (m < 60 ? `${m} د` : `${Math.floor(m / 60)} س${m % 60 ? ` ${m % 60} د` : ""}`);

export const WEEKDAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
export const PAYMENTS = { cash: "كاش", card: "فيزا", instapay: "إنستاباي", wallet: "محفظة" } as const;
export const LEAVE_TYPES = { annual: "سنوية", casual: "عارضة", sick: "مرضية", unpaid: "بدون مرتب" } as const;
export const LEAVE_STATUS = { pending: "مستنية الرد", approved: "موافق عليها", rejected: "مرفوضة" } as const;
export const ENTRY_TYPES = { bonus: "مكافأة", deduction: "خصم", advance: "سلفة" } as const;
export const MOVEMENTS = { receive: "استلام", sale: "بيع", return: "مرتجع", transfer: "نقل", adjust: "جرد", supplier_return: "مرتجع لمورد" } as const;
export const SUPPLIER_ENTRIES = { opening: "رصيد افتتاحي", purchase: "فاتورة شراء", return: "مرتجع للمورد", payment: "دفعة" } as const;

/** رقم المستند: فواتير جهاز 3 بتتكتب 3/125، وفواتير الويب 125 */
export const docNo = (id: number) => (id >= 10_000_000 ? `${Math.floor(id / 10_000_000)}/${id % 10_000_000}` : String(id));
export const parseDocNo = (s: string) => { const m = s.match(/^(?:(\d{1,3})[-/])?(\d{1,9})$/); const n = m ? Number(m[1] ?? 0) * 10_000_000 + Number(m[2]) : 0; return n < 2 ** 31 ? n : 0; };
export const CUSTOMER_ENTRIES = { opening: "رصيد افتتاحي", sale: "فاتورة آجل", refund: "مرتجع", payment: "دفعة" } as const;
/** 22:30 ← 10:30 م */
export const hour = (t: string) => { const h = Number(t.slice(0, 2)), m = t.slice(3, 5); return `${h % 12 || 12}${m === "00" ? "" : `:${m}`} ${h < 12 ? "ص" : "م"}`; };
