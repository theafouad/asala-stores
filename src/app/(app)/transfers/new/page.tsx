import { sql } from "drizzle-orm";
import type { Metadata } from "next";
import { BranchPicker } from "@/components/branch-picker";
import type { CatalogItem } from "@/components/item-picker";
import { Page } from "@/components/ui";
import { rows } from "@/db";
import { requirePerm } from "@/lib/auth";
import { workBranch } from "@/services/branches";
import { ownsBranch } from "@/services/nodes";
import { TransferForm } from "./form";

export const metadata: Metadata = { title: "تحويل جديد" };
export default async function NewTransfer() {
  const u = await requirePerm("stock.manage"), { current, list, fixed } = await workBranch(u);
  const picker = !fixed && current && <label className="flex items-center gap-2">من فرع <BranchPicker list={list} current={current.id} /></label>;
  if (!current || list.length < 2) return <Page title="تحويل جديد"><p className="panel p-6">محتاج فرعين على الأقل. أضف الفروع من «الفروع والأجهزة».</p></Page>;
  if (!(await ownsBranch(current.id))) return <Page title="تحويل جديد" actions={picker}><p className="panel p-6">{current.name} شغال بجهاز الديسكتوب بتاعه، فالتحويل منه بيتعمل من الجهاز.</p></Page>;
  const items = await rows<CatalogItem & { qty: number }>(sql`select v.id, v.sku, v.barcode, v.legacy_code legacy, p.name, v.size, v.color, sum(st.qty)::int qty from stock st join shelves sh on sh.id = st.shelf_id join locations l on l.id = sh.location_id join variants v on v.id = st.variant_id join products p on p.id = v.product_id where l.branch_id = ${current.id} and st.qty > 0 group by v.id, p.id order by p.name, v.id`);
  return <Page title="تحويل جديد" note={`البضاعة بتخرج من ${current.name} فورًا، وبتدخل عند الفرع التاني لما يستلمها.`} actions={picker}><TransferForm key={current.id} from={current.id} branches={list.filter((b) => b.id !== current.id).map(({ id, name }) => ({ id, name }))} items={items} /></Page>;
}
