import { Field } from "@/components/ui";
import { amount } from "@/lib/format";
type P = { name: string; categoryId: number; price: number; cost: number; minStock: number; supplierId: number | null; supplierRef: string };
const plain = (n?: number) => (n === undefined ? "" : amount(n).replace(/,/g, ""));
type Opt = { id: number; name: string };
export const ProductFields = ({ p, cats, sups, showCost }: { p?: P; cats: (Opt & { code: string })[]; sups: Opt[]; showCost: boolean }) => (
  <>
    <Field label="اسم المنتج"><input name="name" className="input" required defaultValue={p?.name} /></Field>
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="القسم"><select name="categoryId" className="input" required defaultValue={p?.categoryId ?? ""}><option value="">اختار</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.code})</option>)}</select></Field>
      <Field label="حد التنبيه" hint="ينبهك لما أي مقاس يوصل للعدد ده"><input name="minStock" className="input n" inputMode="numeric" required defaultValue={p?.minStock ?? 3} /></Field>
      <Field label="سعر البيع بالجنيه"><input name="price" className="input n" inputMode="decimal" required defaultValue={plain(p?.price)} /></Field>
      {showCost && <Field label="التكلفة بالجنيه"><input name="cost" className="input n" inputMode="decimal" required defaultValue={plain(p?.cost)} /></Field>}
      <Field label="المورد"><select name="supplierId" className="input" defaultValue={p?.supplierId ?? ""}><option value="">مش محدد</option>{sups.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
      <Field label="كود الصنف عند المورد"><input name="supplierRef" className="input" dir="ltr" defaultValue={p?.supplierRef} /></Field>
      {!p && <Field label="كود الموديل" hint="سيبه فاضي والنظام يولّده من كود القسم"><input name="code" className="input" dir="ltr" maxLength={20} placeholder="BRA-0001" /></Field>}
    </div>
  </>
);
export const VariantFields = () => (
  <>
    <Field label="المقاسات" hint="افصل بينهم بفاصلة"><input name="sizes" className="input" required placeholder="M، L، XL" /></Field>
    <Field label="الألوان" hint="هيتعمل صنف وباركود لكل مقاس في كل لون"><input name="colors" className="input" required placeholder="أسود، بيج، نبيتي" /></Field>
  </>
);
