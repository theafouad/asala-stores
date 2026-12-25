import { sql } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LineChart } from "@/components/charts";
import { Page, Panel, Stats, Table, Tag } from "@/components/ui";
import { rows } from "@/db";
import { requireUser } from "@/lib/auth";
import { addDays, clock, dayLong, dayShort, docNo, egp, egpRound, num, today } from "@/lib/format";
import { dowOf } from "@/lib/hours";
import { can } from "@/lib/permissions";
import { daily, reorder, stockValue, summary } from "@/services/analytics";
import { getSettings } from "@/services/core";

export default async function Home() {
  const u = await requireUser();
  if (!can(u, "analytics.view")) redirect(can(u, "pos.sell") ? "/pos" : can(u, "products.view") ? "/shelves" : can(u, "hr.manage") ? "/attendance" : "/me");
  const T = today();
  const settings = await getSettings();
  const [now, series, st, low, people, last] = await Promise.all([
    summary({ from: T, to: T }), daily({ from: addDays(T, -30), to: addDays(T, -1) }), stockValue(), reorder(6),
    rows<{ name: string; state: string }>(sql`
      select e.name, case when a.check_out is not null then 'out' when a.id is not null then 'in' when l.id is not null then 'leave'
        when extract(dow from ${T}::date) = e.weekly_off or h.day is not null then 'off' when (now() at time zone 'Africa/Cairo')::time < case when e.follow_shop then (${settings.hours[dowOf(T)].start})::time else e.shift_start end then 'soon' else 'none' end state
      from employees e left join attendance a on a.employee_id = e.id and a.day = ${T} left join holidays h on h.day = ${T}
        left join leaves l on l.employee_id = e.id and l.status = 'approved' and ${T} between l.from_day and l.to_day where e.left_on is null order by state, e.name`),
    rows<{ id: number; total: number; seller: string; at: number }>(sql`select s.id, s.total, u.name seller, (extract(epoch from s.created_at) * 1000)::float8 at from sales s join users u on u.id = s.user_id order by s.id desc limit 6`),
  ]);
  const y = series.at(-1)!, showCost = can(u, "cost.view");
  const STATE: Record<string, ["good" | "" | "wine" | "warn", string]> = { in: ["good", "في المحل"], out: ["", "انصرف"], leave: ["wine", "إجازة"], off: ["", "راحة"], soon: ["", "ورديته لسه"], none: ["warn", "ماحضرش لسه"] };
  return (
    <Page title={dayLong(T)} note={settings.demo ? "النظام شغال ببيانات تجريبية" : undefined} actions={can(u, "pos.sell") && <Link href="/pos" className="btn">بيع جديد</Link>}>
      <div className="grid gap-4">
        <Stats items={[
          { label: "مبيعات النهارده", value: egpRound(now.revenue), note: `إمبارح ${egpRound(y.revenue)}` },
          { label: "عدد الفواتير", value: num(now.sales), note: `${num(now.units)} قطعة` },
          ...(showCost ? [{ label: "مجمل الربح النهارده", value: egpRound(now.revenue - now.cost), note: "قبل المرتبات والمصاريف" }] : []),
          { label: "نواقص المخزن", value: num(st.low + st.out), note: <Link className="text-wine underline" href="/stock?tab=low">{st.out} خلصانين تمامًا</Link> },
        ]} />
        <Panel title="المبيعات في آخر 30 يوم" side={<Link className="text-wine underline" href="/analytics">كل التحليلات</Link>}>
          <LineChart label="صافي المبيعات اليومي في آخر 30 يوم بالجنيه" unit="ج.م" data={series.map((d) => ({ x: dayShort(d.day), y: d.revenue / 100, note: `${d.sales} فاتورة` }))} />
        </Panel>
        <div className="grid gap-4 lg:grid-cols-3">
          <Panel title="العمال النهارده" side={can(u, "hr.manage") && <Link className="text-wine underline" href="/attendance">تسجيل الحضور</Link>}>
            <ul className="px-4 pb-3">{people.map((p) => <li key={p.name} className="flex items-center justify-between gap-2 py-1.5">{p.name}<Tag tone={STATE[p.state][0]}>{STATE[p.state][1]}</Tag></li>)}</ul>
          </Panel>
          <Panel title="محتاج إعادة طلب">
            <Table head={["الصنف", "الباقي"]} empty="كل الأصناف متوفرة" count={low.length}>
              {low.map((r) => <tr key={r.id}><td><Link href={`/products/${r.product_id}`}>{r.name}</Link><div className="text-[.85rem] text-muted">{r.size}، {r.color}</div></td><td className="n">{r.qty}</td></tr>)}
            </Table>
          </Panel>
          <Panel title="آخر الفواتير">
            <Table head={["الفاتورة", "الكاشير", "المبلغ"]} empty="مفيش فواتير لسه" count={last.length}>
              {last.map((s) => <tr key={s.id}><td className="n"><Link href={`/sales/${s.id}`}>{docNo(s.id)}</Link> <span className="text-[.85rem] text-muted">{clock(new Date(s.at))}</span></td><td>{s.seller}</td><td className="n">{egp(s.total)}</td></tr>)}
            </Table>
          </Panel>
        </div>
      </div>
    </Page>
  );
}
