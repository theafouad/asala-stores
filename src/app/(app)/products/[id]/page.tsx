import { asc, eq, sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createVariants, receiveStock, updateProduct, updateVariant } from "@/actions/shop";
import { ActionForm, Modal } from "@/components/client";
import { Color, Field, idOf, Page, Panel, Stats, Table, Tag } from "@/components/ui";
import { db, rows } from "@/db";
import { categories, products, suppliers } from "@/db/schema";
import { requirePerm } from "@/lib/auth";
import { egp, num } from "@/lib/format";
import { can } from "@/lib/permissions";
import { ShelfOptions, shelfList } from "../../stock/shelf-options";
import { ProductFields, VariantFields } from "../fields";

export const metadata: Metadata = { title: "منتج" };

export default async function Product({ params }: { params: Promise<{ id: string }> }) {
  const u = await requirePerm("products.view");
  const id = idOf((await params).id);
  const [p] = await db.select().from(products).where(eq(products.id, id));
  if (!p) notFound();
  const showCost = can(u, "cost.view"), edit = can(u, "products.manage"), move = can(u, "stock.manage");
  const [sups, cats, shelves, vs] = await Promise.all([
    db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers).orderBy(suppliers.name),
    db.select().from(categories).orderBy(asc(categories.name)), move ? shelfList() : [],
    rows<{ id: number; sku: string; size: string; color: string; barcode: string; active: boolean; qty: number; sold: number; places: { id: number; place: string; qty: number }[] | null }>(sql`
      select v.id, v.sku, v.size, v.color, v.barcode, v.active, coalesce(sum(st.qty), 0)::int qty,
        json_agg(json_build_object('id', sh.id, 'place', l.name || ' ' || sh.code, 'qty', st.qty) order by l.sell_priority, sh.code) filter (where st.qty > 0) places,
        coalesce((select sum(i.qty - i.returned_qty) from sale_items i join sales s on s.id = i.sale_id where i.variant_id = v.id and s.created_at > now() - interval '30 days'), 0)::int sold
      from variants v left join stock st on st.variant_id = v.id left join shelves sh on sh.id = st.shelf_id left join locations l on l.id = sh.location_id left join sizes z on z.name = v.size where v.product_id = ${id} group by v.id, z.sort order by v.color, z.sort, v.id`),
  ]);
  const qty = vs.reduce((s, v) => s + v.qty, 0), active = vs.filter((v) => v.active);
  return (
    <Page title={p.name} note={<><b dir="ltr" className="n font-medium text-ink">{p.code}</b>، {cats.find((c) => c.id === p.categoryId)?.name}{p.supplierId && <>، المورد {sups.find((s) => s.id === p.supplierId)?.name}{p.supplierRef && <> (<span dir="ltr">{p.supplierRef}</span>)</>}</>} {!p.active && <Tag>موقوف عن البيع</Tag>}</>} actions={<>
      {edit && <Modal label="تعديل المنتج" title="تعديل المنتج" className="btn btn-2"><ActionForm action={updateProduct.bind(null, id)} submit="حفظ" stay><ProductFields p={showCost ? p : { ...p, cost: 0 }} cats={cats} sups={sups} showCost={showCost} /><label className="check"><input type="checkbox" name="active" defaultChecked={p.active} />متاح للبيع</label></ActionForm></Modal>}
      {edit && <Modal label="إضافة مقاسات أو ألوان" title="مقاسات وألوان جديدة" className="btn btn-2"><ActionForm action={createVariants.bind(null, id)} submit="إضافة"><VariantFields /></ActionForm></Modal>}
      <Link className="btn btn-2" href={`/products/${id}/labels`}>طباعة الباركود</Link>
      {can(u, "suppliers.manage") && <Link className="btn" href={`/purchases/new?product=${id}`}>فاتورة شراء</Link>}
      {move && <Modal label="إضافة رصيد" title={`إضافة رصيد ${p.name}`} className="btn btn-2"><p className="mb-3 text-muted">لرصيد أول المدة أو بضاعة من غير فاتورة. البضاعة اللي بفاتورة سجلها من «فاتورة شراء» عشان تدخل في حساب المورد.</p><ActionForm action={receiveStock.bind(null, id)} submit="إضافة الرصيد">
        <Field label="هتتحط على رف"><select name="shelfId" className="input" required defaultValue={vs.flatMap((v) => v.places ?? [])[0]?.id ?? ""}><option value="">اختار الرف</option><ShelfOptions list={shelves} /></select></Field>
        <div className="grid max-h-[40vh] gap-1 overflow-y-auto">{active.map((v) => <label key={v.id} className="flex items-center justify-between gap-3"><span className="flex gap-2"><b className="w-20 font-medium">{v.size}</b><Color name={v.color} /></span><span className="flex items-center gap-3 text-muted"><span className="n text-[.87rem]">الحالي {v.qty}</span><input name={`q${v.id}`} className="input n w-24" inputMode="numeric" placeholder="0" /></span></label>)}</div>
        <Field label="ملاحظة" hint="اسم المورد أو رقم فاتورته"><input name="note" className="input" /></Field></ActionForm></Modal>}</>}>
      <div className="grid gap-4">
        <Stats items={[{ label: "سعر البيع", value: egp(p.price) }, ...(showCost ? [{ label: "التكلفة", value: egp(p.cost), note: `الربح في القطعة ${egp(p.price - p.cost)}` }] : []), { label: "الرصيد", value: num(qty) }, { label: "اتباع آخر 30 يوم", value: num(vs.reduce((s, v) => s + v.sold, 0)) }]} />
        <Panel title="المقاسات والألوان">
          <Table head={["كود الصنف", "المقاس", "اللون", "الرصيد", "مكانه", "اتباع في 30 يوم", "الباركود", ""]} empty="أضف مقاسات وألوان للمنتج" count={vs.length}>
            {vs.map((v) => <tr key={v.id}><td className="n" dir="ltr" style={{ textAlign: "right" }}>{v.sku}</td><td><b className="font-medium">{v.size}</b></td><td><Color name={v.color} /></td><td className="n">{v.qty} {!v.active ? <Tag>موقوف</Tag> : v.qty === 0 ? <Tag tone="bad">خلصان</Tag> : v.qty <= p.minStock && <Tag tone="warn">قليل</Tag>}</td>
              <td>{v.places?.map((x) => <Link key={x.id} href={`/shelves/${x.id}`} className="n me-3 inline-block">{x.place} ({x.qty})</Link>) ?? <span className="text-muted">مش على أي رف</span>}</td><td className="n">{v.sold}</td><td className="n" dir="ltr">{v.barcode}</td>
              <td>{edit && <Modal label="تعديل" title={`${v.size} ${v.color}`} className="btn btn-2 btn-sm"><ActionForm action={updateVariant.bind(null, v.id)} submit="حفظ" stay><Field label="الباركود" hint="لو على المنتج باركود من المصنع، امسحه هنا"><input name="barcode" className="input" dir="ltr" required defaultValue={v.barcode} /></Field><label className="check"><input type="checkbox" name="active" defaultChecked={v.active} />متاح للبيع</label></ActionForm></Modal>}</td></tr>)}
          </Table>
        </Panel>
      </div>
    </Page>
  );
}
