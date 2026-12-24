import { sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { saveSupplier } from "@/actions/suppliers";
import { ActionForm, AutoSubmit, Modal } from "@/components/client";
import { one, Page, Panel, Stats, Table, Tag, type Search } from "@/components/ui";
import { rows } from "@/db";
import { requirePerm } from "@/lib/auth";
import { day, egp, egpRound, num, today } from "@/lib/format";
import { can } from "@/lib/permissions";
import { owed, SupplierFields } from "./fields";

export const metadata: Metadata = { title: "الموردين" };
export default async function Suppliers({ searchParams }: { searchParams: Search }) {
  const u = await requirePerm("suppliers.manage"), q = one((await searchParams).q), like = `%${q.replace(/[%_\\]/g, "")}%`;
  const [list, [t]] = await Promise.all([
    rows<{ id: number; code: string; name: string; phone: string; active: boolean; balance: number; bought: number; last: string | null; products: number }>(sql`
      select s.id, s.code, s.name, s.phone, s.active, coalesce(sum(e.amount), 0)::float8 balance, coalesce(sum(e.amount) filter (where e.type in ('purchase', 'return')), 0)::float8 bought,
        max(e.day) filter (where e.type = 'purchase')::text as last, (select count(*) from products p where p.supplier_id = s.id)::int products
      from suppliers s left join supplier_entries e on e.supplier_id = s.id ${q ? sql`where s.name ilike ${like} or s.phone like ${like} or s.code ilike ${like}` : sql``} group by s.id order by s.active desc, balance desc, s.name limit 500`),
    rows<{ due: number; credit: number; month: number; paid: number; n: number }>(sql`
      select coalesce((select sum(b) from (select sum(amount) b from supplier_entries group by supplier_id) x where b > 0), 0)::float8 due, coalesce((select -sum(b) from (select sum(amount) b from supplier_entries group by supplier_id) x where b < 0), 0)::float8 credit,
        coalesce(sum(amount) filter (where type in ('purchase', 'return') and to_char(day, 'YYYY-MM') = ${today().slice(0, 7)}), 0)::float8 as month, coalesce(-sum(amount) filter (where type = 'payment' and to_char(day, 'YYYY-MM') = ${today().slice(0, 7)}), 0)::float8 paid, (select count(*) from suppliers where active)::int n from supplier_entries`),
  ]);
  return (
    <Page title="الموردين" actions={<>{can(u, "data.import") && <Link className="btn btn-2" href="/import">رفع من Excel</Link>}<Modal label="إضافة مورد" title="مورد جديد" className="btn btn-2"><ActionForm action={saveSupplier.bind(null, null)} submit="إضافة المورد"><SupplierFields /></ActionForm></Modal><Link className="btn" href="/purchases/new">فاتورة شراء</Link></>}>
      <div className="grid gap-4">
        <Stats items={[{ label: "علينا للموردين", value: egpRound(t.due), note: t.credit ? `ولينا عندهم ${egpRound(t.credit)}` : undefined }, { label: "مشتريات الشهر", value: egpRound(t.month), note: "بعد المرتجع" }, { label: "اتدفع الشهر ده", value: egpRound(t.paid) }, { label: "الموردين", value: num(t.n) }]} />
        <Panel>
          <AutoSubmit className="p-4"><input type="search" name="q" defaultValue={q} className="input max-w-72" aria-label="بحث" placeholder="الاسم أو الكود أو التليفون" /></AutoSubmit>
          <Table head={["المورد", "الكود", "التليفون", "منتجاته", "إجمالي المشتريات", "آخر فاتورة", "الرصيد"]} empty={q ? "مفيش مورد بالبحث ده" : "أضف أول مورد، أو ارفعهم كلهم من Excel"} count={list.length}>
            {list.map((s) => <tr key={s.id}><td><Link href={`/suppliers/${s.id}`}>{s.name}</Link> {!s.active && <Tag>موقوف</Tag>}</td><td className="n" dir="ltr" style={{ textAlign: "right" }}>{s.code}</td><td className="n">{s.phone}</td><td className="n">{s.products}</td><td className="n">{egp(s.bought)}</td><td className="n">{s.last ? day(s.last) : <span className="text-muted">لسه</span>}</td><td className="n font-medium">{egp(Math.abs(s.balance))} <Tag tone={s.balance > 0 ? "warn" : ""}>{owed(s.balance)}</Tag></td></tr>)}
          </Table>
        </Panel>
      </div>
    </Page>
  );
}
