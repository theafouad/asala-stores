import { and, desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { changePassword } from "@/actions/auth";
import { cancelLeave, selfIn, selfLeave, selfOut } from "@/actions/people";
import { ActionButton, ActionForm, Modal } from "@/components/client";
import { Field, Page, Panel, Stats, Table, Tag } from "@/components/ui";
import { db } from "@/db";
import { attendance, leaves } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { clock, day, dayLong, egp, LEAVE_STATUS, LEAVE_TYPES, minutes, monthName, today } from "@/lib/format";
import { can } from "@/lib/permissions";
import { thisNode } from "@/services/nodes";
import { leaveBalance, payroll } from "@/services/hr";
import { LeaveFields } from "../leaves/fields";

export const metadata: Metadata = { title: "حسابي" };
export default async function Me() {
  const linked = await thisNode(), u = await requireUser(), e = u.employeeId, T = today(), month = T.slice(0, 7);
  const [[slip], bal, att, lv] = e ? await Promise.all([
    payroll(month, e), leaveBalance(e, month.slice(0, 4)),
    db.select().from(attendance).where(eq(attendance.employeeId, e)).orderBy(desc(attendance.day)).limit(14),
    db.select().from(leaves).where(and(eq(leaves.employeeId, e))).orderBy(desc(leaves.id)).limit(10),
  ]) : [[], null, [], []] as const;
  const now = att.find((a) => a.day === T), self = can(u, "attendance.self");
  return (
    <Page title={u.name} note={u.roleName} actions={<>
      {e && self && !now && <ActionButton action={selfIn} className="btn">تسجيل حضوري</ActionButton>}
      {e && self && now && !now.checkOut && <ActionButton action={selfOut} className="btn">تسجيل انصرافي</ActionButton>}
      {e && !linked && <Modal label="طلب إجازة" title="طلب إجازة" className="btn btn-2"><ActionForm action={selfLeave} submit="إرسال الطلب"><LeaveFields /></ActionForm></Modal>}
      {!linked && <Modal label="تغيير كلمة السر" title="تغيير كلمة السر" className="btn btn-2"><ActionForm action={changePassword} submit="تغيير كلمة السر">
        <Field label="كلمة السر الحالية"><input type="password" name="current" className="input" dir="ltr" required autoComplete="current-password" /></Field>
        <Field label="كلمة السر الجديدة" hint="8 حروف على الأقل"><input type="password" name="next" className="input" dir="ltr" required minLength={8} autoComplete="new-password" /></Field></ActionForm></Modal>}</>}>
      {!e ? <p className="panel p-5 text-muted">حسابك مش مربوط ببيانات عامل، فمفيش حضور أو مرتب يتعرض هنا.</p> : (
        <div className="grid gap-4">
          <Stats items={[{ label: `حضوري في ${monthName(month)}`, value: `${slip?.present ?? 0} يوم` }, { label: "غياب", value: `${slip?.absent ?? 0} يوم` }, { label: "تأخير", value: minutes(slip?.lateMinutes ?? 0) }, { label: "باقي من إجازاتي", value: `${bal!.left} يوم` }]} />
          <div className="grid gap-4 lg:grid-cols-3">
            {slip && !linked && <Panel title="مرتبي الشهر ده"><dl className="n grid grid-cols-[1fr_auto] gap-y-1.5 px-4 pb-4">
              {([["الأساسي", slip.base], ["وقت إضافي", slip.overtimePay], ["مكافآت", slip.bonus], ["غياب", -slip.absentCut], ["تأخير", -slip.lateCut], ["إجازة بدون مرتب", -slip.unpaidCut], ["خصومات", -slip.deduction], ["سلف", -slip.advance]] as [string, number][]).filter(([, v], i) => !i || v).map(([k, v]) => <div key={k} className="contents"><dt>{k}</dt><dd>{egp(v)}</dd></div>)}
              <dt className="border-t border-line pt-2 font-semibold">الصافي المتوقع</dt><dd className="border-t border-line pt-2 font-semibold">{egp(slip.net)}</dd></dl></Panel>}
            <Panel title="حضوري"><Table head={["اليوم", "حضور", "انصراف"]} empty="لسه مفيش حضور" count={att.length}>{att.map((a) => <tr key={a.id}><td>{dayLong(a.day)}{a.lateMinutes > 0 && <div><Tag tone="warn">متأخر {minutes(a.lateMinutes)}</Tag></div>}</td><td className="n">{clock(a.checkIn)}</td><td className="n">{a.checkOut ? clock(a.checkOut) : "لسه"}</td></tr>)}</Table></Panel>
            <Panel title="إجازاتي"><Table head={["النوع", "من", "الحالة"]} empty="مفيش طلبات" count={lv.length}>{lv.map((l) => <tr key={l.id}><td>{LEAVE_TYPES[l.type]} <span className="text-muted">{l.days} يوم</span></td><td className="n">{day(l.fromDay)}</td><td><Tag tone={l.status === "approved" ? "good" : l.status === "rejected" ? "bad" : "warn"}>{LEAVE_STATUS[l.status]}</Tag>{l.status === "pending" && <ActionButton action={cancelLeave.bind(null, l.id)} className="ms-2 text-bad underline">إلغاء</ActionButton>}</td></tr>)}</Table></Panel>
          </div>
        </div>
      )}
    </Page>
  );
}
