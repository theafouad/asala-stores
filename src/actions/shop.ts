"use server";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { db, rows } from "@/db";
import { giftLabel, MAX_GIFT } from "@/lib/discount";
import { categories, colors, customers, discounts, locations, products, shelves, sizes, stock, variants } from "@/db/schema";
import { run } from "@/lib/action";
import { getUser } from "@/lib/auth";
import { clean, cleanSize, CODE_RE } from "@/lib/coding";
import { int, list, money, oneOf, optDay, optInt, phone, text, UserError } from "@/lib/form";
import { docNo, egp } from "@/lib/format";
import { can } from "@/lib/permissions";
import { addVariants, checkStyle, createCategoryRow, nextStyle } from "@/services/coding";
import { audit, moveStock } from "@/services/core";
import { workBranch } from "@/services/branches";
import { collect } from "@/services/customers";
import { assertOwns, shelfOwners, thisNode } from "@/services/nodes";
import { createSale, returnItems, type SaleInput } from "@/services/sales";

const ID = { min: 1, max: 2 ** 31 - 1 };
async function assertCloud() {
  if (await thisNode()) throw new UserError("الأماكن والرفوف بتتعدل من الويب، وبتوصل للجهاز لوحدها");
}

/* ---------- المنتجات ---------- */
const supplierField = (fd: FormData) => (fd.get("supplierId") ? int(fd, "supplierId", "المورد", ID) : null);

export async function createProduct(fd: FormData) {
  return run("products.manage", async (user) => {
    const v = {
      name: clean(text(fd, "name", "اسم المنتج")), categoryId: int(fd, "categoryId", "القسم", ID), price: money(fd, "price", "سعر البيع", { min: 1 }),
      cost: can(user, "cost.view") ? money(fd, "cost", "التكلفة") : 0, minStock: int(fd, "minStock", "حد التنبيه"),
      supplierId: supplierField(fd), supplierRef: text(fd, "supplierRef", "كود المورد", { optional: true, max: 60 }),
    };
    const manual = text(fd, "code", "كود الموديل", { optional: true, max: 20 });
    const sizeList = list(fd, "sizes", "المقاسات"), colorList = list(fd, "colors", "الألوان");
    const p = await db.transaction(async (tx) => {
      const [p] = await tx.insert(products).values({ ...v, code: manual ? checkStyle(manual) : await nextStyle(tx, v.categoryId) }).returning();
      await addVariants(tx, p, sizeList, colorList);
      await audit(tx, user, "إضافة منتج", `${p.code} ${v.name}، ${egp(v.price)}`);
      return p;
    });
    return { message: `المنتج اتضاف بكود ${p.code}`, href: `/products/${p.id}` };
  });
}
export async function updateProduct(id: number, fd: FormData) {
  return run("products.manage", async (user) => {
    const v = {
      name: clean(text(fd, "name", "اسم المنتج")), categoryId: int(fd, "categoryId", "القسم", ID), price: money(fd, "price", "سعر البيع", { min: 1 }),
      minStock: int(fd, "minStock", "حد التنبيه"), active: fd.get("active") === "on",
      supplierId: supplierField(fd), supplierRef: text(fd, "supplierRef", "كود المورد", { optional: true, max: 60 }),
      ...(can(user, "cost.view") ? { cost: money(fd, "cost", "التكلفة") } : {}),
    };
    await db.transaction(async (tx) => {
      const [old] = await tx.select().from(products).where(eq(products.id, id)).for("update");
      if (!old) throw new UserError("المنتج مش موجود");
      await tx.update(products).set(v).where(eq(products.id, id));
      await audit(tx, user, "تعديل منتج", `${old.code} ${v.name}${old.price !== v.price ? `، السعر من ${egp(old.price)} إلى ${egp(v.price)}` : ""}${v.active ? "" : "، موقوف"}`);
    });
    return "التعديل اتحفظ";
  });
}
export async function createVariants(productId: number, fd: FormData) {
  return run("products.manage", async (user) => {
    const n = await db.transaction(async (tx) => {
      const [p] = await tx.select().from(products).where(eq(products.id, productId)).for("update");
      if (!p) throw new UserError("المنتج مش موجود");
      const made = await addVariants(tx, p, list(fd, "sizes", "المقاسات"), list(fd, "colors", "الألوان"));
      if (made) await audit(tx, user, "إضافة مقاسات", `${p.code}: ${made}`);
      return made;
    });
    if (!n) throw new UserError("المقاسات والألوان دي موجودة بالفعل");
    return `اتضاف ${n} صنف`;
  });
}
export async function updateVariant(id: number, fd: FormData) {
  return run("products.manage", async (user) => {
    const barcode = text(fd, "barcode", "الباركود", { max: 40 });
    await db.update(variants).set({ barcode, active: fd.get("active") === "on" }).where(eq(variants.id, id));
    await audit(db, user, "تعديل صنف", `باركود ${barcode}`);
    return "التعديل اتحفظ";
  });
}

/* ---------- التكويد ---------- */
function codeField(fd: FormData, optional = false) {
  const c = text(fd, "code", "الكود", { optional, max: 8 }).toUpperCase();
  if (c && !CODE_RE.test(c)) throw new UserError("الكود حروف إنجليزي وأرقام بس، لحد 8");
  return c;
}
export async function saveCategory(id: number | null, fd: FormData) {
  return run("products.manage", async (user) => {
    const name = clean(text(fd, "name", "اسم القسم", { max: 60 })), code = codeField(fd, !id);
    await db.transaction(async (tx) => {
      if (id) await tx.update(categories).set({ name, code }).where(eq(categories.id, id));
      else await createCategoryRow(tx, name, code);
      await audit(tx, user, id ? "تعديل قسم" : "إضافة قسم", `${name} ${code}`);
    });
    return id ? "القسم اتحفظ" : "القسم اتضاف";
  });
}
export async function saveColor(old: string | null, fd: FormData) {
  return run("products.manage", async (user) => {
    const name = clean(text(fd, "name", "اسم اللون", { max: 30 })), code = codeField(fd), hex = String(fd.get("hex") ?? "");
    if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new UserError("اختار درجة اللون");
    const v = { name, code, hex: fd.get("print") === "on" ? null : hex };
    await db.transaction(async (tx) => {
      if (old) {
        await tx.update(colors).set(v).where(eq(colors.name, old));
        if (old !== name) await tx.update(variants).set({ color: name }).where(eq(variants.color, old));
      } else await tx.insert(colors).values(v);
      await audit(tx, user, old ? "تعديل لون" : "إضافة لون", `${name} ${code}`);
    });
    return "اللون اتحفظ";
  });
}
export async function saveSize(old: string | null, fd: FormData) {
  return run("products.manage", async (user) => {
    const v = { name: cleanSize(text(fd, "name", "المقاس", { max: 30 })), code: codeField(fd), sort: int(fd, "sort", "الترتيب", { max: 9999 }) };
    await db.transaction(async (tx) => {
      if (old) {
        await tx.update(sizes).set(v).where(eq(sizes.name, old));
        if (old !== v.name) await tx.update(variants).set({ size: v.name }).where(eq(variants.size, old));
      } else await tx.insert(sizes).values(v);
      await audit(tx, user, old ? "تعديل مقاس" : "إضافة مقاس", `${v.name} ${v.code}`);
    });
    return "المقاس اتحفظ";
  });
}

/* ---------- المخزن ---------- */
export async function receiveStock(productId: number, fd: FormData) {
  return run("stock.manage", async (user) => {
    const shelfId = int(fd, "shelfId", "الرف", ID);
    const note = text(fd, "note", "الملاحظة", { optional: true });
    const total = await db.transaction(async (tx) => {
      const vs = await tx.select().from(variants).where(eq(variants.productId, productId)).orderBy(variants.id);
      let sum = 0;
      for (const v of vs) {
        const q = optInt(fd, `q${v.id}`, `كمية ${v.size} ${v.color}`, { max: 10000 });
        if (!q) continue;
        await moveStock(tx, { variantId: v.id, shelfId, delta: q, type: "receive", userId: user.id, note });
        sum += q;
      }
      if (!sum) throw new UserError("اكتب كمية لصنف واحد على الأقل");
      await audit(tx, user, "استلام بضاعة", `${sum} قطعة${note ? `، ${note}` : ""}`);
      return sum;
    });
    return `اتسجل استلام ${total} قطعة`;
  });
}
export async function transferStock(variantId: number, shelfId: number, fd: FormData) {
  return run("stock.manage", async (user) => {
    const to = int(fd, "to", "الرف الجديد", ID), qty = int(fd, "qty", "الكمية", { min: 1 });
    if (to === shelfId) throw new UserError("اختار رف مختلف");
    await db.transaction(async (tx) => {
      const o = await shelfOwners([shelfId, to], tx);
      if (o.get(shelfId)?.branch !== o.get(to)?.branch) throw new UserError("الرف ده في فرع تاني. استخدم «تحويل بين الفروع»");
      await assertOwns(o.get(shelfId)!.branch, tx);
      // قفل الصفين بترتيب ثابت
      await tx.select({ q: stock.qty }).from(stock).where(and(eq(stock.variantId, variantId), inArray(stock.shelfId, [shelfId, to]))).orderBy(stock.shelfId).for("update");
      await moveStock(tx, { variantId, shelfId, delta: -qty, type: "transfer", userId: user.id });
      await moveStock(tx, { variantId, shelfId: to, delta: qty, type: "transfer", userId: user.id });
    });
    return `اتنقل ${qty} قطعة`;
  });
}
export async function countStock(variantId: number, shelfId: number, seen: number, fd: FormData) {
  return run("stock.manage", async (user) => {
    const actual = int(fd, "actual", "العدد الفعلي"), note = text(fd, "note", "سبب الفرق");
    await db.transaction(async (tx) => {
      const [s] = await tx.select().from(stock).where(and(eq(stock.variantId, variantId), eq(stock.shelfId, shelfId))).for("update");
      if ((s?.qty ?? 0) !== seen) throw new UserError(`الرصيد اتغير لـ ${s?.qty ?? 0} وانت بتجرد. راجع العدد تاني`);
      if (actual === seen) throw new UserError("العدد زي الرصيد المسجل، مفيش فرق");
      await moveStock(tx, { variantId, shelfId, delta: actual - seen, type: "adjust", userId: user.id, note });
      await audit(tx, user, "تسوية جرد", `من ${seen} إلى ${actual}: ${note}`);
    });
    return "الجرد اتسجل";
  });
}
export async function createLocation(fd: FormData) {
  return run("stock.manage", async (user) => {
    const name = text(fd, "name", "اسم المكان", { max: 60 });
    await assertCloud();
    await db.insert(locations).values({ name, branchId: int(fd, "branchId", "الفرع", ID), sellPriority: int(fd, "sellPriority", "أولوية البيع", { min: 1, max: 99 }) });
    await audit(db, user, "إضافة مكان", name);
    return "المكان اتضاف";
  });
}
export async function createRack(locationId: number, fd: FormData) {
  return run("stock.manage", async (user) => {
    await assertCloud();
    const rack = text(fd, "rack", "اسم الاستاند", { max: 8 }).toUpperCase();
    const levels = int(fd, "levels", "عدد الأدوار", { min: 1, max: 10 }), slots = int(fd, "slots", "عدد الخانات", { min: 1, max: 12 });
    const capacity = int(fd, "capacity", "سعة الرف", { min: 1, max: 5000 });
    const made = await db.insert(shelves)
      .values(Array.from({ length: levels * slots }, (_, i) => {
        const level = Math.floor(i / slots) + 1, slot = (i % slots) + 1;
        return { locationId, rack, level, slot, code: `${rack}-${level}-${slot}`, capacity };
      })).returning({ id: shelves.id });
    await audit(db, user, "إضافة استاند", `${rack}: ${made.length} رف`);
    return `اتضاف ${made.length} رف`;
  });
}
export async function updateShelf(id: number, fd: FormData) {
  return run("stock.manage", async () => {
    await assertCloud();
    await db.update(shelves).set({ capacity: int(fd, "capacity", "سعة الرف", { min: 1, max: 5000 }) }).where(eq(shelves.id, id));
    return "السعة اتحفظت";
  });
}

/* ---------- البيع ---------- */
export async function sell(input: SaleInput) {
  return run("pos.sell", async (user) => {
    if (input?.credit && !can(user, "pos.credit")) throw new UserError("البيع الآجل مش من صلاحياتك");
    // فرع البيع من السيرفر: كاشير فرع مايقدرش يبيع من فرع تاني
    const { current } = await workBranch(user);
    if (!current || current.id !== input?.branchId) throw new UserError("الفرع اتغير. حدّث الصفحة وراجع الفاتورة");
    const s = await createSale(user, input);
    return { id: s.id, message: `فاتورة ${docNo(s.id)} اتسجلت` };
  });
}
export async function returnSale(input: Parameters<typeof returnItems>[1]) {
  return run("sales.return", async (user) => {
    const r = await returnItems(user, input), cash = r.amount - r.toAccount;
    return `المرتجع اتسجل. ${r.toAccount ? `اتخصم من حساب العميل ${egp(r.toAccount)}${cash ? `، ورجّعله نقدي ${egp(cash)}` : ""}` : `رجّع للعميل ${egp(cash)}`}`;
  });
}

/* ---------- العملاء ---------- */
export async function saveCustomer(id: number | null, fd: FormData) {
  return run("customers.manage", async () => {
    const v = { name: text(fd, "name", "اسم العميل", { max: 100 }), phone: phone(fd) || null, notes: text(fd, "notes", "الملاحظات", { optional: true, max: 500 }) };
    if (id) {
      await db.update(customers).set(v).where(eq(customers.id, id));
      return { message: "بيانات العميل اتحفظت", id };
    }
    const [c] = await db.insert(customers).values(v).returning({ id: customers.id });
    return { message: "العميل اتضاف", id: c.id };
  });
}

export async function payCustomer(id: number, fd: FormData) {
  return run("pos.credit", async (user) => {
    const amount = money(fd, "amount", "المبلغ", { min: 1 });
    await collect(user, id, amount, oneOf(fd, "method", "طريقة الدفع", ["cash", "card", "instapay", "wallet"] as const), text(fd, "note", "الملاحظة", { optional: true }));
    return `اتحصل ${egp(amount)}`;
  });
}

/* ---------- الخصومات ---------- */
export async function saveDiscount(id: number | null, fd: FormData) {
  return run("discounts.manage", async (user) => {
    const kind = oneOf(fd, "kind", "نوع الخصم", ["percent", "fixed", "gift"] as const);
    const scope = oneOf(fd, "scope", "الخصم على إيه", ["all", "category", "product", "customer"] as const);
    const v = {
      name: text(fd, "name", "اسم الخصم", { max: 80 }), kind, scope,
      value: kind === "gift" ? int(fd, "value", "عدد القطع اللي قبل الهدية", { min: 1, max: MAX_GIFT }) : kind === "percent" ? int(fd, "value", "النسبة", { min: 1, max: 100 }) : money(fd, "value", "قيمة الخصم", { min: 1 }),
      targetId: scope === "all" ? null : int(fd, `target_${scope}`, { category: "القسم", product: "المنتج", customer: "العميل" }[scope], ID),
      minTotal: fd.get("minTotal") ? money(fd, "minTotal", "الحد الأدنى للفاتورة") : 0,
      startsOn: optDay(fd, "startsOn", "تاريخ البداية"), endsOn: optDay(fd, "endsOn", "تاريخ النهاية"), maxUses: optInt(fd, "maxUses", "عدد المرات", { min: 1 }),
    };
    if (v.startsOn && v.endsOn && v.endsOn < v.startsOn) throw new UserError("تاريخ النهاية قبل البداية");
    if (v.targetId) {
      const t = scope === "category" ? categories : scope === "product" ? products : customers;
      if (!(await db.$count(t, eq(t.id, v.targetId)))) throw new UserError("اللي اخترته للخصم مش موجود");
    }
    await db.transaction(async (tx) => {
      if (id) {
        const [d] = await tx.select().from(discounts).where(eq(discounts.id, id)).for("update");
        if (!d) throw new UserError("الخصم مش موجود");
        if (v.maxUses !== null && v.maxUses < d.usedCount) throw new UserError(`الخصم اتستخدم ${d.usedCount} مرة بالفعل`);
        await tx.update(discounts).set(v).where(eq(discounts.id, id));
      } else await tx.insert(discounts).values({ ...v, createdBy: user.id });
      await audit(tx, user, id ? "تعديل خصم" : "إنشاء خصم", `${v.name}: ${kind === "gift" ? giftLabel(v.value) : kind === "percent" ? `${v.value}%` : egp(v.value)}`);
    });
    return id ? "الخصم اتحفظ" : "الخصم بقى متاح للكاشير";
  });
}
export async function toggleDiscount(id: number, active: boolean) {
  return run("discounts.manage", async (user) => {
    const [d] = await db.update(discounts).set({ active }).where(and(eq(discounts.id, id), ne(discounts.active, active))).returning();
    if (d) await audit(db, user, active ? "تشغيل خصم" : "إيقاف خصم", d.name);
    return active ? "الخصم اشتغل" : "الخصم اتوقف";
  });
}

/** بحث العملاء في شاشة البيع */
export async function findCustomers(q: string) {
  const user = await getUser();
  if (!user || !can(user, "pos.sell")) return [];
  const like = `%${String(q).slice(0, 60).replace(/[%_\\]/g, "")}%`;
  return rows<{ id: number; name: string; phone: string | null }>(sql`select id, name, phone from customers where name ilike ${like} or phone like ${like} order by name limit 8`);
}
