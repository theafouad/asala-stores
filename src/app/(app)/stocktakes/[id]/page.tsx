import { and, eq, sql } from "drizzle-orm";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { approve, dropStocktake, finishCount } from "@/actions/ops";
import { ActionButton, AutoRefresh, PrintButton } from "@/components/client";
import type { CatalogItem } from "@/components/item-picker";
import { Color, idOf, Page, Panel, Stats, Table, Tag } from "@/components/ui";
import { db, rows } from "@/db";
import { branches, locations, shelves, stocktakeLines, stocktakes } from "@/db/schema";
import { requirePerm } from "@/lib/auth";
import { docNo, egp, num } from "@/lib/format";
import { can } from "@/lib/permissions";
import { ownsBranch } from "@/services/nodes";
import { stocktakeDiffs, type Diff } from "@/services/stocktake";
import { STATUS } from "../status";
import { Counter } from "./counter";

export const metadata: Metadata = { title: "جرد" };
export default async function Stocktake({ params }: { params: Promise<{ id: string }> }) {
  const u = await requirePerm("stocktake.count", "stocktake.approve"), id = idOf((await params).id);
  const [s] = await db.select({ s: stocktakes, place: locations.name, branch: branches.name }).from(stocktakes).innerJoin(locations, eq(locations.id, stocktakes.locationId)).innerJoin(branches, eq(branches.id, stocktakes.branchId)).where(eq(stocktakes.id, id));
  if (!s || (u.branchId && u.branchId !== s.s.branchId)) notFound();
  const boss = can(u, "stocktake.approve"), owns = await ownsBranch(s.s.branchId), counting = s.s.status === "counting" && owns, cost = can(u, "cost.view");
  const [items, mine, shelfRows, team] = await Promise.all([
    counting ? rows<CatalogItem>(sql`select v.id, v.sku, v.barcode, v.legacy_code legacy, p.name, v.size, v.color from variants v join products p on p.id = v.product_id ${s.s.categoryId ? sql`where p.category_id = ${s.s.categoryId}` : sql``} order by p.name, v.id`) : [],
    counting ? db.select({ variantId: stocktakeLines.variantId, shelfId: stocktakeLines.shelfId, qty: stocktakeLines.qty }).from(stocktakeLines).where(and(eq(stocktakeLines.stocktakeId, id), eq(stocktakeLines.userId, u.id))).orderBy(sql`${stocktakeLines.at} desc`) : [],
    s.s.byShelf ? db.select({ id: shelves.id, code: shelves.code }).from(shelves).where(eq(shelves.locationId, s.s.locationId)).orderBy(shelves.rack, shelves.level, shelves.slot) : [],
    rows<{ name: string; items: number; pieces: number }>(sql`select u.name, count(*)::int items, sum(l.qty)::int pieces from stocktake_lines l join users u on u.id = l.user_id where l.stocktake_id = ${id} group by u.id order by pieces desc`),
  ]);
  const done = s.s.status === "done";
  const diffs: Diff[] = !boss || s.s.status === "cancelled" ? [] : done
    ? await rows<Diff>(sql`select r.variant_id "variantId", r.shelf_id "shelfId", sh.code shelf, v.sku, p.name, v.size, v.color, r.counted, r.expected, r.cost from stocktake_results r join variants v on v.id = r.variant_id join products p on p.id = v.product_id left join shelves sh on sh.id = r.shelf_id where r.stocktake_id = ${id} order by p.name, v.id`)
    : await stocktakeDiffs(id);
  const counted = diffs.filter((d) => d.counted !== null), off = counted.filter((d) => d.counted !== d.expected).sort((a, b) => Math.abs((b.counted! - b.expected) * b.cost) - Math.abs((a.counted! - a.expected) * a.cost)), missed = diffs.filter((d) => d.counted === null && d.expected !== 0);
  const sum = (l: Diff[], f: (d: Diff) => number) => l.reduce((a, d) => a + f(d), 0), gap = (d: Diff) => (d.counted ?? 0) - d.expected;
  const Rows = ({ l }: { l: Diff[] }) => <Table head={["كود الصنف", "الصنف", ...(s.s.byShelf ? ["الرف"] : []), "المسجل", "المعدود", "الفرق", ...(cost ? ["القيمة"] : [])]} empty="مفيش" count={l.length}>{l.slice(0, 1000).map((d) => <tr key={`${d.variantId}-${d.shelfId}`}><td className="n" dir="ltr" style={{ textAlign: "right" }}>{d.sku}</td><td>{d.name} <span className="text-muted">{d.size}</span> <Color name={d.color} /></td>{s.s.byShelf && <td className="n">{d.shelf}</td>}<td className="n">{d.expected}</td><td className="n">{d.counted ?? "ماتعدش"}</td><td className={`n font-medium ${gap(d) < 0 ? "text-bad" : gap(d) > 0 ? "text-good" : ""}`} dir="ltr" style={{ textAlign: "right" }}>{gap(d) > 0 ? `+${gap(d)}` : gap(d)}</td>{cost && <td className="n">{egp(gap(d) * d.cost)}</td>}</tr>)}</Table>;
  return (
    <Page title={`جرد ${docNo(id)}: ${s.place}`} note={<><Tag tone={STATUS[s.s.status][1]}>{STATUS[s.s.status][0]}</Tag> {s.s.note}</>} actions={<>
      {boss && owns && s.s.status === "counting" && <ActionButton action={finishCount.bind(null, id, false)} className="btn" confirm="تقفل العد وتبدأ المراجعة؟">إنهاء العد</ActionButton>}
      {boss && owns && s.s.status === "review" && <ActionButton action={finishCount.bind(null, id, true)} className="btn btn-2">رجوع للعد</ActionButton>}
      {boss && owns && ["counting", "review"].includes(s.s.status) && <ActionButton action={dropStocktake.bind(null, id)} className="btn btn-bad" confirm="تلغي الجرد؟ اللي اتعد مش هيأثر على الرصيد.">إلغاء الجرد</ActionButton>}
      {boss && !counting && <PrintButton className="btn btn-2">طباعة</PrintButton>}</>}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        {counting && <Counter id={id} userId={u.id} items={items} saved={mine} shelves={s.s.byShelf ? shelfRows : null} />}
        {s.s.status === "counting" && !owns && <p className="panel p-5">العد شغال على جهاز {s.branch}. الأرقام بتتحدث هنا مع كل مزامنة.</p>}
        {boss && team.length > 0 && !done && <Panel title="اللي بيعدوا"><Table head={["الاسم", "أصناف", "قطع"]} empty="" count={team.length}>{team.map((t) => <tr key={t.name}><td>{t.name}</td><td className="n">{num(t.items)}</td><td className="n">{num(t.pieces)}</td></tr>)}</Table></Panel>}
        {boss && s.s.status !== "counting" && s.s.status !== "cancelled" && <>
          <Stats items={[{ label: "أصناف اتعدت", value: num(counted.length) }, { label: "مطابقة", value: num(counted.length - off.length) }, { label: "عجز", value: `${num(-sum(off, (d) => Math.min(0, gap(d))))} قطعة`, note: cost ? egp(sum(off, (d) => Math.min(0, gap(d) * d.cost))) : undefined }, { label: "زيادة", value: `${num(sum(off, (d) => Math.max(0, gap(d))))} قطعة`, note: cost ? egp(sum(off, (d) => Math.max(0, gap(d) * d.cost))) : undefined }, { label: "عليها رصيد وماتعدتش", value: num(missed.length) }]} />
          {s.s.status === "review" && <Panel title="الاعتماد"><div className="grid gap-3 px-4 pb-4">
            <p>الاعتماد بيظبط الرصيد على المعدود، ومفيش رجوع بعده. راجع الفروق الأول.{!owns && ` ${s.branch} شغال بجهازه، وهينفذ الاعتماد مع أول مزامنة.`}</p>
            <div className="flex flex-wrap gap-2"><ActionButton action={approve.bind(null, id, false)} className="btn" confirm={`تعتمد ${off.length} فرق؟`}>اعتماد اللي اتعد بس</ActionButton>
              {missed.length > 0 && <ActionButton action={approve.bind(null, id, true)} className="btn btn-bad" confirm={`جرد كامل: ${missed.length} صنف ماتعدوش هيبقى رصيدهم صفر (${sum(missed, (d) => d.expected)} قطعة). متأكد إن المكان كله اتعد؟`}>اعتماد كجرد كامل، واللي ماتعدش صفر</ActionButton>}</div></div></Panel>}
          <Panel title={`الفروق (${off.length})`}><Rows l={off} /></Panel>
          {missed.length > 0 && <Panel title={`عليها رصيد وماتعدتش (${missed.length})`}><Rows l={missed} /></Panel>}
        </>}
        {!boss && !counting && <p className="panel p-5">العد خلص. شكرًا، المسؤول بيراجع الفروق.</p>}
      </div>
      {s.s.status !== "done" && s.s.status !== "cancelled" && !counting && <AutoRefresh seconds={20} />}
    </Page>
  );
}
