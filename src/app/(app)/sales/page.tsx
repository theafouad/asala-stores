import { sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { AutoSubmit } from "@/components/client";
import { idOf, one, Page, Pager, pageOf, Panel, Table, Tag, type Search } from "@/components/ui";
import { rows } from "@/db";
import { requirePerm } from "@/lib/auth";
import { isDay } from "@/lib/form";
import { addDays, dateTime, docNo, egp, parseDocNo, PAYMENTS } from "@/lib/format";
import { allBranches } from "@/services/branches";
import { can } from "@/lib/permissions";

export const metadata: Metadata = { title: "الفواتير" };
const SIZE = 50;

export default async function Sales({ searchParams }: { searchParams: Search }) {
  const u = await requirePerm("sales.view", "pos.sell");
  const sp = await searchParams, q = one(sp.q), day = one(sp.day), br = idOf(one(sp.branch)), page = pageOf(sp.page), all = can(u, "sales.view");
  const like = `%${q.replace(/[%_\\]/g, "")}%`;
  const brs = await allBranches();
  const list = await rows<{ id: number; at: number; customer: string | null; seller: string; branch: string; credit: number; total: number; refunded: number; discount: number; payment: keyof typeof PAYMENTS; units: number }>(sql`
    select s.id, (extract(epoch from s.created_at) * 1000)::float8 at, c.name customer, u.name seller, s.total, s.refunded, s.discount, s.payment, s.credit, b.name branch,
      (select sum(qty)::int from sale_items i where i.sale_id = s.id) units
    from sales s join users u on u.id = s.user_id join branches b on b.id = s.branch_id left join customers c on c.id = s.customer_id
    where true ${all ? sql`` : sql`and s.user_id = ${u.id}`}
      ${q ? (parseDocNo(q) ? sql`and (s.id = ${parseDocNo(q)} or c.phone like ${like})` : sql`and c.name ilike ${like}`) : sql``}
      ${br ? sql`and s.branch_id = ${br}` : sql``} ${isDay(day) ? sql`and s.created_at >= (${day}::timestamp at time zone 'Africa/Cairo') and s.created_at < (${addDays(day, 1)}::timestamp at time zone 'Africa/Cairo')` : sql``}
    order by s.id desc limit ${SIZE + 1} offset ${(page - 1) * SIZE}`);
  return (
    <Page title="الفواتير" note={all ? undefined : "الفواتير اللي انت سجلتها"} actions={can(u, "analytics.view") && <a className="btn btn-2" href={`/api/export/sales${isDay(day) ? `?from=${day}&to=${day}` : ""}`}>تصدير Excel</a>}>
      <Panel>
        <AutoSubmit className="flex flex-wrap gap-3 p-4">
          <input type="search" name="q" defaultValue={q} className="input max-w-72" aria-label="بحث" placeholder="رقم الفاتورة أو اسم العميل أو تليفونه" />
          <input type="date" name="day" defaultValue={day} className="input w-44" aria-label="اليوم" />
          {brs.length > 1 && <select name="branch" className="input w-40" aria-label="الفرع" defaultValue={br || ""}><option value="">كل الفروع</option>{brs.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}
        </AutoSubmit>
        <Table head={["الفاتورة", "الوقت", "العميل", "الكاشير", ...(brs.length > 1 ? ["الفرع"] : []), "القطع", "الدفع", "الإجمالي", ""]} empty="مفيش فواتير بالبحث ده" count={list.length}>
          {list.slice(0, SIZE).map((s) => (
            <tr key={s.id}><td className="n"><Link href={`/sales/${s.id}`}>{docNo(s.id)}</Link></td><td className="n">{dateTime(new Date(s.at))}</td><td>{s.customer ?? <span className="text-muted">من غير اسم</span>}</td><td>{s.seller}</td>{brs.length > 1 && <td>{s.branch}</td>}<td className="n">{s.units}</td><td>{PAYMENTS[s.payment]}</td><td className="n">{egp(s.total)}</td>
              <td>{s.credit > 0 && <Tag tone="bad">آجل {egp(s.credit)}</Tag>} {s.refunded > 0 && <Tag tone="warn">مرتجع {egp(s.refunded)}</Tag>} {s.discount > 0 && <Tag tone="wine">خصم {egp(s.discount)}</Tag>}</td></tr>
          ))}
        </Table>
        <Pager page={page} more={list.length > SIZE} params={{ q, day, branch: br ? String(br) : "" }} path="/sales" />
      </Panel>
    </Page>
  );
}
