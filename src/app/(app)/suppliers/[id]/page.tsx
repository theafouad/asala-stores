import { eq, sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { deletePayment, paySupplier, saveSupplier } from "@/actions/suppliers";
import { ActionButton, ActionForm, Modal, PrintButton } from "@/components/client";
import { PrintLogo } from "@/components/logo";
import { Field, idOf, Page, Panel, Stats, Table, Tag } from "@/components/ui";
import { db, rows } from "@/db";
import { suppliers } from "@/db/schema";
import { requirePerm } from "@/lib/auth";
import { day, egp, PAYMENTS, SUPPLIER_ENTRIES, today } from "@/lib/format";
import { getSettings } from "@/services/core";
import { owed, SupplierFields } from "../fields";

export const metadata: Metadata = { title: "كشف حساب مورد" };
export default async function Supplier({ params }: { params: Promise<{ id: string }> }) {
  await requirePerm("suppliers.manage");
  const id = idOf((await params).id), [s] = await db.select().from(suppliers).where(eq(suppliers.id, id));
  if (!s) notFound();
  const [list, prods, shop] = await Promise.all([
    rows<{ id: number; type: keyof typeof SUPPLIER_ENTRIES; amount: number; day: string; method: keyof typeof PAYMENTS | null; purchase: number | null; ref: string | null; note: string; running: number }>(sql`
      select * from (select e.id, e.type, e.amount, e.day::text as day, e.method, e.purchase_id purchase, p.ref_no ref, e.note, sum(e.amount) over (order by e.day, e.id)::float8 running
        from supplier_entries e left join purchases p on p.id = e.purchase_id where e.supplier_id = ${id}) x order by day desc, id desc limit 500`),
    rows<{ id: number; code: string; name: string; ref: string; cost: number; qty: number }>(sql`select p.id, p.code, p.name, p.supplier_ref ref, p.cost, coalesce((select sum(st.qty) from stock st join variants v on v.id = st.variant_id where v.product_id = p.id), 0)::int qty from products p where p.supplier_id = ${id} order by p.name`),
    getSettings(),
  ]);
  const balance = list[0]?.running ?? 0, sum = (t: string) => list.filter((e) => e.type === t).reduce((a, e) => a + Math.abs(e.amount), 0);
  return (
    <Page title={s.name} note={<><span className="n" dir="ltr">{s.code}</span>{s.contact && `، ${s.contact}`}{s.phone && <>، <span className="n">{s.phone}</span></>}{!s.active && <> <Tag>موقوف</Tag></>}</>} actions={<>
      <Modal label="تعديل" title="تعديل المورد" className="btn btn-2"><ActionForm action={saveSupplier.bind(null, id)} submit="حفظ" stay><SupplierFields s={s} /></ActionForm></Modal>
      <PrintButton className="btn btn-2">طباعة الكشف</PrintButton><Link className="btn btn-2" href={`/purchases/new?supplier=${id}&kind=return`}>مرتجع للمورد</Link><Link className="btn btn-2" href={`/purchases/new?supplier=${id}`}>فاتورة شراء</Link>
      <Modal label="تسجيل دفعة" title={`دفعة لـ ${s.name}`}><ActionForm action={paySupplier.bind(null, id)} submit="تسجيل الدفعة">
        <p>الرصيد الحالي: <b className="n">{egp(Math.abs(balance))}</b> {owed(balance)}</p>
        <div className="grid gap-3 sm:grid-cols-3"><Field label="المبلغ بالجنيه"><input name="amount" className="input n" inputMode="decimal" required /></Field><Field label="الطريقة"><select name="method" className="input">{Object.entries(PAYMENTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field><Field label="التاريخ"><input type="date" name="day" className="input" required max={today()} defaultValue={today()} /></Field></div>
        <Field label="ملاحظة"><input name="note" className="input" placeholder="رقم التحويل أو الإيصال" /></Field></ActionForm></Modal></>}>
      <div className="mb-4 hidden print:block"><PrintLogo className="mb-2 w-36" /><h1>{shop.shopName}: كشف حساب {s.name}</h1><p>{day(today())}</p></div>
      <div className="grid gap-4">
        <Stats items={[{ label: `الرصيد (${owed(balance)})`, value: egp(Math.abs(balance)) }, { label: "مشتريات", value: egp(sum("purchase")) }, { label: "مرتجع", value: egp(sum("return")) }, { label: "مدفوع", value: egp(sum("payment")) }]} />
        <Panel title="كشف الحساب"><Table head={["التاريخ", "البيان", "علينا", "دفعنا أو رجّعنا", "الرصيد", ""]} empty="لسه مفيش تعاملات. ابدأ بفاتورة شراء" count={list.length}>
          {list.map((e) => <tr key={e.id}><td className="n">{day(e.day)}</td><td>{e.purchase && e.type !== "payment" ? <Link href={`/purchases/${e.purchase}`}>{SUPPLIER_ENTRIES[e.type]} {e.ref || e.purchase}</Link> : <>{SUPPLIER_ENTRIES[e.type]}{e.method && ` ${PAYMENTS[e.method]}`}</>}{e.note && <div className="text-[.85rem] text-muted">{e.note}</div>}</td><td className="n">{e.amount > 0 && egp(e.amount)}</td><td className="n">{e.amount < 0 && egp(-e.amount)}</td><td className="n font-medium">{egp(e.running)}</td>
            <td className="no-print">{e.type === "payment" && <ActionButton action={deletePayment.bind(null, e.id)} confirm={`تمسح دفعة ${egp(-e.amount)}؟ الرصيد هيرجع زي ما كان قبلها.`} className="btn btn-bad btn-sm">مسح</ActionButton>}</td></tr>)}</Table></Panel>
        <Panel title="منتجاته" className="no-print"><Table head={["الكود", "المنتج", "كوده عند المورد", "التكلفة", "الرصيد"]} empty="مفيش منتجات مربوطة بالمورد. بتتربط لوحدها مع أول فاتورة شراء" count={prods.length}>
          {prods.map((p) => <tr key={p.id}><td className="n" dir="ltr" style={{ textAlign: "right" }}>{p.code}</td><td><Link href={`/products/${p.id}`}>{p.name}</Link></td><td dir="ltr" style={{ textAlign: "right" }}>{p.ref}</td><td className="n">{egp(p.cost)}</td><td className="n">{p.qty}</td></tr>)}</Table></Panel>
      </div>
    </Page>
  );
}
