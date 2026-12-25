import { sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { saveCustomer } from "@/actions/shop";
import { ActionForm, AutoSubmit, Modal } from "@/components/client";
import { one, Page, Pager, pageOf, Panel, Table, Tag, type Search } from "@/components/ui";
import { rows } from "@/db";
import { requirePerm } from "@/lib/auth";
import { day, egp } from "@/lib/format";
import { can } from "@/lib/permissions";
import { CustomerFields } from "./fields";

export const metadata: Metadata = { title: "العملاء" };
const SIZE = 50;

export default async function Customers({ searchParams }: { searchParams: Search }) {
  const u = await requirePerm("customers.manage");
  const sp = await searchParams, q = one(sp.q), debt = one(sp.debt) === "1", page = pageOf(sp.page), like = `%${q.replace(/[%_\\]/g, "")}%`;
  const list = await rows<{ id: number; name: string; phone: string | null; n: number; spent: number; owes: number; last: string | null }>(sql`
    select c.id, c.name, c.phone, count(s.id)::int n, coalesce(sum(s.total - s.refunded), 0)::float8 spent, to_char(max(s.created_at) at time zone 'Africa/Cairo', 'YYYY-MM-DD') as last,
      coalesce((select sum(amount) from customer_entries e where e.customer_id = c.id), 0)::float8 owes
    from customers c left join sales s on s.customer_id = c.id ${q ? sql`where (c.name ilike ${like} or c.phone like ${like})` : sql``}
    ${debt ? sql`${q ? sql`and` : sql`where`} coalesce((select sum(amount) from customer_entries e where e.customer_id = c.id), 0) > 0` : sql``}
    group by c.id order by ${debt ? sql`owes desc` : sql`spent desc`}, c.id limit ${SIZE + 1} offset ${(page - 1) * SIZE}`);
  return (
    <Page title="العملاء" actions={<>{can(u, "data.import") && <Link className="btn btn-2" href="/import">رفع من Excel</Link>}<Modal label="إضافة عميل" title="عميل جديد"><ActionForm action={saveCustomer.bind(null, null)} submit="إضافة العميل"><CustomerFields /></ActionForm></Modal></>}>
      <Panel>
        <AutoSubmit className="flex flex-wrap items-center gap-4 p-4"><input type="search" name="q" defaultValue={q} className="input max-w-72" aria-label="بحث" placeholder="الاسم أو التليفون" /><label className="check"><input type="checkbox" name="debt" value="1" defaultChecked={debt} />اللي عليهم فلوس بس</label></AutoSubmit>
        <Table head={["العميل", "التليفون", "الفواتير", "إجمالي المشتريات", "عليه", "آخر زيارة"]} empty="مفيش عملاء بالبحث ده" count={list.length}>
          {list.slice(0, SIZE).map((c) => <tr key={c.id}><td><Link href={`/customers/${c.id}`}>{c.name}</Link></td><td className="n">{c.phone}</td><td className="n">{c.n}</td><td className="n">{egp(c.spent)}</td><td className="n">{c.owes > 0 ? <Tag tone="warn">{egp(c.owes)}</Tag> : <span className="text-muted">0</span>}</td><td className="n">{c.last ? day(c.last) : "لسه مااشترتش"}</td></tr>)}
        </Table>
        <Pager page={page} more={list.length > SIZE} params={{ q, debt: debt ? "1" : "" }} path="/customers" />
      </Panel>
    </Page>
  );
}
