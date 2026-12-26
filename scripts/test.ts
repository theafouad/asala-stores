/**
 * اختبارات المنطق الحساس. بتشتغل على قاعدة مؤقتة ومابتلمسش بياناتك.
 * للتزامن الحقيقي استخدم Postgres فاضي: TEST_DATABASE_URL=postgres://... npm test
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

delete process.env.DATABASE_URL;
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
else process.env.PGLITE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "asala-test-"));

async function main() {
  const { sql, eq } = await import("drizzle-orm");
  const { db, rows } = await import("@/db");
  const t = await import("@/db/schema");
  const { seedDemo } = await import("@/db/seed");
  const { createSale, returnItems } = await import("@/services/sales");
  const { payroll, payMonth, requestLeave, reviewLeave, leaveBalance, assertMonthOpen } = await import("@/services/hr");
  const { computeDiscount } = await import("@/lib/discount");
  const { addDays, today } = await import("@/lib/format");
  const { summary, daily, byCategory } = await import("@/services/analytics");
  const { moveStock: moveStockT } = await import("@/services/core");
  const { ean13Bits } = await import("@/lib/barcode");

  if (process.env.DATABASE_URL) {
    const [{ n }] = await rows<{ n: number }>(sql`select count(*)::int n from information_schema.tables where table_schema = 'public'`);
    if (n) throw new Error("TEST_DATABASE_URL لازم تكون قاعدة فاضية");
    await (await import("drizzle-orm/node-postgres/migrator")).migrate(db as never, { migrationsFolder: "drizzle" });
  } else await (await import("drizzle-orm/pglite/migrator")).migrate(db as never, { migrationsFolder: "drizzle" });
  await seedDemo(db, "test-password");

  let passed = 0;
  const test = async (name: string, fn: () => Promise<void>) => { await fn(); passed++; console.log("✔", name); };
  const actor = { id: 3, name: "اختبار" }, key = () => crypto.randomUUID();
  const ledger = async () => {
    const bad = await rows(sql`select v, s from (select variant_id v, shelf_id s, qty from stock) a full join (select variant_id v, shelf_id s, sum(delta) d from stock_movements group by 1, 2) b using (v, s) where coalesce(a.qty, 0) <> coalesce(b.d, 0)`);
    assert.equal(bad.length, 0, "الرصيد لا يطابق الحركات");
  };
  const setQty = async (variantId: number, qty: number) => {
    await db.execute(sql`delete from stock where variant_id = ${variantId}`);
    await db.execute(sql`delete from stock_movements where variant_id = ${variantId}`);
    await db.insert(t.stock).values({ variantId, shelfId: 1, qty });
    await db.insert(t.stockMovements).values({ variantId, shelfId: 1, delta: qty, type: "receive" });
  };
  const priceOf = async (variantId: number) => (await rows<{ price: number }>(sql`select p.price from variants v join products p on p.id = v.product_id where v.id = ${variantId}`))[0].price;
  const sale = (o: object) => ({ key: key(), items: [{ variantId: 1, qty: 1 }], customerId: null, discountId: null, payment: "cash" as const, credit: 0, branchId: 1, expectedTotal: 0, ...o });

  await test("الديمو: كل رصيد = مجموع حركاته", ledger);
  await test("الديمو: مجموع الفواتير = مجموع أسطرها، والمرتجعات مطابقة", async () => {
    assert.equal((await rows(sql`select s.id from sales s join sale_items i on i.sale_id = s.id group by s.id having s.total <> sum(i.qty * i.price - i.discount)`)).length, 0);
    assert.equal((await rows(sql`select s.id from sales s left join refunds r on r.sale_id = s.id group by s.id having s.refunded <> coalesce(sum(r.amount), 0)`)).length, 0);
  });
  await test("20 عملية بيع متزامنة على 5 قطع: 5 تنجح والرصيد صفر", async () => {
    await setQty(1, 5);
    const price = await priceOf(1);
    const r = await Promise.allSettled(Array.from({ length: 20 }, () => createSale(actor, sale({ expectedTotal: price }))));
    assert.equal(r.filter((x) => x.status === "fulfilled").length, 5);
    for (const x of r) if (x.status === "rejected") assert.match(String(x.reason.message), /الرصيد/);
    assert.equal((await rows<{ q: number }>(sql`select sum(qty)::int q from stock where variant_id = 1`))[0].q, 0);
    await ledger();
  });
  await test("نفس الفاتورة اتبعتت 10 مرات: تتسجل مرة واحدة", async () => {
    await setQty(2, 10);
    const s = sale({ items: [{ variantId: 2, qty: 1 }], expectedTotal: await priceOf(2) });
    const ids = (await Promise.all(Array.from({ length: 10 }, () => createSale(actor, s)))).map((x) => x.id);
    assert.equal(new Set(ids).size, 1);
    assert.equal((await rows<{ q: number }>(sql`select qty q from stock where variant_id = 2`))[0].q, 9);
  });
  await test("سلات متعاكسة الترتيب مابتعملش deadlock", async () => {
    await setQty(3, 100); await setQty(4, 100);
    const total = (await priceOf(3)) + (await priceOf(4));
    await Promise.all(Array.from({ length: 30 }, (_, i) => createSale(actor, sale({ items: i % 2 ? [{ variantId: 3, qty: 1 }, { variantId: 4, qty: 1 }] : [{ variantId: 4, qty: 1 }, { variantId: 3, qty: 1 }], expectedTotal: total }))));
    await ledger();
  });
  await test("خصم بحد 3 مرات مايتستخدمش أكتر", async () => {
    await setQty(5, 50);
    const price = await priceOf(5);
    const [d] = await db.insert(t.discounts).values({ name: "محدود", kind: "percent", value: 10, scope: "all", maxUses: 3 }).returning();
    const r = await Promise.allSettled(Array.from({ length: 12 }, () => createSale(actor, sale({ items: [{ variantId: 5, qty: 1 }], discountId: d.id, expectedTotal: price - Math.round(price / 10) }))));
    assert.equal(r.filter((x) => x.status === "fulfilled").length, 3);
    await ledger();
  });
  await test("السعر المبعوت من المتصفح مابيتصدقش، والكميات الغلط مرفوضة", async () => {
    await assert.rejects(createSale(actor, sale({ items: [{ variantId: 5, qty: 1 }], expectedTotal: 1 })), /الأسعار اتغيرت/);
    for (const qty of [0, -1, 1.5, NaN]) await assert.rejects(createSale(actor, sale({ items: [{ variantId: 5, qty }], expectedTotal: 0 })));
  });
  await test("خصم عميل مابيتطبقش على غيره", async () => {
    const [d] = await db.select().from(t.discounts).where(eq(t.discounts.scope, "customer"));
    await assert.rejects(createSale(actor, sale({ items: [{ variantId: 5, qty: 1 }], discountId: d.id, customerId: 2, expectedTotal: await priceOf(5) })), /شروط الخصم/);
  });
  await test("المرتجع: على دفعات، مايزيدش عن المباع، ومجموعه = المدفوع بالقرش", async () => {
    await setQty(6, 10);
    await db.execute(sql`update products set price = 3333 where id = (select product_id from variants where id = 6)`);
    const [d] = await db.insert(t.discounts).values({ name: "7%", kind: "percent", value: 7, scope: "all" }).returning();
    const total = 9999 - Math.round((9999 * 7) / 100);
    const { id } = await createSale(actor, sale({ items: [{ variantId: 6, qty: 3 }], discountId: d.id, expectedTotal: total }));
    const [it] = await db.select().from(t.saleItems).where(eq(t.saleItems.saleId, id));
    const back = (k = key()) => returnItems(actor, { key: k, saleId: id, items: [{ itemId: it.id, qty: 1 }], restock: true, reason: "" });
    const k = key(), a = await back(k);
    assert.equal((await back(k)).amount, a.amount); // نفس الطلب مرتين = مرتجع واحد
    const r = await Promise.allSettled([back(), back(), back(), back()]);
    const ok = r.flatMap((x) => (x.status === "fulfilled" ? [x.value.amount] : []));
    assert.equal(ok.length, 2);
    assert.equal(a.amount + ok[0] + ok[1], total);
    assert.equal((await rows<{ q: number }>(sql`select qty q from stock where variant_id = 6`))[0].q, 10);
    await ledger();
  });
  await test("توزيع الخصم على الأسطر مجموعه مظبوط", async () => {
    for (let i = 0; i < 500; i++) {
      const lines = Array.from({ length: 1 + (i % 6) }, (_, j) => ({ productId: j, categoryId: j % 2, price: 101 * (j + 1) + i, qty: 1 + ((i + j) % 3) }));
      const c = computeDiscount({ id: 1, name: "", kind: i % 2 ? "percent" : "fixed", value: 1 + (i % 99), scope: i % 3 ? "all" : "category", targetId: 0, minTotal: 0 }, lines, null);
      assert.equal(c.perLine.reduce((a, b) => a + b, 0), c.total);
      c.perLine.forEach((x, j) => assert.ok(x >= 0 && x <= lines[j].price * lines[j].qty));
    }
  });
  await test("اشتري قطعتين والتالتة هدية: الأرخص هدية، وبتتكرر، وعلى القسم المختار بس", async () => {
    const { oneAwayFromGift } = await import("@/lib/discount");
    const g = { id: 1, name: "", kind: "gift" as const, value: 2, scope: "all" as const, targetId: null, minTotal: 0 }, L = (price: number, qty: number, categoryId = 1) => ({ productId: price, categoryId, price, qty });
    const off = (rule: Parameters<typeof computeDiscount>[0], ...l: ReturnType<typeof L>[]) => computeDiscount(rule, l, null).total;
    assert.deepEqual([off(g, L(100, 2)), off(g, L(100, 3)), off(g, L(100, 5)), off(g, L(100, 6))], [0, 100, 100, 200]);
    assert.equal(off(g, L(500, 1), L(300, 1), L(200, 1)), 200);
    assert.equal(off(g, L(500, 5), L(200, 1)), 700);
    assert.equal(off({ ...g, scope: "category", targetId: 2 }, L(100, 2), L(90, 1, 2)), 0);
    assert.equal(off({ ...g, scope: "category", targetId: 2 }, L(10, 4), L(90, 3, 2)), 90);
    assert.equal(off({ ...g, value: 1 }, L(100, 4)), 200);
    assert.deepEqual([1, 2, 3, 5].map((q) => oneAwayFromGift(g, [L(100, q)], null)), [false, true, false, true]);
  });
  await test("فاتورة بهدية: الـ 3 قطع بيخرجوا من المخزن، والمرتجع بيرجع المدفوع بالظبط", async () => {
    await setQty(15, 10);
    const p = await priceOf(15), [d] = await db.insert(t.discounts).values({ name: "2+1", kind: "gift", value: 2, scope: "all" }).returning();
    await assert.rejects(createSale(actor, sale({ items: [{ variantId: 15, qty: 2 }], discountId: d.id, expectedTotal: 2 * p })), /شروط الخصم/);
    const { id } = await createSale(actor, sale({ items: [{ variantId: 15, qty: 3 }], discountId: d.id, expectedTotal: 2 * p }));
    const q = async () => (await rows<{ q: number }>(sql`select sum(qty)::int q from stock where variant_id = 15`))[0].q;
    assert.equal(await q(), 7);
    const [it] = await db.select().from(t.saleItems).where(eq(t.saleItems.saleId, id)), back = (qty: number) => returnItems(actor, { key: key(), saleId: id, items: [{ itemId: it.id, qty }], restock: true, reason: "" });
    const one = (await back(1)).amount;
    assert.ok(one < p); // مايرجعش سعر القطعة كامل والهدية معاه
    assert.equal(one + (await back(2)).amount, 2 * p); assert.equal(await q(), 10);
    await ledger();
  });
  await test("الإجازات: الرصيد مايعديش، والتداخل مرفوض", async () => {
    const [e] = await db.insert(t.employees).values({ name: "عامل اختبار", salary: 300000, hireDate: "2020-01-01", weeklyOff: 5, annualLeave: 3 }).returning();
    const y = Number(today().slice(0, 4)) + 1, ask = (from: string, to: string) => requestLeave({ employeeId: e.id, type: "annual", from, to, reason: "" });
    const a = await ask(`${y}-03-01`, `${y}-03-07`); // أسبوع فيه جمعة واحدة
    assert.equal(a.days, 6);
    await assert.rejects(reviewLeave(actor, a.id, true), /رصيد/);
    await assert.rejects(ask(`${y}-03-05`, `${y}-03-06`), /نفس الأيام/);
    await reviewLeave(actor, a.id, false);
    const b = await ask(`${y}-04-01`, `${y}-04-02`);
    await reviewLeave(actor, b.id, true);
    assert.equal((await leaveBalance(e.id, String(y))).left, 3 - b.days);
  });
  await test("المرتب: الحسبة صح، والصرف مرة واحدة، والشهر المصروف مقفول", async () => {
    const m = addDays(today().slice(0, 7) + "-01", -1).slice(0, 7), last = addDays(today().slice(0, 7) + "-01", -1);
    const [e] = await db.insert(t.employees).values({ name: "مرتب", salary: 300000, hireDate: addDays(last, -1), weeklyOff: 0, shiftStart: "10:00", shiftEnd: "20:00" }).returning();
    const works = [addDays(last, -1), last].filter((d) => new Date(d).getUTCDay() !== 0).length;
    await db.insert(t.payrollEntries).values({ employeeId: e.id, day: last, type: "bonus", amount: 100000, reason: "x" });
    const [p] = await payroll(m, e.id), dim = Number(last.slice(8));
    assert.equal(p.absent, works);
    assert.equal(p.net, Math.round((300000 * 2) / dim) - works * 10000 + 100000);
    const r = await Promise.allSettled([payMonth(actor, m, e.id), payMonth(actor, m, e.id)]);
    assert.equal(r.filter((x) => x.status === "fulfilled").length, 1);
    await assert.rejects(assertMonthOpen(db, e.id, last), /اتصرف/);
    await assert.rejects(payMonth(actor, today().slice(0, 7), e.id), /ماخلصش/);
  });
  await test("التحليلات: مجموع الأيام = الملخص = مجموع الأقسام", async () => {
    const r = { from: addDays(today(), -59), to: today() };
    const [s, d, c] = [await summary(r), await daily(r), await byCategory(r)];
    assert.equal(d.length, 60);
    assert.equal(d.reduce((a, x) => a + x.revenue, 0), s.revenue);
    assert.ok(Math.abs(c.reduce((a, x) => a + x.revenue, 0) - s.revenue) < 100);
  });
  await test("الباركود EAN-13 مطابق للمرجع", async () => {
    assert.equal(ean13Bits("5901234123457"), "10100010110100111011001100100110111101001110101010110011011011001000010101110010011101000100101");
  });

  /* ---------- الموردين ---------- */
  const { createPurchase, supplierBalance } = await import("@/services/suppliers");
  const buy = (o: object = {}) => ({ key: key(), kind: "purchase" as const, supplierId: 1, refNo: "", day: today(), note: "", items: [{ variantId: 7, shelfId: 1, qty: 10, cost: 5000 }], paid: 0, method: "cash" as const, updateCost: true, ...o });
  await test("فاتورة شراء: المخزن والحساب والتكلفة مع بعض، والمكرر مرة واحدة", async () => {
    const b0 = await supplierBalance(1), q0 = (await rows<{ q: number }>(sql`select coalesce(sum(qty), 0)::int q from stock where variant_id = 7`))[0].q;
    const i = buy({ refNo: "INV-9", paid: 20000 });
    const r = await Promise.all(Array.from({ length: 6 }, () => createPurchase(actor, i)));
    assert.equal(new Set(r.map((x) => x.id)).size, 1);
    assert.equal(await supplierBalance(1), b0 + 50000 - 20000);
    assert.equal((await rows<{ q: number }>(sql`select sum(qty)::int q from stock where variant_id = 7`))[0].q, q0 + 10);
    assert.equal((await rows<{ c: number }>(sql`select p.cost c from products p join variants v on v.product_id = p.id where v.id = 7`))[0].c, 5000);
    await assert.rejects(createPurchase(actor, buy({ refNo: "INV-9" })), /متسجلة/);
    await assert.rejects(createPurchase(actor, buy({ paid: 60000 })), /المدفوع/);
    await assert.rejects(createPurchase(actor, buy({ items: [{ variantId: 7, shelfId: 1, qty: -1, cost: 1 }] })), /الكميات/);
    await ledger();
  });
  await test("مرتجع المورد: مايزيدش عن الموجود، ولو سطر فشل مفيش حاجة بتتسجل", async () => {
    const b0 = await supplierBalance(1);
    await setQty(8, 3);
    await assert.rejects(createPurchase(actor, buy({ kind: "return", items: [{ variantId: 7, shelfId: 1, qty: 1, cost: 5000 }, { variantId: 8, shelfId: 1, qty: 4, cost: 5000 }] })), /لا يكفي/);
    assert.equal(await supplierBalance(1), b0);
    await createPurchase(actor, buy({ kind: "return", items: [{ variantId: 8, shelfId: 1, qty: 3, cost: 5000 }] }));
    assert.equal(await supplierBalance(1), b0 - 15000);
    await ledger();
  });

  /* ---------- التكويد ---------- */
  const { nextStyle, addVariants } = await import("@/services/coding");
  const { autoCode, cleanSize } = await import("@/lib/coding");
  await test("التكويد: كل كود صنف مبني من القسم والموديل واللون والمقاس", async () => {
    assert.equal((await rows(sql`select 1 from variants v join products p on p.id = v.product_id join colors c on c.name = v.color join sizes z on z.name = v.size where v.sku <> p.code || '-' || c.code || '-' || z.code`)).length, 0);
    const codes = await Promise.all(Array.from({ length: 10 }, () => db.transaction((tx) => nextStyle(tx, 1))));
    assert.equal(new Set(codes).size, 10);
    assert.equal(cleanSize(" xxl "), "2XL");
    const taken = new Set<string>();
    for (let i = 0; i < 30; i++) { const c = autoCode("عبايات", taken); assert.ok(!taken.has(c)); taken.add(c); }
  });
  await test("التكويد: «اسود» و«أسود» لون واحد، واللون الجديد بياخد كود", async () => {
    const [p] = await db.select().from(t.products).limit(1);
    const have = await db.select().from(t.variants).where(eq(t.variants.productId, p.id)), black = have.find((v) => v.color === "أسود")!;
    assert.equal(await db.transaction((tx) => addVariants(tx, p, [black.size], ["اسود"])), 0);
    assert.equal(await db.transaction((tx) => addVariants(tx, p, [black.size], ["نحاسي"])), 1);
    assert.equal((await rows(sql`select 1 from colors where name = 'نحاسي'`)).length, 1);
  });

  /* ---------- Excel ---------- */
  const { readXlsx, writeXlsx } = await import("@/lib/xlsx");
  const { buildTemplate, importWorkbook, SHEETS } = await import("@/services/import");
  const { ALL_PERMISSIONS } = await import("@/lib/permissions");
  const boss = { id: 1, name: "مالك", username: "wael", roleId: 1, roleKey: "owner", roleName: "", employeeId: null, branchId: null, permissions: ALL_PERMISSIONS };
  const book = (data: Partial<Record<(typeof SHEETS)[number]["key"], Record<string, string | number | undefined>[]>>) => readXlsx(writeXlsx(SHEETS.filter((d) => data[d.key]).map((d) => ({ name: d.name, columns: d.columns, rows: data[d.key]!.map((r) => d.columns.map((c) => r[c.key] ?? null)) }))));
  await test("Excel: الشيت الفاضي بيتقرا ومفيهوش بيانات", async () => {
    const b = readXlsx(await buildTemplate(boss, false));
    assert.deepEqual(b.map((s) => s.name), ["التعليمات", ...SHEETS.map((d) => d.name), "قوائم"]);
    assert.match((await importWorkbook(boss, b, false)).errors[0].message, /مفيهوش بيانات/);
  });
  await test("Excel: تنزيل البيانات الحالية ورفعها زي ما هي = صفر تغيير", async () => {
    const r = await importWorkbook(boss, readXlsx(await buildTemplate(boss, true)), false);
    assert.deepEqual(r.errors, []);
    assert.equal(r.sheets.length, 5);
    for (const s of r.sheets) assert.deepEqual([s.name, s.create, s.update], [s.name, 0, 0]);
    assert.ok(!r.notes.some((n) => n.includes("هتتعدل")), r.notes.join());
  });
  const good = {
    suppliers: [{ name: "مورد جديد", phone: 1012345678, opening: 1500.5 }], customers: [{ name: "عميلة من إكسل", phone: 1098765432 }, { name: "من غير تليفون" }],
    shelves: [{ location: "مخزن تاني", rack: "K", level: 1, slot: 1 }],
    items: [
      { name: "عباية بيتي", category: "عبايات", size: "xl", color: "اسود", price: 350, cost: 200, shelf: "k-1-1", qty: 4, supplier: "مورد جديد" },
      { name: "عباية بيتي", category: "عبايات", size: "2XL", color: "أسود", price: 350, barcode: "6221234567890", shelf: "K-1-1", qty: 6 },
    ],
    employees: [{ name: "عامل إكسل", jobTitle: "بائع", salary: 4000, hireDate: "2024-05-20", weeklyOff: "الاتنين" }],
  };
  await test("Excel: المراجعة مابتحفظش، والحفظ بيحط كل حاجة مكانها", async () => {
    const before = await db.$count(t.variants), b = book(good), r = await importWorkbook(boss, b, false);
    assert.deepEqual(r.errors, []);
    assert.equal(r.openingQty, 10);
    assert.equal(await db.$count(t.variants), before);
    assert.deepEqual((await importWorkbook(boss, b, true)).errors, []);
    const v = await rows<{ sku: string; barcode: string; qty: number; code: string; price: number; cost: number; sup: string; color: string }>(sql`select v.sku, v.barcode, v.color, st.qty, sh.code, p.price, p.cost, s.name sup from variants v join products p on p.id = v.product_id join stock st on st.variant_id = v.id join shelves sh on sh.id = st.shelf_id join suppliers s on s.id = p.supplier_id where p.name = 'عباية بيتي' order by v.id`);
    assert.equal(v.length, 2);
    assert.match(v[0].sku, /^[A-Z]{3}-0001-BLK-XL$/);
    assert.match(v[0].barcode, /^20\d{11}$/);
    assert.deepEqual([v[0].qty, v[0].code, v[0].price, v[0].cost, v[0].sup, v[0].color, v[1].qty, v[1].barcode], [4, "K-1-1", 35000, 20000, "مورد جديد", "أسود", 6, "6221234567890"]);
    const [s] = await db.select().from(t.suppliers).where(eq(t.suppliers.name, "مورد جديد"));
    assert.equal(s.phone, "01012345678");
    assert.equal(await supplierBalance(s.id), 150050);
    const [e] = await db.select().from(t.employees).where(eq(t.employees.name, "عامل إكسل"));
    assert.deepEqual([e.salary, e.hireDate, e.weeklyOff], [400000, "2024-05-20", 1]);
    await ledger();
  });
  await test("Excel: رفع نفس الملف تاني مابيكررش بيانات ولا أرصدة", async () => {
    const n = [await db.$count(t.variants), await db.$count(t.customers), await db.$count(t.suppliers), await db.$count(t.stockMovements), await db.$count(t.supplierEntries)];
    const r = await importWorkbook(boss, book(good), true);
    assert.deepEqual(r.errors, []);
    assert.equal(r.warnings.length, 3);
    assert.deepEqual([await db.$count(t.variants), await db.$count(t.customers), await db.$count(t.suppliers), await db.$count(t.stockMovements), await db.$count(t.supplierEntries)], n);
  });
  await test("Excel: غلطة واحدة توقف الملف كله، والأخطاء بالصف والعمود", async () => {
    const n = await db.$count(t.customers), i = good.items[0];
    const r = await importWorkbook(boss, book({ customers: [{ name: "سليمة", phone: "01555555555" }, { name: "غلط", phone: "12" }], items: [
      { ...i, name: "جديد", price: "abc" }, { ...i, name: "جديد٢", supplier: "مجهول" }, { ...i, name: "جديد٣", shelf: "ZZ-9-9" }, { ...i, name: "جديد٤", barcode: "6221234567890" }, { ...i, name: "جديد٥" }, { ...i, name: "جديد٥", size: "M", price: 1 }, { ...i, name: "جديد٥", size: "XL" },
    ] }), true);
    assert.equal(await db.$count(t.customers), n);
    assert.deepEqual(r.errors.map((e) => `${e.sheet}|${e.row}|${e.column}`).sort(), ["الأصناف|2|سعر البيع", "الأصناف|3|المورد", "الأصناف|4|الرف", "الأصناف|5|الباركود", "الأصناف|7|سعر البيع", "الأصناف|8|المقاس", "العملاء|3|التليفون"].sort());
  });
  await test("Excel: الصلاحيات بتتطبق على كل شيت، والتكلفة مخفية عن اللي مالوش", async () => {
    const limited = { ...boss, roleKey: "x", permissions: ["data.import" as const, "customers.manage" as const, "products.manage" as const, "stock.manage" as const] };
    assert.match((await importWorkbook(limited, book({ suppliers: good.suppliers }), true)).errors[0].message, /صلاحياتك/);
    const items = readXlsx(await buildTemplate(limited, true)).find((s) => s.name === "الأصناف")!;
    assert.ok(!items.rows.get(1)!.some((c) => String(c).includes("التكلفة")));
  });
  await test("Excel: 5000 صنف في ملف واحد", async () => {
    const items = Array.from({ length: 5000 }, (_, k) => ({ name: `منتج حمل ${Math.floor(k / 10)}`, category: "برا", size: ["S", "M", "L", "XL", "2XL"][k % 5], color: k % 10 < 5 ? "أسود" : "بيج", price: 100, shelf: "A-1-1", qty: 1 })), t0 = Date.now();
    const r = await importWorkbook(boss, book({ items }), true);
    assert.deepEqual(r.errors, []);
    assert.equal(r.sheets[0].create, 5000);
    console.log(`   ${Date.now() - t0} مللي ثانية`);
    await ledger();
  });
  await test("ملفات غلط بتترفض برسالة مفهومة", async () => {
    assert.throws(() => readXlsx(new Uint8Array([1, 2, 3])), /سليم/);
    assert.throws(() => readXlsx(new Uint8Array([0xd0, 0xcf, 0x11])), /قديمة/);
  });

  /* ---------- الفروع والجرد والآجل ---------- */
  const st = await import("@/services/stocktake"), { sendTransfer, receiveTransfer } = await import("@/services/transfers"), { collect, customerBalance } = await import("@/services/customers");
  const [{ id: b2 }] = await db.insert(t.branches).values({ name: "فرع الاختبار" }).returning();
  const [l2] = await db.insert(t.locations).values({ name: "محل الاختبار", branchId: b2, sellPriority: 90 }).returning();
  const [s2] = await db.insert(t.shelves).values([1, 2].map((slot) => ({ locationId: l2.id, rack: "ت", level: 1, slot, code: `TEST-${slot}` }))).returning();
  const at = async (v: number, shelf?: number) => (await rows<{ q: number }>(sql`select coalesce(sum(s.qty), 0)::int q from stock s join shelves h on h.id = s.shelf_id where s.variant_id = ${v} and h.location_id = ${l2.id} ${shelf ? sql`and h.id = ${shelf}` : sql``}`))[0].q;
  await test("كل فرع بيبيع من رصيده بس", async () => {
    await setQty(10, 5);
    await assert.rejects(createSale(actor, sale({ items: [{ variantId: 10, qty: 1 }], branchId: b2, expectedTotal: await priceOf(10) })), /الرصيد لا يكفي/);
  });
  await test("تحويل: نفس الطلب مرتين = مرة، والناقص ظاهر، والاستلام مرة واحدة", async () => {
    await setQty(10, 30);
    const input = { key: key(), from: 1, to: b2, note: "", items: [{ variantId: 10, qty: 8 }] }, id = await sendTransfer(actor, input);
    assert.equal(await sendTransfer(actor, input), id);
    const [it] = await db.select().from(t.transferItems).where(eq(t.transferItems.transferId, id));
    await assert.rejects(receiveTransfer(actor, id, s2.id, [{ itemId: it.id, qty: 9 }]), /مايزيدش/);
    const r = await Promise.allSettled([receiveTransfer(actor, id, s2.id, [{ itemId: it.id, qty: 7 }]), receiveTransfer(actor, id, s2.id, [{ itemId: it.id, qty: 7 }])]);
    assert.equal(r.filter((x) => x.status === "fulfilled").length, 1);
    assert.equal(await at(10), 7);
    await ledger();
  });
  await test("جرد: بيع وتحويل أثناء العد، شخصين بيعدوا، والفرق بيتظبط بالظبط", async () => {
    await db.transaction((tx) => moveStockT(tx, { variantId: 11, shelfId: s2.id, delta: 10, type: "receive", userId: 1 }));
    await db.transaction((tx) => moveStockT(tx, { variantId: 12, shelfId: s2.id, delta: 4, type: "receive", userId: 1 }));
    const id = await st.openStocktake(actor, { locationId: l2.id, byShelf: false, categoryId: null, note: "" });
    await assert.rejects(st.openStocktake(actor, { locationId: l2.id, byShelf: false, categoryId: null, note: "" }), /جرد مفتوح/);
    await st.countItem(actor, id, { variantId: 11, shelfId: null, qty: 4, set: true });
    await st.countItem({ id: 2, name: "تاني" }, id, { variantId: 11, shelfId: null, qty: 5, set: true }); // 9 من 10
    await new Promise((r) => setTimeout(r, 5)); // ساعة PGlite دقتها مللي ثانية، والعد والبيع هنا في نفس اللحظة
    await createSale(actor, sale({ items: [{ variantId: 11, qty: 3 }], branchId: b2, expectedTotal: 3 * (await priceOf(11)) }));
    await st.countItem(actor, id, { variantId: 10, shelfId: null, qty: 9, set: true }); // زيادة 2
    const d = await st.stocktakeDiffs(id);
    assert.deepEqual([d.find((x) => x.variantId === 11)?.expected, d.find((x) => x.variantId === 11)?.counted], [10, 9]);
    assert.equal(d.find((x) => x.variantId === 12)?.counted, null);
    await st.submitStocktake(actor, id, false);
    await assert.rejects(st.countItem(actor, id, { variantId: 11, shelfId: null, qty: 1, set: true }), /مقفول/);
    const r = await Promise.allSettled([st.approveStocktake(actor, id, false), st.approveStocktake(actor, id, false)]);
    assert.equal(r.filter((x) => x.status === "fulfilled").length, 1);
    assert.deepEqual([await at(11), await at(10), await at(12)], [6, 9, 4]); // 9 معدود ناقص 3 مباعين، واللي ماتعدش زي ما هو
    await ledger();
  });
  await test("جرد بالرف: اللي ماتعدش بيتصفر لو المالك اختار كده", async () => {
    const [, s3] = await db.select().from(t.shelves).where(eq(t.shelves.locationId, l2.id)).orderBy(t.shelves.id);
    const id = await st.openStocktake(actor, { locationId: l2.id, byShelf: true, categoryId: null, note: "" });
    await st.countItem(actor, id, { variantId: 11, shelfId: s3.id, qty: 6, set: true });
    await st.submitStocktake(actor, id, false); await st.approveStocktake(actor, id, true);
    assert.deepEqual([await at(11, s2.id), await at(11, s3.id), await at(10), await at(12)], [0, 6, 0, 0]);
    await ledger();
  });
  await test("بيع آجل: الدين، التحصيل، والمرتجع بينزل من الدين الأول", async () => {
    await setQty(13, 10);
    const p = await priceOf(13), [c] = await db.insert(t.customers).values({ name: "عميلة آجل" }).returning();
    await assert.rejects(createSale(actor, sale({ items: [{ variantId: 13, qty: 2 }], expectedTotal: 2 * p, credit: p })), /باسم عميل/);
    const { id } = await createSale(actor, sale({ items: [{ variantId: 13, qty: 2 }], expectedTotal: 2 * p, credit: p, customerId: c.id }));
    assert.equal(await customerBalance(c.id), p);
    await assert.rejects(collect(actor, c.id, p + 1, "cash", ""), /بس/);
    await collect(actor, c.id, 100, "cash", "");
    const [it] = await db.select().from(t.saleItems).where(eq(t.saleItems.saleId, id));
    const back = () => returnItems(actor, { key: key(), saleId: id, items: [{ itemId: it.id, qty: 1 }], restock: true, reason: "" });
    assert.equal((await back()).toAccount, p); assert.equal((await back()).toAccount, 0);
  });
  await test("مواعيد المحل: الجمعة 3 العصر، والخميس لـ 11، والباقي لـ 10 ونص", async () => {
    const { DEFAULT_HOURS, shiftFor } = await import("@/lib/hours"), e = { followShop: true, shiftStart: "09:00:00", shiftEnd: "17:00:00" };
    const h = (d: string) => Object.values(shiftFor(e, d, DEFAULT_HOURS)).join();
    assert.deepEqual([h("2026-12-23"), h("2026-12-24"), h("2026-12-25"), h("2026-12-26")], ["10:30,22:30", "10:30,23:00", "15:00,23:00", "10:30,22:30"]);
    assert.equal(Object.values(shiftFor({ ...e, followShop: false }, "2026-12-25", DEFAULT_HOURS)).join(), "09:00,17:00");
  });

  /* ---------- Access ---------- */
  await test("Softmagic: الأصناف والأرصدة والعملاء والموردين والفواتير تتنقل وتتربط ببعضها", async () => {
    const { build, guess, ENTITIES } = await import("@/lib/access-map"), { saveLegacy } = await import("@/services/legacy");
    const T = (name: string, rows: Record<string, string | number | Date | null>[]) => ({ name, columns: Object.keys(rows[0]), rows });
    const old = [
      T("الاصناف", [{ "كود الصنف": 501, "اسم الصنف": "برا اوشن قطن 85B اسود", "الباركود": "77001", "كود المجموعة": 3, "سعر البيع": 250, "سعر الشراء": 140, "كود المورد": 9 }, { "كود الصنف": 502, "اسم الصنف": "برا اوشن قطن 90B ابيض", "الباركود": "77001", "كود المجموعة": 3, "سعر البيع": 250, "سعر الشراء": 140, "كود المورد": 9 }, { "كود الصنف": 503, "اسم الصنف": "شراب نايلون", "الباركود": null, "كود المجموعة": 4, "سعر البيع": 0, "سعر الشراء": 20, "كود المورد": 9 }]),
      T("المجموعات", [{ "كود المجموعة": 3, "اسم المجموعة": "برا" }, { "كود المجموعة": 4, "اسم المجموعة": "شرابات اوشن" }]),
      T("الموردين", [{ "كود المورد": 9, "اسم المورد": "مورد اوشن", "تليفون": "0225550099", "الرصيد": 1500.5 }]),
      T("العملاء", [{ "كود العميل": 1, "اسم العميل": "سعاد اوشن", "الموبايل": "٠١٠٥٥٥٠٠٠٩٩", "الرصيد": 300 }, { "كود العميل": 2, "اسم العميل": "سعاد اوشن", "الموبايل": null, "الرصيد": -50 }]),
      T("ارصدة المخازن", [{ "كود المخزن": 1, "كود الصنف": 501, "الكمية": 7 }, { "كود المخزن": 1, "كود الصنف": 503, "الكمية": -3 }, { "كود المخزن": 2, "كود الصنف": 502, "الكمية": 4 }, { "كود المخزن": 2, "كود الصنف": 999, "الكمية": 4 }]),
      T("المخازن", [{ "كود المخزن": 1, "اسم المخزن": "فرع اوشن" }, { "كود المخزن": 2, "اسم المخزن": "مخزن اوشن" }]),
      T("فواتير البيع", [{ "رقم الفاتورة": 71, "التاريخ": new Date("2025-03-04T00:00:00Z"), "كود العميل": 1, "كود المخزن": 1 }]),
      T("تفاصيل الفواتير", [{ "رقم الفاتورة": 71, "كود الصنف": 501, "الكمية": 2, "السعر": 240 }, { "رقم الفاتورة": 71, "كود الصنف": 501, "الكمية": 1, "السعر": 250 }]),
    ];
    const maps = Object.fromEntries(ENTITIES.map((e) => [e.key, guess(old, e.key)]));
    maps.items!.split = true;
    const out = build(old, maps, { sizes: (await db.select().from(t.sizes)).map((x) => x.name), colors: (await db.select().from(t.colors)).map((x) => x.name) }, "old.mdb");
    const pick = Object.fromEntries(out.sheets.map((s) => [s.key, s.rows]));
    assert.deepEqual(pick.items.map((r) => [r.name, r.size, r.color, r.category, r.legacy, r.supplier]), [["برا اوشن قطن", "85B", "أسود", "برا", "501", "مورد اوشن"], ["برا اوشن قطن", "90B", "أبيض", "برا", "502", "مورد اوشن"], ["شراب نايلون", "مقاس واحد", "غير محدد", "شرابات اوشن", "503", "مورد اوشن"]]);
    assert.deepEqual(pick.balances, [{ item: "501", location: "فرع اوشن", qty: 7 }, { item: "502", location: "مخزن اوشن", qty: 4 }]);
    assert.deepEqual(out.legacy.map((l) => [l.no, l.day, l.customer, l.branch, l.total, l.item]), [["71", "2025-03-04", "سعاد اوشن", "فرع اوشن", 480, "برا اوشن قطن 85B اسود"], ["71", "2025-03-04", "سعاد اوشن", "فرع اوشن", 250, "برا اوشن قطن 85B اسود"]]);
    const asBook = SHEETS.flatMap((d) => (pick[d.key] ? [{ name: d.name, rows: new Map([[1, d.columns.map((c) => c.title)], ...pick[d.key].map((r, i) => [i + 2, d.columns.map((c) => r[c.key] ?? null)] as const)] as [number, (string | number | null)[]][]) }] : []));
    const dry = await importWorkbook(boss, asBook, false);
    assert.deepEqual(dry.errors, []);
    assert.deepEqual((await importWorkbook(boss, asBook, true)).errors, []);
    const bal = () => rows<{ n: string; q: number }>(sql`select l.name n, sum(s.qty)::int q from stock s join shelves h on h.id = s.shelf_id join locations l on l.id = h.location_id where l.name like '%اوشن%' group by 1 order by 1`);
    assert.deepEqual(await bal(), [{ n: "فرع اوشن", q: 7 }, { n: "مخزن اوشن", q: 4 }]);
    assert.deepEqual((await importWorkbook(boss, asBook, true)).errors, []); // نفس الملف تاني
    assert.deepEqual(await bal(), [{ n: "فرع اوشن", q: 7 }, { n: "مخزن اوشن", q: 4 }]);
    assert.equal((await rows<{ b: number }>(sql`select sum(e.amount)::int b from customer_entries e join customers c on c.id = e.customer_id where c.name like 'سعاد اوشن%'`))[0].b, 30000);
    assert.equal((await rows<{ b: number }>(sql`select sum(e.amount)::int b from supplier_entries e join suppliers c on c.id = e.supplier_id where c.name = 'مورد اوشن'`))[0].b, 150050);
    assert.equal(await saveLegacy(boss, out.legacy, true), 2); assert.equal(await saveLegacy(boss, out.legacy, true), 0);
    assert.equal((await rows(sql`select 1 from legacy_sales where invoice_no = '71' and variant_id is not null`)).length, 2);
    await ledger();
  });

  /* ---------- النسخ الاحتياطي ---------- */
  await test("نسخ واسترجاع: كل الجداول بترجع بالحرف، والتلف وكلمة السر بيتكشفوا", async () => {
    const b = await import("@/services/backup"), dir = fs.mkdtempSync(path.join(os.tmpdir(), "asala-bk-")), mirror = path.join(dir, "mirror");
    const print = async () => Object.fromEntries(await Promise.all(b.TABLES.map(async (n) => [n, (await rows<{ h: string }>(sql`select coalesce(md5(string_agg(j, '|' order by j)), '') h from (select to_jsonb(x)::text j from ${sql.identifier(n)} x) y`))[0].h] as const)));
    const before = await print(), a = await b.backupTo(dir, "manual", mirror);
    console.log(`   أول نسخة ${a.ms} مللي، ${a.rows} سجل، ${Math.round(a.bytes / 1024)} كيلو`);
    assert.equal(a.mirrorError, "");
    const same = await b.backupTo(dir, "auto", mirror); assert.equal(same.same, true); assert.equal(same.added, 0);
    await setQty(14, 5); await createSale(actor, sale({ items: [{ variantId: 14, qty: 1 }], expectedTotal: await priceOf(14) }));
    const second = await b.backupTo(dir, "auto", mirror);
    console.log(`   تاني نسخة ${second.ms} مللي، زادت ${Math.round(second.bytes / 1024)} كيلو`);
    assert.ok(second.added > 0 && second.bytes < a.bytes / 2);
    const file = await b.exportFile(await b.openBackup(mirror, a.name), "سر قوي");
    assert.throws(() => b.openFile(file, ""), /كلمة سر/); assert.throws(() => b.openFile(file, "غلط"), /غلط/);
    const now = await print();
    const src = await b.openBackup(dir, a.name), part = src.m.tables.sales[0].h, broken = { m: src.m, get: async (h: string) => { const x = await src.get(h); if (h === part) x[x.length - 9] ^= 1; return x; } };
    await assert.rejects(b.restore(broken), /تالف/); assert.deepEqual(await print(), now); // القديم زي ما هو
    await b.restore(b.openFile(file, "سر قوي"));
    assert.deepEqual({ ...(await print()), nodes: "" }, { ...before, nodes: "" });
    await setQty(14, 5); await createSale(actor, sale({ items: [{ variantId: 14, qty: 1 }], expectedTotal: await priceOf(14) })); // الأرقام بتكمل من غير تصادم
    await ledger();
  });
  await test("سياسة الاحتفاظ بالنسخ", async () => {
    const { keep } = await import("@/services/backup"), now = Date.parse("2026-12-25T12:00:00Z"), list = Array.from({ length: 24 * 400 }, (_, h) => { const d = new Date(now - h * 3600_000).toISOString(); return { name: d, at: d, label: "auto" }; });
    const k = keep(list, now); assert.ok(k.size > 80 && k.size < 100, String(k.size)); assert.ok(k.has(list[0].name));
  });
  console.log(`\n${passed} اختبار نجحوا`);
}
main().then(() => process.exit(0), (e) => { console.error("\n✖", e); process.exit(1); });
