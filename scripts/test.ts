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
  const sale = (o: object) => ({ key: key(), items: [{ variantId: 1, qty: 1 }], customerId: null, discountId: null, payment: "cash" as const, expectedTotal: 0, ...o });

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
  const boss = { id: 1, name: "مالك", username: "wael", roleId: 1, roleKey: "owner", roleName: "", employeeId: null, permissions: ALL_PERMISSIONS };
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
  console.log(`\n${passed} اختبار نجحوا`);
}
main().then(() => process.exit(0), (e) => { console.error("\n✖", e); process.exit(1); });
