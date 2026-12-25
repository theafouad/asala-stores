import { and, eq, isNull, sql } from "drizzle-orm";
import { db, rows, type Conn } from "@/db";
import { attendance, employees, leaves, payrollPaid } from "@/db/schema";
import { UserError } from "@/lib/form";
import { addDays, egp, monthName, today } from "@/lib/format";
import { lengthOf, shiftFor } from "@/lib/hours";
import { audit, getSettings, type Actor } from "./core";

/** لحظة الساعة hh:mm في يوم معين بتوقيت القاهرة */
export async function cairoTime(day: string, hhmm: string, conn: Conn = db) {
  const [r] = await rows<{ ms: number }>(sql`select (extract(epoch from ((${day}::date + ${hhmm}::time) at time zone 'Africa/Cairo')) * 1000)::float8 ms`, conn);
  return new Date(r.ms);
}
export function lateness(checkIn: Date, shiftStart: Date, grace: number) {
  const late = Math.floor((checkIn.getTime() - shiftStart.getTime()) / 60000);
  return late > grace ? late : 0;
}

/** الدقايق بعد ميعاد القفل: زبون في الآخر، جرد، تقفيل */
async function overtime(e: { followShop: boolean; shiftStart: string; shiftEnd: string }, day: string, out: Date) {
  const s = shiftFor(e, day, (await getSettings()).hours), end = await cairoTime(s.end <= s.start ? addDays(day, 1) : day, s.end);
  return Math.max(0, Math.floor((out.getTime() - end.getTime()) / 60000));
}

export async function checkIn(employeeId: number, at = new Date(), day = today()) {
  const [e] = await db.select().from(employees).where(eq(employees.id, employeeId));
  if (!e || e.leftOn) throw new UserError("العامل مش على رأس العمل");
  const { graceMinutes, hours } = await getSettings();
  const late = lateness(at, await cairoTime(day, shiftFor(e, day, hours).start), graceMinutes);
  const done = await db.insert(attendance).values({ employeeId, day, checkIn: at, lateMinutes: late }).onConflictDoNothing().returning({ id: attendance.id });
  if (!done.length) throw new UserError("الحضور متسجل النهارده بالفعل");
  return { name: e.name, late };
}
export async function checkOut(employeeId: number, at = new Date()) {
  // الوردية ممكن تعدي نص الليل، فبنقفل آخر حضور مفتوح خلال 18 ساعة
  const [a] = await db.select({ id: attendance.id, day: attendance.day, e: employees }).from(attendance).innerJoin(employees, eq(employees.id, attendance.employeeId))
    .where(and(eq(attendance.employeeId, employeeId), isNull(attendance.checkOut), sql`${attendance.checkIn} > now() - interval '18 hours'`));
  if (!a) throw new UserError("مفيش حضور مفتوح للعامل ده");
  const overtimeMinutes = await overtime(a.e, a.day, at);
  await db.update(attendance).set({ checkOut: at, overtimeMinutes }).where(and(eq(attendance.id, a.id), isNull(attendance.checkOut)));
  return { overtimeMinutes };
}
export async function setAttendance(user: Actor, input: { employeeId: number; day: string; inAt: string; outAt: string | null; note: string }) {
  if (input.day > today()) throw new UserError("مينفعش تسجل حضور ليوم لسه ماجاش");
  const [e] = await db.select().from(employees).where(eq(employees.id, input.employeeId));
  if (!e) throw new UserError("العامل مش موجود");
  const { graceMinutes, hours } = await getSettings();
  const inAt = await cairoTime(input.day, input.inAt);
  const outAt = input.outAt ? await cairoTime(input.outAt < input.inAt ? addDays(input.day, 1) : input.day, input.outAt) : null;
  const v = { checkIn: inAt, checkOut: outAt, note: input.note, lateMinutes: lateness(inAt, await cairoTime(input.day, shiftFor(e, input.day, hours).start), graceMinutes), overtimeMinutes: outAt ? await overtime(e, input.day, outAt) : 0 };
  await db.transaction(async (tx) => {
    await tx.insert(attendance).values({ employeeId: e.id, day: input.day, ...v }).onConflictDoUpdate({ target: [attendance.employeeId, attendance.day], set: v });
    await audit(tx, user, "تعديل حضور", `${e.name} يوم ${input.day}: ${input.inAt} - ${input.outAt ?? "لسه"}`);
  });
}

/** أيام الإجازة من غير الراحة الأسبوعية والإجازات الرسمية */
const workDays = (from: string, to: string, weeklyOff: number) => sql`
  (select count(*)::int from generate_series(${from}::date, ${to}::date, interval '1 day') d
   where extract(dow from d) <> ${weeklyOff} and not exists (select 1 from holidays h where h.day = d::date))`;

export async function leaveBalance(employeeId: number, year: string, conn: Conn = db) {
  const [r] = await rows<{ total: number; used: number }>(sql`
    select e.annual_leave total, coalesce((select sum(days) from leaves l where l.employee_id = e.id and l.status = 'approved'
      and l.type in ('annual','casual') and to_char(l.from_day,'YYYY') = ${year}), 0)::int used from employees e where e.id = ${employeeId}`, conn);
  return { total: r?.total ?? 0, used: r?.used ?? 0, left: (r?.total ?? 0) - (r?.used ?? 0) };
}

export async function requestLeave(input: { employeeId: number; type: "annual" | "casual" | "sick" | "unpaid"; from: string; to: string; reason: string }) {
  if (input.to < input.from) throw new UserError("تاريخ النهاية قبل البداية");
  if (addDays(input.from, 90) < input.to) throw new UserError("الإجازة أطول من 90 يوم");
  if (input.from.slice(0, 4) !== input.to.slice(0, 4)) throw new UserError("قسّم الإجازة: جزء لكل سنة");
  return db.transaction(async (tx) => {
    const [e] = await tx.select().from(employees).where(eq(employees.id, input.employeeId)).for("update");
    if (!e || e.leftOn) throw new UserError("العامل مش على رأس العمل");
    const [clash] = await rows(sql`select 1 from leaves where employee_id = ${e.id} and status <> 'rejected' and from_day <= ${input.to} and to_day >= ${input.from} limit 1`, tx);
    if (clash) throw new UserError("فيه إجازة تانية في نفس الأيام");
    const [{ n }] = await rows<{ n: number }>(sql`select ${workDays(input.from, input.to, e.weeklyOff)} n`, tx);
    if (!n) throw new UserError("الأيام دي كلها راحة أو إجازة رسمية");
    const [l] = await tx.insert(leaves).values({ employeeId: e.id, type: input.type, fromDay: input.from, toDay: input.to, days: n, reason: input.reason }).returning();
    return l;
  });
}
export async function reviewLeave(user: Actor, id: number, approve: boolean) {
  await db.transaction(async (tx) => {
    const [l] = await tx.select().from(leaves).where(eq(leaves.id, id)).for("update");
    if (!l || l.status !== "pending") throw new UserError("الطلب اترد عليه بالفعل");
    const [e] = await tx.select().from(employees).where(eq(employees.id, l.employeeId)).for("update");
    if (approve && (l.type === "annual" || l.type === "casual")) {
      const b = await leaveBalance(e.id, l.fromDay.slice(0, 4), tx);
      if (b.left < l.days) throw new UserError(`رصيد ${e.name} ${b.left} يوم بس، والطلب ${l.days}`);
    }
    await tx.update(leaves).set({ status: approve ? "approved" : "rejected", reviewedBy: user.id }).where(eq(leaves.id, id));
    await audit(tx, user, approve ? "موافقة على إجازة" : "رفض إجازة", `${e.name}: ${l.days} يوم من ${l.fromDay}`);
  });
}

export type Payslip = {
  id: number; name: string; jobTitle: string; salary: number; base: number; present: number; absent: number; unpaid: number; lateMinutes: number; overtimeMinutes: number; overtimePay: number;
  absentCut: number; unpaidCut: number; lateCut: number; bonus: number; deduction: number; advance: number; net: number; paidAt: string | null;
};
export const isMonth = (m: string) => /^20\d{2}-(0[1-9]|1[0-2])$/.test(m);

/** مرتبات الشهر. اللي اتصرف بيرجع بأرقامه وقت الصرف. */
export async function payroll(month: string, employeeId?: number, conn: Conn = db): Promise<Payslip[]> {
  const s = await getSettings(conn);
  const first = `${month}-01`, mins = JSON.stringify(s.hours.map(lengthOf));
  const list = await rows<{
    id: number; name: string; job: string; salary: number; share: number; present: number; absent: number; unpaid: number; late: number; late_share: number; ot: number; ot_share: number;
    bonus: number; deduction: number; advance: number; snapshot: Payslip | null; paid_at: string | null;
  }>(sql`
    with cal as (
      select d::date as day from generate_series(${first}::date, ${first}::date + interval '1 month' - interval '1 day', interval '1 day') d
    ), per_day as (
      select e.id eid, c.day, a.id is not null here, coalesce(a.late_minutes, 0) late, coalesce(a.overtime_minutes, 0) ot,
        case when e.follow_shop then (${mins}::jsonb ->> extract(dow from c.day)::int)::float8 else (mod((extract(epoch from (e.shift_end - e.shift_start)) / 60)::int + 1440, 1440))::float8 end mins,
        extract(dow from c.day) <> e.weekly_off and h.day is null as work_day,
        exists (select 1 from leaves l where l.employee_id = e.id and l.status = 'approved' and c.day between l.from_day and l.to_day) on_leave,
        exists (select 1 from leaves l where l.employee_id = e.id and l.status = 'approved' and l.type = 'unpaid' and c.day between l.from_day and l.to_day) on_unpaid
      from employees e cross join cal c left join holidays h on h.day = c.day left join attendance a on a.employee_id = e.id and a.day = c.day
      where c.day >= e.hire_date and (e.left_on is null or c.day <= e.left_on)
    ), agg as (
      select eid, count(*)::int days, count(*) filter (where here)::int present,
        count(*) filter (where work_day and not here and not on_leave and day < ${today()}::date)::int absent,
        count(*) filter (where work_day and not here and on_unpaid)::int unpaid, coalesce(sum(late), 0)::int late,
        coalesce(sum(late / mins), 0)::float8 late_share, coalesce(sum(ot), 0)::int ot, coalesce(sum(ot / mins), 0)::float8 ot_share
      from per_day group by eid
    ), ent as (
      select employee_id eid, coalesce(sum(amount) filter (where type = 'bonus'), 0)::int bonus,
        coalesce(sum(amount) filter (where type = 'deduction'), 0)::int deduction, coalesce(sum(amount) filter (where type = 'advance'), 0)::int advance
      from payroll_entries where to_char(day, 'YYYY-MM') = ${month} group by employee_id
    )
    select e.id, e.name, e.job_title job, e.salary, (g.days::float8 / (select count(*) from cal))::float8 share,
      g.present, g.absent, g.unpaid, g.late, g.late_share, g.ot, g.ot_share,
      coalesce(t.bonus, 0) bonus, coalesce(t.deduction, 0) deduction, coalesce(t.advance, 0) advance, p.snapshot, to_char(p.paid_at at time zone 'Africa/Cairo', 'YYYY-MM-DD') paid_at
    from employees e join agg g on g.eid = e.id left join ent t on t.eid = e.id
      left join payroll_paid p on p.employee_id = e.id and p.month = ${month}
    ${employeeId ? sql`where e.id = ${employeeId}` : sql``} order by e.name`, conn);

  return list.map((r) => {
    if (r.snapshot) return { ...r.snapshot, overtimeMinutes: r.snapshot.overtimeMinutes ?? 0, overtimePay: r.snapshot.overtimePay ?? 0, paidAt: r.paid_at };
    const dayRate = r.salary / s.monthDays;
    const base = Math.round(r.salary * r.share);
    const absentCut = Math.round(r.absent * dayRate * s.absenceMultiplier);
    const unpaidCut = Math.round(r.unpaid * dayRate);
    const lateCut = s.deductLate ? Math.round(r.late_share * dayRate) : 0;
    const overtimePay = s.payOvertime ? Math.round(r.ot_share * dayRate) : 0;
    return {
      id: r.id, name: r.name, jobTitle: r.job, salary: r.salary, base, present: r.present, absent: r.absent, unpaid: r.unpaid, lateMinutes: r.late, overtimeMinutes: r.ot, overtimePay,
      absentCut, unpaidCut, lateCut, bonus: r.bonus, deduction: r.deduction, advance: r.advance,
      net: base - absentCut - unpaidCut - lateCut + overtimePay + r.bonus - r.deduction - r.advance, paidAt: null,
    };
  });
}

export async function payMonth(user: Actor, month: string, employeeId: number) {
  if (!isMonth(month)) throw new UserError("الشهر مش صحيح");
  if (month >= today().slice(0, 7)) throw new UserError("الشهر لسه ماخلصش. اصرف المرتب بعد نهايته");
  await db.transaction(async (tx) => {
    // القفل يمنع إضافة خصم أو سلفة في نص الصرف
    await tx.select({ id: employees.id }).from(employees).where(eq(employees.id, employeeId)).for("update");
    const [slip] = await payroll(month, employeeId, tx);
    if (!slip) throw new UserError("العامل ماكانش شغال في الشهر ده");
    if (slip.paidAt) throw new UserError("مرتب الشهر ده اتصرف بالفعل");
    if (slip.net < 0) throw new UserError("الصافي بالسالب. راجع السلف والخصومات");
    await tx.insert(payrollPaid).values({ employeeId, month, snapshot: slip, net: slip.net, paidBy: user.id });
    await audit(tx, user, "صرف مرتب", `${slip.name}، ${monthName(month)}: ${egp(slip.net)}`);
  });
}
export async function assertMonthOpen(conn: Conn, employeeId: number, day: string) {
  await conn.select({ id: employees.id }).from(employees).where(eq(employees.id, employeeId)).for("update");
  const [p] = await conn.select({ m: payrollPaid.month }).from(payrollPaid).where(and(eq(payrollPaid.employeeId, employeeId), eq(payrollPaid.month, day.slice(0, 7))));
  if (p) throw new UserError(`مرتب ${monthName(p.m)} اتصرف. سجل البند على الشهر الجديد`);
}
