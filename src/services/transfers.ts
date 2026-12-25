import { eq, sql } from "drizzle-orm";
import { db, rows } from "@/db";
import { branches, transferItems, transfers } from "@/db/schema";
import { UserError } from "@/lib/form";
import { docNo } from "@/lib/format";
import { audit, moveStock, takeStock, type Actor } from "./core";
import { assertOwns } from "./nodes";

const whole = (n: unknown, min: number, max: number) => Number.isInteger(n) && (n as number) >= min && (n as number) <= max;
export type TransferInput = { key: string; from: number; to: number; note: string; items: { variantId: number; qty: number }[] };

export async function sendTransfer(user: Actor, input: TransferInput) {
  if (typeof input?.key !== "string" || input.key.length < 16 || input.key.length > 64) throw new UserError("طلب غير صالح");
  if (!whole(input.from, 1, 2 ** 31 - 1) || !whole(input.to, 1, 2 ** 31 - 1) || input.from === input.to) throw new UserError("اختار فرعين مختلفين");
  if (!Array.isArray(input.items) || !input.items.length || input.items.length > 500) throw new UserError("أضف صنف واحد على الأقل، و500 بالكتير");
  if (input.items.some((i) => !whole(i.variantId, 1, 2 ** 31 - 1) || !whole(i.qty, 1, 100_000))) throw new UserError("راجع الكميات");
  const want = new Map<number, number>();
  for (const i of input.items) want.set(i.variantId, (want.get(i.variantId) ?? 0) + i.qty);
  return db.transaction(async (tx) => {
    const [old] = await tx.select({ id: transfers.id }).from(transfers).where(eq(transfers.requestKey, input.key));
    if (old) return old.id;
    const names = new Map((await rows<{ id: number; label: string }>(sql`select v.id, p.name || ' ' || v.size || ' ' || v.color label from variants v join products p on p.id = v.product_id where v.id in ${[...want.keys()]}`, tx)).map((v) => [v.id, v.label]));
    if (names.size !== want.size) throw new UserError("فيه صنف مش موجود. حدّث الصفحة");
    const [to] = await tx.select().from(branches).where(eq(branches.id, input.to));
    if (!to?.active) throw new UserError("الفرع المستلم مش موجود");
    const [t] = await tx.insert(transfers).values({ requestKey: input.key, fromBranch: input.from, toBranch: input.to, note: String(input.note ?? "").slice(0, 300), createdBy: user.id }).returning({ id: transfers.id });
    await tx.insert(transferItems).values([...want].map(([variantId, qty]) => ({ transferId: t.id, variantId, qty })));
    await takeStock(tx, input.from, [...want].map(([id, qty]) => ({ id, qty, label: names.get(id)! })), { type: "transfer", userId: user.id, transferId: t.id });
    await audit(tx, user, "تحويل لفرع", `${docNo(t.id)} إلى ${to.name}: ${[...want.values()].reduce((a, b) => a + b, 0)} قطعة`);
    return t.id;
  });
}

export async function receiveTransfer(user: Actor, id: number, shelfId: number, got: { itemId: number; qty: number }[]) {
  return db.transaction(async (tx) => {
    const [t] = await tx.select().from(transfers).where(eq(transfers.id, id)).for("update");
    if (!t) throw new UserError("التحويل مش موجود");
    if (t.status !== "sent") throw new UserError("التحويل اتستلم بالفعل");
    await assertOwns(t.toBranch, tx);
    const [sh] = await rows(sql`select 1 from shelves sh join locations l on l.id = sh.location_id where sh.id = ${shelfId} and l.branch_id = ${t.toBranch}`, tx);
    if (!sh) throw new UserError("اختار رف في الفرع المستلم");
    const items = await tx.select().from(transferItems).where(eq(transferItems.transferId, id)).orderBy(transferItems.variantId);
    let missing = 0;
    for (const i of items) {
      const qty = got.find((g) => g.itemId === i.id)?.qty ?? i.qty;
      if (!whole(qty, 0, i.qty)) throw new UserError("المستلم مايزيدش عن المبعوت. الزيادة سجلها في الجرد");
      missing += i.qty - qty;
      await tx.update(transferItems).set({ receivedQty: qty }).where(eq(transferItems.id, i.id));
      await moveStock(tx, { variantId: i.variantId, shelfId, delta: qty, type: "transfer", userId: user.id, transferId: id });
    }
    await tx.update(transfers).set({ status: "received", receivedBy: user.id, receivedAt: new Date() }).where(eq(transfers.id, id));
    await audit(tx, user, "استلام تحويل", `${docNo(id)}${missing ? `، ناقص ${missing} قطعة` : ""}`);
    return missing;
  });
}
