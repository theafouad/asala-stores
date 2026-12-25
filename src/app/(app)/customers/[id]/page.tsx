import { desc, eq, sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { payCustomer, saveCustomer } from "@/actions/shop";
import { ActionForm, Modal } from "@/components/client";
import { Field, idOf, Page, Panel, Stats, Table } from "@/components/ui";
import { db, rows } from "@/db";
import { customers, sales } from "@/db/schema";
import { requirePerm } from "@/lib/auth";
import { CUSTOMER_ENTRIES, dateTime, docNo, egp, egpRound, num, PAYMENTS } from "@/lib/format";
import { can } from "@/lib/permissions";
import { CustomerFields } from "../fields";

export const metadata: Metadata = { title: "بيانات عميل" };

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requirePerm("customers.manage");
  const id = idOf((await params).id);
  const [c] = await db.select().from(customers).where(eq(customers.id, id));
  if (!c) notFound();
  const [list, fav, [t]] = await Promise.all([
    db.select().from(sales).where(eq(sales.customerId, id)).orderBy(desc(sales.id)).limit(30),
    rows<{ name: string; size: string; n: number }>(sql`select p.name, v.size, sum(i.qty - i.returned_qty)::int n from sale_items i join sales s on s.id = i.sale_id join variants v on v.id = i.variant_id join products p on p.id = v.product_id where s.customer_id = ${id} group by p.name, v.size having sum(i.qty - i.returned_qty) > 0 order by n desc limit 6`),
    rows<{ n: number; spent: number }>(sql`select count(*)::int n, coalesce(sum(total - refunded), 0)::float8 spent from sales where customer_id = ${id}`),
  ]);
  const acc = await rows<{ id: number; type: keyof typeof CUSTOMER_ENTRIES; amount: number; method: keyof typeof PAYMENTS | null; sale: number | null; note: string; at: number; running: number }>(sql`
    select id, type, amount, method, sale_id sale, note, (extract(epoch from created_at) * 1000)::float8 at, sum(amount) over (order by created_at, id)::float8 running from customer_entries where customer_id = ${id} order by created_at desc, id desc limit 100`);
  const owes = acc[0]?.running ?? 0;
  const opens = (s: { userId: number }) => can(u, "sales.view") || s.userId === u.id;
  return (
    <Page title={c.name} note={<span className="n">{c.phone}</span>} actions={<>{can(u, "pos.credit") && owes > 0 && <Modal label="تحصيل دفعة" title={`تحصيل من ${c.name}`}><ActionForm action={payCustomer.bind(null, id)} submit="تسجيل التحصيل"><p>عليه: <b className="n">{egp(owes)}</b></p><div className="grid gap-3 sm:grid-cols-2"><Field label="المبلغ بالجنيه"><input name="amount" className="input n" inputMode="decimal" required /></Field><Field label="الطريقة"><select name="method" className="input">{Object.entries(PAYMENTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field></div><Field label="ملاحظة"><input name="note" className="input" /></Field></ActionForm></Modal>}<Modal label="تعديل البيانات" title="تعديل العميل" className="btn btn-2"><ActionForm action={saveCustomer.bind(null, id)} submit="حفظ" stay><CustomerFields c={c} /></ActionForm></Modal></>}>
      <div className="grid gap-4">
        <Stats items={[{ label: "إجمالي المشتريات", value: egpRound(t.spent) }, { label: "الفواتير", value: num(t.n) }, { label: "عليه لينا", value: egpRound(owes) }, { label: "متوسط الفاتورة", value: egpRound(t.n ? t.spent / t.n : 0) }]} />
        {c.notes && <p className="panel px-4 py-3">{c.notes}</p>}
        {acc.length > 0 && <Panel title="حساب العميل"><Table head={["الوقت", "البيان", "عليه", "دفع أو رجّع", "الرصيد"]} empty="" count={acc.length}>
          {acc.map((e) => <tr key={e.id}><td className="n">{dateTime(new Date(e.at))}</td><td>{CUSTOMER_ENTRIES[e.type]}{e.sale && ` ${docNo(e.sale)}`}{e.method && ` ${PAYMENTS[e.method]}`}{e.note && <div className="text-[.85rem] text-muted">{e.note}</div>}</td><td className="n">{e.amount > 0 && egp(e.amount)}</td><td className="n">{e.amount < 0 && egp(-e.amount)}</td><td className="n font-medium">{egp(e.running)}</td></tr>)}</Table></Panel>}
        <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
          <Panel title="آخر الفواتير"><Table head={["الفاتورة", "الوقت", "الدفع", "الصافي"]} empty="لسه مفيش فواتير" count={list.length}>
            {list.map((s) => <tr key={s.id}><td className="n">{opens(s) ? <Link href={`/sales/${s.id}`}>{docNo(s.id)}</Link> : docNo(s.id)}</td><td className="n">{dateTime(s.createdAt)}</td><td>{PAYMENTS[s.payment]}</td><td className="n">{egp(s.total - s.refunded)}</td></tr>)}</Table></Panel>
          <Panel title="بتشتري إيه أكتر"><Table head={["الصنف", "المقاس", "القطع"]} empty="لسه مفيش مشتريات" count={fav.length}>{fav.map((f, i) => <tr key={i}><td>{f.name}</td><td>{f.size}</td><td className="n">{f.n}</td></tr>)}</Table></Panel>
        </div>
      </div>
    </Page>
  );
}
