import { sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { idOf, one, Page, type Search } from "@/components/ui";
import { rows } from "@/db";
import { requirePerm } from "@/lib/auth";
import { today } from "@/lib/format";
import { shelfList } from "../../stock/shelf-options";
import { PurchaseForm, type BuyItem } from "./form";

export const metadata: Metadata = { title: "فاتورة شراء جديدة" };
export default async function NewPurchase({ searchParams }: { searchParams: Search }) {
  await requirePerm("suppliers.manage");
  const sp = await searchParams, kind = one(sp.kind) === "return" ? "return" : "purchase";
  const [sups, items, shelves] = await Promise.all([
    rows<{ id: number; name: string; code: string; balance: number }>(sql`select s.id, s.name, s.code, coalesce(sum(e.amount), 0)::float8 balance from suppliers s left join supplier_entries e on e.supplier_id = s.id ${kind === "purchase" ? sql`where s.active` : sql``} group by s.id order by s.name`),
    rows<BuyItem>(sql`select v.id, v.sku, v.size, v.color, p.id "productId", p.code, p.name, p.cost, p.supplier_id "supplierId", p.supplier_ref ref, coalesce(sum(st.qty), 0)::int qty, (array_agg(st.shelf_id order by st.qty desc) filter (where st.qty > 0))[1] shelf
      from variants v join products p on p.id = v.product_id left join stock st on st.variant_id = v.id left join sizes z on z.name = v.size ${kind === "purchase" ? sql`where v.active and p.active` : sql``} group by v.id, p.id, z.sort order by p.name, z.sort, v.id`),
    shelfList(),
  ]);
  const product = idOf(one(sp.product)), supplier = idOf(one(sp.supplier)) || items.find((i) => i.productId === product)?.supplierId || 0;
  const missing = !sups.length ? ["مفيش موردين متسجلين", "/suppliers", "إضافة مورد"] : !items.length ? ["مفيش منتجات متسجلة", "/products", "إضافة منتج"] : !shelves.length ? ["مفيش رفوف متسجلة", "/shelves", "إضافة رفوف"] : null;
  return (
    <Page title={kind === "return" ? "مرتجع لمورد" : "فاتورة شراء جديدة"} note={kind === "return" ? "البضاعة بتخرج من الرف وقيمتها بتتخصم من حساب المورد." : "البضاعة بتدخل الرف وقيمتها بتتضاف لحساب المورد."}>
      {missing ? <div className="panel p-6"><p className="mb-3">{missing[0]}. ابدأ بيهم الأول.</p><Link className="btn" href={missing[1]}>{missing[2]}</Link></div>
        : <PurchaseForm key={kind} kind={kind} sups={sups} items={items} shelves={shelves} today={today()} product={product} supplier={supplier} />}
    </Page>
  );
}
