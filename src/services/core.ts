import { eq, sql } from "drizzle-orm";
import { db, type Conn, type Tx } from "@/db";
import { auditLog, settings, stock, stockMovements } from "@/db/schema";
import { UserError } from "@/lib/form";

export type Actor = { id: number; name: string };

export async function audit(conn: Conn, user: Actor, action: string, details = "") {
  await conn.insert(auditLog).values({ userId: user.id, userName: user.name, action, details: details.slice(0, 500) });
}

export const DEFAULT_SETTINGS = {
  shopName: "أصالة لانجيري", phone: "", address: "", receiptNote: "الاستبدال خلال 14 يوم بالفاتورة. الملابس الداخلية لا ترد لأسباب صحية.",
  graceMinutes: 15, monthDays: 30, absenceMultiplier: 1, deductLate: true, demo: false,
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
 */
export async function moveStock(
  tx: Tx,
  m: { variantId: number; shelfId: number; delta: number; type: "receive" | "sale" | "return" | "transfer" | "adjust" | "supplier_return"; userId: number; note?: string; saleId?: number; purchaseId?: number },
) {
  if (!m.delta) return;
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
}
