import { and, eq, sql } from "drizzle-orm";
import { db, rows, type Conn, type Tx } from "@/db";
import { products, purchaseItems, purchases, shelves, supplierEntries, suppliers, variants } from "@/db/schema";
import { isDay, UserError } from "@/lib/form";
import { egp, today } from "@/lib/format";
import { audit, moveStock, type Actor } from "./core";

export type PurchaseInput = {
  key: string; kind: "purchase" | "return"; supplierId: number; refNo: string; day: string; note: string;
  items: { variantId: number; shelfId: number; qty: number; cost: number }[];
  paid: number; method: "cash" | "card" | "instapay" | "wallet"; updateCost: boolean;
};
const whole = (n: unknown, min: number, max: number) => Number.isInteger(n) && (n as number) >= min && (n as number) <= max;
const ID = 2 ** 31 - 1;

export async function supplierBalance(supplierId: number, conn: Conn = db) {
  return (await rows<{ b: number }>(sql`select coalesce(sum(amount), 0)::float8 b from supplier_entries where supplier_id = ${supplierId}`, conn))[0].b;
}

/** فاتورة شراء أو مرتجع لمورد: المخزن وحساب المورد والتكلفة بيتسجلوا مع بعض أو مايتسجلوش خالص */
export async function createPurchase(user: Actor, input: PurchaseInput): Promise<{ id: number; total: number }> {
  if (typeof input?.key !== "string" || input.key.length < 16 || input.key.length > 64 || !["purchase", "return"].includes(input.kind)) throw new UserError("طلب غير صالح");
  if (!whole(input.supplierId, 1, ID)) throw new UserError("اختار المورد");
  if (!isDay(input.day) || input.day > today()) throw new UserError("تاريخ الفاتورة مش صحيح");
  if (!Array.isArray(input.items) || !input.items.length) throw new UserError("أضف صنف واحد على الأقل");
  if (input.items.length > 500) throw new UserError("الفاتورة أكبر من 500 سطر. قسّمها");
  for (const i of input.items) {
    if (!whole(i.variantId, 1, ID) || !whole(i.qty, 1, 100_000)) throw new UserError("راجع الكميات");
    if (!whole(i.shelfId, 1, ID)) throw new UserError("اختار الرف لكل صنف");
    if (!whole(i.cost, 0, 100_000_000)) throw new UserError("راجع سعر الشراء");
  }
  const refNo = String(input.refNo ?? "").trim().slice(0, 60), note = String(input.note ?? "").trim().slice(0, 300), isBuy = input.kind === "purchase";
  const total = input.items.reduce((s, i) => s + i.qty * i.cost, 0);
  if (total > 2_000_000_000) throw new UserError("إجمالي الفاتورة أكبر من المسموح");
  const paid = isBuy ? input.paid : 0;
  if (!whole(paid, 0, total)) throw new UserError("المدفوع أكبر من إجمالي الفاتورة");
  if (!["cash", "card", "instapay", "wallet"].includes(input.method)) throw new UserError("اختار طريقة الدفع");
  const items = [...input.items].sort((a, b) => a.variantId - b.variantId || a.shelfId - b.shelfId);

  return db.transaction(async (tx) => {
    const [s] = await tx.select().from(suppliers).where(eq(suppliers.id, input.supplierId)).for("update");
    if (!s) throw new UserError("المورد مش موجود");
    const [old] = await tx.select({ id: purchases.id, total: purchases.total, supplierId: purchases.supplierId }).from(purchases).where(eq(purchases.requestKey, input.key));
    if (old) {
      if (old.supplierId !== s.id) throw new UserError("طلب غير صالح");
      return old;
    }
    if (isBuy && !s.active) throw new UserError("المورد ده موقوف");
    if (isBuy && refNo) {
      const [dup] = await tx.select({ id: purchases.id }).from(purchases).where(and(eq(purchases.supplierId, s.id), eq(purchases.refNo, refNo), eq(purchases.kind, "purchase")));
      if (dup) throw new UserError(`فاتورة رقم ${refNo} متسجلة للمورد ده قبل كده`);
    }
    const vs = new Map((await tx.select({ id: variants.id, productId: variants.productId, sku: variants.sku }).from(variants).where(sql`${variants.id} in ${items.map((i) => i.variantId)}`)).map((v) => [v.id, v]));
    const sh = new Set((await tx.select({ id: shelves.id }).from(shelves).where(sql`${shelves.id} in ${items.map((i) => i.shelfId)}`)).map((x) => x.id));
    if (items.some((i) => !vs.has(i.variantId) || !sh.has(i.shelfId))) throw new UserError("فيه صنف أو رف مش موجود. حدّث الصفحة");

    const [p] = await tx.insert(purchases).values({ requestKey: input.key, kind: input.kind, supplierId: s.id, refNo, day: input.day, total, note, userId: user.id }).returning({ id: purchases.id });
    await tx.insert(purchaseItems).values(items.map((i) => ({ purchaseId: p.id, ...i })));
    for (const i of items) {
      try {
        await moveStock(tx, { variantId: i.variantId, shelfId: i.shelfId, delta: isBuy ? i.qty : -i.qty, type: isBuy ? "receive" : "supplier_return", userId: user.id, purchaseId: p.id });
      } catch (e) {
        throw e instanceof UserError ? new UserError(`${vs.get(i.variantId)!.sku}: ${e.message}`) : e;
      }
    }
    const base = { supplierId: s.id, day: input.day, purchaseId: p.id, userId: user.id };
    if (total) await tx.insert(supplierEntries).values({ ...base, type: input.kind, amount: isBuy ? total : -total });
    if (paid) await tx.insert(supplierEntries).values({ ...base, type: "payment", amount: -paid, method: input.method, note: "مع الفاتورة" });
    if (isBuy && input.updateCost) {
      const last = new Map(input.items.filter((i) => i.cost > 0).map((i) => [vs.get(i.variantId)!.productId, i.cost]));
      for (const [id, cost] of [...last].sort((a, b) => a[0] - b[0])) await tx.update(products).set({ cost }).where(eq(products.id, id));
    }
    if (isBuy) await tx.execute(sql`update products set supplier_id = ${s.id} where supplier_id is null and id in ${[...new Set([...vs.values()].map((v) => v.productId))]}`);
    await audit(tx, user, isBuy ? "فاتورة شراء" : "مرتجع لمورد", `${s.name}${refNo ? `، رقم ${refNo}` : ""}: ${egp(total)}`);
    return { id: p.id, total };
  });
}

export async function setOpening(tx: Tx, user: Actor, supplierId: number, amount: number) {
  if (amount) await tx.insert(supplierEntries).values({ supplierId, type: "opening", amount, day: today(), userId: user.id });
}
