import { sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { updateShelf } from "@/actions/shop";
import { ActionForm, Modal } from "@/components/client";
import { Color, Field, idOf, Page, Panel, Table } from "@/components/ui";
import { rows } from "@/db";
import { requirePerm } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { StockActions } from "../../stock/row-actions";
import { shelfList } from "../../stock/shelf-options";

export const metadata: Metadata = { title: "رف" };

export default async function Shelf({ params }: { params: Promise<{ id: string }> }) {
  const u = await requirePerm("products.view");
  const id = idOf((await params).id), all = await shelfList(), s = all.find((x) => x.id === id);
  if (!s) notFound();
  const move = can(u, "stock.manage");
  const items = await rows<{ id: number; pid: number; name: string; size: string; color: string; qty: number }>(sql`
    select v.id, p.id pid, p.name, v.size, v.color, st.qty from stock st join variants v on v.id = st.variant_id join products p on p.id = v.product_id where st.shelf_id = ${id} and st.qty > 0 order by p.name, v.id`);
  return (
    <Page title={`رف ${s.code}`} note={`${s.location}، عليه ${s.used} قطعة والسعة ${s.capacity}`} actions={<><Link className="btn btn-2" href="/shelves">خريطة الرفوف</Link>{move && <Modal label="تعديل السعة" title="سعة الرف" className="btn btn-2"><ActionForm action={updateShelf.bind(null, id)} submit="حفظ" stay><Field label="السعة بالقطعة"><input name="capacity" className="input n" inputMode="numeric" required defaultValue={s.capacity} /></Field></ActionForm></Modal>}</>}>
      <Panel><Table head={["الصنف", "المقاس", "اللون", "الكمية", ""]} empty="الرف فاضي" count={items.length}>{items.map((i) => <tr key={i.id}><td><Link href={`/products/${i.pid}`}>{i.name}</Link></td><td>{i.size}</td><td><Color name={i.color} /></td><td className="n">{i.qty}</td><td>{move && <StockActions variantId={i.id} shelfId={id} qty={i.qty} name={`${i.name} ${i.size} ${i.color}`} shelves={all} />}</td></tr>)}</Table></Panel>
    </Page>
  );
}
