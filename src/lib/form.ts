/** خطأ رسالته تتعرض للمستخدم زي ما هي */
export class UserError extends Error {}

const normalizeDigits = (s: string) =>
  s.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/٫/g, ".").replace(/[٬,]/g, "");

export function text(fd: FormData, name: string, label: string, opts: { optional?: boolean; max?: number } = {}) {
  const v = String(fd.get(name) ?? "").trim();
  if (!v && !opts.optional) throw new UserError(`اكتب ${label}`);
  if (v.length > (opts.max ?? 200)) throw new UserError(`${label} طويل زيادة عن اللازم`);
  return v;
}
export function int(fd: FormData, name: string, label: string, opts: { min?: number; max?: number } = {}) {
  const raw = normalizeDigits(String(fd.get(name) ?? "").trim());
  const n = Number(raw);
  const min = opts.min ?? 0, max = opts.max ?? 1_000_000;
  if (raw === "" || !Number.isInteger(n) || n < min || n > max) throw new UserError(`${label}: اكتب رقم صحيح من ${min} إلى ${max}`);
  return n;
}
export function optInt(fd: FormData, name: string, label: string, opts: { min?: number; max?: number } = {}) {
  return String(fd.get(name) ?? "").trim() === "" ? null : int(fd, name, label, opts);
}
/** جنيه ← قرش */
export function money(fd: FormData, name: string, label: string, opts: { min?: number } = {}) {
  const raw = normalizeDigits(String(fd.get(name) ?? "").trim());
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(raw)) throw new UserError(`${label}: اكتب مبلغ صحيح`);
  const v = Math.round(Number(raw) * 100);
  if (v < (opts.min ?? 0)) throw new UserError(`${label} لازم يكون أكبر من صفر`);
  return v;
}
export function oneOf<T extends string>(fd: FormData, name: string, label: string, values: readonly T[]): T {
  const v = String(fd.get(name) ?? "") as T;
  if (!values.includes(v)) throw new UserError(`اختار ${label}`);
  return v;
}
export function isDay(v: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
}
export function dayField(fd: FormData, name: string, label: string) {
  const v = String(fd.get(name) ?? "");
  if (!isDay(v)) throw new UserError(`اختار ${label}`);
  return v;
}
export function optDay(fd: FormData, name: string, label: string) {
  return fd.get(name) ? dayField(fd, name, label) : null;
}
export function timeField(fd: FormData, name: string, label: string) {
  const v = String(fd.get(name) ?? "").slice(0, 5);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw new UserError(`اكتب ${label}`);
  return v;
}
export function phone(fd: FormData, name = "phone") {
  const v = normalizeDigits(String(fd.get(name) ?? "")).replace(/[\s-]/g, "");
  if (!v) return "";
  if (!/^\+?\d{7,15}$/.test(v)) throw new UserError("رقم التليفون مش صحيح");
  return v;
}
/** قائمة مفصولة بفواصل */
export function list(fd: FormData, name: string, label: string) {
  const items = [...new Set(String(fd.get(name) ?? "").split(/[،,\n]/).map((s) => s.trim()).filter(Boolean))];
  if (!items.length) throw new UserError(`اكتب ${label}`);
  if (items.length > 30 || items.some((i) => i.length > 30)) throw new UserError(`${label}: القائمة طويلة زيادة`);
  return items;
}
