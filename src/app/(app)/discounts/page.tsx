import { asc, sql } from "drizzle-orm";
import type { Metadata } from "next";
import { saveDiscount, toggleDiscount } from "@/actions/shop";
import { ActionButton, ActionForm, DiscountTarget, Modal } from "@/components/client";
import { Field, Page, Panel, Table, Tag } from "@/components/ui";
import { db, rows } from "@/db";
import { categories, customers, discounts, products } from "@/db/schema";
import { requirePerm } from "@/lib/auth";
import { giftLabel } from "@/lib/discount";
import { amount, day, egp, today } from "@/lib/format";

export const metadata: Metadata = { title: "الخصومات" };
type D = typeof discounts.$inferSelect;
type Opt = { id: number; name: string };

function Fields({ d, cats, prods, custs }: { d?: D; cats: Opt[]; prods: Opt[]; custs: Opt[] }) {
  const pick = (scope: string, label: string, list: Opt[]) => (
    <Field label={label}><select name={`target_${scope}`} className="input" required defaultValue={d?.scope === scope ? d.targetId ?? "" : ""}><option value="">اختار</option>{list.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>
  );
  return (
    <>
      <Field label="اسم الخصم" hint="الاسم ده بيظهر للكاشير وعلى الفاتورة"><input name="name" className="input" required defaultValue={d?.name} /></Field>
      <DiscountTarget kind={d?.kind ?? "percent"} scope={d?.scope ?? "all"} value={d ? (d.kind !== "fixed" ? String(d.value) : amount(d.value).replace(/,/g, "")) : ""}>
        {{ category: pick("category", "القسم", cats), product: pick("product", "المنتج", prods), customer: pick("customer", "العميل", custs) }}
      </DiscountTarget>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="يبدأ يوم" hint="سيبه فاضي = من دلوقتي"><input type="date" name="startsOn" className="input" defaultValue={d?.startsOn ?? ""} /></Field>
        <Field label="ينتهي يوم" hint="سيبه فاضي = مفتوح"><input type="date" name="endsOn" className="input" defaultValue={d?.endsOn ?? ""} /></Field>
        <Field label="أقل فاتورة بالجنيه"><input name="minTotal" className="input n" inputMode="decimal" defaultValue={d?.minTotal ? amount(d.minTotal).replace(/,/g, "") : ""} /></Field>
        <Field label="أقصى عدد مرات" hint="سيبه فاضي = من غير حد"><input name="maxUses" className="input n" inputMode="numeric" defaultValue={d?.maxUses ?? ""} /></Field>
      </div>
    </>
  );
}

export default async function Discounts() {
  await requirePerm("discounts.manage");
  const [list, cats, prods, custs] = await Promise.all([
    rows<D & { target: string | null; given: number }>(sql`
      select d.id, d.name, d.kind, d.value, d.scope, d.target_id "targetId", d.min_total "minTotal", d.starts_on::text "startsOn", d.ends_on::text "endsOn", d.max_uses "maxUses", d.used_count "usedCount", d.active,
        case d.scope when 'category' then (select name from categories where id = d.target_id) when 'product' then (select name from products where id = d.target_id) when 'customer' then (select name from customers where id = d.target_id) end target,
        coalesce((select sum(discount) from sales s where s.discount_id = d.id), 0)::float8 given
      from discounts d order by d.active desc, d.id desc`),
    db.select({ id: categories.id, name: categories.name }).from(categories).orderBy(asc(categories.name)),
    db.select({ id: products.id, name: products.name }).from(products).orderBy(asc(products.name)),
    db.select({ id: customers.id, name: customers.name }).from(customers).orderBy(asc(customers.name)),
  ]);
  const o = { cats, prods, custs }, T = today();
  const status = (d: D) => !d.active ? <Tag>متوقف</Tag> : d.endsOn && d.endsOn < T ? <Tag>انتهى</Tag> : d.maxUses !== null && d.usedCount >= d.maxUses ? <Tag>خلص عدده</Tag> : d.startsOn && d.startsOn > T ? <Tag tone="warn">لسه ماابتداش</Tag> : <Tag tone="good">متاح للكاشير</Tag>;
  return (
    <Page title="الخصومات" note="الكاشير يقدر يختار من الخصومات المتاحة هنا بس. خصومات مرتبات العمال مكانها «المرتبات»." actions={<Modal label="خصم جديد" title="خصم جديد"><ActionForm action={saveDiscount.bind(null, null)} submit="إتاحة الخصم"><Fields {...o} /></ActionForm></Modal>}>
      <Panel>
        <Table head={["الخصم", "القيمة", "على", "المدة", "اتستخدم", "إجمالي الممنوح", "الحالة", ""]} empty="مفيش خصومات. أضف أول خصم وهيظهر للكاشير فورًا" count={list.length}>
          {list.map((d) => (
            <tr key={d.id}><td>{d.name}</td><td className="n">{d.kind === "gift" ? giftLabel(d.value) : d.kind === "percent" ? `${d.value}%` : egp(d.value)}</td>
              <td>{d.target ?? (d.kind === "gift" ? "أي أصناف" : "الفاتورة كلها")}{d.minTotal > 0 && <div className="text-[.85rem] text-muted">من {egp(d.minTotal)}</div>}</td>
              <td className="n text-[.9rem]">{d.startsOn || d.endsOn ? `${d.startsOn ? day(d.startsOn) : "من الأول"} إلى ${d.endsOn ? day(d.endsOn) : "مفتوح"}` : "مفتوح"}</td>
              <td className="n">{d.usedCount}{d.maxUses !== null && ` من ${d.maxUses}`}</td><td className="n">{egp(d.given)}</td><td>{status(d)}</td>
              <td><div className="flex gap-2"><Modal label="تعديل" title="تعديل الخصم" className="btn btn-2 btn-sm"><ActionForm action={saveDiscount.bind(null, d.id)} submit="حفظ" stay><Fields d={d} {...o} /></ActionForm></Modal>
                <ActionButton action={toggleDiscount.bind(null, d.id, !d.active)}>{d.active ? "إيقاف" : "تشغيل"}</ActionButton></div></td></tr>
          ))}
        </Table>
      </Panel>
    </Page>
  );
}
