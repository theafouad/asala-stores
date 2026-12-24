import { sql } from "drizzle-orm";
import { rows } from "@/db";
import { getUser } from "@/lib/auth";
import { isDay } from "@/lib/form";
import { addDays, PAYMENTS, today } from "@/lib/format";
import { can, type Permission } from "@/lib/permissions";
import { isMonth, payroll } from "@/services/hr";

const NEED: Record<string, Permission> = { sales: "analytics.view", stock: "stock.manage", payroll: "payroll.manage" };
const cell = (v: unknown) => {
  let s = v === null || v === undefined ? "" : String(v);
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = "'" + s; // منع تنفيذ معادلات من نص مكتوب
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function GET(req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params, user = await getUser(), q = new URL(req.url).searchParams;
  if (!user) return new Response("سجّل الدخول الأول", { status: 401 });
  if (!Object.hasOwn(NEED, kind)) return new Response("غير موجود", { status: 404 });
  if (!can(user, NEED[kind])) return new Response("مش من صلاحياتك", { status: 403 });
  const T = today(), cost = can(user, "cost.view");
  let head: string[], data: unknown[][], name = `${kind}-${T}`;
  if (kind === "sales") {
    const to = isDay(q.get("to") ?? "") ? q.get("to")! : T, from = isDay(q.get("from") ?? "") ? q.get("from")! : addDays(to, -29);
    const list = await rows<Record<string, unknown> & { payment: keyof typeof PAYMENTS }>(sql`
      select s.id, to_char(s.created_at at time zone 'Africa/Cairo', 'YYYY-MM-DD HH24:MI') at, u.name seller, c.name customer, p.name product, v.size, v.color, i.qty, i.returned_qty ret, i.price / 100.0::float8 price, i.discount / 100.0::float8 disc,
        round((i.qty * i.price - i.discount)::numeric * (i.qty - i.returned_qty) / i.qty / 100, 2)::float8 net, (i.qty - i.returned_qty) * i.cost / 100.0::float8 as cost, s.payment
      from sales s join sale_items i on i.sale_id = s.id join variants v on v.id = i.variant_id join products p on p.id = v.product_id join users u on u.id = s.user_id left join customers c on c.id = s.customer_id
      where s.created_at >= (${from}::timestamp at time zone 'Africa/Cairo') and s.created_at < (${addDays(to, 1)}::timestamp at time zone 'Africa/Cairo') order by s.id, i.id limit 100000`);
    head = ["الفاتورة", "التاريخ", "الكاشير", "العميل", "المنتج", "المقاس", "اللون", "الكمية", "المرتجع", "السعر", "الخصم", "الصافي", "الدفع", ...(cost ? ["التكلفة"] : [])];
    data = list.map((r) => [r.id, r.at, r.seller, r.customer, r.product, r.size, r.color, r.qty, r.ret, r.price, r.disc, r.net, PAYMENTS[r.payment], ...(cost ? [r.cost] : [])]);
    name = `sales-${from}-${to}`;
  } else if (kind === "stock") {
    const list = await rows<Record<string, unknown>>(sql`select p.name, c.name cat, v.size, v.color, v.barcode, v.sku, l.name as loc, sh.code, st.qty, p.price / 100.0::float8 price, p.cost / 100.0::float8 as cost from stock st join variants v on v.id = st.variant_id join products p on p.id = v.product_id join categories c on c.id = p.category_id join shelves sh on sh.id = st.shelf_id join locations l on l.id = sh.location_id where st.qty > 0 order by p.name, v.id, sh.code`);
    head = ["كود الصنف", "المنتج", "القسم", "المقاس", "اللون", "الباركود", "المكان", "الرف", "الكمية", "السعر", ...(cost ? ["التكلفة"] : [])];
    data = list.map((r) => [r.sku, r.name, r.cat, r.size, r.color, `="${String(r.barcode).replace(/[^\w.-]/g, "")}"`, r.loc, r.code, r.qty, r.price, ...(cost ? [r.cost] : [])]);
  } else {
    const m = isMonth(q.get("month") ?? "") ? q.get("month")! : T.slice(0, 7);
    head = ["العامل", "الوظيفة", "الأساسي", "أيام الحضور", "أيام الغياب", "خصم الغياب", "دقائق التأخير", "خصم التأخير", "بدون مرتب", "مكافآت", "خصومات", "سلف", "الصافي", "اتصرف يوم"];
    data = (await payroll(m)).map((p) => [p.name, p.jobTitle, p.base / 100, p.present, p.absent, p.absentCut / 100, p.lateMinutes, p.lateCut / 100, p.unpaidCut / 100, p.bonus / 100, p.deduction / 100, p.advance / 100, p.net / 100, p.paidAt]);
    name = `payroll-${m}`;
  }
  const safeFormula = (v: unknown) => typeof v === "string" && /^="[\w.-]*"$/.test(v) ? `"${v.replace(/"/g, '""')}"` : cell(v);
  // BOM عشان Excel يقرا العربي صح
  return new Response("\ufeff" + [head, ...data].map((r) => r.map(safeFormula).join(",")).join("\r\n"), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}.csv"`, "cache-control": "no-store" },
  });
}
