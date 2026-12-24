import { desc, sql } from "drizzle-orm";
import type { Metadata } from "next";
import { AutoRefresh } from "@/components/client";
import { db, rows } from "@/db";
import { discounts } from "@/db/schema";
import { requirePerm } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { discountUsable } from "@/services/sales";
import { Pos, type PosItem } from "./pos";

export const metadata: Metadata = { title: "بيع جديد" };

export default async function PosPage() {
  const u = await requirePerm("pos.sell");
  const [items, all] = await Promise.all([
    rows<PosItem>(sql`
      select v.id, p.id "productId", p.category_id "categoryId", c.name category, p.name, v.size, v.color, v.sku, v.barcode, p.price,
        coalesce(sum(st.qty), 0)::int qty, coalesce(string_agg(l.name || ' ' || sh.code || ' (' || st.qty || ')', '، ' order by l.sell_priority, sh.code) filter (where st.qty > 0), '') place
      from variants v join products p on p.id = v.product_id join categories c on c.id = p.category_id
        left join stock st on st.variant_id = v.id left join shelves sh on sh.id = st.shelf_id left join locations l on l.id = sh.location_id left join sizes z on z.name = v.size
      where v.active and p.active group by v.id, p.id, c.id, z.sort order by p.name, z.sort, v.id`),
    db.select().from(discounts).orderBy(desc(discounts.id)),
  ]);
  const usable = all.filter((d) => discountUsable(d)).map(({ id, name, kind, value, scope, targetId, minTotal }) => ({ id, name, kind, value, scope, targetId, minTotal }));
  return <><Pos items={items} discounts={usable} canAddCustomer={can(u, "customers.manage")} /><AutoRefresh seconds={45} /></>;
}
