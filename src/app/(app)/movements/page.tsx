import { sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { AutoSubmit } from "@/components/client";
import { one, Page, Pager, pageOf, Panel, Table, Tag, type Search } from "@/components/ui";
import { rows } from "@/db";
import { requirePerm } from "@/lib/auth";
import { dateTime, docNo, MOVEMENTS } from "@/lib/format";

export const metadata: Metadata = { title: "حركة المخزن" };
const SIZE = 60;

export default async function Movements({ searchParams }: { searchParams: Search }) {
  await requirePerm("stock.manage");
  const sp = await searchParams, q = one(sp.q), type = one(sp.type), page = pageOf(sp.page), like = `%${q.replace(/[%_\\]/g, "")}%`;
  const list = await rows<{ id: number; at: number; type: keyof typeof MOVEMENTS; delta: number; pid: number; name: string; size: string; color: string; code: string; location: string; note: string; sale: number | null; purchase: number | null; transfer: number | null; sku: string; who: string | null }>(sql`
    select m.id, (extract(epoch from m.created_at) * 1000)::float8 at, m.type, m.delta, p.id pid, p.name, v.size, v.color, sh.code, l.name as location, m.note, m.sale_id sale, m.purchase_id purchase, m.transfer_id transfer, v.sku, u.name who
    from stock_movements m join variants v on v.id = m.variant_id join products p on p.id = v.product_id join shelves sh on sh.id = m.shelf_id join locations l on l.id = sh.location_id left join users u on u.id = m.user_id
    where true ${q ? sql`and (p.name ilike ${like} or sh.code ilike ${like} or v.barcode = ${q} or v.sku ilike ${like})` : sql``} ${type in MOVEMENTS ? sql`and m.type = ${type}` : sql``}
    order by m.created_at desc, m.id desc limit ${SIZE + 1} offset ${(page - 1) * SIZE}`);
  return (
    <Page title="حركة المخزن">
      <Panel>
        <AutoSubmit className="flex flex-wrap gap-3 p-4"><input type="search" name="q" defaultValue={q} className="input max-w-72" aria-label="بحث" placeholder="الصنف أو كود الرف" />
          <select name="type" className="input w-40" aria-label="نوع الحركة" defaultValue={type}><option value="">كل الحركات</option>{Object.entries(MOVEMENTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></AutoSubmit>
        <Table head={["الوقت", "الحركة", "الصنف", "الرف", "الكمية", "بواسطة", "ملاحظة"]} empty="مفيش حركات بالبحث ده" count={list.length}>
          {list.slice(0, SIZE).map((m) => <tr key={m.id}><td className="n">{dateTime(new Date(m.at))}</td><td><Tag tone={m.type === "adjust" ? "warn" : m.type === "receive" ? "good" : m.type === "supplier_return" ? "bad" : ""}>{MOVEMENTS[m.type]}</Tag></td><td><Link href={`/products/${m.pid}`}>{m.name}</Link> <span className="text-muted">{m.size}، {m.color}</span><div className="n text-[.85rem] text-muted" dir="ltr" style={{ textAlign: "right" }}>{m.sku}</div></td><td className="n">{m.location} {m.code}</td><td className="n font-medium" dir="ltr" style={{ textAlign: "right" }}>{m.delta > 0 ? `+${m.delta}` : m.delta}</td><td>{m.who}</td><td>{m.note}{m.sale && <span className="n"> فاتورة {docNo(m.sale)}</span>}{m.purchase && <span className="n"> {m.type === "receive" ? "شراء" : "مرتجع"} {m.purchase}</span>}{m.transfer && <span className="n"> تحويل {docNo(m.transfer)}</span>}</td></tr>)}
        </Table>
        <Pager page={page} more={list.length > SIZE} params={{ q, type }} path="/movements" />
      </Panel>
    </Page>
  );
}
