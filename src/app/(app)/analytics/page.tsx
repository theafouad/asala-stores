import type { Metadata } from "next";
import Link from "next/link";
import { Bars, Heat, LineChart } from "@/components/charts";
import { AutoSubmit } from "@/components/client";
import { idOf, one, Page, Panel, Stats, Table, type Search } from "@/components/ui";
import { requirePerm } from "@/lib/auth";
import { isDay } from "@/lib/form";
import { addDays, day, dayShort, egp, egpRound, num, PAYMENTS, pct, today, WEEKDAYS } from "@/lib/format";
import { can } from "@/lib/permissions";
import { allBranches } from "@/services/branches";
import * as A from "@/services/analytics";

export const metadata: Metadata = { title: "التحليلات" };
const PRESETS = [["7", "آخر 7 أيام"], ["30", "آخر 30 يوم"], ["90", "آخر 90 يوم"]] as const;

export default async function Analytics({ searchParams }: { searchParams: Search }) {
  const u = await requirePerm("analytics.view"), cost = can(u, "cost.view"), sp = await searchParams, T = today();
  const f = one(sp.from), t = one(sp.to), days = PRESETS.some(([d]) => d === one(sp.days)) ? Number(one(sp.days)) : 30;
  const custom = isDay(f) && isDay(t) && f <= t && t <= T && f >= addDays(t, -366);
  const branch = idOf(one(sp.branch)) || undefined, brs = await allBranches();
  const r: A.Range = custom ? { from: f, to: t, branch } : { from: addDays(T, 1 - days), to: T, branch };
  const len = Math.round((Date.parse(r.to) - Date.parse(r.from)) / 864e5) + 1, before = { from: addDays(r.from, -len), to: addDays(r.from, -1), branch };
  const [now, prev, series, top, cats, sizes, colors, heat, sellers, pays, discs, re, dead, shops] = await Promise.all([
    A.summary(r), A.summary(before), A.daily(r), A.topProducts(r), A.byCategory(r), A.byAttribute(r, "size"), A.byAttribute(r, "color"), A.heatmap(r), A.bySeller(r), A.byPayment(r), A.byDiscount(r), A.reorder(12), A.deadStock(), A.byBranch({ ...r, branch: undefined }),
  ]);
  const profit = now.revenue - now.cost, change = (a: number, b: number) => (b ? `${a >= b ? "أعلى" : "أقل"} ${pct(Math.abs(a / b - 1) * 100)} من الفترة اللي قبلها` : "مفيش فترة سابقة للمقارنة");
  const hours = Array.from({ length: 24 }, (_, h) => h).filter((h) => heat.some((x) => x.hour === h)), order = [6, 0, 1, 2, 3, 4, 5];
  const grid = order.map((d) => hours.map((h) => heat.find((x) => x.dow === d && x.hour === h)?.n ?? 0));
  const peak = heat.reduce((m, x) => (x.n > (m?.n ?? 0) ? x : m), heat[0]), hourName = (h: number) => `${h % 12 || 12}${h < 12 ? "ص" : "م"}`;
  return (
    <Page title="التحليلات" note={`${day(r.from)} إلى ${day(r.to)}`} actions={<a className="btn btn-2" href={`/api/export/sales?from=${r.from}&to=${r.to}`}>تصدير Excel</a>}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {PRESETS.map(([d, l]) => <Link key={d} href={`/analytics?days=${d}${branch ? `&branch=${branch}` : ""}`} aria-current={!custom && days === Number(d) ? "true" : undefined} className={`btn btn-sm ${!custom && days === Number(d) ? "" : "btn-2"}`}>{l}</Link>)}
        <AutoSubmit key={`${r.from}${r.to}${branch}`} className="flex flex-wrap items-center gap-2"><input type="date" name="from" aria-label="من" className="input w-40" max={T} defaultValue={r.from} /><span>إلى</span><input type="date" name="to" aria-label="إلى" className="input w-40" max={T} defaultValue={r.to} />{brs.length > 1 && <select name="branch" className="input w-40" aria-label="الفرع" defaultValue={branch ?? ""}><option value="">كل الفروع</option>{brs.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}</AutoSubmit>
      </div>
      <div className="grid gap-4">
        <Stats items={[
          { label: "صافي المبيعات", value: egpRound(now.revenue), note: change(now.revenue, prev.revenue) },
          ...(cost ? [{ label: "مجمل الربح", value: egpRound(profit), note: now.revenue ? `هامش ${pct((profit / now.revenue) * 100)}، قبل المرتبات والمصاريف` : "" }] : []),
          { label: "الفواتير", value: num(now.sales), note: change(now.sales, prev.sales) },
          { label: "متوسط الفاتورة", value: egpRound(now.sales ? now.revenue / now.sales : 0), note: now.sales ? `${(now.units / now.sales).toFixed(1)} قطعة` : "" },
          { label: "خصومات ومرتجعات", value: egpRound(now.discount + now.refunded), note: `خصم ${egpRound(now.discount)}، مرتجع ${egpRound(now.refunded)}` },
        ]} />
        <Panel title="المبيعات يوم بيوم"><LineChart label="صافي المبيعات اليومي بالجنيه" unit="ج.م" height={240} data={series.map((d) => ({ x: dayShort(d.day), y: d.revenue / 100, note: `${d.sales} فاتورة` }))} /></Panel>
        <Panel title="أكتر المنتجات مبيعًا"><Table head={["المنتج", "القطع", "المبيعات", ...(cost ? ["الربح"] : [])]} empty="مفيش مبيعات في الفترة دي" count={top.length}>
          {top.map((p) => <tr key={p.id}><td><Link href={`/products/${p.id}`}>{p.name}</Link></td><td className="n">{p.units}</td><td className="n">{egpRound(p.revenue)}</td>{cost && <td className="n">{egpRound(p.profit)}</td>}</tr>)}</Table></Panel>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <Panel title="المبيعات حسب القسم" side={<span className="text-[.85rem] text-muted">بالجنيه</span>}><Bars format="egp" data={cats.map((c) => ({ name: c.name, value: c.revenue, tip: `${c.units} قطعة${cost ? `، ربح ${egpRound(c.profit)}` : ""}` }))} /></Panel>
          <Panel title="المقاسات المطلوبة" side={<span className="text-[.85rem] text-muted">بالقطعة</span>}><Bars data={sizes.map((s) => ({ name: s.name, value: s.units }))} /></Panel>
          <Panel title="الألوان المطلوبة" side={<span className="text-[.85rem] text-muted">بالقطعة</span>}><Bars data={colors.map((s) => ({ name: s.name, value: s.units, swatch: true }))} /></Panel>
        </div>
        <Panel title="أوقات الزحمة" side={peak && <span className="text-muted">أعلى وقت: {WEEKDAYS[peak.dow]} الساعة {hourName(peak.hour)}</span>}>
          {hours.length ? <><p className="px-4 pb-2 text-[.87rem] text-muted">متوسط عدد الفواتير في الساعة. وزّع الورديات على أساسه.</p><Heat rows={order.map((d) => WEEKDAYS[d])} cols={hours.map(hourName)} cells={grid} unit="فاتورة" /></> : <p className="px-4 pb-6 text-muted">مفيش مبيعات في الفترة دي</p>}</Panel>
        <div className="grid gap-4 lg:grid-cols-3">
          {brs.length > 1 && <Panel title="الفروع"><Table head={["الفرع", "الفواتير", "المبيعات"]} empty="مفيش بيانات" count={shops.length}>{shops.map((s) => <tr key={s.name}><td>{s.name}</td><td className="n">{s.sales}</td><td className="n">{egpRound(s.revenue)}</td></tr>)}</Table></Panel>}
          <Panel title="الكاشيرين"><Table head={["الاسم", "الفواتير", "المبيعات"]} empty="مفيش بيانات" count={sellers.length}>{sellers.map((s) => <tr key={s.name}><td>{s.name}</td><td className="n">{s.sales}</td><td className="n">{egpRound(s.revenue)}</td></tr>)}</Table></Panel>
          <Panel title="طرق الدفع"><Table head={["الطريقة", "الفواتير", "المبيعات"]} empty="مفيش بيانات" count={pays.length}>{pays.map((s) => <tr key={s.payment}><td>{PAYMENTS[s.payment]}</td><td className="n">{s.sales}</td><td className="n">{egpRound(s.revenue)}</td></tr>)}</Table></Panel>
          <Panel title="أثر الخصومات"><Table head={["الخصم", "مرات", "اتخصم", "مبيعاته"]} empty="ماستخدمتش خصومات في الفترة دي" count={discs.length}>{discs.map((s) => <tr key={s.name}><td>{s.name}</td><td className="n">{s.uses}</td><td className="n">{egpRound(s.given)}</td><td className="n">{egpRound(s.revenue)}</td></tr>)}</Table></Panel>
        </div>
        <Panel title="اطلب الأصناف دي" side={<span className="text-[.87rem] text-muted">على أساس بيع آخر 30 يوم</span>}><Table head={["الصنف", "المقاس", "اللون", "الباقي", "اتباع في 30 يوم", "يكفي", "الكمية المقترحة"]} empty="المخزون كافي" count={re.length}>
          {re.map((x) => <tr key={x.id}><td><Link href={`/products/${x.product_id}`}>{x.name}</Link></td><td>{x.size}</td><td>{x.color}</td><td className="n">{x.qty}</td><td className="n">{x.sold}</td><td className="n">{x.days === null ? "مابيتباعش" : x.qty === 0 ? "خلص" : `${Math.round(x.days)} يوم`}</td><td className="n font-semibold">{x.sold ? x.suggest : "راجع الطلب الأول"}</td></tr>)}</Table></Panel>
        <Panel title="بضاعة راكدة" side={<span className="text-[.87rem] text-muted">ماتباعش منها حاجة من 45 يوم</span>}><Table head={["المنتج", "القطع", ...(cost ? ["فلوس واقفة فيها"] : []), "آخر بيع"]} empty="مفيش بضاعة راكدة" count={dead.length}>
          {dead.map((d) => <tr key={d.id}><td><Link href={`/products/${d.id}`}>{d.name}</Link></td><td className="n">{d.units}</td>{cost && <td className="n">{egp(d.value)}</td>}<td className="n">{d.last_sold ? day(d.last_sold) : "ماتباعتش قبل كده"}</td></tr>)}</Table></Panel>
      </div>
    </Page>
  );
}
