import { and, eq, inArray, sql } from "drizzle-orm";
import { db, rows } from "@/db";
import { customerEntries, customers, discounts, products, refunds, saleItems, sales, variants } from "@/db/schema";
import { computeDiscount, refundFor, type DiscountRule } from "@/lib/discount";
import { UserError } from "@/lib/form";
import { docNo, egp, today } from "@/lib/format";
import { audit, moveStock, takeStock, type Actor } from "./core";
import { assertOwns } from "./nodes";

export type SaleInput = {
  key: string; items: { variantId: number; qty: number }[]; customerId: number | null; discountId: number | null;
  payment: "cash" | "card" | "instapay" | "wallet"; expectedTotal: number; branchId: number; credit: number; // credit = الجزء الآجل
};

export const discountUsable = (d: typeof discounts.$inferSelect, onDay = today()) =>
  d.active && (!d.startsOn || d.startsOn <= onDay) && (!d.endsOn || d.endsOn >= onDay) && (d.maxUses === null || d.usedCount < d.maxUses);

const posInt = (n: unknown, max: number) => Number.isInteger(n) && (n as number) > 0 && (n as number) <= max;

export async function createSale(user: Actor, input: SaleInput): Promise<{ id: number; repeated: boolean }> {
  if (typeof input?.key !== "string" || input.key.length < 16 || input.key.length > 64) throw new UserError("طلب غير صالح");
  if (!Array.isArray(input.items) || !input.items.length) throw new UserError("الفاتورة فاضية");
  if (input.items.length > 100 || input.items.some((i) => !posInt(i.variantId, 2 ** 31 - 1) || !posInt(i.qty, 999))) throw new UserError("الكميات مش صحيحة");
  if (!["cash", "card", "instapay", "wallet"].includes(input.payment)) throw new UserError("اختار طريقة الدفع");
  if (!posInt(input.branchId, 2 ** 31 - 1)) throw new UserError("اختار الفرع");
  for (const id of [input.customerId, input.discountId]) if (id !== null && !posInt(id, 2 ** 31 - 1)) throw new UserError("طلب غير صالح");

  const wanted = new Map<number, number>();
  for (const i of input.items) wanted.set(i.variantId, (wanted.get(i.variantId) ?? 0) + i.qty);
  const ids = [...wanted.keys()].sort((a, b) => a - b); // ترتيب ثابت للقفل يمنع التعارض بين الكاشيرين

  return db.transaction(async (tx) => {
    const previous = async () => {
      const [s] = await tx.select({ id: sales.id, userId: sales.userId }).from(sales).where(eq(sales.requestKey, input.key));
      if (s && s.userId !== user.id) throw new UserError("طلب غير صالح");
      return s;
    };
    const old = await previous();
    if (old) return { id: old.id, repeated: true };

    const found = await tx
      .select({ id: variants.id, name: products.name, size: variants.size, color: variants.color, productId: products.id, categoryId: products.categoryId, price: products.price, cost: products.cost })
      .from(variants).innerJoin(products, eq(products.id, variants.productId))
      .where(and(inArray(variants.id, ids), eq(variants.active, true), eq(products.active, true))).orderBy(variants.id);
    if (found.length !== ids.length) throw new UserError("فيه صنف في الفاتورة اتوقف بيعه. حدّث الصفحة");
    const lines = found.map((v) => ({ ...v, qty: wanted.get(v.id)! }));

    if (input.customerId !== null) {
      const [c] = await tx.select({ id: customers.id }).from(customers).where(eq(customers.id, input.customerId));
      if (!c) throw new UserError("العميل مش موجود");
    }
    let rule: typeof discounts.$inferSelect | null = null;
    if (input.discountId !== null) {
      [rule] = await tx.select().from(discounts).where(eq(discounts.id, input.discountId));
      if (!rule || !discountUsable(rule)) throw new UserError("الخصم ده مابقاش متاح");
    }
    const subtotal = lines.reduce((s, l) => s + l.price * l.qty, 0);
    const d = computeDiscount(rule as DiscountRule | null, lines, input.customerId);
    if (rule && !d.total) throw new UserError("شروط الخصم مش متحققة في الفاتورة دي");
    const total = subtotal - d.total;
    if (total !== input.expectedTotal) throw new UserError(`الأسعار اتغيرت. الإجمالي الجديد ${egp(total)}، راجع الفاتورة وأكد تاني`);

    const credit = input.credit ?? 0;
    if (!Number.isInteger(credit) || credit < 0 || credit > total) throw new UserError("المبلغ الآجل مش صحيح");
    if (credit && input.customerId === null) throw new UserError("البيع الآجل لازم يكون باسم عميل");

    const [sale] = await tx.insert(sales).values({
      requestKey: input.key, customerId: input.customerId, userId: user.id, subtotal, discount: d.total,
      discountId: rule?.id ?? null, discountName: rule?.name ?? null, total, payment: input.payment, branchId: input.branchId, credit,
    }).onConflictDoNothing({ target: sales.requestKey }).returning({ id: sales.id });
    if (!sale) return { id: (await previous())!.id, repeated: true };

    if (rule) {
      const used = await tx.update(discounts).set({ usedCount: sql`${discounts.usedCount} + 1` })
        .where(and(eq(discounts.id, rule.id), eq(discounts.active, true), sql`(${discounts.maxUses} is null or ${discounts.usedCount} < ${discounts.maxUses})`))
        .returning({ id: discounts.id });
      if (!used.length) throw new UserError("الخصم خلص عدد مرات استخدامه");
    }
    await tx.insert(saleItems).values(lines.map((l, i) => ({ saleId: sale.id, variantId: l.id, qty: l.qty, price: l.price, cost: l.cost, discount: d.perLine[i] })));

    await takeStock(tx, input.branchId, lines.map((l) => ({ id: l.id, qty: l.qty, label: `${l.name} ${l.size} ${l.color}` })), { type: "sale", userId: user.id, saleId: sale.id });
    if (credit) await tx.insert(customerEntries).values({ customerId: input.customerId!, type: "sale", amount: credit, saleId: sale.id, branchId: input.branchId, userId: user.id });
    return { id: sale.id, repeated: false };
  });
}

export async function returnItems(
  user: Actor, input: { key: string; saleId: number; items: { itemId: number; qty: number }[]; restock: boolean; reason: string },
) {
  if (typeof input?.key !== "string" || input.key.length < 16 || input.key.length > 64 || !posInt(input.saleId, 2 ** 31 - 1)) throw new UserError("طلب غير صالح");
  const want = new Map<number, number>();
  for (const i of Array.isArray(input.items) ? input.items : []) {
    if (!posInt(i.itemId, 2 ** 31 - 1) || !posInt(i.qty, 999) || want.has(i.itemId)) throw new UserError("الكميات مش صحيحة");
    want.set(i.itemId, i.qty);
  }
  if (!want.size) throw new UserError("اختار الأصناف المرتجعة");

  return db.transaction(async (tx) => {
    const [sale] = await tx.select().from(sales).where(eq(sales.id, input.saleId)).for("update");
    if (!sale) throw new UserError("الفاتورة مش موجودة");
    const [done] = await tx.select({ amount: refunds.amount, toAccount: refunds.toAccount, saleId: refunds.saleId }).from(refunds).where(eq(refunds.requestKey, input.key));
    if (done) {
      if (done.saleId !== sale.id) throw new UserError("طلب غير صالح");
      return { amount: done.amount, toAccount: done.toAccount };
    }
    await assertOwns(sale.branchId, tx);
    const items = await tx.select().from(saleItems).where(eq(saleItems.saleId, sale.id)).orderBy(saleItems.variantId);
    let total = 0;
    for (const [itemId, qty] of want) {
      const it = items.find((x) => x.id === itemId);
      if (!it) throw new UserError("الصنف مش في الفاتورة");
      const after = it.returnedQty + qty;
      if (after > it.qty) throw new UserError("الكمية المرتجعة أكبر من المتبقي في الفاتورة");
      total += refundFor(it, it.returnedQty, after);
      await tx.update(saleItems).set({ returnedQty: after }).where(eq(saleItems.id, it.id));
    }
    if (input.restock) {
      for (const it of items.filter((x) => want.has(x.id))) {
        const [from] = await rows<{ s: number }>(sql`select shelf_id s from stock_movements where sale_id = ${sale.id} and variant_id = ${it.variantId} and type = 'sale' order by id limit 1`, tx);
        await moveStock(tx, { variantId: it.variantId, shelfId: from.s, delta: want.get(it.id)!, type: "return", userId: user.id, saleId: sale.id, note: input.reason });
      }
    }
    // الفاتورة الآجل: المرتجع بينزل من دينها الأول، والباقي بيرجع نقدي
    const [{ settled }] = await rows<{ settled: number }>(sql`select coalesce(-sum(amount), 0)::int settled from customer_entries where sale_id = ${sale.id} and type = 'refund'`, tx);
    const toAccount = Math.min(total, sale.credit - settled);
    if (toAccount > 0) await tx.insert(customerEntries).values({ customerId: sale.customerId!, type: "refund", amount: -toAccount, saleId: sale.id, branchId: sale.branchId, userId: user.id });
    await tx.update(sales).set({ refunded: sql`${sales.refunded} + ${total}` }).where(eq(sales.id, sale.id));
    await tx.insert(refunds).values({ requestKey: input.key, saleId: sale.id, amount: total, toAccount, reason: String(input.reason ?? "").slice(0, 200), restocked: input.restock, userId: user.id });
    await audit(tx, user, "مرتجع", `فاتورة ${docNo(sale.id)} بمبلغ ${egp(total)}${input.restock ? "" : "، من غير رجوع للمخزن"}`);
    return { amount: total, toAccount };
  });
}
