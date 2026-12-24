import { sql } from "drizzle-orm";
import type { Metadata } from "next";
import { addLeave, cancelLeave, decideLeave } from "@/actions/people";
import { ActionButton, ActionForm, Modal } from "@/components/client";
import { Field, Page, Panel, Table, Tag } from "@/components/ui";
import { rows } from "@/db";
import { requirePerm } from "@/lib/auth";
import { day, LEAVE_STATUS, LEAVE_TYPES, today } from "@/lib/format";
import { LeaveFields } from "./fields";

export const metadata: Metadata = { title: "الإجازات" };
type L = { id: number; name: string; type: keyof typeof LEAVE_TYPES; from: string; to: string; days: number; reason: string; status: keyof typeof LEAVE_STATUS; reviewer: string | null };
export default async function Leaves() {
  await requirePerm("hr.manage");
  const year = today().slice(0, 4);
  const [list, bal] = await Promise.all([
    rows<L>(sql`select l.id, e.name, l.type, l.from_day::text as "from", l.to_day::text as "to", l.days, l.reason, l.status, u.name reviewer from leaves l join employees e on e.id = l.employee_id left join users u on u.id = l.reviewed_by order by (l.status = 'pending') desc, l.from_day desc limit 100`),
    rows<{ id: number; name: string; total: number; used: number }>(sql`select e.id, e.name, e.annual_leave total, coalesce(sum(l.days), 0)::int used from employees e left join leaves l on l.employee_id = e.id and l.status = 'approved' and l.type in ('annual', 'casual') and to_char(l.from_day, 'YYYY') = ${year} where e.left_on is null group by e.id order by e.name`),
  ]);
  const wait = list.filter((l) => l.status === "pending"), rest = list.filter((l) => l.status !== "pending");
  return (
    <Page title="الإجازات" actions={<Modal label="طلب إجازة لعامل" title="طلب إجازة"><ActionForm action={addLeave} submit="تسجيل الطلب"><Field label="العامل"><select name="employeeId" className="input" required defaultValue=""><option value="">اختار</option>{bal.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></Field><LeaveFields /></ActionForm></Modal>}>
      <div className="grid gap-4">
        <Panel title="طلبات مستنية ردك"><Table head={["العامل", "النوع", "من", "إلى", "الأيام", "السبب", ""]} empty="مفيش طلبات مستنية" count={wait.length}>
          {wait.map((l) => <tr key={l.id}><td>{l.name}</td><td>{LEAVE_TYPES[l.type]}</td><td className="n">{day(l.from)}</td><td className="n">{day(l.to)}</td><td className="n">{l.days}</td><td>{l.reason}</td><td><div className="flex gap-2"><ActionButton action={decideLeave.bind(null, l.id, true)} className="btn btn-sm">موافقة</ActionButton><ActionButton action={decideLeave.bind(null, l.id, false)} className="btn btn-bad btn-sm">رفض</ActionButton></div></td></tr>)}</Table></Panel>
        <div className="grid gap-4 lg:grid-cols-[1.9fr_1fr]">
          <Panel title="السجل"><Table head={["العامل", "النوع", "من", "الأيام", "الحالة", ""]} empty="لسه مفيش إجازات" count={rest.length}>
            {rest.map((l) => <tr key={l.id}><td>{l.name}</td><td>{LEAVE_TYPES[l.type]}</td><td className="n">{day(l.from)}</td><td className="n">{l.days}</td><td><Tag tone={l.status === "approved" ? "good" : "bad"}>{LEAVE_STATUS[l.status]}</Tag></td><td><ActionButton action={cancelLeave.bind(null, l.id)} confirm={`تلغي إجازة ${l.name}؟ الأيام هترجع لرصيده.`} className="btn btn-bad btn-sm">إلغاء</ActionButton></td></tr>)}</Table></Panel>
          <Panel title={`رصيد ${year}`}><Table head={["العامل", "استخدم", "الباقي"]} empty="مفيش عمال" count={bal.length}>{bal.map((b) => <tr key={b.id}><td>{b.name}</td><td className="n">{b.used}</td><td className="n">{b.total - b.used} من {b.total}</td></tr>)}</Table></Panel>
        </div>
      </div>
    </Page>
  );
}
