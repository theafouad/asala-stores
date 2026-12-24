import { sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/client";
import { Color, idOf, Page, Panel, Stats, Table } from "@/components/ui";
import { rows } from "@/db";
import { requirePerm } from "@/lib/auth";
import { day, egp, num } from "@/lib/format";

export const metadata: Metadata = { title: "فاتورة شراء" };
export default async function Purchase({ params }: { params: Promise<{ id: string }> }) {
  await requirePerm("suppliers.manage");
  const id = idOf((await params).id);
  const [[p], items] = await Promise.all([
    rows<{ kind: string; ref: string; day: string; total: number; note: string; supplier: string; sid: number; who: string | null; paid: number }>(sql`select p.kind, p.ref_no ref, p.day::text as day, p.total, p.note, s.name supplier, s.id sid, u.name who, coalesce((select -sum(amount) from supplier_entries e where e.purchase_id = p.id and e.type = 'payment'), 0)::float8 paid from purchases p join suppliers s on s.id = p.supplier_id left join users u on u.id = p.user_id where p.id = ${id}`),
    rows<{ id: number; pid: number; sku: string; name: string; size: string; color: string; shelf: string; qty: number; cost: number }>(sql`select i.id, p.id pid, v.sku, p.name, v.size, v.color, l.name || ' ' || sh.code shelf, i.qty, i.cost from purchase_items i join variants v on v.id = i.variant_id join products p on p.id = v.product_id join shelves sh on sh.id = i.shelf_id join locations l on l.id = sh.location_id left join sizes z on z.name = v.size where i.purchase_id = ${id} order by p.name, v.color, z.sort, i.id`),
  ]);
  if (!p) notFound();
  const back = p.kind === "return";
  return (
    <Page title={`${back ? "مرتجع لمورد" : "فاتورة شراء"} ${id}`} note={<><Link className="text-wine underline" href={`/suppliers/${p.sid}`}>{p.supplier}</Link>، {day(p.day)}{p.who && `، سجلها ${p.who}`}</>} actions={<PrintButton>طباعة</PrintButton>}>
      <h1 className="mb-3 hidden print:block">{back ? "مرتجع لمورد" : "فاتورة شراء"} {id}، {p.supplier}، {day(p.day)}</h1>
      <div className="grid gap-4">
        <Stats items={[{ label: "الإجمالي", value: egp(p.total) }, ...(back ? [] : [{ label: "اتدفع معاها", value: egp(p.paid) }, { label: "اتحسب علينا", value: egp(p.total - p.paid) }]), { label: "القطع", value: num(items.reduce((s, i) => s + i.qty, 0)) }, { label: "رقم فاتورة المورد", value: p.ref || "مش مكتوب" }]} />
        {p.note && <p className="panel px-4 py-3">{p.note}</p>}
        <Panel><Table head={["كود الصنف", "المنتج", "المقاس", "اللون", "الرف", "الكمية", "سعر الشراء", "الإجمالي"]} empty="" count={items.length}>
          {items.map((i) => <tr key={i.id}><td className="n" dir="ltr" style={{ textAlign: "right" }}>{i.sku}</td><td><Link href={`/products/${i.pid}`}>{i.name}</Link></td><td>{i.size}</td><td><Color name={i.color} /></td><td className="n">{i.shelf}</td><td className="n">{i.qty}</td><td className="n">{egp(i.cost)}</td><td className="n">{egp(i.qty * i.cost)}</td></tr>)}</Table></Panel>
      </div>
    </Page>
  );
}
