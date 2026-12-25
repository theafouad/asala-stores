/** تحويل جداول أي قاعدة Access (Softmagic أو غيره) للشيت القياسي. من غير متصفح ولا قاعدة بيانات، عشان يتختبر لوحده. */
import { clean, cleanSize, norm } from "./coding";

export type SourceCell = string | number | boolean | Date | null | undefined;
export type SourceTable = { name: string; columns: string[]; rows: Record<string, SourceCell>[] };
export type Entity = "suppliers" | "customers" | "items" | "balances" | "sales";
/** عمود، أو عمود فيه رقم بيترجم لاسم من جدول تاني */
export type Pick = { col: string; via?: { table: string; key: string; label: string } };
export type Mapping = { table: string; header?: { table: string; key: string; fk: string }; fields: Record<string, Pick | undefined>; split?: boolean; fixed?: string };
export type FieldDef = { key: string; title: string; required?: boolean; names: string[]; link?: string[]; header?: boolean };

export const ENTITIES: { key: Entity; title: string; tables: string[]; fields: FieldDef[] }[] = [
  { key: "suppliers", title: "الموردين", tables: ["suppliers", "supplier", "vendors", "vendor", "الموردين", "موردين", "مورد", "tblsuppliers"], fields: [
    { key: "name", title: "الاسم", required: true, names: ["suppliername", "supname", "vendorname", "name", "اسم المورد", "المورد", "الاسم", "اسم"] },
    { key: "legacy", title: "الكود القديم", names: ["supplierid", "supid", "suppliercode", "vendorid", "id", "code", "كود المورد", "رقم المورد", "كود", "الكود", "رقم"] },
    { key: "phone", title: "التليفون", names: ["phone", "tel", "mobile", "telephone", "التليفون", "تليفون", "الموبايل", "موبايل", "الهاتف", "هاتف"] },
    { key: "address", title: "العنوان", names: ["address", "addr", "العنوان", "عنوان"] },
    { key: "opening", title: "الرصيد (علينا له)", names: ["balance", "currentbalance", "openbalance", "الرصيد", "رصيد", "الرصيد الحالي", "مديونيه"] }] },
  { key: "customers", title: "العملاء", tables: ["customers", "customer", "clients", "client", "العملاء", "عملاء", "الزبائن", "عميل", "tblcustomers"], fields: [
    { key: "name", title: "الاسم", required: true, names: ["customername", "custname", "clientname", "name", "اسم العميل", "العميل", "الاسم", "اسم"] },
    { key: "legacy", title: "الكود القديم", names: ["customerid", "custid", "customercode", "clientid", "id", "code", "كود العميل", "رقم العميل", "كود", "الكود", "رقم"] },
    { key: "phone", title: "التليفون", names: ["phone", "tel", "mobile", "telephone", "التليفون", "تليفون", "الموبايل", "موبايل", "الهاتف", "هاتف"] },
    { key: "opening", title: "الرصيد (عليه لينا)", names: ["balance", "currentbalance", "openbalance", "الرصيد", "رصيد", "الرصيد الحالي", "مديونيه"] },
    { key: "notes", title: "ملاحظات", names: ["notes", "note", "remarks", "ملاحظات", "ملاحظه", "العنوان", "address"] }] },
  { key: "items", title: "الأصناف", tables: ["items", "item", "products", "product", "stockitems", "الاصناف", "اصناف", "صنف", "المنتجات", "بضاعه", "tblitems"], fields: [
    { key: "name", title: "اسم الصنف", required: true, names: ["itemname", "productname", "itemdesc", "description", "name", "اسم الصنف", "الصنف", "اسم المنتج", "الاسم", "البيان", "اسم"] },
    { key: "legacy", title: "الكود القديم", names: ["itemid", "itemcode", "productid", "itemno", "id", "code", "كود الصنف", "رقم الصنف", "كود", "الكود", "رقم"] },
    { key: "barcode", title: "الباركود", names: ["barcode", "itembarcode", "bar_code", "ean", "الباركود", "باركود"] },
    { key: "category", title: "القسم", names: ["categoryname", "category", "groupname", "categoryid", "catid", "groupid", "القسم", "المجموعه", "النوع", "التصنيف", "كود المجموعه", "كود القسم", "رقم المجموعه"], link: ["categories", "category", "groups", "itemgroups", "المجموعات", "الاقسام", "مجموعات", "اقسام"] },
    { key: "size", title: "المقاس", names: ["size", "sizename", "sizeid", "المقاس", "مقاس"], link: ["sizes", "size", "المقاسات", "مقاسات"] },
    { key: "color", title: "اللون", names: ["color", "colour", "colorname", "colorid", "اللون", "لون"], link: ["colors", "color", "الالوان", "الوان"] },
    { key: "price", title: "سعر البيع", required: true, names: ["saleprice", "sellprice", "sellingprice", "price", "retailprice", "price1", "سعر البيع", "سعر المستهلك", "سعر القطاعي", "السعر", "سعر"] },
    { key: "cost", title: "سعر الشراء", names: ["cost", "costprice", "buyprice", "purchaseprice", "avgcost", "سعر الشراء", "التكلفه", "سعر التكلفه", "متوسط التكلفه"] },
    { key: "supplier", title: "المورد", names: ["suppliername", "supplier", "supplierid", "supid", "vendorid", "المورد", "كود المورد", "رقم المورد"], link: ["suppliers", "supplier", "vendors", "الموردين", "موردين"] }] },
  { key: "balances", title: "أرصدة المخازن", tables: ["stock", "itemstock", "storeitems", "inventory", "itembalance", "balances", "ارصده", "الارصده", "ارصده الاصناف", "رصيد المخازن", "المخزون", "جرد"], fields: [
    { key: "item", title: "كود الصنف أو الباركود", required: true, names: ["itemid", "itemcode", "productid", "itemno", "barcode", "كود الصنف", "رقم الصنف", "الصنف", "الباركود"] },
    { key: "location", title: "المخزن أو الفرع", names: ["storename", "store", "storeid", "branch", "branchname", "branchid", "warehouse", "warehouseid", "stockid", "المخزن", "اسم المخزن", "كود المخزن", "رقم المخزن", "الفرع", "كود الفرع"], link: ["stores", "store", "warehouses", "branches", "المخازن", "مخازن", "الفروع", "فروع"] },
    { key: "qty", title: "الكمية", required: true, names: ["qty", "quantity", "balance", "stock", "onhand", "currentqty", "الكميه", "كميه", "الرصيد", "رصيد", "الرصيد الحالي"] }] },
  { key: "sales", title: "فواتير البيع القديمة", tables: ["salesdetails", "saledetails", "invoicedetails", "salesdetail", "invoicedetail", "saleitems", "orderdetails", "تفاصيل الفواتير", "تفاصيل المبيعات", "اصناف الفاتوره", "تفاصيل فاتوره البيع"], fields: [
    { key: "no", title: "رقم الفاتورة", required: true, names: ["invoiceno", "invoicenumber", "invoiceid", "billno", "saleid", "orderid", "رقم الفاتوره", "الفاتوره", "رقم"] },
    { key: "item", title: "الصنف", required: true, names: ["itemname", "itemid", "itemcode", "productid", "اسم الصنف", "الصنف", "كود الصنف", "رقم الصنف", "البيان"], link: ["items", "products", "الاصناف", "اصناف"] },
    { key: "code", title: "كود الصنف أو الباركود", names: ["itemid", "itemcode", "productid", "barcode", "كود الصنف", "رقم الصنف", "الباركود"] },
    { key: "qty", title: "الكمية", names: ["qty", "quantity", "الكميه", "كميه", "العدد"] },
    { key: "price", title: "سعر القطعة", names: ["price", "saleprice", "unitprice", "السعر", "سعر", "سعر البيع"] },
    { key: "total", title: "إجمالي السطر", names: ["total", "linetotal", "amount", "net", "الاجمالي", "اجمالي", "القيمه", "الصافي"] },
    { key: "day", title: "التاريخ", header: true, names: ["invoicedate", "saledate", "billdate", "date", "orderdate", "تاريخ الفاتوره", "التاريخ", "تاريخ"] },
    { key: "customer", title: "العميل", header: true, names: ["customername", "custname", "customer", "customerid", "custid", "clientid", "اسم العميل", "العميل", "كود العميل", "رقم العميل"], link: ["customers", "clients", "العملاء", "عملاء"] },
    { key: "branch", title: "الفرع", header: true, names: ["branchname", "branch", "branchid", "storeid", "store", "الفرع", "المخزن", "كود الفرع", "كود المخزن"], link: ["branches", "stores", "الفروع", "المخازن"] }] },
];
const HEADERS = ["sales", "invoices", "saleheader", "salesheader", "invoiceheader", "orders", "bills", "المبيعات", "الفواتير", "فواتير البيع", "فواتير", "راس الفاتوره"];
const flat = (s: string) => norm(s).replace(/^(tbl|t_|tb_)/, "").replace(/[\s_\-.]/g, "");
const best = (list: string[], names: string[]) => {
  const f = list.map(flat), want = names.map(flat);
  for (const w of want) { const i = f.indexOf(w); if (i >= 0) return list[i]; }
  for (const w of want) if (w.length > 3) { const i = f.findIndex((x) => x.includes(w)); if (i >= 0) return list[i]; }
  return undefined;
};
const LABELS = ["name", "arabicname", "description", "الاسم", "اسم", "البيان", "النوع", "المخزن", "الفرع", "القسم", "المجموعه", "المقاس", "اللون"];
const mostlyNumber = (t: SourceTable, col: string) => { const v = t.rows.slice(0, 200).map((r) => r[col]).filter((x) => x !== null && x !== undefined && x !== ""); return v.length > 0 && v.every((x) => typeof x === "number" || /^\d+$/.test(String(x))); };

/** لو العمود فيه أرقام وفيه جدول بنفس الموضوع، بنجيب الاسم منه */
function guessVia(tables: SourceTable[], base: SourceTable, f: FieldDef, col: string): Pick["via"] {
  if (!f.link || !mostlyNumber(base, col)) return undefined;
  const name = best(tables.filter((t) => t !== base).map((t) => t.name), f.link), t = tables.find((x) => x.name === name);
  if (!t) return undefined;
  const key = t.columns.find((c) => flat(c) === flat(col)) ?? best(t.columns, ["id", "code", "no", "الكود", "كود", "رقم", "الرقم"]) ?? t.columns[0];
  const words = t.columns.filter((c) => c !== key && !mostlyNumber(t, c));
  const label = words.find((c) => /اسم|name/i.test(c)) ?? best(words, LABELS) ?? words[0];
  return label ? { table: t.name, key, label } : undefined;
}
export function guess(tables: SourceTable[], e: Entity): Mapping | null {
  const def = ENTITIES.find((x) => x.key === e)!, name = best(tables.map((t) => t.name), def.tables), base = tables.find((t) => t.name === name);
  if (!base) return null;
  const m: Mapping = { table: base.name, fields: {} };
  let head: SourceTable | undefined;
  if (e === "sales") {
    head = tables.find((t) => t.name === best(tables.filter((x) => x !== base).map((x) => x.name), HEADERS));
    if (head) {
      const fk = best(base.columns, def.fields[0].names), key = head.columns.find((c) => fk && flat(c) === flat(fk)) ?? best(head.columns, [...def.fields[0].names, "id"]);
      if (fk && key) m.header = { table: head.name, key, fk }; else head = undefined;
    }
  }
  for (const f of def.fields) {
    const from = f.header && head ? head : base, col = best(from.columns, f.names);
    if (col) m.fields[f.key] = { col, via: guessVia(tables, from, f, col) };
  }
  if (e === "items") m.split = !m.fields.size && !m.fields.color;
  return m;
}

const text = (c: SourceCell) => (c === null || c === undefined ? "" : c instanceof Date ? isoDay(c) : clean(String(c)));
/** Access بيخزن التاريخ من غير منطقة زمنية، والقارئ بيرجعه UTC */
const isoDay = (d: Date) => (Number.isNaN(+d) ? "" : d.toISOString().slice(0, 10));
const number = (c: SourceCell) => { const n = typeof c === "number" ? c : Number(text(c).replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[٬,]/g, "").replace("٫", ".")); return Number.isFinite(n) ? n : 0; };
const idKey = (c: SourceCell) => text(c).toUpperCase();

export type Dictionary = { sizes: string[]; colors: string[] };
/** «برا قطن سادة 85B اسود» ← الاسم + المقاس + اللون. بيقف عند أول كلمة مش مقاس ولا لون من الآخر. */
export function splitName(name: string, d: Dictionary) {
  const sizes = new Map(d.sizes.map((s) => [norm(s), s])), colors = new Map(d.colors.map((c) => [norm(c), c]));
  const words = clean(name).split(" ");
  let size = "", color = "";
  for (let go = true; go && words.length > 1; ) {
    go = false;
    const w = words.at(-1)!.replace(/^[(\[/\-]+|[)\],/\-]+$/g, ""), s = sizes.get(norm(cleanSize(w))), c = colors.get(norm(w));
    if (!w || ["مقاس", "لون", "size"].includes(norm(w))) { words.pop(); go = true; } else if (!size && s) { size = s; words.pop(); go = true; } else if (!color && c) { color = c; words.pop(); go = true; }
  }
  return { name: words.join(" ").replace(/[\s\-/,]+$/, ""), size, color };
}

export type OutRow = Record<string, string | number | null>;
export type LegacyOut = { key: string; branch: string; no: string; day: string | null; customer: string; item: string; code: string; qty: number; total: number };
export type Built = { sheets: { key: string; rows: OutRow[] }[]; legacy: LegacyOut[]; notes: string[] };

/** كل التحويل. تكرار الأسماء والأكواد بيتحل هنا، والمراجعة النهائية على السيرفر زي أي شيت. */
export function build(tables: SourceTable[], maps: Partial<Record<Entity, Mapping | null>>, d: Dictionary, source: string): Built {
  const byName = new Map(tables.map((t) => [t.name, t])), notes: string[] = [], sheets: Built["sheets"] = [], legacy: LegacyOut[] = [];
  const index = new Map<string, Map<string, Record<string, SourceCell>>>();
  const lookup = (table: string, key: string) => { const k = `${table}|${key}`; if (!index.has(k)) index.set(k, new Map((byName.get(table)?.rows ?? []).map((r) => [idKey(r[key]), r]))); return index.get(k)!; };
  const reader = (m: Mapping) => {
    const head = m.header && lookup(m.header.table, m.header.key), def = (k: string) => m.fields[k];
    return (r: Record<string, SourceCell>, k: string, isHeader = false): SourceCell => {
      const p = def(k);
      if (!p) return undefined;
      const row = isHeader && head ? head.get(idKey(r[m.header!.fk])) : r, v = row?.[p.col];
      return p.via ? (lookup(p.via.table, p.via.key).get(idKey(v))?.[p.via.label] ?? undefined) : v;
    };
  };
  const people = (e: "suppliers" | "customers") => {
    const m = maps[e];
    if (!m) return;
    const get = reader(m), out: OutRow[] = [], names = new Map<string, number>(), phones = new Set<string>();
    let twins = 0, credit = 0, zero = 0;
    for (const r of byName.get(m.table)?.rows ?? []) {
      let name = text(get(r, "name")).slice(0, 100);
      if (!name) { zero++; continue; }
      let phone = text(get(r, "phone")).replace(/[^\d+٠-٩]/g, "");
      if (phone.length < 7 || phone.length > 15) phone = "";
      if (phone && phones.has(phone)) phone = "";
      if (phone) phones.add(phone);
      const legacyCode = text(get(r, "legacy")).slice(0, 60), n = (names.get(norm(name)) ?? 0) + 1;
      names.set(norm(name), n);
      if (n > 1 && (e === "suppliers" || !phone)) { name = `${name.slice(0, 80)} (${legacyCode || n})`; twins++; }
      const b = Math.round(number(get(r, "opening")) * 100) / 100;
      if (b < 0) credit++;
      out.push({ name, phone: phone || null, legacy: legacyCode || null, opening: b > 0 ? b : null, [e === "suppliers" ? "address" : "notes"]: (e === "suppliers" ? text(get(r, "address")) : text(get(r, "notes"))).slice(0, 200) || null });
    }
    const title = ENTITIES.find((x) => x.key === e)!.title;
    if (twins) notes.push(`${title}: ${twins} اسم مكرر، اتضاف جنبه الكود القديم`);
    if (credit) notes.push(`${title}: ${credit} رصيده بالسالب (${e === "suppliers" ? "لينا عنده" : "له عندنا"}). النظام بيبدأ الرصيد الافتتاحي بالموجب بس، فراجعهم وسجلهم بإيدك`);
    if (zero) notes.push(`${title}: ${zero} صف من غير اسم اتساب`);
    sheets.push({ key: e, rows: out });
  };
  people("suppliers"); people("customers");

  const codes = new Set<string>(); // كل كود أو باركود هيبقى موجود بعد النقل
  if (maps.items) {
    const m = maps.items, get = reader(m), out: OutRow[] = [], seen = new Map<string, number>(), bars = new Set<string>(), legacies = new Set<string>(), first = new Map<string, { category: string; price: number; cost: number; supplier: string }>();
    let noPrice = 0, dupBar = 0, blank = 0, uneven = 0, twins = 0;
    const supplierNames = new Map(sheets.find((s) => s.key === "suppliers")?.rows.map((r) => [norm(String(r.name)), String(r.name)]) ?? []);
    for (const r of byName.get(m.table)?.rows ?? []) {
      const raw = text(get(r, "name")).slice(0, 180);
      if (!raw) { blank++; continue; }
      const parts = m.split ? splitName(raw, d) : { name: raw, size: "", color: "" };
      const size = cleanSize(text(get(r, "size"))).slice(0, 30) || parts.size || "مقاس واحد", color = text(get(r, "color")).slice(0, 30) || parts.color || "غير محدد", old = text(get(r, "legacy")).slice(0, 60);
      let name = parts.name, price = number(get(r, "price"));
      const cost = Math.max(0, number(get(r, "cost"))), category = text(get(r, "category")).slice(0, 60) || "عام";
      if (!(price > 0)) { noPrice++; price = 0.01; }
      // المنتج له سعر واحد لكل مقاساته. لو السعر مختلف يبقى منتج لوحده
      const base = first.get(norm(name));
      if (base && (base.price !== price || norm(base.category) !== norm(category))) { name = `${name} ${price}`; uneven++; }
      if (!first.has(norm(name))) { const s = text(get(r, "supplier")); first.set(norm(name), { category, price, cost, supplier: supplierNames.get(norm(s)) ?? "" }); }
      const g = first.get(norm(name))!;
      let k = `${norm(name)}|${norm(size)}|${norm(color)}`;
      if (seen.has(k)) { name = `${name} (${old || seen.size})`; twins++; first.set(norm(name), { ...g, category, price, cost }); k = `${norm(name)}|${norm(size)}|${norm(color)}`; }
      seen.set(k, 1);
      let barcode = text(get(r, "barcode")).replace(/\s/g, "").slice(0, 40);
      if (barcode && bars.has(barcode.toUpperCase())) { barcode = ""; dupBar++; }
      if (barcode) { bars.add(barcode.toUpperCase()); codes.add(barcode.toUpperCase()); }
      const f = first.get(norm(name))!;
      const legacyOk = old && !legacies.has(old.toUpperCase());
      if (legacyOk) { legacies.add(old.toUpperCase()); codes.add(old.toUpperCase()); }
      out.push({ name, category: f.category, size, color, price: f.price, cost: f.cost || null, barcode: barcode || null, supplier: f.supplier || null, legacy: legacyOk ? old : null });
    }
    if (noPrice) notes.push(`الأصناف: ${noPrice} صنف من غير سعر بيع، اتسجلوا بقرش. ابحث عنهم وصحح السعر قبل البيع`);
    if (dupBar) notes.push(`الأصناف: ${dupBar} باركود مكرر على أكتر من صنف. أول صنف احتفظ بيه، والباقي هياخد باركود جديد`);
    if (uneven) notes.push(`الأصناف: ${uneven} صنف سعره أو قسمه مختلف عن باقي مقاساته، فاتسجل كمنتج لوحده والسعر جنب اسمه`);
    if (twins) notes.push(`الأصناف: ${twins} صنف مكرر بنفس الاسم والمقاس واللون، اتضاف جنبه الكود القديم`);
    if (blank) notes.push(`الأصناف: ${blank} صف من غير اسم اتساب`);
    sheets.push({ key: "items", rows: out });
  }
  if (maps.balances) {
    const m = maps.balances, get = reader(m), sum = new Map<string, { item: string; location: string; qty: number }>();
    let lost = 0, neg = 0;
    for (const r of byName.get(m.table)?.rows ?? []) {
      const item = idKey(get(r, "item")).slice(0, 60), location = text(get(r, "location")).slice(0, 60) || m.fixed || "", qty = number(get(r, "qty"));
      if (!item || !qty) continue;
      if (maps.items && !codes.has(item)) { lost++; continue; }
      const k = `${item}|${norm(location)}`, was = sum.get(k);
      if (was) was.qty += qty; else sum.set(k, { item, location, qty });
    }
    const out: OutRow[] = [];
    for (const v of sum.values()) { if (v.qty < 0) neg++; else if (Math.round(v.qty)) out.push({ item: v.item, location: v.location, qty: Math.round(v.qty) }); }
    if (lost) notes.push(`الأرصدة: ${lost} صف لأصناف مش موجودة في جدول الأصناف، اتسابوا`);
    if (neg) notes.push(`الأرصدة: ${neg} رصيد بالسالب في النظام القديم، اتحسبوا صفر. الجرد هيظبطهم`);
    sheets.push({ key: "balances", rows: out });
  }
  if (maps.sales) {
    const m = maps.sales, get = reader(m), n = new Map<string, number>();
    for (const r of byName.get(m.table)?.rows ?? []) {
      const no = text(get(r, "no")).slice(0, 40), qty = number(get(r, "qty")) || 1, total = m.fields.total ? number(get(r, "total")) : number(get(r, "price")) * qty, d0 = get(r, "day", true);
      if (!no) continue;
      const branch = text(get(r, "branch", true)).slice(0, 60) || m.fixed || "", day = d0 instanceof Date ? isoDay(d0) : text(d0).replace(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}).*$/, (_, a, b, y) => `${y}-${b.padStart(2, "0")}-${a.padStart(2, "0")}`).slice(0, 10);
      const k = `${source}|${branch}|${no}|${day}`, i = (n.get(k) ?? 0) + 1;
      n.set(k, i);
      legacy.push({ key: `${k}|${i}`, branch, no, day: /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null, customer: text(get(r, "customer", true)).slice(0, 100), item: text(get(r, "item")).slice(0, 200), code: text(get(r, "code")).slice(0, 60), qty, total: Math.round(total * 100) / 100 });
    }
  }
  return { sheets: sheets.filter((s) => s.rows.length), legacy, notes };
}
