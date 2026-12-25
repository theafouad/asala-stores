import { sql } from "drizzle-orm";
import type { Metadata } from "next";
import { addEntry, deleteEntry, paySalary } from "@/actions/people";
import { ActionButton, ActionForm, AutoSubmit, Modal } from "@/components/client";
import { Field, one, Page, Panel, Stats, Table, Tag, type Search } from "@/components/ui";
import { rows } from "@/db";
import { requirePerm } from "@/lib/auth";
import { day, egp, egpRound, ENTRY_TYPES, minutes, monthName, today } from "@/lib/format";
import { isMonth, payroll } from "@/services/hr";

export const metadata: Metadata = { title: "المرتبات" };
export default async function Payroll({ searchParams }: { searchParams: Search }) {
  await requirePerm("payroll.manage");
  const now = today().slice(0, 7), asked = one((await searchParams).month), month = isMonth(asked) && asked <= now ? asked : now;
  const [list, entries, emps] = await Promise.all([
    payroll(month),
    rows<{ id: number; name: string; type: keyof typeof ENTRY_TYPES; amount: number; day: string; reason: string; paid: boolean }>(sql`
      select x.id, e.name, x.type, x.amount, x.day::text as day, x.reason, exists (select 1 from payroll_paid p where p.employee_id = x.employee_id and p.month = ${month}) paid
      from payroll_entries x join employees e on e.id = x.employee_id where to_char(x.day, 'YYYY-MM') = ${month} order by x.day desc, x.id desc`),
    rows<{ id: number; name: string }>(sql`select id, name from employees order by left_on is not null, name`),
  ]);
  const open = month === now, sum = (f: (p: (typeof list)[number]) => number) => list.reduce((s, p) => s + f(p), 0);
  const cut = (n: number, note?: string) => (n ? <>{egp(-n)}{note && <div className="text-[.82rem] text-muted">{note}</div>}</> : <span className="text-muted">0</span>);
  return (
    <Page title={`مرتبات ${monthName(month)}`} note={open ? "الشهر لسه شغال، والأرقام بتتحدث مع الحضور كل يوم." : undefined} actions={<>
      <a className="btn btn-2" href={`/api/export/payroll?month=${month}`}>تصدير Excel</a>
      <Modal label="خصم أو مكافأة أو سلفة" title="بند جديد"><ActionForm action={addEntry} submit="تسجيل البند">
        <Field label="العامل"><select name="employeeId" className="input" required defaultValue=""><option value="">اختار</option>{emps.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></Field>
        <div className="grid gap-3 sm:grid-cols-3"><Field label="النوع"><select name="type" className="input"><option value="deduction">خصم</option><option value="bonus">مكافأة</option><option value="advance">سلفة</option></select></Field><Field label="المبلغ بالجنيه"><input name="amount" className="input n" inputMode="decimal" required /></Field><Field label="التاريخ"><input type="date" name="day" className="input" required defaultValue={open ? today() : `${month}-28`} /></Field></div>
        <Field label="السبب"><input name="reason" className="input" required /></Field></ActionForm></Modal></>}>
      <div className="grid gap-4">
        <Stats items={[{ label: "إجمالي الصافي", value: egpRound(sum((p) => p.net)) }, { label: "المكافآت", value: egpRound(sum((p) => p.bonus)) }, { label: "خصومات وغياب وتأخير", value: egpRound(sum((p) => p.deduction + p.absentCut + p.unpaidCut + p.lateCut)) }, { label: "السلف", value: egpRound(sum((p) => p.advance)) }, { label: "اتصرف", value: `${list.filter((p) => p.paidAt).length} من ${list.length}` }]} />
        <Panel>
          <AutoSubmit className="p-4"><input type="month" name="month" className="input w-48" aria-label="الشهر" max={now} defaultValue={month} /></AutoSubmit>
          <Table head={["العامل", "الأساسي", "غياب", "تأخير", "بدون مرتب", "وقت إضافي", "مكافآت", "خصومات", "سلف", "الصافي", ""]} empty="مفيش عمال في الشهر ده" count={list.length}>
            {list.map((p) => <tr key={p.id}><td>{p.name}<div className="text-[.85rem] text-muted">{p.jobTitle}</div></td><td className="n">{egp(p.base)}</td><td className="n">{cut(p.absentCut, `${p.absent} يوم`)}</td><td className="n">{cut(p.lateCut, minutes(p.lateMinutes))}</td><td className="n">{cut(p.unpaidCut, `${p.unpaid} يوم`)}</td><td className="n">{p.overtimePay ? egp(p.overtimePay) : <span className="text-muted">0</span>}{p.overtimeMinutes > 0 && <div className="text-[.82rem] text-muted">{minutes(p.overtimeMinutes)}{p.overtimePay ? "" : " مش محسوبة"}</div>}</td><td className="n">{p.bonus ? egp(p.bonus) : <span className="text-muted">0</span>}</td><td className="n">{cut(p.deduction)}</td><td className="n">{cut(p.advance)}</td><td className="n font-semibold">{egp(p.net)}</td>
              <td>{p.paidAt ? <Tag tone="good">اتصرف {day(p.paidAt)}</Tag> : !open && <ActionButton action={paySalary.bind(null, month, p.id)} confirm={`تسجل صرف ${egp(p.net)} لـ ${p.name}؟ بعد الصرف الشهر بيتقفل ومش هيتعدل.`} className="btn btn-sm">تسجيل الصرف</ActionButton>}</td></tr>)}
          </Table>
        </Panel>
        <Panel title="بنود الشهر"><Table head={["التاريخ", "العامل", "النوع", "المبلغ", "السبب", ""]} empty="مفيش خصومات أو مكافآت أو سلف في الشهر ده" count={entries.length}>
          {entries.map((x) => <tr key={x.id}><td className="n">{day(x.day)}</td><td>{x.name}</td><td><Tag tone={x.type === "bonus" ? "good" : x.type === "deduction" ? "bad" : "warn"}>{ENTRY_TYPES[x.type]}</Tag></td><td className="n">{egp(x.amount)}</td><td>{x.reason}</td><td>{!x.paid && <ActionButton action={deleteEntry.bind(null, x.id)} confirm="تمسح البند ده؟" className="btn btn-bad btn-sm">مسح</ActionButton>}</td></tr>)}</Table></Panel>
      </div>
    </Page>
  );
}
