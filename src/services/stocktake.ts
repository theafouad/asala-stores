import { and, eq, inArray, sql } from "drizzle-orm";
import { db, rows, type Conn, type Tx } from "@/db";
import { locations, shelves, stocktakeLines, stocktakeResults, stocktakes } from "@/db/schema";
import { UserError } from "@/lib/form";
import { docNo } from "@/lib/format";
import { audit, moveStock, type Actor } from "./core";
import { assertOwns, ownsBranch } from "./nodes";

export async function openStocktake(user: Actor, v: { locationId: number; byShelf: boolean; categoryId: number | null; note: string }) {
  return db.transaction(async (tx) => {
    const [l] = await tx.select().from(locations).where(eq(locations.id, v.locationId)).for("update");
    if (!l) throw new UserError("اختار المكان");
    await assertOwns(l.branchId, tx);
    const [busy] = await tx.select({ id: stocktakes.id, categoryId: stocktakes.categoryId }).from(stocktakes)
      .where(and(eq(stocktakes.locationId, l.id), inArray(stocktakes.status, ["counting", "review", "approved"]), v.categoryId ? sql`(${stocktakes.categoryId} is null or ${stocktakes.categoryId} = ${v.categoryId})` : undefined));
    if (busy) throw new UserError(`فيه جرد مفتوح لنفس المكان: رقم ${docNo(busy.id)}. خلصه أو الغيه الأول`);
    if (!(await tx.$count(shelves, eq(shelves.locationId, l.id)))) throw new UserError("المكان مفيهوش رفوف. أضف استاند الأول");
    const [s] = await tx.insert(stocktakes).values({ ...v, branchId: l.branchId, createdBy: user.id }).returning({ id: stocktakes.id });
    await audit(tx, user, "فتح جرد", `${docNo(s.id)}: ${l.name}`);
    return s.id;
  });
}

/** تسجيل عد: زيادة (مسح باركود) أو كمية نهائية للي عده نفس الشخص */
export async function countItem(user: Actor, id: number, i: { variantId: number; shelfId: number | null; qty: number; set: boolean }) {
  const ok = (n: unknown, min: number) => Number.isInteger(n) && (n as number) >= min && (n as number) <= 1_000_000;
  if (!ok(i.variantId, 1) || !ok(i.qty, i.set ? 0 : 1) || (i.shelfId !== null && !Number.isInteger(i.shelfId))) throw new UserError("الكمية مش صحيحة");
  return db.transaction(async (tx) => {
    const [s] = await tx.select().from(stocktakes).where(eq(stocktakes.id, id)).for("share");
    if (!s || s.status !== "counting") throw new UserError("الجرد ده مقفول للعد");
    await assertOwns(s.branchId, tx);
    if (s.byShelf !== (i.shelfId !== null)) throw new UserError(s.byShelf ? "اختار الرف اللي بتعده" : "الجرد ده للمكان كله من غير رفوف");
    if (i.shelfId !== null && !(await tx.$count(shelves, and(eq(shelves.id, i.shelfId), eq(shelves.locationId, s.locationId))))) throw new UserError("الرف مش في المكان ده");
    if (s.categoryId) {
      const [m] = await rows(sql`select 1 from variants v join products p on p.id = v.product_id where v.id = ${i.variantId} and p.category_id = ${s.categoryId}`, tx);
      if (!m) throw new UserError("الصنف ده مش من القسم اللي بيتجرد");
    }
    const [l] = await rows<{ qty: number }>(sql`
      insert into stocktake_lines (stocktake_id, variant_id, shelf_id, user_id, qty, at) values (${id}, ${i.variantId}, ${i.shelfId}, ${user.id}, ${i.qty}, clock_timestamp())
      on conflict (stocktake_id, variant_id, coalesce(shelf_id, 0), user_id) do update set qty = ${i.set ? sql`excluded.qty` : sql`stocktake_lines.qty + excluded.qty`}, at = clock_timestamp() returning qty`, tx);
    return l.qty;
  });
}

export type Diff = { variantId: number; shelfId: number | null; shelf: string | null; sku: string; name: string; size: string; color: string; counted: number | null; expected: number; cost: number };
/**
 * الفروق. «المسجل» = الرصيد لحظة عد الصنف: الرصيد الحالي ناقص أي حركة حصلت بعد العد،
 * فالبيع أثناء الجرد مابيظهرش كعجز.
 */
export async function stocktakeDiffs(id: number, conn: Conn = db): Promise<Diff[]> {
  return rows<Diff>(sql`
    with t as (select * from stocktakes where id = ${id}),
    c as (select l.variant_id v, l.shelf_id s, sum(l.qty)::int n, max(l.at) at from stocktake_lines l where l.stocktake_id = ${id} group by 1, 2),
    b as (select st.variant_id v, case when t.by_shelf then st.shelf_id end s, sum(st.qty)::int n from stock st join shelves sh on sh.id = st.shelf_id join t on t.location_id = sh.location_id group by 1, 2),
    k as (select v, s from c union select v, s from b where n <> 0)
    select v.id "variantId", k.s "shelfId", sh.code shelf, v.sku, p.name, v.size, v.color, c.n counted, p.cost,
      (coalesce(b.n, 0) - coalesce((select sum(m.delta) from stock_movements m join shelves ms on ms.id = m.shelf_id where c.at is not null and m.variant_id = k.v and m.created_at > c.at and ms.location_id = t.location_id and (k.s is null or m.shelf_id = k.s)), 0))::int expected
    from k cross join t join variants v on v.id = k.v join products p on p.id = v.product_id left join c on c.v = k.v and c.s is not distinct from k.s left join b on b.v = k.v and b.s is not distinct from k.s left join shelves sh on sh.id = k.s
    where t.category_id is null or p.category_id = t.category_id order by p.name, v.color, v.id, k.s`, conn);
}

export async function submitStocktake(user: Actor, id: number, back: boolean) {
  await db.transaction(async (tx) => {
    const [s] = await tx.select().from(stocktakes).where(eq(stocktakes.id, id)).for("update");
    if (!s || s.status !== (back ? "review" : "counting")) throw new UserError("حالة الجرد اتغيرت. حدّث الصفحة");
    await assertOwns(s.branchId, tx);
    if (!back && !(await tx.$count(stocktakeLines, eq(stocktakeLines.stocktakeId, id)))) throw new UserError("لسه مفيش أصناف اتعدت");
    await tx.update(stocktakes).set({ status: back ? "counting" : "review" }).where(eq(stocktakes.id, id));
    await audit(tx, user, back ? "رجوع الجرد للعد" : "إنهاء عد الجرد", docNo(id));
  });
}
export async function cancelStocktake(user: Actor, id: number) {
  await db.transaction(async (tx) => {
    const [s] = await tx.select().from(stocktakes).where(eq(stocktakes.id, id)).for("update");
    if (!s || !["counting", "review"].includes(s.status)) throw new UserError("الجرد ده اتقفل بالفعل");
    await assertOwns(s.branchId, tx);
    await tx.update(stocktakes).set({ status: "cancelled" }).where(eq(stocktakes.id, id));
    await audit(tx, user, "إلغاء جرد", docNo(id));
  });
}

/** الاعتماد. لو الفرع شغال بجهاز ديسكتوب، القرار بيتبعتله وهو اللي بيعدل رصيده. */
export async function approveStocktake(user: Actor, id: number, zeroUncounted: boolean) {
  return db.transaction(async (tx) => {
    const [s] = await tx.select().from(stocktakes).where(eq(stocktakes.id, id)).for("update");
    if (!s || s.status !== "review") throw new UserError("الجرد مش مستني اعتماد");
    await tx.update(stocktakes).set({ status: "approved", approvedBy: user.id, zeroUncounted }).where(eq(stocktakes.id, id));
    await audit(tx, user, "اعتماد جرد", docNo(id));
    if (!(await ownsBranch(s.branchId, tx))) return false;
    await applyStocktake(tx, id);
    return true;
  });
}

/** تنفيذ جرد معتمد على الرصيد. آمن لو اتنادى مرتين. */
export async function applyStocktake(tx: Tx, id: number) {
  const [s] = await tx.select().from(stocktakes).where(eq(stocktakes.id, id)).for("update");
  if (!s || s.status !== "approved") return;
  await tx.execute(sql`select 1 from stock st join shelves sh on sh.id = st.shelf_id where sh.location_id = ${s.locationId} order by st.variant_id, st.shelf_id for update of st`);
  const diffs = (await stocktakeDiffs(id, tx)).filter((d) => d.counted !== null || s.zeroUncounted);
  const held = await rows<{ v: number; s: number; qty: number }>(sql`select st.variant_id v, st.shelf_id s, st.qty from stock st join shelves sh on sh.id = st.shelf_id where sh.location_id = ${s.locationId} and st.qty > 0 order by st.qty desc, st.shelf_id`, tx);
  const byV = new Map<number, typeof held>();
  for (const h of held) byV.set(h.v, [...(byV.get(h.v) ?? []), h]);
  const [home] = await rows<{ id: number }>(sql`select id from shelves where location_id = ${s.locationId} order by rack, level, slot limit 1`, tx);
  for (const d of diffs) {
    let delta = (d.counted ?? 0) - d.expected;
    if (!delta) continue;
    const m = { variantId: d.variantId, type: "adjust" as const, userId: s.approvedBy, stocktakeId: id, note: `جرد ${docNo(id)}` }, own = byV.get(d.variantId) ?? [];
    if (delta > 0) { await moveStock(tx, { ...m, shelfId: d.shelfId ?? own[0]?.s ?? home.id, delta }, true); continue; }
    for (const h of own.filter((x) => d.shelfId === null || x.s === d.shelfId)) {
      if (!delta) break;
      const take = Math.max(delta, -h.qty);
      if (take) await moveStock(tx, { ...m, shelfId: h.s, delta: take }, true);
      delta -= take;
    }
  }
  for (let i = 0; i < diffs.length; i += 400) await tx.insert(stocktakeResults).values(diffs.slice(i, i + 400).map((d) => ({ stocktakeId: id, variantId: d.variantId, shelfId: d.shelfId, expected: d.expected, counted: d.counted ?? 0, cost: d.cost })));
  await tx.update(stocktakes).set({ status: "done", doneAt: new Date() }).where(eq(stocktakes.id, id));
}
