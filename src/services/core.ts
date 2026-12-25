import { eq, sql } from "drizzle-orm";
import { db, rows, type Conn, type Tx } from "@/db";
import { auditLog, pendingMoves, settings, stock, stockMovements } from "@/db/schema";
import { UserError } from "@/lib/form";
import { DEFAULT_HOURS } from "@/lib/hours";
import { assertOwns, shelfOwners, thisNode } from "./nodes";

export type Actor = { id: number; name: string };

export async function audit(conn: Conn, user: Actor, action: string, details = "") {
  await conn.insert(auditLog).values({ userId: user.id, userName: user.name, action, details: details.slice(0, 500) });
}

export const DEFAULT_SETTINGS = {
  shopName: "أصالة لانجيري", phone: "", address: "", receiptNote: "الاستبدال خلال 14 يوم بالفاتورة. الملابس الداخلية لا ترد لأسباب صحية.",
  graceMinutes: 15, monthDays: 30, absenceMultiplier: 1, deductLate: true, payOvertime: false, hours: DEFAULT_HOURS, demo: false,
};
export type Settings = typeof DEFAULT_SETTINGS;
export async function getSettings(conn: Conn = db): Promise<Settings> {
  const [row] = await conn.select().from(settings).where(eq(settings.id, 1));
  return { ...DEFAULT_SETTINGS, ...((row?.data as Partial<Settings>) ?? {}) };
}
export async function saveSettings(conn: Conn, patch: Partial<Settings>) {
  await conn.insert(settings).values({ id: 1, data: { ...DEFAULT_SETTINGS, ...patch } })
    .onConflictDoUpdate({ target: settings.id, set: { data: sql`${settings.data} || ${JSON.stringify(patch)}::jsonb` } });
}

/**
 * الطريق الوحيد لتغيير أي رصيد: الرصيد والحركة بيتسجلوا مع بعض في نفس المعاملة،
 * فمجموع الحركات دايمًا = الرصيد. الرصيد السالب مرفوض.
 * لو الرف تبع فرع شغال بجهاز ديسكتوب: الداخل بيستنى جهازه يسجله، والخارج مرفوض.
 * بترجع true لو الرصيد اتغير دلوقتي.
 */
export async function moveStock(
  tx: Tx,
  m: {
    variantId: number; shelfId: number; delta: number; type: "receive" | "sale" | "return" | "transfer" | "adjust" | "supplier_return"; userId: number | null; note?: string;
    saleId?: number; purchaseId?: number; transferId?: number; stocktakeId?: number; pendingId?: number;
  },
  owned = false,
): Promise<boolean> {
  if (!m.delta) return true;
  if (!owned) {
    const o = (await shelfOwners([m.shelfId], tx)).get(m.shelfId), me = (await thisNode(tx))?.id ?? 0;
    if (!o) throw new UserError("الرف مش موجود");
    if (o.node !== me) {
      if (me || m.delta < 0 || (m.type !== "receive" && m.type !== "transfer")) { await assertOwns(o.branch, tx); return false; }
      await tx.insert(pendingMoves).values({ variantId: m.variantId, shelfId: m.shelfId, delta: m.delta, type: m.type, purchaseId: m.purchaseId, userId: m.userId, note: m.note ?? "" });
      return false;
    }
  }
  if (m.delta > 0) {
    await tx.insert(stock).values({ variantId: m.variantId, shelfId: m.shelfId, qty: m.delta })
      .onConflictDoUpdate({ target: [stock.variantId, stock.shelfId], set: { qty: sql`${stock.qty} + ${m.delta}` } });
  } else {
    const done = await tx.update(stock).set({ qty: sql`${stock.qty} + ${m.delta}` })
      .where(sql`${stock.variantId} = ${m.variantId} and ${stock.shelfId} = ${m.shelfId} and ${stock.qty} >= ${-m.delta}`)
      .returning({ qty: stock.qty });
    if (!done.length) throw new UserError("الرصيد على الرف لا يكفي");
  }
  await tx.insert(stockMovements).values({ ...m, note: m.note ?? "" });
  return true;
}

/** سحب كميات من فرع: من المحل الأول ثم مخزنه. القفل بترتيب ثابت يمنع التعارض. */
export async function takeStock(tx: Tx, branchId: number, wanted: { id: number; qty: number; label: string }[], m: { type: "sale" | "transfer"; userId: number; saleId?: number; transferId?: number }) {
  await assertOwns(branchId, tx);
  const list = [...wanted].sort((a, b) => a.id - b.id), ids = list.map((w) => w.id);
  await tx.execute(sql`select 1 from stock where variant_id in ${ids} order by variant_id, shelf_id for update`);
  const available = await rows<{ v: number; s: number; qty: number }>(sql`
    select st.variant_id v, st.shelf_id s, st.qty from stock st join shelves sh on sh.id = st.shelf_id join locations l on l.id = sh.location_id
    where st.variant_id in ${ids} and st.qty > 0 and l.branch_id = ${branchId} order by st.variant_id, l.sell_priority, st.qty desc, st.shelf_id`, tx);
  for (const w of list) {
    let left = w.qty;
    for (const a of available.filter((x) => x.v === w.id)) {
      if (!left) break;
      const take = Math.min(left, a.qty);
      await moveStock(tx, { ...m, variantId: w.id, shelfId: a.s, delta: -take }, true);
      left -= take;
    }
    if (left) throw new UserError(`الرصيد لا يكفي: ${w.label}، المتاح ${w.qty - left}`);
  }
}
