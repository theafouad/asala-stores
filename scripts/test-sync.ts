/** اختبار الفروع والمزامنة: ويب + جهازين فروع حقيقيين (3 قواعد بيانات منفصلة) والنت بيقطع. */
import assert from "node:assert/strict";
import { fork, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "asala-sync-"));
delete process.env.DATABASE_URL; delete process.env.ASALA_DESKTOP;
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL; else process.env.PGLITE_DIR = path.join(tmp, "hub");

type Peer = { call<T = unknown>(op: string, ...args: unknown[]): Promise<T>; child: ChildProcess };
async function peer(name: string): Promise<Peer> {
  const env: NodeJS.ProcessEnv = { ...process.env, ASALA_DESKTOP: "1", PGLITE_DIR: path.join(tmp, name) };
  delete env.DATABASE_URL;
  const child = fork(path.join(__dirname, "peer.ts"), { env, execArgv: ["--import", "tsx"] }), wait = new Map<number, { ok(v: unknown): void; no(e: Error): void }>();
  let n = 0;
  await new Promise<void>((ok, no) => {
    child.on("exit", (c) => no(new Error(`peer ${c}`)));
    child.on("message", (m: { ready?: boolean; n: number; ok?: unknown; error?: string }) => { if (m.ready) return ok(); const w = wait.get(m.n)!; if (m.error !== undefined) w.no(new Error(m.error)); else w.ok(m.ok); });
  });
  return { child, call: (op, ...args) => new Promise((ok, no) => { wait.set(++n, { ok: ok as never, no }); child.send({ n, op, args }); }) };
}

async function main() {
  const { sql, eq } = await import("drizzle-orm");
  const { db, rows } = await import("@/db");
  const t = await import("@/db/schema");
  const { seedDemo } = await import("@/db/seed");
  const { POST } = await import("@/app/api/sync/[op]/route");
  const { newPairing } = await import("@/services/sync");
  const { createSale } = await import("@/services/sales");
  const { sendTransfer, receiveTransfer } = await import("@/services/transfers");
  const { approveStocktake } = await import("@/services/stocktake");
  const { savePurchaseLike, priceOf, ledger } = helpers();
  if (process.env.DATABASE_URL) await (await import("drizzle-orm/node-postgres/migrator")).migrate(db as never, { migrationsFolder: "drizzle" });
  else await (await import("drizzle-orm/pglite/migrator")).migrate(db as never, { migrationsFolder: "drizzle" });
  await seedDemo(db, "test-password");

  /* الويب: نفس كود الـ API الحقيقي. fault بيقطع الرد بعد ما الويب نفّذ، زي نت بيقع في النص */
  let offline = false, dropReplies = 0;
  const server = http.createServer(async (q, s) => {
    if (offline) return void q.socket.destroy();
    const chunks: Buffer[] = [];
    for await (const c of q) chunks.push(c as Buffer);
    const r = await POST(new Request(`http://localhost${q.url}`, { method: "POST", headers: q.headers as never, body: Buffer.concat(chunks) }), { params: Promise.resolve({ op: q.url!.split("/").pop()! }) });
    const text = await r.text();
    if (dropReplies > 0 && q.url!.endsWith("push")) { dropReplies--; return void q.socket.destroy(); }
    s.writeHead(r.status, { "content-type": "application/json" }).end(text);
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  function helpers() {
    return {
      savePurchaseLike: async (variantId: number, shelfId: number, qty: number) => { const { moveStock } = await import("@/services/core"); return db.transaction((tx) => moveStock(tx, { variantId, shelfId, delta: qty, type: "receive", userId: 1 })); },
      priceOf: async (v: number) => (await rows<{ p: number }>(sql`select p.price p from variants v join products p on p.id = v.product_id where v.id = ${v}`))[0].p,
      ledger: async (where: string, q: (s: string) => Promise<unknown[]>) => assert.deepEqual(await q(LEDGER), [], `${where}: الرصيد لا يطابق الحركات`),
    };
  }
  const hubQ = <T = Record<string, number>>(q: string) => rows<T>(sql.raw(q));
  let passed = 0;
  const test = async (name: string, fn: () => Promise<void>) => { const t0 = Date.now(); await fn(); passed++; console.log("✔", name, `(${Date.now() - t0}ms)`); };
  const me = { id: 1, name: "اختبار" }, key = () => crypto.randomUUID();
  const synced = async (p: Peer) => { const s = await p.call<{ ok: boolean; error: string; waiting: number }>("sync"); assert.ok(s.ok, s.error); assert.equal(s.waiting, 0); };

  // فرعين: الأول (الديمو) وفرع 2، ولكل واحد رفوفه
  const [b2] = await hubQ("select id from branches order by id offset 1 limit 1");
  let [loc2] = await hubQ(`select id from locations where branch_id = ${b2.id} limit 1`);
  loc2 ??= (await db.insert(t.locations).values({ name: "محل فرع 2 اختبار", branchId: b2.id, sellPriority: 50 }).returning())[0] as never;
  let [sh2] = await hubQ(`select id from shelves where location_id = ${loc2.id} limit 1`);
  sh2 ??= (await db.insert(t.shelves).values({ locationId: loc2.id, rack: "Z", level: 1, slot: 1, code: "Z-1-1" } as never).returning())[0] as never;
  const [top] = await hubQ("select s.variant_id v, s.shelf_id s, l.id loc, s.qty from stock s join shelves h on h.id = s.shelf_id join locations l on l.id = h.location_id join variants v on v.id = s.variant_id join products p on p.id = v.product_id where l.branch_id = 1 and v.active and p.active and s.qty >= 6 order by s.qty desc, s.variant_id limit 1");
  const V = top.v, price = await priceOf(V);
  const cart = (branchId: number, o: object = {}) => ({ key: key(), items: [{ variantId: V, qty: 1 }], customerId: null, discountId: null, payment: "cash", credit: 0, branchId, expectedTotal: price, ...o });

  const A = await peer("a"), B = await peer("b");
  const pairUp = async (p: Peer, branchId: number, name: string) => { const [n] = await db.insert(t.nodes).values({ branchId, name }).returning(); const code = await newPairing(n.id); await p.call("link", url, code); await assert.rejects(p.call("link", url, code), /مربوط بالفعل/); await synced(p); return n.id; };
  let nodeA = 0, nodeB = 0;
  await test("ربط جهازين وتحميل البيانات: الأرصدة والفواتير زي الويب", async () => {
    nodeA = await pairUp(A, 1, "كاشير 1"); nodeB = await pairUp(B, b2.id, "كاشير 2");
    const q = "select sum(s.qty)::int n, count(*)::int c from stock s where s.qty > 0";
    assert.deepEqual(await A.call("sql", q), await hubQ(q)); assert.deepEqual(await B.call("sql", q), await hubQ(q));
    assert.deepEqual(await A.call("sql", "select count(*)::int c from sales"), await hubQ("select count(*)::int c from sales where branch_id = 1"));
    await ledger("A", (s) => A.call("sql", OWN(1, s)));
  });
  await test("المرتبات وكلمات سر الفروع التانية مابتنزلش على الأجهزة", async () => {
    assert.deepEqual(await A.call("sql", "select coalesce(max(salary), 0)::int m from employees"), [{ m: 0 }]);
    assert.deepEqual(await A.call("sql", "select count(*)::int c from users where password_hash <> '!' and branch_id is distinct from 1 and branch_id is not null"), [{ c: 0 }]);
    assert.ok((await A.call<{ c: number }[]>("sql", "select count(*)::int c from users where password_hash <> '!' and branch_id is null"))[0].c > 0); // المالك يقدر يدخل من أي جهاز
    assert.deepEqual(await A.call("sql", "select count(*)::int c from purchases"), [{ c: 0 }]);
  });
  await test("الويب مايقدرش يبيع من فرع شغال بجهاز، والجهاز مايبيعش من فرع غيره", async () => {
    await assert.rejects(createSale(me, cart(1) as never), /الديسكتوب/);
    await assert.rejects(A.call("sale", me, cart(b2.id)), /فرع تاني/);
  });
  let saleId = 0;
  await test("النت مقطوع: بيع ومرتجع وعميل وحضور، وكله يوصل بعد ما يرجع", async () => {
    offline = true;
    const before = (await hubQ("select count(*)::int c from sales"))[0].c;
    const cust = await A.call<number>("customer", "عميلة أوفلاين", "01099990001");
    assert.ok(cust > nodeA * 1e7);
    for (let i = 0; i < 3; i++) saleId = (await A.call<{ id: number }>("sale", me, cart(1, { customerId: cust, credit: i === 2 ? price : 0 }))).id;
    const [it] = await A.call<{ id: number }[]>("sql", `select id from sale_items where sale_id = ${saleId}`);
    await A.call("refund", me, { key: key(), saleId, items: [{ itemId: it.id, qty: 1 }], restock: true, reason: "" });
    const [emp] = await A.call<{ id: number }[]>("sql", "select id from employees e where e.left_on is null and (branch_id = 1 or branch_id is null) and not exists (select 1 from attendance a where a.employee_id = e.id and a.day = (now() at time zone 'Africa/Cairo')::date) limit 1");
    if (emp) await A.call("checkIn", emp.id);
    const s = await A.call<{ ok: boolean; waiting: number }>("sync");
    assert.equal(s.ok, false); assert.ok(s.waiting > 8);
    offline = false;
    await synced(A);
    assert.equal((await hubQ("select count(*)::int c from sales"))[0].c, before + 3);
    assert.equal((await hubQ(`select sum(amount)::int c from customer_entries where customer_id = ${cust}`))[0].c, 0);
    if (emp) assert.equal((await hubQ(`select count(*)::int c from attendance where employee_id = ${emp.id} and id > ${nodeA * 1e7}`))[0].c, 1);
    await ledger("hub", hubQ);
  });
  await test("الرد ضاع في النص 3 مرات: مفيش فاتورة ولا قطعة اتكررت", async () => {
    const c0 = (await hubQ("select count(*)::int c from sales"))[0].c, q0 = (await hubQ(`select sum(qty)::int q from stock where variant_id = ${V}`))[0].q;
    await A.call("sale", me, cart(1));
    dropReplies = 3;
    for (let i = 0; i < 3; i++) assert.equal((await A.call<{ ok: boolean }>("sync")).ok, false);
    await synced(A); await synced(A);
    assert.equal((await hubQ("select count(*)::int c from sales"))[0].c, c0 + 1);
    assert.equal((await hubQ(`select sum(qty)::int q from stock where variant_id = ${V}`))[0].q, q0 - 1);
    await ledger("hub", hubQ);
  });
  await test("نفس رقم التليفون اتسجل في فرعين أوفلاين: العميلين موجودين والرقم للأول", async () => {
    const a = await A.call<number>("customer", "منى", "01099990002"), b = await B.call<number>("customer", "منى علي", "01099990002");
    await synced(A); await synced(B); await synced(A);
    const list = await hubQ<{ id: number; phone: string | null; notes: string }>(`select id, phone, notes from customers where id in (${a}, ${b}) order by id`);
    assert.equal(list.length, 2); assert.equal(list.find((x) => x.id === a)!.phone, "01099990002"); assert.equal(list.find((x) => x.id === b)!.phone, null); assert.match(list.find((x) => x.id === b)!.notes, /01099990002/);
    assert.deepEqual(await B.call("sql", `select phone from customers where id = ${b}`), [{ phone: null }]);
  });
  await test("شراء من الويب لفرع بجهاز: بيستنى، والجهاز يسجله مرة واحدة", async () => {
    const q = `select coalesce(sum(qty), 0)::int q from stock where variant_id = ${V} and shelf_id = ${sh2.id}`, before = (await hubQ(q))[0].q;
    assert.equal(await savePurchaseLike(V, sh2.id, 12), false);
    assert.equal((await hubQ(q))[0].q, before);
    await synced(B); await synced(B);
    assert.equal((await B.call<{ q: number }[]>("sql", q))[0].q, before + 12); assert.equal((await hubQ(q))[0].q, before + 12);
    assert.equal((await hubQ("select count(*)::int c from pending_moves where not applied"))[0].c, 0);
    await ledger("B", (s) => B.call("sql", OWN(b2.id, s))); await ledger("hub", hubQ);
  });
  await test("تحويل من جهاز لجهاز: خرج، وصل، واتستلم ناقص قطعة", async () => {
    const id = await A.call<number>("send", me, { key: key(), from: 1, to: b2.id, note: "", items: [{ variantId: V, qty: 2 }] });
    await synced(A); await synced(B);
    const [it] = await B.call<{ id: number }[]>("sql", `select id from transfer_items where transfer_id = ${id}`);
    assert.equal(await B.call("receive", me, id, sh2.id, [{ itemId: it.id, qty: 1 }]), 1);
    await synced(B); await synced(A);
    for (const r of [await hubQ(`select status, received_qty q from transfers t join transfer_items i on i.transfer_id = t.id where t.id = ${id}`), await A.call("sql", `select status, received_qty q from transfers t join transfer_items i on i.transfer_id = t.id where t.id = ${id}`)]) assert.deepEqual(r, [{ status: "received", q: 1 }]);
    await assert.rejects(receiveTransfer(me, id, sh2.id, []), /اتستلم/);
    await assert.rejects(sendTransfer(me, { key: key(), from: 1, to: b2.id, note: "", items: [{ variantId: V, qty: 1 }] }), /الديسكتوب/);
    await ledger("hub", hubQ);
  });
  await test("جرد على الجهاز أوفلاين والبيع شغال، والاعتماد من الويب", async () => {
    offline = true;
    const loc = top.loc, before = (await A.call<{ q: number }[]>("sql", `select sum(st.qty)::int q from stock st join shelves h on h.id = st.shelf_id where variant_id = ${V} and h.location_id = ${loc}`))[0].q;
    const id = await A.call<number>("open", me, { locationId: loc, byShelf: false, categoryId: null, note: "" });
    await A.call("count", me, id, { variantId: V, shelfId: null, qty: before - 2, set: true }); // ناقص 2 فعلًا
    await A.call("sale", me, cart(1)); // بيع بعد العد
    await A.call("submit", me, id, false);
    offline = false; await synced(A);
    const [r] = await hubQ<{ status: string }>(`select status from stocktakes where id = ${id}`);
    assert.equal(r.status, "review");
    assert.equal(await approveStocktake(me, id, false), false);
    await synced(A); await synced(A);
    const res = await hubQ<{ expected: number; counted: number }>(`select expected, counted from stocktake_results where stocktake_id = ${id}`);
    assert.deepEqual(res, [{ expected: before, counted: before - 2 }]);
    const [loss] = await hubQ<{ d: number }>(`select sum(delta)::int d from stock_movements where stocktake_id = ${id}`);
    assert.equal(loss.d, -2);
    assert.equal((await hubQ<{ status: string }>(`select status from stocktakes where id = ${id}`))[0].status, "done");
    await ledger("A", (s) => A.call("sql", OWN(1, s))); await ledger("hub", hubQ);
  });
  await test("خصم وسعر اتغيروا على الويب ينزلوا للأجهزة، واللي اتعدل 50 مرة مابيضيعش", async () => {
    await Promise.all(Array.from({ length: 50 }, (_, i) => db.update(t.discounts).set({ name: `عرض ${i}` }).where(eq(t.discounts.id, 1))));
    await db.execute(sql`update products set price = price + 100 where id = (select product_id from variants where id = ${V})`);
    await synced(A); await synced(B);
    for (const p of [A, B]) { assert.deepEqual(await p.call("sql", "select name from discounts where id = 1"), await hubQ("select name from discounts where id = 1")); assert.deepEqual(await p.call("sql", "select sum(price)::float8 s from products"), await hubQ("select sum(price)::float8 s from products")); }
  });
  await test("رفين اتبدلوا، ومستخدم خد اسم غيره، وحضور اتسجل في المكانين: المزامنة مابتقفش", async () => {
    const [s1, s2] = await hubQ<{ id: number; code: string }>("select id, code from shelves order by id limit 2");
    await db.execute(sql`update shelves set code = 'tmp' where id = ${s1.id}`); await db.execute(sql`update shelves set code = ${s1.code} where id = ${s2.id}`); await db.execute(sql`update shelves set code = ${s2.code} where id = ${s1.id}`);
    const [u1, u2] = await hubQ<{ id: number; username: string }>("select id, username from users order by id offset 2 limit 2");
    await db.execute(sql`update users set username = username || 'x' where id = ${u2.id}`); await db.execute(sql`update users set username = ${u2.username} where id = ${u1.id}`);
    const { checkIn } = await import("@/services/hr"), [e] = await hubQ("select id from employees e where left_on is null and (branch_id = 1 or branch_id is null) and not exists (select 1 from attendance a where a.employee_id = e.id and a.day = (now() at time zone 'Africa/Cairo')::date) order by id limit 1");
    if (e) { await A.call("checkIn", e.id); await checkIn(e.id); }
    await synced(A); await synced(A); await synced(B);
    for (const p of [A, B]) assert.deepEqual(await p.call("sql", "select string_agg(id || code, ',' order by id) s from shelves"), await hubQ("select string_agg(id || code, ',' order by id) s from shelves"));
    assert.deepEqual(await B.call("sql", "select string_agg(id || username, ',' order by id) s from users"), await hubQ("select string_agg(id || username, ',' order by id) s from users"));
    if (e) assert.deepEqual(await A.call("sql", `select id from attendance where employee_id = ${e.id} order by id desc limit 1`), await hubQ(`select id from attendance where employee_id = ${e.id} order by id desc limit 1`));
    else console.log("   كل العمال حاضرين، فحالة الحضور ماتجربتش");
  });
  await test("مزامنة وشغل على الويب في نفس اللحظة: مفيش تعديل بيتفوت", async () => {
    let stop = false;
    const noise = (async () => { for (let i = 0; !stop; i++) await db.transaction(async (tx) => { await tx.update(t.customers).set({ notes: `n${i}` }).where(eq(t.customers.id, (i % 20) + 1)); await new Promise((r) => setTimeout(r, i % 7)); }); })();
    for (let i = 0; i < 12; i++) await B.call("sync");
    stop = true; await noise; await synced(B);
    const q = "select string_agg(id || coalesce(notes, ''), ',' order by id) s from customers";
    assert.deepEqual(await B.call("sql", q), await hubQ(q));
  });
  await test("جهاز متزوّر مايقدرش يكتب في فرع غيره، والتوكن الغلط مرفوض", async () => {
    const { push, authNode } = await import("@/services/sync"), [n] = await db.select().from(t.nodes).where(eq(t.nodes.id, nodeB));
    const row = (await hubQ<{ r: Record<string, unknown> }>("select to_jsonb(s) r from sales s where branch_id = 1 order by id limit 1"))[0].r;
    await assert.rejects(push(n, [{ t: "sales", r: { ...row, total: 1 } }], 0), /sales/);
    await assert.rejects(push(n, [{ t: "users", r: { id: 1 } }], 0), /users/);
    await assert.rejects(push(n, [{ t: "stock_movements", r: { id: nodeB * 1e7 + 9e6, variant_id: V, shelf_id: top.s, delta: 100, type: "receive", note: "", created_at: new Date().toISOString() } }], 0), /another branch/);
    assert.equal(await authNode("Bearer " + "x".repeat(40)), null);
    await ledger("hub", hubQ);
  });
  await test("نسخة احتياطية من جهاز فرع ومكان تاني", async () => {
    const r = await A.call<{ rows: number; mirrorError: string }>("backup", path.join(tmp, "bk"));
    assert.ok(r.rows > 1000); assert.equal(r.mirrorError, "");
  });
  await test("استبدال الجهاز: القديم بيتوقف، والجديد بياخد كل البيانات", async () => {
    const C = await peer("c"), old = await hubQ(`select sum(s.qty)::int q from stock s join shelves h on h.id = s.shelf_id join locations l on l.id = h.location_id where l.branch_id = 1`);
    const nodeC = await pairUp(C, 1, "كاشير 1 الجديد");
    assert.ok(nodeC > nodeA);
    assert.equal((await A.call<{ ok: boolean; error: string }>("sync")).ok, false);
    const r = await C.call<{ id: number }>("sale", me, cart(1, { expectedTotal: price + 100 }));
    assert.ok(r.id > nodeC * 1e7);
    await synced(C);
    assert.equal((await hubQ(`select sum(s.qty)::int q from stock s join shelves h on h.id = s.shelf_id join locations l on l.id = h.location_id where l.branch_id = 1`))[0].q, old[0].q - 1);
    await ledger("hub", hubQ);
    C.child.kill();
  });
  await test("تفريغ جهاز وربطه من جديد", async () => {
    await B.call("wipe"); await pairUp(B, b2.id, "كاشير 2 تاني");
    await ledger("B", (s) => B.call("sql", OWN(b2.id, s)));
  });
  A.child.kill(); B.child.kill(); server.close();
  console.log(`\n${passed} اختبار نجحوا`);
}
const LEDGER = "select v, s from (select variant_id v, shelf_id s, qty from stock) a full join (select variant_id v, shelf_id s, sum(delta) d from stock_movements group by 1, 2) b using (v, s) where coalesce(a.qty, 0) <> coalesce(b.d, 0)";
/** على الجهاز: أرصدة فرعه بس هي اللي ليها حركات */
const OWN = (branch: number, q: string) => `with own as (select h.id from shelves h join locations l on l.id = h.location_id where l.branch_id = ${branch}) select * from (${q}) z where s in (select id from own)`;
main().then(() => process.exit(0), (e) => { console.error("\n✖", e); process.exit(1); });
