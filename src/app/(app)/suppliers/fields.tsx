import { Field } from "@/components/ui";
import type { suppliers } from "@/db/schema";
export const SupplierFields = ({ s }: { s?: typeof suppliers.$inferSelect }) => (
  <>
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="اسم المورد"><input name="name" className="input" required defaultValue={s?.name} /></Field>
      <Field label="الكود" hint={s ? undefined : "سيبه فاضي والنظام يولّده"}><input name="code" className="input" dir="ltr" maxLength={20} defaultValue={s?.code} placeholder="SUP-001" /></Field>
      <Field label="الشخص المسؤول"><input name="contact" className="input" defaultValue={s?.contact} /></Field>
      <Field label="التليفون"><input name="phone" className="input" inputMode="tel" defaultValue={s?.phone} /></Field>
      <Field label="الرقم الضريبي"><input name="taxNo" className="input" defaultValue={s?.taxNo} /></Field>
      {!s && <Field label="رصيد افتتاحي بالجنيه" hint="المبلغ اللي علينا له قبل النظام"><input name="opening" className="input n" inputMode="decimal" /></Field>}
    </div>
    <Field label="العنوان"><input name="address" className="input" defaultValue={s?.address} /></Field>
    <Field label="ملاحظات"><textarea name="notes" className="input" defaultValue={s?.notes} /></Field>
    {s && <label className="check"><input type="checkbox" name="active" defaultChecked={s.active} />بنتعامل معاه</label>}
  </>
);
/** موجب = علينا، سالب = لينا */
export const owed = (n: number) => (n > 0 ? "علينا" : n < 0 ? "لينا" : "متسوي");
