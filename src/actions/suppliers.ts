"use server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { supplierEntries, suppliers } from "@/db/schema";
import { run } from "@/lib/action";
import { clean } from "@/lib/coding";
import { dayField, money, oneOf, phone, text, UserError } from "@/lib/form";
import { egp, today } from "@/lib/format";
import { newIds } from "@/services/coding";
import { audit } from "@/services/core";
import { createPurchase, setOpening, type PurchaseInput } from "@/services/suppliers";

export async function saveSupplier(id: number | null, fd: FormData) {
  return run("suppliers.manage", async (user) => {
    const code = text(fd, "code", "كود المورد", { optional: true, max: 20 }).toUpperCase();
    if (code && !/^[A-Z0-9-]{2,20}$/.test(code)) throw new UserError("كود المورد حروف إنجليزي وأرقام وشرطة بس");
    const opt = { optional: true };
    const v = {
      name: clean(text(fd, "name", "اسم المورد", { max: 100 })), contact: text(fd, "contact", "الشخص المسؤول", opt), phone: phone(fd), address: text(fd, "address", "العنوان", opt),
      taxNo: text(fd, "taxNo", "الرقم الضريبي", { optional: true, max: 40 }), notes: text(fd, "notes", "الملاحظات", { optional: true, max: 500 }),
    };
    const saved = await db.transaction(async (tx) => {
      if (id) {
        const [s] = await tx.update(suppliers).set({ ...v, ...(code ? { code } : {}), active: fd.get("active") === "on" }).where(eq(suppliers.id, id)).returning();
        if (!s) throw new UserError("المورد مش موجود");
        await audit(tx, user, "تعديل مورد", `${s.code} ${s.name}${s.active ? "" : "، موقوف"}`);
        return s;
      }
      const opening = fd.get("opening") ? money(fd, "opening", "الرصيد الافتتاحي") : 0;
      const [n] = await newIds(tx, "suppliers", 1);
      const [s] = await tx.insert(suppliers).values({ id: n, ...v, code: code || `SUP-${String(n).padStart(3, "0")}` }).returning();
      await setOpening(tx, user, s.id, opening);
      await audit(tx, user, "إضافة مورد", `${s.code} ${s.name}${opening ? `، رصيد افتتاحي ${egp(opening)}` : ""}`);
      return s;
    });
    return id ? "بيانات المورد اتحفظت" : { message: `المورد اتضاف بكود ${saved.code}`, href: `/suppliers/${saved.id}` };
  });
}
export async function paySupplier(id: number, fd: FormData) {
  return run("suppliers.manage", async (user) => {
    const amount = money(fd, "amount", "المبلغ", { min: 1 }), day = dayField(fd, "day", "التاريخ");
    if (day > today()) throw new UserError("تاريخ الدفعة لسه ماجاش");
    const method = oneOf(fd, "method", "طريقة الدفع", ["cash", "card", "instapay", "wallet"] as const), note = text(fd, "note", "الملاحظة", { optional: true });
    await db.transaction(async (tx) => {
      const [s] = await tx.select().from(suppliers).where(eq(suppliers.id, id));
      if (!s) throw new UserError("المورد مش موجود");
      await tx.insert(supplierEntries).values({ supplierId: id, type: "payment", amount: -amount, day, method, note, userId: user.id });
      await audit(tx, user, "دفعة لمورد", `${s.name}: ${egp(amount)}`);
    });
    return `اتسجلت دفعة ${egp(amount)}`;
  });
}
export async function deletePayment(entryId: number) {
  return run("suppliers.manage", async (user) => {
    await db.transaction(async (tx) => {
      const [e] = await tx.delete(supplierEntries).where(and(eq(supplierEntries.id, entryId), eq(supplierEntries.type, "payment"))).returning();
      if (!e) throw new UserError("الدفعة اتمسحت بالفعل");
      const [s] = await tx.select().from(suppliers).where(eq(suppliers.id, e.supplierId));
      await audit(tx, user, "مسح دفعة مورد", `${s.name}: ${egp(-e.amount)} يوم ${e.day}`);
    });
    return "الدفعة اتمسحت";
  });
}
export async function savePurchase(input: PurchaseInput) {
  return run("suppliers.manage", async (user) => {
    const p = await createPurchase(user, input);
    return { id: p.id, message: `${input.kind === "return" ? "المرتجع" : "الفاتورة"} اتسجلت: ${egp(p.total)}`, href: `/purchases/${p.id}` };
  });
}
