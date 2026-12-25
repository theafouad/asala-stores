import { Field } from "@/components/ui";
import type { employees } from "@/db/schema";
import { amount, today, WEEKDAYS } from "@/lib/format";
export const EmployeeFields = ({ e, showPay, brs }: { e?: typeof employees.$inferSelect; showPay: boolean; brs: { id: number; name: string }[] }) => (
  <div className="grid gap-3 sm:grid-cols-2">
    <Field label="الاسم"><input name="name" className="input" required defaultValue={e?.name} /></Field>
    <Field label="الوظيفة"><input name="jobTitle" className="input" required defaultValue={e?.jobTitle} /></Field>
    <Field label="التليفون"><input name="phone" className="input" inputMode="tel" defaultValue={e?.phone} /></Field>
    {showPay && <Field label="المرتب الشهري بالجنيه"><input name="salary" className="input n" inputMode="decimal" required defaultValue={e ? amount(e.salary).replace(/,/g, "") : ""} /></Field>}
    <Field label="الفرع"><select name="branchId" className="input" defaultValue={e?.branchId ?? ""}><option value="">مش محدد</option>{brs.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
    <label className="check sm:col-span-2"><input type="checkbox" name="followShop" defaultChecked={e?.followShop ?? true} />بيشتغل بمواعيد المحل (من الإعدادات). شيل العلامة لو له وردية خاصة بالمواعيد دي:</label>
    <Field label="بداية الوردية"><input type="time" name="shiftStart" className="input" required defaultValue={e?.shiftStart.slice(0, 5) ?? "10:00"} /></Field>
    <Field label="نهاية الوردية"><input type="time" name="shiftEnd" className="input" required defaultValue={e?.shiftEnd.slice(0, 5) ?? "19:00"} /></Field>
    <Field label="يوم الراحة"><select name="weeklyOff" className="input" defaultValue={e?.weeklyOff ?? 5}>{WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></Field>
    <Field label="رصيد الإجازات في السنة"><input name="annualLeave" className="input n" inputMode="numeric" required defaultValue={e?.annualLeave ?? 21} /></Field>
    <Field label="تاريخ التعيين"><input type="date" name="hireDate" className="input" required defaultValue={e?.hireDate ?? today()} /></Field>
    {e && <Field label="تاريخ ترك العمل" hint="سيبه فاضي طول ما هو شغال"><input type="date" name="leftOn" className="input" defaultValue={e.leftOn ?? ""} /></Field>}
  </div>
);
