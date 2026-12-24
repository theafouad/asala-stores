import { Field } from "@/components/ui";
export const CustomerFields = ({ c }: { c?: { name: string; phone: string | null; notes: string } }) => (
  <>
    <Field label="الاسم"><input name="name" className="input" required defaultValue={c?.name} /></Field>
    <Field label="التليفون"><input name="phone" className="input" inputMode="tel" defaultValue={c?.phone ?? ""} /></Field>
    <Field label="ملاحظات" hint="المقاس المعتاد، الألوان المفضلة"><textarea name="notes" className="input" defaultValue={c?.notes} /></Field>
  </>
);
