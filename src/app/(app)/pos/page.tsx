import { desc, sql } from "drizzle-orm";
import type { Metadata } from "next";
import { BranchPicker } from "@/components/branch-picker";
import { AutoRefresh } from "@/components/client";
import { Page } from "@/components/ui";
import { db, rows } from "@/db";
import { discounts } from "@/db/schema";
import { requirePerm } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { workBranch } from "@/services/branches";
import { ownsBranch } from "@/services/nodes";
import { discountUsable } from "@/services/sales";
import { Pos, type PosItem } from "./pos";

export const metadata: Metadata = { title: "بيع جديد" };

export default async function PosPage() {
  const u = await requirePerm("pos.sell"), { current, list, fixed } = await workBranch(u);
  if (!current) return <Page title="بيع جديد"><p className="panel p-6">حسابك مربوط بفرع موقوف. كلّم المحاسب.</p></Page>;
  if (!(await ownsBranch(current.id))) return (
    <Page title="بيع جديد" actions={!fixed && <BranchPicker list={list} current={current.id} />}><div className="panel p-6"><h2>{current.name} بيبيع من جهاز الديسكتوب بتاعه</h2><p className="mt-2 text-muted">عشان الرصيد مايتلخبطش، البيع للفرع ده من الجهاز بس، والفواتير بتظهر هنا مع كل مزامنة.</p></div></Page>
  );
  const [items, all] = await Promise.all([
    rows<PosItem>(sql`
      select v.id, p.id "productId", p.category_id "categoryId", c.name category, p.name, v.size, v.color, v.sku, v.barcode, p.price,
        coalesce(sum(st.qty) filter (where l.branch_id = ${current.id}), 0)::int qty, coalesce(string_agg(l.name || ' ' || sh.code || ' (' || st.qty || ')', '، ' order by l.sell_priority, sh.code) filter (where st.qty > 0 and l.branch_id = ${current.id}), '') place,
        coalesce(string_agg(l.name || ' (' || st.qty || ')', '، ' order by l.sell_priority) filter (where st.qty > 0 and l.branch_id <> ${current.id}), '') away
      from variants v join products p on p.id = v.product_id join categories c on c.id = p.category_id
        left join stock st on st.variant_id = v.id left join shelves sh on sh.id = st.shelf_id left join locations l on l.id = sh.location_id left join sizes z on z.name = v.size
      where v.active and p.active group by v.id, p.id, c.id, z.sort order by p.name, z.sort, v.id`),
    db.select().from(discounts).orderBy(desc(discounts.id)),
  ]);
  const usable = all.filter((d) => discountUsable(d)).map(({ id, name, kind, value, scope, targetId, minTotal }) => ({ id, name, kind, value, scope, targetId, minTotal }));
  return <><Pos key={current.id} branch={current} picker={!fixed && list.length > 1 ? <BranchPicker list={list} current={current.id} /> : null} canCredit={can(u, "pos.credit")} items={items} discounts={usable} canAddCustomer={can(u, "customers.manage")} /><AutoRefresh seconds={45} /></>;
}
