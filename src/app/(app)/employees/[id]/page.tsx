import { and, desc, eq, sql } from "drizzle-orm";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { saveEmployee } from "@/actions/people";
import { ActionForm, Modal } from "@/components/client";
import { idOf, Page, Panel, Stats, Table, Tag } from "@/components/ui";
import { db } from "@/db";
import { attendance, employees, leaves } from "@/db/schema";
import { requirePerm } from "@/lib/auth";
import { clock, day, dayLong, egp, LEAVE_STATUS, LEAVE_TYPES, minutes, monthName, num, today } from "@/lib/format";
import { allBranches } from "@/services/branches";
import { can } from "@/lib/permissions";
import { leaveBalance, payroll } from "@/services/hr";
import { EmployeeFields } from "../fields";

export const metadata: Metadata = { title: "عامل" };
export default async function Employee({ params }: { params: Promise<{ id: string }> }) {
  const u = await requirePerm("hr.manage"), pay = can(u, "payroll.manage"), id = idOf((await params).id);
  const [e] = await db.select().from(employees).where(eq(employees.id, id));
  if (!e) notFound();
  const month = today().slice(0, 7);
  const [[slip], bal, att, lv] = await Promise.all([
    payroll(month, id), leaveBalance(id, month.slice(0, 4)),
    db.select().from(attendance).where(and(eq(attendance.employeeId, id), sql`${attendance.day} > current_date - 35`)).orderBy(desc(attendance.day)),
    db.select().from(leaves).where(eq(leaves.employeeId, id)).orderBy(desc(leaves.fromDay)).limit(20),
  ]);
  const brs = await allBranches();
  return (
    <Page title={e.name} note={`${e.jobTitle}، ${e.phone}`} actions={<Modal label="تعديل البيانات" title="تعديل بيانات العامل" className="btn btn-2"><ActionForm action={saveEmployee.bind(null, id)} submit="حفظ" stay><EmployeeFields brs={brs} e={e} showPay={pay} /></ActionForm></Modal>}>
      <div className="grid gap-4">
        <Stats items={[{ label: `حضور ${monthName(month)}`, value: `${num(slip?.present ?? 0)} يوم` }, { label: "غياب", value: `${num(slip?.absent ?? 0)} يوم` }, { label: "تأخير", value: minutes(slip?.lateMinutes ?? 0) }, { label: "رصيد الإجازات", value: `${bal.left} من ${bal.total}` }, ...(pay && slip ? [{ label: "صافي الشهر المتوقع", value: egp(slip.net) }] : [])]} />
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="الحضور في آخر 5 أسابيع"><Table head={["اليوم", "حضور", "انصراف", "تأخير"]} empty="مفيش حضور متسجل" count={att.length}>{att.map((a) => <tr key={a.id}><td>{dayLong(a.day)}</td><td className="n">{clock(a.checkIn)}</td><td className="n">{a.checkOut ? clock(a.checkOut) : "لسه"}</td><td>{a.lateMinutes > 0 && <Tag tone="warn">{minutes(a.lateMinutes)}</Tag>}</td></tr>)}</Table></Panel>
          <Panel title="الإجازات"><Table head={["النوع", "من", "الأيام", "الحالة"]} empty="مفيش إجازات" count={lv.length}>{lv.map((l) => <tr key={l.id}><td>{LEAVE_TYPES[l.type]}</td><td className="n">{day(l.fromDay)}</td><td className="n">{l.days}</td><td><Tag tone={l.status === "approved" ? "good" : l.status === "rejected" ? "bad" : "warn"}>{LEAVE_STATUS[l.status]}</Tag></td></tr>)}</Table></Panel>
        </div>
      </div>
    </Page>
  );
}
