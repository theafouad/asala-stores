import { asc, sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { createProduct } from "@/actions/shop";
import { ActionForm, AutoSubmit, Modal } from "@/components/client";
import { idOf, one, Page, Pager, pageOf, Panel, Table, Tag, type Search } from "@/components/ui";
import { db, rows } from "@/db";
import { categories, suppliers } from "@/db/schema";
import { requirePerm } from "@/lib/auth";
import { egp, pct } from "@/lib/format";
import { can } from "@/lib/permissions";
import { ProductFields, VariantFields } from "./fields";

export const metadata: Metadata = { title: "المنتجات" };
const SIZE = 50;

export default async function Products({ searchParams }: { searchParams: Search }) {
  const u = await requirePerm("products.view");
  const sp = await searchParams, q = one(sp.q), cat = idOf(one(sp.cat)), page = pageOf(sp.page), like = `%${q.replace(/[%_\\]/g, "")}%`;
  const showCost = can(u, "cost.view");
  const [sups, cats, list] = await Promise.all([
    can(u, "products.manage") ? db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers).orderBy(suppliers.name) : [],
    db.select().from(categories).orderBy(asc(categories.name)),
    rows<{ id: number; code: string; name: string; category: string; price: number; cost: number; active: boolean; variants: number; qty: number; low: number }>(sql`
      with q as (select v.id, v.product_id, coalesce(sum(st.qty), 0)::int n from variants v left join stock st on st.variant_id = v.id where v.active group by v.id)
      select p.id, p.code, p.name, c.name category, p.price, ${showCost ? sql`p.cost` : sql`0`} as cost, p.active, count(q.id)::int variants, coalesce(sum(q.n), 0)::int qty, count(q.id) filter (where q.n <= p.min_stock)::int low
      from products p join categories c on c.id = p.category_id left join q on q.product_id = p.id
      where true ${q ? sql`and (p.name ilike ${like} or exists (select 1 from variants b where b.product_id = p.id and (b.barcode = ${q} or b.sku ilike ${like})) or p.supplier_ref ilike ${like})` : sql``} ${cat ? sql`and p.category_id = ${cat}` : sql``}
      group by p.id, c.name order by p.active desc, c.name, p.name limit ${SIZE + 1} offset ${(page - 1) * SIZE}`),
  ]);
  return (
    <Page title="المنتجات" actions={can(u, "products.manage") && <>
      <Link className="btn btn-2" href="/coding">التكويد</Link>
      <Modal label="إضافة منتج" title="منتج جديد"><ActionForm action={createProduct} submit="إضافة المنتج"><ProductFields cats={cats} sups={sups} showCost={showCost} /><VariantFields /></ActionForm></Modal></>}>
      <Panel>
        <AutoSubmit className="flex flex-wrap gap-3 p-4">
          <input type="search" name="q" defaultValue={q} className="input max-w-72" aria-label="بحث" placeholder="الاسم أو الكود أو الباركود" />
          <select name="cat" className="input w-44" aria-label="القسم" defaultValue={cat || ""}><option value="">كل الأقسام</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        </AutoSubmit>
        <Table head={["الكود", "المنتج", "القسم", "السعر", ...(showCost ? ["التكلفة", "هامش الربح"] : []), "الرصيد", ""]} empty="مفيش منتجات بالبحث ده" count={list.length}>
          {list.slice(0, SIZE).map((p) => <tr key={p.id}><td className="n" dir="ltr" style={{ textAlign: "right" }}>{p.code}</td><td><Link href={`/products/${p.id}`}>{p.name}</Link></td><td>{p.category}</td><td className="n">{egp(p.price)}</td>
            {showCost && <><td className="n">{egp(p.cost)}</td><td className="n">{p.price ? pct(((p.price - p.cost) / p.price) * 100) : ""}</td></>}
            <td className="n">{p.qty} <span className="text-[.85rem] text-muted">في {p.variants} صنف</span></td><td>{!p.active ? <Tag>موقوف</Tag> : p.low > 0 && <Tag tone="warn">{p.low} مقاس قرب يخلص</Tag>}</td></tr>)}
        </Table>
        <Pager page={page} more={list.length > SIZE} params={{ q, cat: cat ? String(cat) : "" }} path="/products" />
      </Panel>
    </Page>
  );
}
