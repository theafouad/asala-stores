import { eq, sql } from "drizzle-orm";
import { db, rows } from "@/db";
import * as t from "@/db/schema";
import { internalBarcode } from "@/lib/barcode";
import { clean, cleanSize, makeSku, norm, styleCode, STYLE_RE } from "@/lib/coding";
import { isDay, UserError } from "@/lib/form";
import { addDays, today, WEEKDAYS } from "@/lib/format";
import { can, type CurrentUser, type Permission } from "@/lib/permissions";
import { writeXlsx, type Cell, type Column, type OutSheet, type SheetData } from "@/lib/xlsx";
import { createCategoryRow, newIds, resolveColors, resolveSizes } from "./coding";
import { audit } from "./core";
import { assertOwns, shelfOwners } from "./nodes";
import { setOpening } from "./suppliers";

/* ---------- تعريف الشيت القياسي ---------- */
type Col = Column & { key: string };
type Def = { key: "suppliers" | "customers" | "shelves" | "items" | "balances" | "employees"; name: string; needs: Permission[]; columns: Col[] };
export const SHEETS: Def[] = [
  { key: "suppliers", name: "الموردين", needs: ["suppliers.manage"], columns: [
    { key: "name", title: "اسم المورد", width: 28, required: true },
    { key: "code", title: "كود المورد", width: 14, help: "اختياري. لو سبته فاضي النظام يولّده: SUP-001" },
    { key: "contact", title: "الشخص المسؤول", width: 20 }, { key: "phone", title: "التليفون", width: 16 }, { key: "address", title: "العنوان", width: 30 },
    { key: "taxNo", title: "الرقم الضريبي", width: 18 },
    { key: "opening", title: "رصيد افتتاحي", width: 15, format: "money", help: "المبلغ اللي علينا للمورد قبل بداية النظام، بالجنيه. بيتسجل مرة واحدة بس" },
    { key: "notes", title: "ملاحظات", width: 30 }, { key: "legacy", title: "الكود القديم", width: 14, help: "كوده في البرنامج القديم، للربط بس" }] },
  { key: "customers", name: "العملاء", needs: ["customers.manage"], columns: [
    { key: "name", title: "اسم العميل", width: 28, required: true },
    { key: "phone", title: "التليفون", width: 16, help: "التليفون هو اللي بيميز العميل. نفس الرقم = نفس العميل" },
    { key: "opening", title: "رصيد افتتاحي", width: 15, format: "money", help: "الفلوس اللي على العميل لينا قبل بداية النظام. بيتسجل مرة واحدة بس" }, { key: "notes", title: "ملاحظات", width: 40 }, { key: "legacy", title: "الكود القديم", width: 14, help: "كوده في البرنامج القديم، للربط بس" }] },
  { key: "shelves", name: "الرفوف", needs: ["stock.manage"], columns: [
    { key: "location", title: "المكان", width: 18, required: true, list: "الأماكن", help: "المحل أو المخزن. المكان الجديد بيتضاف لوحده" },
    { key: "branch", title: "الفرع", width: 18, list: "الفروع", help: "الفرع اللي المكان تبعه. لو فاضي = أول فرع. الفرع الجديد بيتضاف لوحده" },
    { key: "rack", title: "الاستاند", width: 12, required: true, help: "حرف أو كلمة إنجليزي قصيرة، زي A" },
    { key: "level", title: "الدور", width: 10, required: true, format: "int" }, { key: "slot", title: "الخانة", width: 10, required: true, format: "int" },
    { key: "capacity", title: "السعة", width: 10, format: "int", help: "عدد القطع. لو فاضي = 90" }] },
  { key: "items", name: "الأصناف", needs: ["products.manage", "stock.manage"], columns: [
    { key: "name", title: "اسم المنتج", width: 28, required: true, help: "كل مقاس ولون في صف لوحده. كرر اسم المنتج في كل صفوفه" },
    { key: "category", title: "القسم", width: 16, required: true, list: "الأقسام", help: "القسم الجديد بيتضاف لوحده" },
    { key: "size", title: "المقاس", width: 12, required: true, list: "المقاسات" }, { key: "color", title: "اللون", width: 12, required: true, list: "الألوان" },
    { key: "price", title: "سعر البيع", width: 12, required: true, format: "money" }, { key: "cost", title: "التكلفة", width: 12, format: "money" },
    { key: "minStock", title: "حد التنبيه", width: 11, format: "int", help: "ينبهك لما المقاس يوصل للعدد ده. لو فاضي = 3" },
    { key: "barcode", title: "الباركود", width: 18, help: "باركود المصنع لو موجود. لو فاضي النظام يولّد باركود" },
    { key: "shelf", title: "الرف", width: 12, list: "الرفوف", help: "كود الرف زي A-1-2. لازم يكون موجود في النظام أو في شيت الرفوف" },
    { key: "qty", title: "الكمية الافتتاحية", width: 15, format: "int", help: "رصيد أول المدة. بيتسجل للصنف اللي مالوش أي حركة قبل كده بس" },
    { key: "supplier", title: "المورد", width: 22, list: "الموردين" }, { key: "supplierRef", title: "كود المورد للصنف", width: 16 },
    { key: "style", title: "كود الموديل", width: 15, help: "اختياري. لو سبته فاضي النظام يولّده: BRA-0001" }, { key: "legacy", title: "الكود القديم", width: 14, help: "كود الصنف في البرنامج القديم، عشان نربط بيه الأرصدة والفواتير القديمة" }] },
  { key: "balances", name: "الأرصدة", needs: ["products.manage", "stock.manage"], columns: [
    { key: "item", title: "الصنف", width: 24, required: true, help: "الباركود، أو كود الصنف، أو الكود القديم" },
    { key: "location", title: "المكان", width: 18, required: true, list: "الأماكن", help: "المحل أو المخزن. المكان الجديد بيتضاف كفرع لوحده" },
    { key: "shelf", title: "الرف", width: 12, list: "الرفوف", help: "اختياري. لو فاضي بيتحط على أول رف في المكان" },
    { key: "qty", title: "الكمية", width: 12, required: true, format: "int", help: "بتتسجل مرة واحدة للصنف في كل مكان. بعدها استخدم الجرد" }] },
  { key: "employees", name: "العمال", needs: ["hr.manage", "payroll.manage"], columns: [
    { key: "name", title: "اسم العامل", width: 26, required: true }, { key: "jobTitle", title: "الوظيفة", width: 18, required: true }, { key: "phone", title: "التليفون", width: 16 },
    { key: "salary", title: "المرتب الشهري", width: 14, required: true, format: "money" },
    { key: "hireDate", title: "تاريخ التعيين", width: 15, required: true, format: "date", help: "زي 2024-05-20" },
    { key: "shiftStart", title: "بداية الوردية", width: 13, help: "بنظام 24 ساعة، زي 10:00. لو فاضي = 10:00" }, { key: "shiftEnd", title: "نهاية الوردية", width: 13, help: "زي 19:00. لو فاضي = 19:00" },
    { key: "weeklyOff", title: "يوم الراحة", width: 12, list: "الأيام", strict: true }, { key: "annualLeave", title: "رصيد الإجازات", width: 13, format: "int" }] },
];
const allowed = (u: CurrentUser, d: Def) => d.needs.every((p) => can(u, p));
const visible = (u: CurrentUser, d: Def) => d.columns.filter((c) => c.key !== "cost" || can(u, "cost.view"));

/* ---------- التنزيل ---------- */
export async function buildTemplate(user: CurrentUser, withData: boolean) {
  const brs = await db.select().from(t.branches).orderBy(t.branches.id);
  const [cats, colors, sizes, sups, shelves, locs] = await Promise.all([
    db.select().from(t.categories).orderBy(t.categories.name), db.select().from(t.colors).orderBy(t.colors.name), db.select().from(t.sizes).orderBy(t.sizes.sort, t.sizes.name),
    db.select().from(t.suppliers).orderBy(t.suppliers.name), db.select().from(t.shelves).orderBy(t.shelves.code), db.select().from(t.locations).orderBy(t.locations.sellPriority),
  ]);
  const data: Record<Def["key"], () => Promise<Record<string, string | number | null>[]>> = {
    suppliers: () => rows(sql`select s.name, s.code, s.contact, s.phone, s.address, s.tax_no "taxNo", s.notes, s.legacy_code legacy, (select amount / 100.0::float8 from supplier_entries e where e.supplier_id = s.id and e.type = 'opening') opening from suppliers s order by s.id`),
    customers: () => rows(sql`select c.name, c.phone, c.notes, c.legacy_code legacy, (select amount / 100.0::float8 from customer_entries e where e.customer_id = c.id and e.type = 'opening') opening from customers c order by c.id`),
    shelves: () => rows(sql`select l.name as location, b.name branch, sh.rack, sh.level, sh.slot, sh.capacity from shelves sh join locations l on l.id = sh.location_id join branches b on b.id = l.branch_id order by l.sell_priority, sh.rack, sh.level, sh.slot`),
    // الأرصدة الحالية مابتنزلش في شيت التعديل: تعديل الرصيد بالجرد بس
    balances: async () => [],
    // الكمية مابتتنزلش: الشيت للبيانات الأساسية، والأرصدة ليها «تصدير» لوحدها
    items: () => rows(sql`select p.name, c.name category, v.size, v.color, p.price / 100.0::float8 price, p.cost / 100.0::float8 as cost, p.min_stock "minStock", v.barcode, s.name supplier, p.supplier_ref "supplierRef", p.code as style, v.legacy_code legacy
      from variants v join products p on p.id = v.product_id join categories c on c.id = p.category_id left join suppliers s on s.id = p.supplier_id left join colors k on k.name = v.color left join sizes z on z.name = v.size order by p.code, v.color, z.sort, v.id`),
    employees: async () => (await rows<Record<string, string | number>>(sql`select name, job_title "jobTitle", phone, salary / 100.0::float8 salary, hire_date::text "hireDate", to_char(shift_start, 'HH24:MI') "shiftStart", to_char(shift_end, 'HH24:MI') "shiftEnd", weekly_off "weeklyOff", annual_leave "annualLeave" from employees where left_on is null order by id`)).map((e) => ({ ...e, weeklyOff: WEEKDAYS[Number(e.weeklyOff)] })),
  };
  const defs = SHEETS.filter((d) => allowed(user, d)), sheets: OutSheet[] = [];
  const guide: string[][] = [
    ["شيت بيانات أصالة لانجيري"], ["", "املا الشيتات اللي محتاجها بس، والباقي سيبه فاضي. بعدها ارفع الملف من صفحة «رفع بيانات Excel»، وهتراجع كل حاجة قبل ما تتحفظ."],
    ["القواعد"], ["", "الأعمدة الغامقة وعليها * لازم تتملي، والفاتحة اختيارية."], ["", "ماتغيرش أسماء الشيتات ولا عناوين الأعمدة. ترتيب الأعمدة مش مهم."],
    ["", "لو الصف موجود في النظام هيتحدث، ولو جديد هيتضاف. الخانة الفاضية معناها «سيب القديم زي ما هو»."], ["", "الرفع مابيمسحش أي حاجة من النظام."],
    ["", "المبالغ بالجنيه أرقام بس، من غير «ج.م»."], ["", "قف على عنوان أي عمود هتلاقي ملاحظة بتشرحه."],
    ["مثال لشيت الأصناف"], ["", "برا قطن سادة | برا | 80B | أسود | 180 | التكلفة 105 | الرف A-1-1 | الكمية 6"], ["", "برا قطن سادة | برا | 85B | أسود | 180 | التكلفة 105 | الرف A-1-1 | الكمية 8"],
    ["", "النظام هيعمل منتج واحد كوده BRA-0001 وتحته صنفين: BRA-0001-BLK-80B و BRA-0001-BLK-85B، وكل صنف بباركود."],
    ["الترتيب المقترح"], ["", "الموردين والرفوف الأول، وبعدهم الأصناف. لو كلهم في نفس الملف النظام بيرتبهم لوحده."],
  ];
  sheets.push({ name: "التعليمات", plain: true, columns: [{ title: "", width: 26 }, { title: "", width: 110 }], rows: guide });
  for (const d of defs) {
    const columns = visible(user, d), list = withData ? await data[d.key]() : [];
    sheets.push({ name: d.name, columns, rows: list.map((r) => columns.map((c) => (r[c.key] === "" ? null : r[c.key]))) });
  }
  return writeXlsx(sheets, {
    الأقسام: cats.map((c) => c.name), الألوان: colors.map((c) => c.name), المقاسات: sizes.map((c) => c.name), الموردين: sups.map((s) => s.name),
    الرفوف: shelves.map((s) => s.code), الأماكن: locs.length ? locs.map((l) => l.name) : ["المحل", "المخزن"], الأيام: WEEKDAYS, الفروع: brs.map((b) => b.name),
  });
}

/* ---------- الرفع ---------- */
export type Issue = { sheet: string; row: number; column: string; message: string };
export type Report = { sheets: { name: string; rows: number; create: number; update: number; same: number }[]; errors: Issue[]; warnings: Issue[]; notes: string[]; openingQty: number };
type Row = { n: number; v: Record<string, Cell> };

const str = (c: Cell | undefined) => (c === null || c === undefined ? "" : c instanceof Date ? c.toISOString().slice(0, 10) : clean(String(c)));
const digits = (s: string) => s.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/٫/g, ".").replace(/[٬,]/g, "");
const LIMIT = 60_000;
const DAY_ALIAS: Record<string, string> = { الاتنين: "الاثنين", التلات: "الثلاثاء", التلاتاء: "الثلاثاء", الاربع: "الاربعاء", الحد: "الاحد" };

class Reader {
  errors: Issue[] = []; warnings: Issue[] = [];
  constructor(private def: Def) {}
  title(key: string) { return this.def.columns.find((c) => c.key === key)?.title ?? ""; }
  fail(r: Row, key: string, message: string) { this.errors.push({ sheet: this.def.name, row: r.n, column: this.title(key), message }); return undefined; }
  warn(r: Row, key: string, message: string) { this.warnings.push({ sheet: this.def.name, row: r.n, column: this.title(key), message }); }
  /** undefined = الخانة فاضية أو فيها غلط متسجل */
  text(r: Row, key: string, max = 200) { const s = str(r.v[key]); return !s ? undefined : s.length > max ? this.fail(r, key, `أطول من ${max} حرف`) : s; }
  need(r: Row, key: string, max?: number) { return str(r.v[key]) ? this.text(r, key, max) : this.fail(r, key, "لازم تتملي"); }
  number(r: Row, key: string) {
    const c = r.v[key], s = digits(str(c)).replace(/\s*(ج\.?م\.?|جنيه|egp|le)$/i, "").trim();
    if (!s) return undefined;
    const n = c instanceof Date ? NaN : Number(s);
    return Number.isFinite(n) ? n : this.fail(r, key, `«${str(c)}» مش رقم`);
  }
  money(r: Row, key: string, min = 0) {
    const n = this.number(r, key);
    if (n === undefined) return undefined;
    const p = Math.round(n * 100);
    return p < min || p > 1_000_000_000 ? this.fail(r, key, min > 0 ? "لازم يكون أكبر من صفر" : "المبلغ مش صحيح") : p;
  }
  int(r: Row, key: string, min: number, max: number) {
    const n = this.number(r, key);
    return n === undefined ? undefined : Number.isInteger(n) && n >= min && n <= max ? n : this.fail(r, key, `لازم يكون رقم صحيح من ${min} إلى ${max}`);
  }
  phone(r: Row, key = "phone") {
    let s = digits(str(r.v[key])).replace(/[\s()-]/g, "");
    if (!s) return undefined;
    if (/^1[0125]\d{8}$/.test(s)) s = "0" + s; // Excel بيشيل الصفر اللي في أول الموبايل
    return /^\+?\d{7,15}$/.test(s) ? s : this.fail(r, key, `«${s}» مش رقم تليفون صحيح`);
  }
  date(r: Row, key: string) {
    const c = r.v[key];
    if (c === null || c === undefined) return undefined;
    if (c instanceof Date) return Number.isNaN(+c) ? this.fail(r, key, "التاريخ مش صحيح") : c.toISOString().slice(0, 10);
    if (typeof c === "number" && c > 20000 && c < 80000) return new Date((Math.floor(c) - 25569) * 864e5).toISOString().slice(0, 10);
    const s = digits(str(c)), m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/), iso = m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : s.replace(/[/.]/g, "-");
    return isDay(iso) ? iso : this.fail(r, key, `«${s}» مش تاريخ صحيح. اكتبه زي 2024-05-20`);
  }
  time(r: Row, key: string) {
    const c = r.v[key];
    if (c === null || c === undefined) return undefined;
    if (c instanceof Date) return c.toISOString().slice(11, 16);
    if (typeof c === "number" && c >= 0 && c < 1) return new Date(Math.round(c * 86400) * 1000).toISOString().slice(11, 16);
    const s = digits(str(c)).replace(/^(\d):/, "0$1:").slice(0, 5);
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(s) ? s : this.fail(r, key, "اكتب الوقت بنظام 24 ساعة، زي 10:00");
  }
}

function readSheet(user: CurrentUser, def: Def, sheet: SheetData, errors: Issue[]): Row[] {
  const cols = visible(user, def), key = (s: Cell | undefined) => norm(str(s).replace(/\*/g, ""));
  const ordered = [...sheet.rows].sort((a, b) => a[0] - b[0]);
  // العناوين ممكن يكون فوقها سطر عنوان، فبندور في أول 5 صفوف
  const at = ordered.slice(0, 5).findIndex(([, r]) => Array.from(r, key).filter((x) => cols.some((c) => norm(c.title) === x)).length >= Math.min(2, cols.length));
  if (at < 0) {
    if (ordered.length) errors.push({ sheet: def.name, row: 1, column: "", message: "مش لاقيين عناوين الأعمدة. استخدم الشيت القياسي من غير تغيير العناوين" });
    return [];
  }
  const head = Array.from(ordered[at][1], key), map = new Map<string, number>();
  for (const c of cols) {
    const i = head.indexOf(norm(c.title));
    if (i >= 0) map.set(c.key, i);
    else if (c.required) errors.push({ sheet: def.name, row: ordered[at][0], column: c.title, message: "العمود ده ناقص من الشيت" });
  }
  if (cols.some((c) => c.required && !map.has(c.key))) return [];
  const list = ordered.slice(at + 1).map(([n, r]) => ({ n, v: Object.fromEntries([...map].map(([k, i]) => [k, r[i] ?? null])) })).filter((r) => Object.values(r.v).some((v) => str(v)));
  if (list.length > LIMIT) { errors.push({ sheet: def.name, row: 0, column: "", message: `فيه ${list.length} صف، والحد الأقصى ${LIMIT} في المرة. قسّمه على أكتر من ملف` }); return []; }
  return list;
}
const changed = (old: Record<string, unknown>, next: Record<string, unknown>) => Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== undefined && v !== old[k]));
async function bulk<T>(list: T[], fn: (part: T[]) => Promise<unknown>) { for (let i = 0; i < list.length; i += 400) await fn(list.slice(i, i + 400)); }

/**
 * بتراجع الملف كله وترجع تقرير، ومع apply بتنفذ. المراجعة والتنفيذ نفس الكود،
 * والتنفيذ كله معاملة واحدة: أي غلط في أي صف يعني مفيش حاجة اتحفظت.
 */
export async function importWorkbook(user: CurrentUser, book: SheetData[], apply: boolean): Promise<Report> {
  return db.transaction(async (tx) => {
    if (apply) await tx.execute(sql`select pg_advisory_xact_lock(727273)`);
    await tx.execute(sql`set local statement_timeout = 0`);
    const report: Report = { sheets: [], errors: [], warnings: [], notes: [], openingQty: 0 };
    const todo: (() => Promise<void>)[] = [], input = new Map<Def["key"], Row[]>();
    for (const s of book) {
      const def = SHEETS.find((d) => norm(d.name) === norm(s.name));
      if (!def) { if (!["التعليمات", "قوائم"].includes(clean(s.name)) && s.rows.size) report.notes.push(`شيت «${s.name}» اسمه مش من الشيت القياسي، فاتساب`); continue; }
      if (!s.rows.size) continue;
      const before = report.errors.length, list = readSheet(user, def, s, report.errors);
      if (list.length && !allowed(user, def)) { report.errors.push({ sheet: def.name, row: 0, column: "", message: "الشيت ده مش من صلاحياتك" }); continue; }
      if (list.length || report.errors.length > before) input.set(def.key, list);
    }
    const start = (key: Def["key"]) => {
      const list = input.get(key), def = SHEETS.find((d) => d.key === key)!, rd = new Reader(def);
      const count = { name: def.name, rows: list?.length ?? 0, create: 0, update: 0, same: 0 };
      if (list) report.sheets.push(count);
      return { list: list ?? [], rd, count, end: () => { report.errors.push(...rd.errors); report.warnings.push(...rd.warnings); } };
    };

    /** أرصدة أول المدة لازم تتسجل قبل ما الفرع يتربط بجهازه */
    const assertShelves = async (ids: number[]) => { const o = await shelfOwners(ids, tx); for (const x of o.values()) if (x.node) await assertOwns(x.branch, tx); };
    const newItems = new Set<string>(); // باركود وكود قديم لأصناف جديدة في نفس الملف

    /* الموردين */
    const supRows = await tx.select().from(t.suppliers), supByName = new Map(supRows.map((s) => [norm(s.name), s])), supByCode = new Map(supRows.map((s) => [s.code, s]));
    const newSuppliers = new Set<string>();
    {
      const { list, rd, count, end } = start("suppliers"), seen = new Set<string>(), codes = new Set<string>();
      const opened = new Set(list.length ? (await tx.select({ id: t.supplierEntries.supplierId }).from(t.supplierEntries).where(eq(t.supplierEntries.type, "opening"))).map((x) => x.id) : []);
      const add: { v: typeof t.suppliers.$inferInsert; opening: number }[] = [], edit: { id: number; v: object }[] = [], late: { id: number; opening: number }[] = [];
      for (const r of list) {
        const name = rd.need(r, "name", 100), code = rd.text(r, "code", 20)?.toUpperCase(), phone = rd.phone(r), opening = rd.money(r, "opening") ?? 0;
        const rest = { contact: rd.text(r, "contact"), phone, address: rd.text(r, "address"), taxNo: rd.text(r, "taxNo", 40), notes: rd.text(r, "notes", 500), legacyCode: rd.text(r, "legacy", 60) };
        if (!name) continue;
        if (seen.has(norm(name))) { rd.fail(r, "name", "المورد مكرر في الشيت"); continue; }
        seen.add(norm(name));
        if (code) {
          if (!/^[A-Z0-9-]{2,20}$/.test(code)) { rd.fail(r, "code", "الكود حروف إنجليزي وأرقام وشرطة بس"); continue; }
          if (codes.has(code)) { rd.fail(r, "code", "الكود مكرر في الشيت"); continue; }
          codes.add(code);
        }
        const old = (code && supByCode.get(code)) || supByName.get(norm(name));
        if (old) {
          const clash = supByName.get(norm(name));
          if (clash && clash.id !== old.id) { rd.fail(r, "name", `الاسم ده لمورد تاني كوده ${clash.code}`); continue; }
          if (code && code !== old.code) { rd.fail(r, "code", `المورد ده متسجل بكود ${old.code}`); continue; }
          const v = changed(old, { ...rest, ...(norm(name) !== norm(old.name) ? { name } : {}) });
          if (opening && opened.has(old.id)) rd.warn(r, "opening", "المورد له رصيد افتتاحي متسجل، فالرقم ده هيتساب");
          else if (opening) late.push({ id: old.id, opening });
          if (Object.keys(v).length) edit.push({ id: old.id, v });
          if (Object.keys(v).length || (opening && !opened.has(old.id))) count.update++; else count.same++;
        } else {
          add.push({ v: { ...rest, name, code: code ?? "" }, opening });
          newSuppliers.add(norm(name)); count.create++;
        }
      }
      end();
      todo.push(async () => {
        const ids = await newIds(tx, "suppliers", add.length), used = new Set([...supByCode.keys(), ...add.map((a) => a.v.code)]);
        for (const [i, a] of add.entries()) {
          let code = a.v.code || `SUP-${String(ids[i]).padStart(3, "0")}`;
          if (!a.v.code) while (used.has(code)) code += "A";
          used.add(code);
          const [s] = await tx.insert(t.suppliers).values({ ...a.v, id: ids[i], code }).returning();
          supByName.set(norm(s.name), s);
          await setOpening(tx, user, s.id, a.opening);
        }
        for (const e of edit) await tx.update(t.suppliers).set(e.v).where(eq(t.suppliers.id, e.id));
        for (const l of late) await setOpening(tx, user, l.id, l.opening);
      });
    }

    /* العملاء */
    {
      const { list, rd, count, end } = start("customers"), all = list.length ? await tx.select().from(t.customers) : [];
      const byPhone = new Map(all.filter((c) => c.phone).map((c) => [c.phone!, c])), byName = new Map(all.filter((c) => !c.phone).map((c) => [norm(c.name), c])), seen = new Set<string>();
      const openedC = new Set(list.length ? (await tx.select({ id: t.customerEntries.customerId }).from(t.customerEntries).where(eq(t.customerEntries.type, "opening"))).map((x) => x.id) : []), lateC: { id: number; opening: number }[] = [];
      const add: (typeof t.customers.$inferInsert & { opening: number })[] = [], edit: { id: number; v: object }[] = [];
      for (const r of list) {
        const name = rd.need(r, "name", 100), phone = rd.phone(r), notes = rd.text(r, "notes", 500), legacyCode = rd.text(r, "legacy", 60), opening = rd.money(r, "opening") ?? 0;
        if (!name || (str(r.v.phone) && !phone)) continue;
        const id = phone ?? `n:${norm(name)}`;
        if (seen.has(id)) { rd.fail(r, phone ? "phone" : "name", phone ? "رقم التليفون مكرر في الشيت" : "عميل بنفس الاسم مكرر ومن غير تليفون"); continue; }
        seen.add(id);
        const old = phone ? byPhone.get(phone) : byName.get(norm(name));
        if (old) {
          const v = changed(old, { name, notes, legacyCode }), late = opening > 0 && !openedC.has(old.id);
          if (opening && !late) rd.warn(r, "opening", "العميل له رصيد افتتاحي متسجل، فالرقم ده هيتساب");
          if (late) lateC.push({ id: old.id, opening });
          if (Object.keys(v).length) edit.push({ id: old.id, v });
          if (Object.keys(v).length || late) count.update++; else count.same++;
        } else { add.push({ name, phone: phone ?? null, notes: notes ?? "", legacyCode: legacyCode ?? "", opening }); count.create++; }
      }
      end();
      todo.push(async () => {
        const ids = await newIds(tx, "customers", add.length);
        await bulk(add.map((a, i) => ({ ...a, id: ids[i] })), (p) => tx.insert(t.customers).values(p.map(({ opening: _, ...c }) => c)));
        await bulk([...add.flatMap((a, i) => (a.opening ? [{ id: ids[i], opening: a.opening }] : [])), ...lateC], (p) => tx.insert(t.customerEntries).values(p.map((c) => ({ customerId: c.id, type: "opening" as const, amount: c.opening, userId: user.id }))));
        for (const e of edit) await tx.update(t.customers).set(e.v).where(eq(t.customers.id, e.id)); });
    }

    /* الرفوف */
    const shelfRows = await tx.select().from(t.shelves), shelfByCode = new Map(shelfRows.map((s) => [s.code.toUpperCase(), s])), newShelves = new Set<string>();
    {
      const { list, rd, count, end } = start("shelves"), locs = await tx.select().from(t.locations), locByName = new Map(locs.map((l) => [norm(l.name), l])), seen = new Set<string>();
      const brs = await tx.select().from(t.branches).orderBy(t.branches.id), brByName = new Map(brs.map((b) => [norm(b.name), b])), locBranch = new Map<string, string | undefined>();
      const add: { location: string; rack: string; level: number; slot: number; code: string; capacity: number }[] = [], edit: { id: number; capacity: number }[] = [], owner = new Map<string, string>();
      for (const s of shelfRows) owner.set(s.rack.toUpperCase(), norm(locs.find((l) => l.id === s.locationId)!.name));
      for (const r of list) {
        const location = rd.need(r, "location", 60), branch = rd.text(r, "branch", 60), rack = rd.need(r, "rack", 8)?.toUpperCase(), cap = rd.int(r, "capacity", 1, 5000);
        const level = str(r.v.level) ? rd.int(r, "level", 1, 20) : rd.fail(r, "level", "لازم تتملي"), slot = str(r.v.slot) ? rd.int(r, "slot", 1, 40) : rd.fail(r, "slot", "لازم تتملي");
        if (!location || !rack || !level || !slot) continue;
        const code = `${rack}-${level}-${slot}`;
        if (seen.has(code)) { rd.fail(r, "rack", `الرف ${code} مكرر في الشيت`); continue; }
        seen.add(code);
        if ((owner.get(rack) ?? norm(location)) !== norm(location)) { rd.fail(r, "rack", `استاند ${rack} موجود في مكان تاني. اختار اسم مختلف`); continue; }
        owner.set(rack, norm(location));
        const cur = locByName.get(norm(location));
        if (branch && cur && norm(brs.find((b) => b.id === cur.branchId)!.name) !== norm(branch)) { rd.fail(r, "branch", `${location} تبع فرع تاني في النظام`); continue; }
        if (branch || !locBranch.has(norm(location))) locBranch.set(norm(location), branch);
        const old = shelfByCode.get(code);
        if (old) { if (cap && cap !== old.capacity) { edit.push({ id: old.id, capacity: cap }); count.update++; } else count.same++; }
        else { add.push({ location, rack, level, slot, code, capacity: cap ?? 90 }); newShelves.add(code); count.create++; }
      }
      end();
      todo.push(async () => {
        let priority = Math.max(0, ...locs.map((l) => l.sellPriority));
        for (const a of add) if (!locByName.has(norm(a.location))) { const wanted = locBranch.get(norm(a.location));
          if (wanted && !brByName.has(norm(wanted))) { const [b] = await tx.insert(t.branches).values({ name: clean(wanted) }).returning(); brByName.set(norm(wanted), b); }
          const [l] = await tx.insert(t.locations).values({ name: a.location, sellPriority: ++priority, branchId: (wanted ? brByName.get(norm(wanted)) : brs[0])!.id }).returning(); locByName.set(norm(l.name), l); }
        await bulk(add, async (p) => { for (const s of await tx.insert(t.shelves).values(p.map(({ location, ...x }) => ({ ...x, locationId: locByName.get(norm(location))!.id }))).returning()) shelfByCode.set(s.code.toUpperCase(), s); });
        for (const e of edit) await tx.update(t.shelves).set({ capacity: e.capacity }).where(eq(t.shelves.id, e.id));
      });
    }

    /* الأصناف */
    {
      const { list, rd, count, end } = start("items");
      if (list.length) {
        // واحد ورا التاني: كلهم على نفس اتصال المعاملة
        const cats = await tx.select().from(t.categories), prods = await tx.select().from(t.products), vars = await tx.select().from(t.variants);
        const colorNames = await tx.select({ name: t.colors.name }).from(t.colors), sizeNames = await tx.select({ name: t.sizes.name }).from(t.sizes);
        const movedRows = await rows<{ id: number }>(sql`select distinct variant_id id from stock_movements`, tx);
        const catByName = new Map(cats.map((c) => [norm(c.name), c])), byStyle = new Map(prods.map((p) => [p.code, p])), byName = new Map(prods.map((p) => [norm(p.name), p]));
        const vKey = (pid: number, size: string, color: string) => `${pid}|${norm(size)}|${norm(color)}`;
        const varByKey = new Map(vars.map((v) => [vKey(v.productId, v.size, v.color), v])), varByBar = new Map(vars.map((v) => [v.barcode, v])), moved = new Set(movedRows.map((m) => m.id));
        const knownColors = new Set(colorNames.map((c) => norm(c.name))), knownSizes = new Set(sizeNames.map((c) => norm(c.name))), fresh = { color: new Set<string>(), size: new Set<string>(), cat: new Set<string>() };
        type Group = { name: string; style?: string; old?: (typeof prods)[number]; first: Row; f: Record<string, string | number | undefined>; items: { size: string; color: string; barcode?: string; legacy?: string; shelf?: string; qty: number; old?: (typeof vars)[number] }[] };
        const groups = new Map<string, Group>(), styles = new Map<string, string>(), seen = new Set<string>(), bars = new Set<string>(), showCost = can(user, "cost.view");
        for (const r of list) {
          const name = rd.need(r, "name"), sizeRaw = rd.need(r, "size", 30), color = rd.need(r, "color", 30), category = rd.text(r, "category", 60), style = rd.text(r, "style", 20)?.toUpperCase();
          const f = { category, price: rd.money(r, "price", 1), cost: showCost ? rd.money(r, "cost") : undefined, minStock: rd.int(r, "minStock", 0, 1_000_000), supplier: rd.text(r, "supplier", 100), supplierRef: rd.text(r, "supplierRef", 60) };
          const legacy = rd.text(r, "legacy", 60);
          const barcode = rd.text(r, "barcode", 40)?.replace(/\s/g, ""), shelf = rd.text(r, "shelf", 20)?.toUpperCase(), qty = rd.int(r, "qty", 0, 100_000) ?? 0;
          if (!name || !sizeRaw || !color) continue;
          const size = cleanSize(sizeRaw);
          if (style && !STYLE_RE.test(style)) { rd.fail(r, "style", "كود الموديل حروف إنجليزي وأرقام وشرطة بس"); continue; }
          let g = groups.get(norm(name));
          if (!g) {
            const old = (style && byStyle.get(style)) || byName.get(norm(name)), same = byName.get(norm(name));
            if (old && same && same.id !== old.id) { rd.fail(r, "name", `الاسم ده لمنتج تاني كوده ${same.code}`); continue; }
            if (style && old && old.code !== style) { rd.fail(r, "style", `المنتج ده متسجل بكود ${old.code}، والكود مابيتغيرش`); continue; }
            const twin = old && [...groups.values()].find((x) => x.old?.id === old.id);
            if (twin) { rd.fail(r, "name", `المنتج ${old!.code} مكتوب باسمين في الشيت: «${twin.name}» و«${name}»`); continue; }
            groups.set(norm(name), (g = { name, style, old, first: r, f: {}, items: [] }));
          } else if (style && g.style && g.style !== style) { rd.fail(r, "style", `نفس المنتج مكتوب بكود تاني في صف ${g.first.n}`); continue; }
          g.style ??= style;
          if (style) {
            if ((styles.get(style) ?? norm(name)) !== norm(name)) { rd.fail(r, "style", "كود الموديل ده مكتوب لمنتج تاني في الشيت"); continue; }
            styles.set(style, norm(name));
          }
          for (const [k, v] of Object.entries(f)) {
            if (v === undefined) continue;
            const was = g.f[k];
            if (was === undefined) g.f[k] = v;
            else if ((typeof v === "string" ? norm(v) : v) !== (typeof was === "string" ? norm(was) : was)) rd.fail(r, k, `مختلف عن باقي صفوف «${name}». المنتج له قيمة واحدة لكل مقاساته`);
          }
          if (f.supplier && !supByName.has(norm(f.supplier)) && !newSuppliers.has(norm(f.supplier))) rd.fail(r, "supplier", `المورد «${f.supplier}» مش متسجل. أضفه في شيت الموردين`);
          if (f.category && !catByName.has(norm(f.category))) fresh.cat.add(clean(f.category));
          if (!knownColors.has(norm(color))) fresh.color.add(color);
          if (!knownSizes.has(norm(size))) fresh.size.add(size);
          const k = `${norm(name)}|${norm(size)}|${norm(color)}`;
          if (seen.has(k)) { rd.fail(r, "size", `${size} ${color} مكرر لنفس المنتج في الشيت`); continue; }
          seen.add(k);
          const old = g.old && varByKey.get(vKey(g.old.id, size, color));
          if (barcode) {
            const other = varByBar.get(barcode);
            if (bars.has(barcode)) rd.fail(r, "barcode", "الباركود مكرر في الشيت");
            else if (other && other.id !== old?.id) rd.fail(r, "barcode", `الباركود ده على صنف تاني: ${other.sku}`);
            bars.add(barcode);
          }
          let open = qty;
          if (qty && old && moved.has(old.id)) { rd.warn(r, "qty", "الصنف له حركات في المخزن، فالكمية دي هتتساب. لو الرصيد غلط اعمل جرد"); open = 0; }
          if (open && !shelf) rd.fail(r, "shelf", "اكتب الرف اللي عليه الكمية");
          if (shelf && !shelfByCode.has(shelf) && !newShelves.has(shelf)) rd.fail(r, "shelf", `الرف ${shelf} مش موجود. أضفه في شيت الرفوف`);
          if (!old) count.create++; else if ((barcode && barcode !== old.barcode) || (legacy && legacy !== old.legacyCode) || open) count.update++; else count.same++;
          report.openingQty += open;
          for (const c of [barcode, legacy]) if (c) newItems.add(c.toUpperCase());
          g.items.push({ size, color, barcode, legacy, shelf, qty: open, old });
        }
        for (const g of groups.values()) if (!g.old) {
          if (g.f.category === undefined) rd.fail(g.first, "category", "لازم تتملي لمنتج جديد");
          if (g.f.price === undefined && !rd.errors.some((e) => e.row === g.first.n && e.column === rd.title("price"))) rd.fail(g.first, "price", "لازم تتملي لمنتج جديد");
        }
        const patch = (g: Group) => {
          const f = g.f, v: Record<string, unknown> = { price: f.price, cost: f.cost, minStock: f.minStock, supplierRef: f.supplierRef, categoryId: f.category ? catByName.get(norm(String(f.category)))?.id ?? -1 : undefined, supplierId: f.supplier ? supByName.get(norm(String(f.supplier)))?.id ?? -1 : undefined };
          if (g.old && norm(g.name) !== norm(g.old.name)) v.name = g.name;
          return v;
        };
        const edited = [...groups.values()].filter((g) => g.old && Object.keys(changed(g.old, patch(g))).length).length;
        if (edited) report.notes.push(`${edited} منتج موجود هتتعدل بياناته (السعر أو التكلفة أو القسم أو المورد)`);
        const made = [...groups.values()].filter((g) => !g.old).length;
        if (made) report.notes.push(`${made} منتج جديد، وكل واحد هياخد كود موديل تلقائي لو مش مكتوب`);
        for (const [k, l] of [["cat", "أقسام جديدة"], ["color", "ألوان جديدة"], ["size", "مقاسات جديدة"]] as const) if (fresh[k].size) report.notes.push(`${l} هتتضاف: ${[...fresh[k]].slice(0, 12).join("، ")}. لو فيها غلطة كتابة صححها قبل الحفظ`);

        todo.push(async () => {
          for (const c of fresh.cat) if (!catByName.has(norm(c))) { const x = await createCategoryRow(tx, c); catByName.set(norm(x.name), x); }
          const cs = await resolveColors(tx, [...new Set([...groups.values()].flatMap((g) => g.items.map((i) => i.color)))]), zs = await resolveSizes(tx, [...new Set([...groups.values()].flatMap((g) => g.items.map((i) => i.size)))]);
          const newP = [...groups.values()].filter((g) => !g.old), pids = await newIds(tx, "products", newP.length), taken = new Set([...byStyle.keys(), ...styles.keys()]), last = new Map<number, number>();
          const live = new Map((await tx.select().from(t.categories).for("update")).map((c) => [c.id, c]));
          const target = new Map<Group, { id: number; code: string }>(), insert: (typeof t.products.$inferInsert)[] = [];
          newP.forEach((g, i) => {
            const v = patch(g), c = live.get(v.categoryId as number)!;
            let code = g.style;
            while (!code) { const n = (last.get(c.id) ?? c.lastNo) + 1; last.set(c.id, n); if (!taken.has(styleCode(c.code, n))) code = styleCode(c.code, n); }
            taken.add(code);
            target.set(g, { id: pids[i], code });
            insert.push({ id: pids[i], code, name: g.name, categoryId: c.id, price: v.price as number, cost: (v.cost as number) ?? 0, minStock: (v.minStock as number) ?? 3, supplierId: (v.supplierId as number) ?? null, supplierRef: (v.supplierRef as string) ?? "" });
          });
          for (const [id, n] of last) await tx.update(t.categories).set({ lastNo: n }).where(eq(t.categories.id, id));
          await bulk(insert, (p) => tx.insert(t.products).values(p));
          for (const g of groups.values()) if (g.old) {
            target.set(g, g.old);
            const v = changed(g.old, patch(g));
            if (Object.keys(v).length) await tx.update(t.products).set(v).where(eq(t.products.id, g.old.id));
          }
          const newV = [...groups.values()].flatMap((g) => g.items.filter((i) => !i.old).map((i) => ({ i, p: target.get(g)! }))), vids = await newIds(tx, "variants", newV.length);
          const opening: { variantId: number; shelfId: number; qty: number }[] = [], add: (typeof t.variants.$inferInsert)[] = [];
          newV.forEach(({ i, p }, n) => {
            const c = cs.get(i.color)!, z = zs.get(i.size)!;
            add.push({ id: vids[n], productId: p.id, size: z.name, color: c.name, sku: makeSku(p.code, c.code, z.code), barcode: i.barcode ?? internalBarcode(vids[n]), legacyCode: i.legacy ?? "" });
            if (i.qty) opening.push({ variantId: vids[n], shelfId: shelfByCode.get(i.shelf!)!.id, qty: i.qty });
          });
          await bulk(add, (p) => tx.insert(t.variants).values(p));
          for (const g of groups.values()) for (const i of g.items) if (i.old) {
            const v = changed(i.old, { barcode: i.barcode, legacyCode: i.legacy });
            if (Object.keys(v).length) await tx.update(t.variants).set(v).where(eq(t.variants.id, i.old.id));
            if (i.qty) opening.push({ variantId: i.old.id, shelfId: shelfByCode.get(i.shelf!)!.id, qty: i.qty });
          }
          await bulk(opening, async (p) => {
            await assertShelves(p.map((o) => o.shelfId));
            await tx.insert(t.stock).values(p).onConflictDoUpdate({ target: [t.stock.variantId, t.stock.shelfId], set: { qty: sql`${t.stock.qty} + excluded.qty` } });
            await tx.insert(t.stockMovements).values(p.map((o) => ({ variantId: o.variantId, shelfId: o.shelfId, delta: o.qty, type: "receive" as const, note: "رصيد افتتاحي من Excel", userId: user.id })));
          });
        });
      }
      end();
    }

    /* الأرصدة */
    {
      const { list, rd, count, end } = start("balances");
      if (list.length) {
        const find = async () => {
          const m = new Map<string, number | null>(); // null = الكود على أكتر من صنف
          for (const v of await tx.select({ id: t.variants.id, a: t.variants.legacyCode }).from(t.variants)) if (v.a) m.set(v.a.toUpperCase(), m.has(v.a.toUpperCase()) ? null : v.id);
          for (const v of await tx.select({ id: t.variants.id, a: t.variants.barcode, b: t.variants.sku }).from(t.variants)) { m.set(v.b.toUpperCase(), v.id); m.set(v.a.toUpperCase(), v.id); }
          return m;
        };
        const items = await find(), locs = await tx.select().from(t.locations), locByName = new Map(locs.map((l) => [norm(l.name), l]));
        const had = new Set((await rows<{ k: string }>(sql`select distinct m.variant_id || ':' || sh.location_id k from stock_movements m join shelves sh on sh.id = m.shelf_id`, tx)).map((x) => x.k));
        const plan = new Map<string, { item: string; location: string; shelf?: string; qty: number; row: Row }>(), fresh = new Set<string>();
        for (const r of list) {
          const item = rd.need(r, "item", 60)?.replace(/^'/, "").toUpperCase(), location = rd.need(r, "location", 60), shelf = rd.text(r, "shelf", 20)?.toUpperCase(), n = rd.number(r, "qty");
          if (!item || !location || n === undefined) { if (item && location && !str(r.v.qty)) rd.fail(r, "qty", "لازم تتملي"); continue; }
          const qty = Math.round(n);
          if (items.get(item) === null) { rd.fail(r, "item", `الكود ${item} على أكتر من صنف. استخدم الباركود`); continue; }
          if (!items.has(item) && !newItems.has(item)) { rd.fail(r, "item", `الصنف ${item} مش متسجل`); continue; }
          if (qty > 100_000) { rd.fail(r, "qty", "الكمية أكبر من المعقول"); continue; }
          if (qty <= 0) { if (qty < 0) rd.warn(r, "qty", `رصيد بالسالب (${qty}) في النظام القديم، فاتحسب صفر. الجرد هيظبطه`); count.same++; continue; }
          const l = locByName.get(norm(location)), sh = shelf ? shelfByCode.get(shelf) : undefined;
          if (shelf && !sh && !newShelves.has(shelf)) { rd.fail(r, "shelf", `الرف ${shelf} مش موجود`); continue; }
          if (sh && l && sh.locationId !== l.id) { rd.fail(r, "shelf", `الرف ${shelf} مش في ${location}`); continue; }
          if (l && had.has(`${items.get(item)}:${l.id}`)) { rd.warn(r, "qty", "الصنف له حركات في المكان ده، فالكمية هتتساب. لو الرصيد غلط اعمل جرد"); count.same++; continue; }
          if (!l) fresh.add(clean(location));
          const k = `${item}|${norm(location)}|${shelf ?? ""}`, was = plan.get(k);
          if (was) was.qty += qty; else { plan.set(k, { item, location, shelf, qty, row: r }); count.create++; }
          report.openingQty += qty;
        }
        const news = [...fresh].filter((f) => ![...(input.get("shelves") ?? [])].some((r) => norm(str(r.v.location)) === norm(f)));
        if (news.length) report.notes.push(`أماكن جديدة، كل واحد هيتضاف كفرع: ${news.slice(0, 12).join("، ")}. لو فيها اسمين لنفس المكان وحدهم الأول`);
        todo.push(async () => {
          const ids = await find(), now = new Map((await tx.select().from(t.locations)).map((l) => [norm(l.name), l])), first = new Map<number, number>();
          let priority = Math.max(0, ...[...now.values()].map((l) => l.sellPriority));
          for (const f of fresh) if (!now.has(norm(f))) {
            const [b] = await tx.insert(t.branches).values({ name: f, kind: /مخزن|مستودع|store|ware/i.test(f) ? "warehouse" : "shop" }).onConflictDoUpdate({ target: t.branches.name, set: { active: true } }).returning();
            const [l] = await tx.insert(t.locations).values({ name: f, sellPriority: ++priority, branchId: b.id }).returning();
            now.set(norm(f), l);
          }
          const racks = new Set((await tx.select({ r: t.shelves.rack }).from(t.shelves)).map((x) => x.r.toUpperCase()));
          for (const l of now.values()) {
            const [s] = await rows<{ id: number }>(sql`select id from shelves where location_id = ${l.id} order by rack, level, slot limit 1`, tx);
            if (s) { first.set(l.id, s.id); continue; }
            let rack = `M${l.id}`;
            while (racks.has(rack)) rack += "X";
            racks.add(rack);
            first.set(l.id, (await tx.insert(t.shelves).values({ locationId: l.id, rack, level: 1, slot: 1, code: `${rack}-1-1`, capacity: 5000 }).returning({ id: t.shelves.id }))[0].id);
          }
          const all = new Map<string, { variantId: number; shelfId: number; qty: number }>();
          for (const p of plan.values()) {
            const variantId = ids.get(p.item), shelfId = p.shelf ? shelfByCode.get(p.shelf)!.id : first.get(now.get(norm(p.location))!.id)!;
            if (!variantId) throw new UserError(`الصنف ${p.item} مش متسجل`);
            const k = `${variantId}:${shelfId}`, was = all.get(k);
            if (was) was.qty += p.qty; else all.set(k, { variantId, shelfId, qty: p.qty });
          }
          await assertShelves([...new Set([...all.values()].map((o) => o.shelfId))]);
          await bulk([...all.values()], async (p) => {
            await tx.insert(t.stock).values(p).onConflictDoUpdate({ target: [t.stock.variantId, t.stock.shelfId], set: { qty: sql`${t.stock.qty} + excluded.qty` } });
            await tx.insert(t.stockMovements).values(p.map((o) => ({ variantId: o.variantId, shelfId: o.shelfId, delta: o.qty, type: "receive" as const, note: "رصيد افتتاحي", userId: user.id })));
          });
        });
      }
      end();
    }

    /* العمال */
    {
      const { list, rd, count, end } = start("employees"), all = list.length ? await tx.select().from(t.employees) : [], byName = new Map(all.map((e) => [norm(e.name), e])), seen = new Set<string>();
      const add: (typeof t.employees.$inferInsert)[] = [], edit: { id: number; v: object }[] = [];
      for (const r of list) {
        const name = rd.need(r, "name", 100), phone = rd.phone(r), jobTitle = rd.text(r, "jobTitle", 60), salary = rd.money(r, "salary"), hireDate = rd.date(r, "hireDate"), shiftStart = rd.time(r, "shiftStart"), shiftEnd = rd.time(r, "shiftEnd"), annualLeave = rd.int(r, "annualLeave", 0, 90);
        const off = rd.text(r, "weeklyOff"), weeklyOff = off === undefined ? undefined : WEEKDAYS.findIndex((d) => norm(d) === (DAY_ALIAS[norm(off).replace(/^يوم /, "")] ?? norm(off).replace(/^يوم /, "")));
        if (weeklyOff === -1) rd.fail(r, "weeklyOff", `«${off}» مش يوم من أيام الأسبوع`);
        if (hireDate && hireDate > addDays(today(), 60)) rd.fail(r, "hireDate", "تاريخ التعيين بعيد في المستقبل");
        if (!name) continue;
        if (seen.has(norm(name))) { rd.fail(r, "name", "العامل مكرر في الشيت"); continue; }
        seen.add(norm(name));
        const v = { phone, jobTitle, salary, hireDate, shiftStart, shiftEnd, weeklyOff, annualLeave }, old = byName.get(norm(name));
        if ((shiftStart ?? old?.shiftStart.slice(0, 5) ?? "10:00") === (shiftEnd ?? old?.shiftEnd.slice(0, 5) ?? "19:00")) rd.fail(r, "shiftEnd", "بداية الوردية ونهايتها نفس الساعة");
        if (old) {
          const c = changed({ ...old, shiftStart: old.shiftStart.slice(0, 5), shiftEnd: old.shiftEnd.slice(0, 5) }, v);
          if (Object.keys(c).length) { edit.push({ id: old.id, v: c }); count.update++; } else count.same++;
        } else {
          for (const k of ["jobTitle", "salary", "hireDate"] as const) if (!str(r.v[k])) rd.fail(r, k, "لازم تتملي لعامل جديد");
          add.push({ name, phone: phone ?? "", jobTitle: jobTitle ?? "", salary: salary ?? 0, hireDate: hireDate ?? today(), shiftStart: shiftStart ?? "10:00", shiftEnd: shiftEnd ?? "19:00", weeklyOff: weeklyOff ?? 5, annualLeave: annualLeave ?? 21 });
          count.create++;
        }
      }
      end();
      todo.push(async () => { await bulk(add, (p) => tx.insert(t.employees).values(p)); for (const e of edit) await tx.update(t.employees).set(e.v).where(eq(t.employees.id, e.id)); });
    }

    if (!report.sheets.length && !report.errors.length) report.errors.push({ sheet: "", row: 0, column: "", message: "الملف مفيهوش بيانات في الشيتات القياسية. نزّل الشيت من هنا واملاه" });
    if (apply && !report.errors.length) {
      for (const f of todo) await f();
      await audit(tx, user, "رفع Excel", report.sheets.map((s) => `${s.name}: ${s.create} جديد و${s.update} تعديل`).join("، "));
    }
    return report;
  });
}
