import { sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { newStocktake } from "@/actions/ops";
import { ActionForm, Modal } from "@/components/client";
import { Field, Page, Panel, Table, Tag } from "@/components/ui";
import { db, rows } from "@/db";
import { categories } from "@/db/schema";
import { requirePerm } from "@/lib/auth";
import { dateTime, docNo, egp, num } from "@/lib/format";
import { can } from "@/lib/permissions";
import { thisNode } from "@/services/nodes";
import { STATUS } from "./status";

export const metadata: Metadata = { title: "الجرد" };
export default async function Stocktakes() {
  const u = await requirePerm("stocktake.count", "stocktake.approve"), node = await thisNode(), only = node?.branchId ?? u.branchId, boss = can(u, "stocktake.approve"), cost = can(u, "cost.view");
  const [list, places, cats] = await Promise.all([
    rows<{ id: number; place: string; branch: string; cat: string | null; status: keyof typeof STATUS; at: number; items: number; pieces: number; diff: number | null; money: number | null; shelf: boolean }>(sql`
      select s.id, l.name place, b.name branch, c.name cat, s.status, s.by_shelf shelf, (extract(epoch from s.created_at) * 1000)::float8 at, (select count(distinct variant_id)::int from stocktake_lines x where x.stocktake_id = s.id) items, (select coalesce(sum(qty), 0)::int from stocktake_lines x where x.stocktake_id = s.id) pieces,
        (select sum(counted - expected)::int from stocktake_results r where r.stocktake_id = s.id) diff, (select sum((counted - expected) * cost)::float8 from stocktake_results r where r.stocktake_id = s.id) as money
      from stocktakes s join locations l on l.id = s.location_id join branches b on b.id = s.branch_id left join categories c on c.id = s.category_id ${only ? sql`where s.branch_id = ${only}` : sql``} order by (s.status in ('counting', 'review', 'approved')) desc, s.id desc limit 200`),
    rows<{ id: number; name: string; branch: string; busy: boolean }>(sql`select l.id, l.name, b.name branch, coalesce(n.id, 0) <> ${node?.id ?? 0} busy from locations l join branches b on b.id = l.branch_id left join nodes n on n.branch_id = b.id and n.active where b.active ${only ? sql`and b.id = ${only}` : sql``} order by l.sell_priority`),
    db.select().from(categories).orderBy(categories.name),
  ]);
  const money = boss && cost;
  return (
    <Page title="الجرد" actions={boss && <Modal label="جرد جديد" title="جرد جديد"><ActionForm action={newStocktake} submit="بدء الجرد">
      <Field label="المكان"><select name="locationId" className="input" required defaultValue=""><option value="">اختار</option>{places.map((p) => <option key={p.id} value={p.id} disabled={p.busy}>{p.name}{p.name !== p.branch ? ` (${p.branch})` : ""}{p.busy ? ": الجرد من جهاز الفرع" : ""}</option>)}</select></Field>
      <fieldset className="grid gap-1"><legend className="mb-1 text-[.87rem] font-medium">طريقة العد</legend><label className="check"><input type="radio" name="byShelf" value="0" defaultChecked />المكان كله مرة واحدة: الكاشير بيمسح وخلاص</label><label className="check"><input type="radio" name="byShelf" value="1" />رف رف: بيختار الرف وبعدين يعد اللي عليه</label></fieldset>
      <Field label="القسم" hint="سيبه فاضي لجرد كل الأصناف"><select name="categoryId" className="input"><option value="">كل الأقسام</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field label="ملاحظة"><input name="note" className="input" /></Field><p className="text-[.87rem] text-muted">المحل يقدر يبيع عادي أثناء الجرد. الفرق بيتحسب على رصيد لحظة العد.</p></ActionForm></Modal>}>
      <Panel><Table head={["رقم", "المكان", "بدأ", "الحالة", "أصناف", "قطع", "الفرق", ...(money ? ["قيمة الفرق"] : [])]} empty={boss ? "ابدأ أول جرد" : "مفيش جرد مفتوح دلوقتي"} count={list.length}>
        {list.map((s) => <tr key={s.id}><td className="n"><Link href={`/stocktakes/${s.id}`}>{docNo(s.id)}</Link></td><td>{s.place}{s.place !== s.branch && <span className="text-muted"> {s.branch}</span>}<div className="text-[.85rem] text-muted">{s.cat ?? "كل الأقسام"}{s.shelf && "، بالرف"}</div></td><td className="n">{dateTime(new Date(s.at))}</td><td><Tag tone={STATUS[s.status][1]}>{STATUS[s.status][0]}</Tag></td><td className="n">{num(s.items)}</td><td className="n">{num(s.pieces)}</td><td className="n">{s.diff ?? ""}</td>{money && <td className="n">{s.money !== null && egp(s.money)}</td>}</tr>)}</Table></Panel>
    </Page>
  );
}
