import { sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { AutoSubmit } from "@/components/client";
import { one, Page, Pager, pageOf, Panel, Table, Tag, type Search } from "@/components/ui";
import { rows } from "@/db";
import { requirePerm } from "@/lib/auth";
import { day, egp, num } from "@/lib/format";

export const metadata: Metadata = { title: "فواتير الشراء" };
const SIZE = 50;
export default async function Purchases({ searchParams }: { searchParams: Search }) {
  await requirePerm("suppliers.manage");
  const sp = await searchParams, q = one(sp.q), page = pageOf(sp.page), like = `%${q.replace(/[%_\\]/g, "")}%`;
  const list = await rows<{ id: number; kind: "purchase" | "return"; ref: string; day: string; total: number; supplier: string; sid: number; units: number; who: string | null }>(sql`
    select p.id, p.kind, p.ref_no ref, p.day::text as day, p.total, s.name supplier, s.id sid, (select sum(qty)::int from purchase_items i where i.purchase_id = p.id) units, u.name who
    from purchases p join suppliers s on s.id = p.supplier_id left join users u on u.id = p.user_id ${q ? sql`where s.name ilike ${like} or p.ref_no ilike ${like}` : sql``} order by p.day desc, p.id desc limit ${SIZE + 1} offset ${(page - 1) * SIZE}`);
  return (
    <Page title="فواتير الشراء" actions={<><Link className="btn btn-2" href="/purchases/new?kind=return">مرتجع لمورد</Link><Link className="btn" href="/purchases/new">فاتورة شراء</Link></>}>
      <Panel><AutoSubmit className="p-4"><input type="search" name="q" defaultValue={q} className="input max-w-72" aria-label="بحث" placeholder="المورد أو رقم فاتورته" /></AutoSubmit>
        <Table head={["رقم", "التاريخ", "المورد", "رقم فاتورة المورد", "القطع", "الإجمالي", "سجلها", ""]} empty={q ? "مفيش فواتير بالبحث ده" : "لسه مفيش فواتير شراء"} count={list.length}>
          {list.slice(0, SIZE).map((p) => <tr key={p.id}><td className="n"><Link href={`/purchases/${p.id}`}>{p.id}</Link></td><td className="n">{day(p.day)}</td><td><Link href={`/suppliers/${p.sid}`}>{p.supplier}</Link></td><td className="n">{p.ref}</td><td className="n">{num(p.units)}</td><td className="n">{egp(p.total)}</td><td>{p.who}</td><td>{p.kind === "return" && <Tag tone="bad">مرتجع</Tag>}</td></tr>)}</Table>
        <Pager page={page} more={list.length > SIZE} params={{ q }} path="/purchases" /></Panel>
    </Page>
  );
}
