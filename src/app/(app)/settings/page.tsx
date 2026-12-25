import type { Metadata } from "next";
import { goLive, updateSettings } from "@/actions/people";
import { ActionForm } from "@/components/client";
import { Field, Page, Panel } from "@/components/ui";
import { requirePerm } from "@/lib/auth";
import { WEEKDAYS } from "@/lib/format";
import { getSettings } from "@/services/core";

export const metadata: Metadata = { title: "الإعدادات" };
export default async function Settings() {
  const u = await requirePerm("settings.manage"), s = await getSettings();
  return (
    <Page title="الإعدادات">
      <div className="grid max-w-3xl gap-4">
        <Panel><ActionForm action={updateSettings} submit="حفظ الإعدادات" stay className="p-5">
          <h2>بيانات المحل على الفاتورة</h2>
          <div className="grid gap-3 sm:grid-cols-2"><Field label="اسم المحل"><input name="shopName" className="input" required defaultValue={s.shopName} /></Field><Field label="التليفون"><input name="phone" className="input" defaultValue={s.phone} /></Field></div>
          <Field label="العنوان"><input name="address" className="input" defaultValue={s.address} /></Field>
          <Field label="ملاحظة آخر الفاتورة"><textarea name="receiptNote" className="input" defaultValue={s.receiptNote} /></Field>
          <h2 className="mt-3">مواعيد المحل</h2>
          <p className="text-muted">التأخير والوقت الإضافي وتايمر الوردية بيتحسبوا عليها.</p>
          <div className="scroll"><table><tbody>{[6, 0, 1, 2, 3, 4, 5].map((d) => <tr key={d}><th className="pe-4 text-start font-medium">{WEEKDAYS[d]}</th><td className="p-1"><input type="time" name={`start${d}`} aria-label={`${WEEKDAYS[d]} من`} className="input w-36" required defaultValue={s.hours[d].start} /></td><td className="px-1">إلى</td><td className="p-1"><input type="time" name={`end${d}`} aria-label={`${WEEKDAYS[d]} إلى`} className="input w-36" required defaultValue={s.hours[d].end} /></td></tr>)}</tbody></table></div>
          <h2 className="mt-3">حساب المرتبات</h2>
          <div className="grid gap-3 sm:grid-cols-3"><Field label="سماح التأخير بالدقيقة"><input name="graceMinutes" className="input n" inputMode="numeric" required defaultValue={s.graceMinutes} /></Field><Field label="أيام الشهر" hint="أجر اليوم = المرتب ÷ العدد ده"><input name="monthDays" className="input n" inputMode="numeric" required defaultValue={s.monthDays} /></Field><Field label="خصم يوم الغياب" hint="1 = يوم بيوم، 2 = بيومين"><input name="absenceMultiplier" className="input n" inputMode="numeric" required defaultValue={s.absenceMultiplier} /></Field></div>
          <label className="check"><input type="checkbox" name="deductLate" defaultChecked={s.deductLate} />خصم وقت التأخير من المرتب</label>
          <label className="check"><input type="checkbox" name="payOvertime" defaultChecked={s.payOvertime} />حساب الوقت الإضافي بعد القفل بأجر الساعة العادي</label>
        </ActionForm></Panel>
        {s.demo && u.roleKey === "owner" && <Panel className="border-[#e7bdb9]"><div className="p-5">
          <h2>بداية التشغيل الحقيقي</h2>
          <p className="my-2">بيمسح كل البيانات التجريبية: المنتجات والفواتير والعمال والعملاء والمستخدمين. بيفضل حسابك والأدوار وإعدادات المحل. مفيش رجوع بعدها.</p>
          <ActionForm action={goLive} submit="مسح الديمو وبدء التشغيل"><div className="grid gap-3 sm:grid-cols-2"><Field label="كلمة سر جديدة لحسابك"><input type="password" name="password" className="input" dir="ltr" minLength={8} required autoComplete="new-password" /></Field><Field label="اكتب: امسح الديمو"><input name="confirm" className="input" required autoComplete="off" /></Field></div></ActionForm></div></Panel>}
      </div>
    </Page>
  );
}
