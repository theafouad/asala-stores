import { sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { AutoSubmit } from "@/components/client";
import { Color, idOf, one, Page, Pager, pageOf, Panel, Stats, Table, Tabs, Tag, type Search } from "@/components/ui";
import { db, rows } from "@/db";
import { locations } from "@/db/schema";
import { requirePerm } from "@/lib/auth";
import { egpRound, num } from "@/lib/format";
import { can } from "@/lib/permissions";
import { stockValue } from "@/services/analytics";
import { StockActions } from "./row-actions";
import { shelfList } from "./shelf-options";

export const metadata: Metadata = { title: "الأرصدة" };
const SIZE = 50;
type Row = { id: number; sku: string; pid: number; name: string; size: string; color: string; qty: number; min: number; shelf?: number; code?: string; location?: string };

export default async function Stock({ searchParams }: { searchParams: Search }) {
  const u = await requirePerm("products.view");
  const sp = await searchParams, low = one(sp.tab) === "low", q = one(sp.q), loc = idOf(one(sp.loc)), page = pageOf(sp.page), like = `%${q.replace(/[%_\\]/g, "")}%`;
  const move = can(u, "stock.manage"), offset = (page - 1) * SIZE;
  const find = q ? sql`and (p.name ilike ${like} or v.color ilike ${like} or v.size ilike ${q} or v.barcode = ${q} or v.sku ilike ${like} ${low ? sql`` : sql`or sh.code ilike ${like}`})` : sql``;
  const [locs, shelves, value, list] = await Promise.all([
    db.select().from(locations).orderBy(locations.sellPriority), move && !low ? shelfList() : [], stockValue(),
    low
      ? rows<Row>(sql`
          select v.id, v.sku, p.id pid, p.name, v.size, v.color, coalesce(sum(st.qty), 0)::int qty, p.min_stock min from variants v join products p on p.id = v.product_id left join stock st on st.variant_id = v.id
          where v.active and p.active ${find} group by v.id, p.id having coalesce(sum(st.qty), 0) <= p.min_stock order by qty, p.name, v.id limit ${SIZE + 1} offset ${offset}`)
      : rows<Row>(sql`
          select v.id, v.sku, p.id pid, p.name, v.size, v.color, st.qty, p.min_stock min, sh.id shelf, sh.code, l.name as location from stock st join variants v on v.id = st.variant_id join products p on p.id = v.product_id join shelves sh on sh.id = st.shelf_id join locations l on l.id = sh.location_id
          where st.qty > 0 ${find} ${loc ? sql`and l.id = ${loc}` : sql``} order by l.sell_priority, sh.rack, sh.level, sh.slot, v.id limit ${SIZE + 1} offset ${offset}`),
  ]);
  return (
    <Page title="الأرصدة" note={move ? "البضاعة الجديدة بتدخل من «فواتير الشراء»، أو «إضافة رصيد» من صفحة المنتج." : undefined} actions={can(u, "stock.manage") && <a className="btn btn-2" href="/api/export/stock">تصدير Excel</a>}>
      <div className="mb-4"><Stats items={[{ label: "القطع الموجودة", value: num(value.units) }, ...(can(u, "cost.view") ? [{ label: "قيمتها بالتكلفة", value: egpRound(value.cost) }, { label: "قيمتها بسعر البيع", value: egpRound(value.price) }] : []), { label: "قرب يخلص", value: num(value.low) }, { label: "خلصان", value: num(value.out) }]} /></div>
      <Tabs current={low ? "low" : "all"} items={[{ key: "all", href: "/stock", label: "على الرفوف" }, { key: "low", href: "/stock?tab=low", label: "النواقص" }]} />
      <Panel>
        <AutoSubmit key={String(low)} className="flex flex-wrap gap-3 p-4">
          {low && <input type="hidden" name="tab" value="low" />}
          <input type="search" name="q" defaultValue={q} className="input max-w-72" aria-label="بحث" placeholder={low ? "الصنف أو اللون أو المقاس" : "الصنف أو كوده أو اللون أو الرف"} />
          {!low && <select name="loc" className="input w-40" aria-label="المكان" defaultValue={loc || ""}><option value="">كل الأماكن</option>{locs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>}
        </AutoSubmit>
        <Table head={["الصنف", "المقاس", "اللون", ...(low ? ["الرصيد الكلي", "حد التنبيه"] : ["المكان", "الرف", "الكمية", ""])]} empty={low ? "مفيش نواقص" : "مفيش أرصدة بالبحث ده"} count={list.length}>
          {list.slice(0, SIZE).map((r) => <tr key={`${r.id}-${r.shelf ?? ""}`}><td><Link href={`/products/${r.pid}`}>{r.name}</Link><div className="n text-[.85rem] text-muted" dir="ltr" style={{ textAlign: "right" }}>{r.sku}</div></td><td>{r.size}</td><td><Color name={r.color} /></td>
            {r.shelf ? <><td>{r.location}</td><td className="n"><Link href={`/shelves/${r.shelf}`}>{r.code}</Link></td><td className="n">{r.qty}</td><td>{move && <StockActions variantId={r.id} shelfId={r.shelf} qty={r.qty} name={`${r.name} ${r.size} ${r.color}`} shelves={shelves} />}</td></>
              : <><td className="n">{r.qty} {r.qty === 0 && <Tag tone="bad">خلصان</Tag>}</td><td className="n">{r.min}</td></>}</tr>)}
        </Table>
        <Pager page={page} more={list.length > SIZE} params={{ q, loc: loc ? String(loc) : "", tab: low ? "low" : "" }} path="/stock" />
      </Panel>
    </Page>
  );
}
