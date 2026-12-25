import { sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { addHoliday, clearAttendance, editAttendance, markIn, markOut, removeHoliday } from "@/actions/people";
import { ActionButton, ActionForm, AutoRefresh, AutoSubmit, Modal } from "@/components/client";
import { Field, one, Page, Panel, Table, Tag, type Search } from "@/components/ui";
import { db, rows } from "@/db";
import { holidays } from "@/db/schema";
import { requirePerm } from "@/lib/auth";
import { Worked } from "@/components/shift-timer";
import { can } from "@/lib/permissions";
import { dowOf } from "@/lib/hours";
import { getSettings } from "@/services/core";
import { thisNode } from "@/services/nodes";
import { isDay } from "@/lib/form";
import { addDays, clock, clock24, day as fmtDay, dayLong, hour, LEAVE_TYPES, minutes, today } from "@/lib/format";

export const metadata: Metadata = { title: "الحضور والانصراف" };
export default async function Attendance({ searchParams }: { searchParams: Search }) {
  const u = await requirePerm("hr.manage", "attendance.mark"), full = can(u, "hr.manage"), node = await thisNode(), only = node?.branchId ?? u.branchId;
  const T = today(), asked = one((await searchParams).day), day = isDay(asked) && asked <= T ? asked : T, isToday = day === T;
  const shop = (await getSettings()).hours[dowOf(day)];
  const [list, hol] = await Promise.all([
    rows<{ id: number; name: string; job: string; start: string; end: string; a: number | null; at_in: number | null; at_out: number | null; late: number | null; ot: number | null; note: string | null; leave: keyof typeof LEAVE_TYPES | null; off: boolean; soon: boolean }>(sql`
      select e.id, e.name, e.job_title job, case when e.follow_shop then ${shop.start} else to_char(e.shift_start, 'HH24:MI') end as start, case when e.follow_shop then ${shop.end} else to_char(e.shift_end, 'HH24:MI') end as "end", a.overtime_minutes ot, a.id a, (extract(epoch from a.check_in) * 1000)::float8 at_in, (extract(epoch from a.check_out) * 1000)::float8 at_out, a.late_minutes late, a.note,
        (select l.type from leaves l where l.employee_id = e.id and l.status = 'approved' and ${day} between l.from_day and l.to_day limit 1) as leave, extract(dow from ${day}::date) = e.weekly_off as off, (now() at time zone 'Africa/Cairo')::time < case when e.follow_shop then (${shop.start})::time else e.shift_start end as soon
      from employees e left join attendance a on a.employee_id = e.id and a.day = ${day} where e.hire_date <= ${day} and (e.left_on is null or e.left_on >= ${day}) ${only ? sql`and e.branch_id = ${only}` : sql``} order by e.shift_start, e.name`),
    db.select().from(holidays).orderBy(sql`${holidays.day} desc`).limit(30),
  ]);
  const holiday = hol.find((h) => h.day === day);
  const status = (r: (typeof list)[number]) => r.a ? (r.at_out ? <Tag>انصرف</Tag> : <Tag tone="good">موجود</Tag>) : r.leave ? <Tag tone="wine">إجازة {LEAVE_TYPES[r.leave]}</Tag> : holiday ? <Tag>{holiday.name}</Tag> : r.off ? <Tag>راحة</Tag> : isToday && r.soon ? <Tag>ورديته لسه</Tag> : isToday ? <Tag tone="warn">لسه ماحضرش</Tag> : <Tag tone="bad">غياب</Tag>;
  return (
    <Page title="الحضور والانصراف" note={`${dayLong(day)}. مواعيد المحل ${hour(shop.start)} إلى ${hour(shop.end)}`} actions={full && <Modal label="الإجازات الرسمية" title="الإجازات الرسمية" className="btn btn-2">
      <p className="mb-3 text-muted">اليوم المسجل هنا مايتحسبش غياب على حد.</p>
      <ActionForm action={addHoliday} submit="إضافة"><div className="grid gap-3 sm:grid-cols-2"><Field label="المناسبة"><input name="name" className="input" required /></Field><Field label="اليوم"><input type="date" name="day" className="input" required /></Field></div></ActionForm>
      <ul className="mt-4 divide-y divide-line">{hol.map((h) => <li key={h.day} className="flex items-center justify-between py-2"><span>{h.name}، {fmtDay(h.day)}</span><ActionButton action={removeHoliday.bind(null, h.day)} className="btn btn-bad btn-sm">إلغاء</ActionButton></li>)}</ul></Modal>}>
      <Panel>
        <div className="flex flex-wrap items-center gap-2 p-4">
          <Link className="btn btn-2" href={`/attendance?day=${addDays(day, -1)}`}>اليوم اللي قبله</Link>
          <AutoSubmit key={day}><input type="date" name="day" className="input w-44" aria-label="اليوم" max={T} defaultValue={day} /></AutoSubmit>
          {!isToday && <><Link className="btn btn-2" href={`/attendance?day=${addDays(day, 1)}`}>اليوم اللي بعده</Link><Link className="btn btn-2" href="/attendance">النهارده</Link></>}
        </div>
        <Table head={["العامل", "الوردية", "الحالة", "حضور", "انصراف", "المدة", "تأخير", ""]} empty="مفيش عمال متسجلين" count={list.length}>
          {list.map((r) => (
            <tr key={r.id}><td>{full ? <Link href={`/employees/${r.id}`}>{r.name}</Link> : r.name}<div className="text-[.85rem] text-muted">{r.job}</div></td><td className="n">{hour(r.start)} إلى {hour(r.end)}</td><td>{status(r)}</td><td className="n">{r.at_in && clock(new Date(r.at_in))}</td><td className="n">{r.at_out && clock(new Date(r.at_out))}</td><td className="n">{r.at_in && <Worked from={r.at_in} to={r.at_out} live={isToday} />}{!!r.ot && <div><Tag tone="wine">إضافي {minutes(r.ot)}</Tag></div>}</td><td>{!!r.late && <Tag tone="warn">{minutes(r.late)}</Tag>}{r.note && <div className="text-[.85rem] text-muted">{r.note}</div>}</td>
              <td><div className="flex gap-2">
                {isToday && !r.a && <ActionButton action={markIn.bind(null, r.id)} className="btn btn-sm">تسجيل حضور</ActionButton>}
                {!!r.a && !r.at_out && isToday && <ActionButton action={markOut.bind(null, r.id)} className="btn btn-sm">تسجيل انصراف</ActionButton>}
                {full && <Modal label="تعديل" title={`${r.name}، ${dayLong(day)}`} className="btn btn-2 btn-sm">
                  <ActionForm action={editAttendance.bind(null, r.id, day)} submit="حفظ" stay>
                    <div className="grid grid-cols-2 gap-3"><Field label="حضور"><input type="time" name="in" className="input" required defaultValue={r.at_in ? clock24(new Date(r.at_in)) : r.start} /></Field><Field label="انصراف" hint="سيبه فاضي لو لسه موجود"><input type="time" name="out" className="input" defaultValue={r.at_out ? clock24(new Date(r.at_out)) : ""} /></Field></div>
                    <Field label="ملاحظة"><input name="note" className="input" defaultValue={r.note ?? ""} /></Field></ActionForm>
                  {!!r.a && <div className="mt-4 border-t border-line pt-3"><ActionButton action={clearAttendance.bind(null, r.id, day)} confirm={`تمسح حضور ${r.name} في اليوم ده؟`} className="btn btn-bad btn-sm">مسح تسجيل اليوم</ActionButton></div>}
                </Modal>}</div></td></tr>
          ))}
        </Table>
      </Panel>
      {isToday && <AutoRefresh seconds={60} />}
    </Page>
  );
}
