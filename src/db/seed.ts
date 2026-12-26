import { sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import type { DB, Tx } from "./index";
import * as t from "./schema";
import { internalBarcode } from "@/lib/barcode";
import { CATEGORY_CODES, COLORS, makeSku, SIZES, styleCode } from "@/lib/coding";
import { computeDiscount, refundFor, type DiscountRule } from "@/lib/discount";
import { addDays, today, TZ } from "@/lib/format";
import { DEFAULT_HOURS, shiftFor } from "@/lib/hours";
import { hashPassword } from "@/lib/password";
import { DEFAULT_ROLES } from "@/lib/permissions";
import { lateness } from "@/services/hr";
import { saveSettings } from "@/services/core";

export async function seedRoles(tx: Tx) {
  return tx.insert(t.roles).values(DEFAULT_ROLES).returning();
}

export const DEMO_USERS = [
  ["wael", "الحاج وائل عبدالله", "owner"], ["mohaseb", "المحاسب", "accountant"], ["cashier", "منى سعيد", "cashier"],
  ["cashier2", "هبة علي", "cashier"], ["makhzan", "كريم فتحي", "warehouse"],
] as const;

// اسم، قسم، سعر، تكلفة، مقاسات، ألوان، وزن الطلب (0 = راكد)
const BRA = ["75B", "80B", "85B", "85C", "90C"], CL = ["M", "L", "XL", "2XL"], CL3 = ["L", "XL", "2XL", "3XL"], ONE = ["مقاس واحد"];
const P: [string, string, number, number, string[], string[], number][] = [
  ["برا قطن سادة", "برا", 180, 105, BRA, ["أسود", "أبيض", "بيج"], 10],
  ["برا دانتيل مبطن", "برا", 290, 170, BRA, ["أسود", "نبيتي", "وردي"], 7],
  ["برا رياضي", "برا", 240, 140, CL, ["أسود", "رمادي", "كحلي"], 5],
  ["برا رضاعة", "برا", 260, 155, ["85C", "90C", "95D"], ["بيج", "أبيض"], 2],
  ["برا من غير حمالات", "برا", 275, 160, ["80B", "85B", "85C"], ["أسود", "بيج"], 2],
  ["طقم دانتيل قطعتين", "أطقم", 420, 245, CL, ["أسود", "أحمر", "نبيتي"], 6],
  ["طقم ستان عرايسي", "أطقم", 890, 520, CL, ["أبيض", "أوفوايت", "وردي"], 3],
  ["طقم قطن يومي", "أطقم", 260, 150, CL, ["بيج", "وردي", "رمادي"], 6],
  ["بيجامة ستان كم طويل", "بيجامات", 650, 390, CL3, ["نبيتي", "كحلي", "أسود"], 7],
  ["بيجامة قطن مطبوعة", "بيجامات", 480, 285, CL3, ["وردي", "لبني", "موف"], 9],
  ["بيجامة قطيفة شتوي", "بيجامات", 720, 430, CL3, ["نبيتي", "زيتي", "كحلي"], 8],
  ["بيجامة شورت صيفي", "بيجامات", 390, 230, CL, ["لبني", "فوشيا"], 0],
  ["قميص نوم ستان قصير", "قمصان نوم", 380, 215, CL, ["أسود", "أحمر", "نبيتي"], 6],
  ["قميص نوم قطن طويل", "قمصان نوم", 340, 200, CL3, ["موف", "لبني", "وردي"], 5],
  ["قميص نوم دانتيل", "قمصان نوم", 460, 265, CL, ["أسود", "أبيض"], 4],
  ["روب ستان", "أرواب", 540, 320, ["M/L", "XL/2XL"], ["نبيتي", "أوفوايت", "أسود"], 4],
  ["روب فرو شتوي", "أرواب", 850, 510, ["M/L", "XL/2XL"], ["رمادي", "بيج", "وردي"], 4],
  ["كاش مايوه شيفون", "أرواب", 320, 190, ONE, ["تركواز", "أبيض"], 0],
  ["بانتي قطن (3 قطع)", "بانتي", 150, 85, CL, ["بيج", "أسود"], 12],
  ["بانتي من غير خياطة", "بانتي", 95, 50, CL, ["بيج", "أسود", "وردي"], 11],
  ["شورت تحت الفستان", "بانتي", 130, 72, CL, ["بيج", "أسود"], 6],
  ["كورسيه شد البطن", "مشدات", 450, 260, CL3, ["بيج", "أسود"], 5],
  ["بودي مشد كامل", "مشدات", 580, 340, CL3, ["بيج", "أسود"], 3],
  ["كومبليزون ستان", "مشدات", 280, 160, CL, ["أسود", "أوفوايت"], 3],
  ["شراب نايلون شفاف", "شرابات", 60, 30, ONE, ["بيج", "أسود", "كافيه"], 9],
  ["شراب حراري مبطن", "شرابات", 190, 108, ONE, ["أسود", "كافيه", "رمادي"], 8],
];
const SIZE_W: Record<string, number> = { M: 2, L: 4, XL: 5, "2XL": 3, "3XL": 1, "75B": 1, "80B": 3, "85B": 5, "85C": 4, "90C": 2 };
const NAMES = "سارة محمود,نورهان أحمد,إيمان حسن,داليا سمير,شيماء عادل,مروة إبراهيم,أسماء خالد,رانيا فوزي,هدير مصطفى,يارا طارق,آية عبدالرحمن,ندى شريف,دعاء جمال,رحاب صلاح,سمر يوسف,نهى كمال,ولاء رمضان,إسراء حمدي,غادة نبيل,ريهام عماد,بسمة ياسر,أميرة رأفت,نجلاء فاروق,سلمى وليد,فاطمة الزهراء,منة الله هشام,حنان السيد,عبير منصور,لمياء رضا,زينب عاطف".split(",");

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
const offsetFmt = new Intl.DateTimeFormat("en-US", { timeZone: TZ, timeZoneName: "longOffset" });
function cairo(day: string, h: number, m: number, s = 0) {
  const guess = new Date(`${day}T00:00:00Z`).getTime() + (h * 60 + m) * 60000 + s * 1000;
  const off = offsetFmt.formatToParts(guess).find((p) => p.type === "timeZoneName")!.value.match(/([+-]\d+):(\d+)/)!;
  return new Date(guess - (Number(off[1]) * 60 + Number(off[2])) * 60000);
}

export async function seedDemo(db: DB, password: string) {
  const r = rng(20261222), now = new Date(), T = today();
  const pick = <X,>(a: readonly X[]) => a[Math.floor(r() * a.length)];
  const between = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
  const weighted = <X,>(a: X[], w: (x: X) => number) => {
    let n = r() * a.reduce((s, x) => s + w(x), 0);
    for (const x of a) if ((n -= w(x)) < 0) return x;
    return a[a.length - 1];
  };

  await db.transaction(async (tx) => {
    const bulk = async (table: PgTable, data: object[]) => {
      for (let i = 0; i < data.length; i += 400) await tx.insert(table).values(data.slice(i, i + 400) as never);
    };
    const roles = await seedRoles(tx);
    const [{ id: B }] = await tx.select().from(t.branches).limit(1);
    const START = addDays(T, -91), opened = cairo(START, 9, 0);

    /* العمال */
    const EMP: [string, string, string, number, string, string, number][] = [
      ["منى سعيد", "01000000101", "كاشير", 5500, "10:00", "19:00", 0], ["هبة علي", "01000000102", "كاشير", 5200, "14:00", "23:00", 2],
      ["كريم فتحي", "01000000103", "أمين مخزن", 6000, "10:00", "19:00", 5], ["نادية حسين", "01000000104", "بائعة", 4800, "10:00", "19:00", 1],
      ["سعاد محمد", "01000000105", "بائعة", 4800, "14:00", "23:00", 3], ["ياسمين رفعت", "01000000106", "بائعة", 4500, "14:00", "23:00", 0],
      ["عم حسن إبراهيم", "01000000107", "عامل نظافة", 3800, "09:00", "17:00", 5],
    ];
    const emps = await tx.insert(t.employees).values(EMP.map(([name, phone, jobTitle, salary, shiftStart, shiftEnd, weeklyOff], i) => ({
      name, phone, jobTitle, salary: salary * 100, shiftStart, shiftEnd, weeklyOff, branchId: B, hireDate: addDays(T, -900 + i * 110), createdAt: opened,
    }))).returning();
    const passwordHash = await hashPassword(password);
    const users = await tx.insert(t.users).values(DEMO_USERS.map(([username, name, role]) => ({
      username, name, passwordHash, roleId: roles.find((x) => x.key === role)!.id, employeeId: emps.find((e) => e.name === name)?.id ?? null, branchId: role === "cashier" || role === "warehouse" ? B : null,
    }))).returning();
    const uid = (n: string) => users.find((u) => u.username === n)!.id;

    /* إجازات */
    const leave = (e: number, type: "annual" | "casual" | "sick" | "unpaid", from: number, days: number, status: "approved" | "pending" | "rejected", reason: string) =>
      ({ employeeId: emps[e].id, type, fromDay: addDays(T, from), toDay: addDays(T, from + days - 1), days, status, reason, reviewedBy: status === "pending" ? null : uid("mohaseb"), createdAt: cairo(addDays(T, Math.min(from - 3, 0)), 9, 0) });
    const leaves = [
      leave(3, "annual", -62, 3, "approved", "سفر"), leave(4, "sick", -40, 2, "approved", "كشف طبيب"), leave(1, "casual", -25, 1, "approved", "ظرف عائلي"),
      leave(6, "unpaid", -18, 2, "approved", "سفر البلد"), leave(5, "annual", -33, 2, "rejected", "موسم"),
      leave(3, "annual", 6, 2, "pending", "فرح أختي"), leave(5, "casual", 3, 1, "pending", "ظرف عائلي"),
    ];
    await tx.insert(t.leaves).values(leaves);

    /* حضور */
    const att: (typeof t.attendance.$inferInsert)[] = [];
    for (let d = -90; d <= 0; d++) {
      const day = addDays(T, d), dow = new Date(day).getUTCDay();
      emps.forEach((e, i) => {
        if (dow === e.weeklyOff) return;
        if (leaves.some((l) => l.employeeId === e.id && l.status === "approved" && l.fromDay <= day && l.toDay >= day)) return;
        const roll = r();
        if (d < 0 && roll < 0.02) return; // غياب
        const sh = shiftFor(e, day, DEFAULT_HOURS), [h, m] = sh.start.split(":").map(Number), [oh, om] = sh.end.split(":").map(Number);
        const delay = roll < 0.12 + (i === 4 ? 0.12 : 0) ? between(18, 70) : between(-12, 12);
        const checkIn = cairo(day, h, m + delay), stay = between(-3, 25), checkOut = cairo(day, oh, om + stay);
        if (checkIn > now) return;
        att.push({ employeeId: e.id, day, checkIn, checkOut: checkOut > now ? null : checkOut, lateMinutes: lateness(checkIn, cairo(day, h, m), 15), overtimeMinutes: checkOut > now ? 0 : Math.max(0, stay) });
      });
    }
    await bulk(t.attendance, att);

    /* بنود المرتبات */
    const M = T.slice(0, 7), inMonth = (n: number) => (addDays(T, -n).slice(0, 7) === M ? addDays(T, -n) : T);
    await tx.insert(t.payrollEntries).values([
      { employeeId: emps[0].id, day: inMonth(8), type: "bonus" as const, amount: 40000, reason: "أعلى مبيعات في الأسبوع" },
      { employeeId: emps[4].id, day: inMonth(6), type: "deduction" as const, amount: 15000, reason: "عجز في الدرج" },
      { employeeId: emps[2].id, day: inMonth(10), type: "advance" as const, amount: 100000, reason: "سلفة" },
      { employeeId: emps[3].id, day: addDays(T, -35), type: "bonus" as const, amount: 30000, reason: "شغل إضافي" },
      { employeeId: emps[6].id, day: addDays(T, -38), type: "advance" as const, amount: 50000, reason: "سلفة" },
    ].map((x) => ({ ...x, createdBy: uid("mohaseb") })));

    /* المنتجات */
    const cats = await tx.insert(t.categories).values([...new Set(P.map((p) => p[1]))].map((name) => ({ name, code: CATEGORY_CODES[name], lastNo: P.filter((p) => p[1] === name).length }))).returning();
    const S: [string, string, string, string[]][] = [["مصنع النور للملابس الداخلية", "أ. محمود النور", "01200000201", ["برا", "بانتي"]], ["شركة الدلتا للبيجامات", "أ. سامح", "01200000202", ["بيجامات", "قمصان نوم"]], ["ستان هاوس", "أ. ماجد", "01200000203", ["أطقم", "أرواب"]], ["المتحدة للمشدات والشرابات", "م. هاني", "01200000204", ["مشدات", "شرابات"]]];
    const sups = await tx.insert(t.suppliers).values(S.map(([name, contact, phone], i) => ({ name, contact, phone, code: `SUP-${String(i + 1).padStart(3, "0")}`, createdAt: opened }))).returning();
    const supOf = (c: string) => sups[S.findIndex((x) => x[3].includes(c))].id;
    const prods = await tx.insert(t.products).values(P.map(([name, c, price, cost], i) => ({
      name, code: styleCode(CATEGORY_CODES[c], P.slice(0, i + 1).filter((p) => p[1] === c).length), supplierId: supOf(c), categoryId: cats.find((x) => x.name === c)!.id, price: price * 100, cost: cost * 100, minStock: 3, createdAt: opened,
    }))).returning();
    const colorCode = new Map(COLORS.map((c) => [c[0], c[1]])), sizeCode = new Map(SIZES.map((c) => [c[0], c[1]]));
    let vid = 0;
    const vars = prods.flatMap((p, i) => P[i][4].flatMap((size) => P[i][5].map((color) => ({ id: ++vid, productId: p.id, size, color, sku: makeSku(p.code, colorCode.get(color)!, sizeCode.get(size)!), barcode: internalBarcode(vid) }))));
    await bulk(t.variants, vars);

    /* الأماكن والرفوف */
    const [shop, store] = await tx.insert(t.locations).values([{ name: "المحل", sellPriority: 1, branchId: B }, { name: "المخزن", sellPriority: 2, branchId: B }]).returning();
    // فرع تاني فاضي عشان تجرب التحويل والجرد وربط جهاز
    const [b2] = await tx.insert(t.branches).values({ name: "فرع 2" }).returning();
    const [shop2] = await tx.insert(t.locations).values({ name: "محل فرع 2", sellPriority: 3, branchId: b2.id }).returning();
    const rack = (locationId: number, name: string, levels: number, slots: number, capacity: number) =>
      Array.from({ length: levels * slots }, (_, i) => ({ locationId, rack: name, level: Math.floor(i / slots) + 1, slot: (i % slots) + 1, code: `${name}-${Math.floor(i / slots) + 1}-${(i % slots) + 1}`, capacity }));
    const shelves = await tx.insert(t.shelves).values([
      ...rack(shop.id, "A", 4, 4, 90), ...rack(shop.id, "B", 4, 4, 90), ...rack(store.id, "C", 4, 5, 160), ...rack(store.id, "D", 4, 5, 160), ...rack(shop2.id, "E", 3, 4, 90),
    ]).returning();
    const shopShelves = shelves.filter((s) => s.locationId === shop.id), storeShelves = shelves.filter((s) => s.locationId === store.id);
    const home = new Map(prods.map((p, i) => [p.id, { shop: shopShelves[i].id, store: storeShelves[i].id }]));

    /* العملاء والخصومات */
    const customers = await tx.insert(t.customers).values(NAMES.map((name, i) => ({ name, phone: `0110000${String(1000 + i * 37)}`, createdAt: cairo(addDays(START, i * 2), 15, 0) }))).returning();
    const cat = (n: string) => cats.find((c) => c.name === n)!.id;
    const discounts = await tx.insert(t.discounts).values([
      { name: "خصم الشتا على البيجامات", kind: "percent" as const, value: 15, scope: "category" as const, targetId: cat("بيجامات"), startsOn: addDays(T, -20), endsOn: addDays(T, 25) },
      { name: "100 جنيه على فاتورة 1500", kind: "fixed" as const, value: 10000, scope: "all" as const, minTotal: 150000 },
      { name: "عميلة مميزة: سارة", kind: "percent" as const, value: 10, scope: "customer" as const, targetId: customers[0].id },
      { name: "اشتري قطعتين بانتي والتالتة هدية", kind: "gift" as const, value: 2, scope: "category" as const, targetId: cat("بانتي"), startsOn: T },
      { name: "افتتاح الموسم", kind: "percent" as const, value: 10, scope: "all" as const, startsOn: addDays(T, -85), endsOn: addDays(T, -71) },
    ].map((d) => ({ ...d, createdBy: uid("mohaseb"), createdAt: opened }))).returning();

    /* المبيعات */
    const sales: object[] = [], items: object[] = [], refunds: object[] = [], moves: object[] = [];
    const sold = new Map<number, number>(), back = new Map<number, number>(), used = new Map<number, number>();
    const HOURS = [11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22], HW: Record<number, number> = { 11: 1, 12: 2, 13: 3, 14: 3, 15: 3, 16: 4, 17: 6, 18: 8, 19: 11, 20: 12, 21: 9, 22: 5 };
    let sid = 0, iid = 0;
    for (let d = -90; d <= 0; d++) {
      const day = addDays(T, d), dow = new Date(day).getUTCDay();
      const n = Math.round((13 + (d + 90) / 15) * [0.85, 0.8, 0.9, 1, 1.45, 1.35, 1.15][dow] * (0.8 + r() * 0.4));
      const times = Array.from({ length: n }, () => cairo(day, weighted(HOURS, (h) => HW[h]), between(0, 59), between(0, 59))).filter((x) => x < now).sort((a, b) => +a - +b);
      for (const at of times) {
        const chosen = new Map<number, { productId: number; categoryId: number; price: number; cost: number; qty: number }>();
        for (let k = weighted([1, 2, 3, 4], (x) => [0, 5, 4, 2, 1][x]); k > 0; k--) {
          const i = weighted(P.map((_, x) => x), (x) => P[x][6]);
          const v = weighted(vars.filter((x) => x.productId === prods[i].id), (x) => SIZE_W[x.size] ?? 2);
          const c = chosen.get(v.id);
          if (c) c.qty++;
          else chosen.set(v.id, { productId: prods[i].id, categoryId: prods[i].categoryId, price: prods[i].price, cost: prods[i].cost, qty: r() < 0.12 ? 2 : 1 });
        }
        const lines = [...chosen.values()], customer = r() < 0.42 ? weighted(customers, (c) => (c.id <= customers[7].id ? 4 : 1)) : null;
        const best = discounts.filter((x) => (!x.startsOn || x.startsOn <= day) && (!x.endsOn || x.endsOn >= day))
          .map((x) => ({ x, d: computeDiscount(x as DiscountRule, lines, customer?.id ?? null) })).filter((x) => x.d.total).sort((a, b) => b.d.total - a.d.total)[0];
        const disc = best && r() < 0.8 ? best : null;
        if (disc) used.set(disc.x.id, (used.get(disc.x.id) ?? 0) + 1);
        const subtotal = lines.reduce((s, l) => s + l.price * l.qty, 0), total = subtotal - (disc?.d.total ?? 0);
        const id = ++sid, userId = at < cairo(day, 17, 0) ? uid("cashier") : uid("cashier2");
        let refunded = 0;
        [...chosen].forEach(([variantId, l], k) => {
          const it = { id: ++iid, saleId: id, variantId, qty: l.qty, price: l.price, cost: l.cost, discount: disc?.d.perLine[k] ?? 0, returnedQty: 0 };
          sold.set(variantId, (sold.get(variantId) ?? 0) + l.qty);
          moves.push({ variantId, shelfId: home.get(l.productId)!.shop, delta: -l.qty, type: "sale", saleId: id, userId, createdAt: at });
          if (k === 0 && d < -1 && r() < 0.03) {
            it.returnedQty = 1;
            const amount = refundFor(it, 0, 1), when = cairo(addDays(day, 1), 16, between(0, 59));
            refunded += amount;
            back.set(variantId, (back.get(variantId) ?? 0) + 1);
            refunds.push({ requestKey: `demo-refund-${id}`, saleId: id, amount, reason: "تغيير مقاس", restocked: true, userId: uid("mohaseb"), createdAt: when });
            moves.push({ variantId, shelfId: home.get(l.productId)!.shop, delta: 1, type: "return", saleId: id, userId: uid("mohaseb"), note: "تغيير مقاس", createdAt: when });
          }
          items.push(it);
        });
        sales.push({ id, requestKey: `demo-sale-${id}`, customerId: customer?.id ?? null, userId, branchId: B, subtotal, discount: disc?.d.total ?? 0, discountId: disc?.x.id ?? null, discountName: disc?.x.name ?? null, total, refunded, payment: weighted(["cash", "card", "instapay", "wallet"], (x) => ({ cash: 62, card: 16, instapay: 16, wallet: 6 })[x]!), createdAt: at });
      }
    }
    /* رصيد أول المدة = المباع + المتبقي، فالحركات تطابق الرصيد بالظبط */
    const stock: object[] = [], firstMoves: object[] = [], buys = sups.map((s) => ({ s, items: [] as { variantId: number; shelfId: number; qty: number; cost: number }[] }));
    for (const v of vars) {
      const i = prods.findIndex((p) => p.id === v.productId), w = P[i][6], h = home.get(v.productId)!;
      const roll = r(), inShop = roll < 0.05 ? 0 : roll < 0.14 ? between(1, 2) : between(3, 7), inStore = roll < 0.14 ? 0 : w ? between(4, 14) : between(8, 16);
      const start = inShop + (sold.get(v.id) ?? 0) - (back.get(v.id) ?? 0);
      stock.push({ variantId: v.id, shelfId: h.shop, qty: inShop }, { variantId: v.id, shelfId: h.store, qty: inStore });
      for (const [shelfId, delta] of [[h.shop, start], [h.store, inStore]]) if (delta) {
        const b = buys.findIndex((x) => x.s.id === prods[i].supplierId);
        buys[b].items.push({ variantId: v.id, shelfId, qty: delta, cost: prods[i].cost });
        firstMoves.push({ variantId: v.id, shelfId, delta, type: "receive", purchaseId: b + 1, userId: uid("makhzan"), createdAt: opened });
      }
    }
    await bulk(t.stock, stock);
    /* فواتير شراء بداية الموسم، ودفعات عليها */
    for (const [k, b] of buys.entries()) {
      const total = b.items.reduce((s, x) => s + x.qty * x.cost, 0), base = { supplierId: b.s.id, userId: uid("mohaseb") };
      const [p] = await tx.insert(t.purchases).values({ requestKey: `demo-purchase-${k + 1}`, kind: "purchase", supplierId: b.s.id, refNo: String(4100 + k * 37), day: START, total, note: "بضاعة بداية الموسم", userId: uid("mohaseb"), createdAt: opened }).returning();
      await bulk(t.purchaseItems, b.items.map((x) => ({ ...x, purchaseId: p.id })));
      const pay = (at: number, share: number) => ({ ...base, type: "payment" as const, amount: -Math.round((total * share) / 10_000_000) * 100_000, day: addDays(START, at), method: k % 2 ? ("instapay" as const) : ("cash" as const) });
      await tx.insert(t.supplierEntries).values([{ ...base, type: "purchase", amount: total, day: START, purchaseId: p.id }, pay(1, 40), pay(35, 25), ...(k === 1 ? [pay(70, 34)] : [pay(66, 20)])]);
    }
    await bulk(t.sales, sales);
    await bulk(t.saleItems, items);
    await bulk(t.refunds, refunds);
    await bulk(t.stockMovements, [...firstMoves, ...moves.sort((a, b) => +(a as { createdAt: Date }).createdAt - +(b as { createdAt: Date }).createdAt)]);
    for (const [id, n] of used) await tx.update(t.discounts).set({ usedCount: n }).where(sql`id = ${id}`);
    for (const name of ["variants", "sales", "sale_items"]) await tx.execute(sql`select setval(pg_get_serial_sequence(${name}, 'id'), (select max(id) from ${sql.identifier(name)}))`);
    await saveSettings(tx, { demo: true, phone: "01000000000", address: "عنوان المحل" });
    await tx.insert(t.auditLog).values({ userName: "النظام", action: "تجهيز الديمو", details: `${sales.length} فاتورة تجريبية` });
  });
}
