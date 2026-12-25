import { sql } from "drizzle-orm";
import type { Metadata } from "next";
import { AutoSubmit } from "@/components/client";
import { one, Page, Pager, pageOf, Panel, Stats, Table, type Search } from "@/components/ui";
import { rows } from "@/db";
import { requirePerm } from "@/lib/auth";
import { day, egp, egpRound, monthName, num } from "@/lib/format";

export const metadata: Metadata = { title: "أرشيف النظام القديم" };
const SIZE = 60;
export default async function Archive({ searchParams }: { searchParams: Search }) {
  await requirePerm("analytics.view");
  const sp = await searchParams, q = one(sp.q), page = pageOf(sp.page), like = `%${q.replace(/[%_\\]/g, "")}%`, w = q ? sql`where invoice_no = ${q} or customer ilike ${like} or item ilike ${like}` : sql``;
  const [list, months, [t]] = await Promise.all([
    rows<{ id: number; branch: string; no: string; day: string | null; customer: string; item: string; qty: number; total: number }>(sql`select id, branch, invoice_no no, day::text as day, customer, item, qty, total from legacy_sales ${w} order by day desc nulls last, id desc limit ${SIZE + 1} offset ${(page - 1) * SIZE}`),
    rows<{ m: string; total: number; n: number }>(sql`select to_char(day, 'YYYY-MM') m, sum(total)::float8 total, count(distinct branch || invoice_no)::int n from legacy_sales where day is not null group by 1 order by 1 desc limit 24`),
    rows<{ total: number; n: number; lines: number }>(sql`select coalesce(sum(total), 0)::float8 total, count(distinct branch || invoice_no)::int n, count(*)::int lines from legacy_sales`),
  ]);
  return (
    <Page title="أرشيف النظام القديم" note="فواتير منقولة من البرنامج القديم للبحث والمقارنة. مابتأثرش على المخزن ولا الحسابات.">
      <div className="grid gap-4"><Stats items={[{ label: "الفواتير", value: num(t.n) }, { label: "الإجمالي", value: egpRound(t.total) }, { label: "السطور", value: num(t.lines) }]} />
        <div className="grid items-start gap-4 lg:grid-cols-[2fr_1fr]">
          <Panel><AutoSubmit className="p-4"><input type="search" name="q" defaultValue={q} className="input max-w-72" aria-label="بحث" placeholder="رقم الفاتورة أو العميل أو الصنف" /></AutoSubmit>
            <Table head={["الفاتورة", "التاريخ", "الفرع", "العميل", "الصنف", "الكمية", "الإجمالي"]} empty="مفيش فواتير قديمة. بتتنقل من «رفع بيانات»، ثم «نقل من Softmagic»" count={list.length}>{list.slice(0, SIZE).map((s) => <tr key={s.id}><td className="n">{s.no}</td><td className="n">{s.day && day(s.day)}</td><td>{s.branch}</td><td>{s.customer}</td><td>{s.item}</td><td className="n">{s.qty}</td><td className="n">{egp(s.total)}</td></tr>)}</Table>
            <Pager page={page} more={list.length > SIZE} params={{ q }} path="/archive" /></Panel>
          <Panel title="المبيعات بالشهر"><Table head={["الشهر", "الفواتير", "الإجمالي"]} empty="مفيش بيانات" count={months.length}>{months.map((m) => <tr key={m.m}><td>{monthName(m.m)}</td><td className="n">{m.n}</td><td className="n">{egpRound(m.total)}</td></tr>)}</Table></Panel></div></div>
    </Page>
  );
}
