import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, sql, type SQL } from "drizzle-orm";
import { db, rows, type Conn, type Tx } from "@/db";
import { branches, nodes, pendingMoves, stockMovements } from "@/db/schema";
import { UserError } from "@/lib/form";
import { moveStock } from "./core";
import { forgetNode, getState, RANGE, setState, thisNode, type LinkedNode } from "./nodes";
import { applyStocktake } from "./stocktake";

/** بيزيد مع أي تغيير في الجداول، عشان جهاز قديم مايكلمش ويب جديد بشكل غلط */
// 2: خصم «اشتري وخد هدية». الإصدار الأقدم كان هيحسبه مبلغ ثابت، فلازم التطبيق يتحدث قبل ما يزامن
export const PROTOCOL = 2;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
type Row = Record<string, unknown>;
export type Packet = { t: string; r?: Row; del?: string };
export type Cursor = { x: string; s: number };

/* ============ الجداول وسياسة كل واحد ============ */
type Me = { id: number; branch: number };
const own = (m: Me) => sql`select sh.id from shelves sh join locations l on l.id = sh.location_id where l.branch_id = ${m.branch}`;
/** اللي بينزل للفرع: الجدول، المفتاح، وشرط الرؤية. الترتيب = ترتيب أول تحميل. */
const DOWN: { t: string; pk: string[]; see?: (m: Me) => SQL; hide?: (r: Row, m: Me) => Row }[] = [
  { t: "branches", pk: ["id"] }, { t: "roles", pk: ["id"] },
  // المرتبات مابتنزلش على أجهزة الفروع
  { t: "employees", pk: ["id"], see: (m) => sql`(x.branch_id is null or x.branch_id = ${m.branch})`, hide: (r) => ({ ...r, salary: 0 }) },
  // مستخدمين الفروع التانية بينزلوا بالاسم بس. اللي مالوش فرع محدد (المالك والمحاسب) بيدخل من أي جهاز
  { t: "users", pk: ["id"], hide: (r, m) => (r.branch_id === null || r.branch_id === m.branch ? r : { ...r, password_hash: "!" }) },
  { t: "locations", pk: ["id"] }, { t: "shelves", pk: ["id"] }, { t: "categories", pk: ["id"] }, { t: "colors", pk: ["name"] }, { t: "sizes", pk: ["name"] },
  { t: "suppliers", pk: ["id"], hide: (r) => ({ ...r, contact: "", phone: "", address: "", tax_no: "", notes: "" }) },
  { t: "products", pk: ["id"] }, { t: "variants", pk: ["id"] }, { t: "discounts", pk: ["id"] }, { t: "holidays", pk: ["day"] }, { t: "settings", pk: ["id"] },
  { t: "customers", pk: ["id"] },
  { t: "sales", pk: ["id"], see: (m) => sql`x.branch_id = ${m.branch}` },
  { t: "customer_entries", pk: ["id"] },
  { t: "sale_items", pk: ["id"], see: (m) => sql`exists (select 1 from sales s where s.id = x.sale_id and s.branch_id = ${m.branch})` },
  { t: "refunds", pk: ["id"], see: (m) => sql`exists (select 1 from sales s where s.id = x.sale_id and s.branch_id = ${m.branch})` },
  { t: "transfers", pk: ["id"], see: (m) => sql`${m.branch} in (x.from_branch, x.to_branch)` },
  { t: "transfer_items", pk: ["id"], see: (m) => sql`exists (select 1 from transfers s where s.id = x.transfer_id and ${m.branch} in (s.from_branch, s.to_branch))` },
  { t: "stocktakes", pk: ["id"], see: (m) => sql`x.branch_id = ${m.branch}` },
  { t: "stocktake_lines", pk: ["id"], see: (m) => sql`exists (select 1 from stocktakes s where s.id = x.stocktake_id and s.branch_id = ${m.branch})` },
  { t: "stocktake_results", pk: ["id"], see: (m) => sql`exists (select 1 from stocktakes s where s.id = x.stocktake_id and s.branch_id = ${m.branch})` },
  // فواتير الشراء مابتنزلش، فالمرجع بيتشال من الحركة
  { t: "stock_movements", pk: ["id"], see: (m) => sql`x.shelf_id in (${own(m)})`, hide: (r) => ({ ...r, purchase_id: null }) },
  // أرصدة الفروع التانية للعرض: «الصنف ده في أنهي فرع؟». رصيد الفرع نفسه الجهاز هو اللي بيحسبه
  { t: "stock", pk: ["variant_id", "shelf_id"], see: (m) => sql`x.shelf_id not in (${own(m)})` },
  { t: "attendance", pk: ["id"], see: (m) => sql`exists (select 1 from employees e where e.id = x.employee_id and (e.branch_id is null or e.branch_id = ${m.branch}))` },
  { t: "pending_moves", pk: ["id"], see: (m) => sql`x.shelf_id in (${own(m)}) and not x.applied`, hide: (r) => ({ ...r, purchase_id: null }) },
];
/** اللي بيطلع من الفرع للويب، بترتيب الاعتماد على بعض */
const UP = ["customers", "sales", "customer_entries", "sale_items", "refunds", "transfers", "transfer_items", "stocktakes", "stocktake_lines", "stocktake_results", "stock_movements", "attendance", "audit_log"];
const SERIAL = ["branches", "roles", "employees", "users", "locations", "shelves", "categories", "suppliers", "products", "variants", "discounts", "customers", "sales", "customer_entries", "sale_items", "refunds", "transfers", "transfer_items", "stocktakes", "stocktake_lines", "stocktake_results", "stock_movements", "attendance", "pending_moves", "audit_log", "login_attempts"];
const id = (n: string) => sql.identifier(n);
const down = new Map(DOWN.map((d) => [d.t, d]));

/* ============ قراءة سجل التغييرات ============ */
/**
 * الترتيب برقم المعاملة مش برقم السطر: معاملة بدأت بدري وخلصت متأخر مابتتفوتش،
 * لأننا بنقرا بس المعاملات اللي كل اللي قبلها خلص.
 */
async function readLog(conn: Conn, cur: Cursor, tables: string[], limit: number, skipOrigin?: number) {
  return rows<{ x: string; s: number; tbl: string; pk: string; op: string; origin: number }>(sql`
    select xid::text x, seq::float8 s, tbl, pk, op, origin from changes where (xid, seq) > (${cur.x}::xid8, ${cur.s}::bigint) and xid < pg_snapshot_xmin(pg_current_snapshot())
      and tbl in ${tables} ${skipOrigin === undefined ? sql`` : sql`and origin <> ${skipOrigin}`} order by xid, seq limit ${limit}`, conn);
}
async function horizon(conn: Conn): Promise<Cursor> {
  const [h] = await rows<{ x: string }>(sql`select (pg_snapshot_xmin(pg_current_snapshot())::text::bigint - 1)::text x`, conn);
  return { x: h.x, s: Number.MAX_SAFE_INTEGER };
}
/** الصف بشكله الحالي لكل تغيير. الصف اللي اتغير 5 مرات بيتبعت مرة. */
async function loadRows(conn: Conn, log: { tbl: string; pk: string; op: string }[], order: string[], where?: (t: string) => SQL | undefined): Promise<Packet[]> {
  const want = new Map<string, Set<string>>(), gone: Packet[] = [];
  for (const c of log) { if (!want.has(c.tbl)) want.set(c.tbl, new Set()); want.get(c.tbl)!.add(c.pk); }
  const out: Packet[] = [];
  for (const t of order) {
    const keys = [...(want.get(t) ?? [])];
    if (!keys.length) continue;
    const pk = down.get(t)?.pk ?? ["id"], expr = sql.join(pk.map((k) => sql`x.${id(k)}::text`), sql` || ':' || `), w = where?.(t);
    const found = await rows<{ k: string; r: Row }>(sql`select ${expr} k, to_jsonb(x) r from ${id(t)} x where ${expr} in ${keys} ${w ? sql`and ${w}` : sql``} order by ${sql.join(pk.map((k) => sql`x.${id(k)}`), sql`, `)}`, conn);
    out.push(...found.map((f) => ({ t, r: f.r })));
    const deleted = new Set(log.filter((c) => c.tbl === t && c.op === "D").map((c) => c.pk));
    for (const f of found) deleted.delete(f.k);
    gone.push(...[...deleted].map((k) => ({ t, del: k })));
  }
  return [...gone, ...out];
}

/* ============ الويب ============ */
export async function newPairing(nodeId: number) {
  const code = [...randomBytes(10)].map((b) => "ABCDEFGHJKMNPQRSTUVWXYZ23456789"[b % 31]).join("");
  await db.update(nodes).set({ pairHash: sha(code), pairExpires: new Date(Date.now() + 30 * 60_000) }).where(eq(nodes.id, nodeId));
  return `${code.slice(0, 5)}-${code.slice(5)}`;
}
export async function pair(code: string, protocol: number) {
  if (protocol !== PROTOCOL) throw new UserError("إصدار التطبيق مختلف عن الويب. نزّل آخر إصدار");
  return db.transaction(async (tx) => {
    const [n] = await tx.select().from(nodes).where(and(eq(nodes.pairHash, sha(code.toUpperCase().replace(/[^A-Z0-9]/g, ""))), gt(nodes.pairExpires, new Date()))).for("update");
    if (!n) throw new UserError("كود الربط غلط أو انتهى. اعمل كود جديد من الويب");
    if (n.id * RANGE >= 2 ** 31 - RANGE) throw new UserError("عدد الأجهزة وصل للحد الأقصى");
    const token = randomBytes(32).toString("base64url");
    await tx.update(nodes).set({ active: false }).where(eq(nodes.branchId, n.branchId));
    await tx.update(nodes).set({ active: true, tokenHash: sha(token), pairHash: null, pairExpires: null, lastSeen: new Date() }).where(eq(nodes.id, n.id));
    const [b] = await tx.select().from(branches).where(eq(branches.id, n.branchId));
    return { id: n.id, name: n.name, branchId: b.id, branch: b.name, token, canBackup: n.canBackup };
  });
}
export async function authNode(header: string | null) {
  const token = header?.match(/^Bearer ([\w-]{20,100})$/)?.[1];
  if (!token) return null;
  const [n] = await db.select().from(nodes).where(and(eq(nodes.tokenHash, sha(token)), eq(nodes.active, true)));
  return n ?? null;
}
type NodeRow = typeof nodes.$inferSelect;

export type PullRequest = { cursor?: Cursor; boot?: { i: number; offset: number } };
export type PullReply = { rows: Packet[]; cursor: Cursor; boot: { i: number; offset: number } | null; more: boolean; canBackup: boolean };
export async function pull(n: NodeRow, q: PullRequest): Promise<PullReply> {
  const me = { id: n.id, branch: n.branchId }, see = (t: string) => down.get(t)?.see?.(me), hide = (p: Packet) => (p.r && down.get(p.t)?.hide ? { ...p, r: down.get(p.t)!.hide!(p.r, me) } : p);
  if (q.boot) {
    const PAGE = 2000, cursor = q.cursor ?? (await horizon(db));
    let { i, offset } = q.boot;
    const out: Packet[] = [];
    while (i < DOWN.length && out.length < PAGE) {
      const d = DOWN[i], w = see(d.t), take = PAGE - out.length;
      const found = await rows<{ r: Row }>(sql`select to_jsonb(x) r from ${id(d.t)} x ${w ? sql`where ${w}` : sql``} order by ${sql.join(d.pk.map((k) => sql`x.${id(k)}`), sql`, `)} limit ${take} offset ${offset}`);
      out.push(...found.map((f) => hide({ t: d.t, r: f.r })));
      if (found.length < take) { i++; offset = 0; } else offset += found.length;
    }
    return { rows: out, cursor, boot: i < DOWN.length ? { i, offset } : null, more: true, canBackup: n.canBackup };
  }
  if (!q.cursor || !/^\d{1,20}$/.test(q.cursor.x) || !Number.isInteger(q.cursor.s)) throw new UserError("طلب مزامنة غير صالح");
  const log = await readLog(db, q.cursor, [...DOWN.map((d) => d.t)], 1000, n.id), last = log.at(-1);
  return { rows: (await loadRows(db, log, DOWN.map((d) => d.t), see)).map(hide), cursor: last ? { x: last.x, s: last.s } : q.cursor, boot: null, more: log.length === 1000, canBackup: n.canBackup };
}

const json = (r: Row[]) => JSON.stringify(r);
const populate = (t: string, r: Row[]) => sql`jsonb_populate_recordset(null::${id(t)}, ${json(r)}::jsonb)`;
class SyncReject extends Error {}

/** رقم تليفون اتسجل لعميلين في مكانين: الأول بيفضل، والتاني رقمه بيتنقل للملاحظات */
async function freePhones(tx: Tx, list: Row[], keepIncoming: boolean) {
  const phones = list.filter((r) => r.phone).map((r) => r.phone as string);
  if (!phones.length) return;
  const held = new Map((await rows<{ id: number; phone: string }>(sql`select id, phone from customers where phone in ${phones}`, tx)).map((h) => [h.phone, h.id]));
  for (const r of list) {
    const other = held.get(r.phone as string);
    if (other === undefined || other === r.id) continue;
    if (keepIncoming) await tx.execute(sql`update customers set phone = null, notes = trim(notes || ' نفس رقم ' || ${r.phone as string}) where id = ${other}`);
    else { r.notes = `${r.notes ?? ""} نفس رقم ${r.phone}`.trim(); r.phone = null; }
  }
}

/** استقبال شغل الفرع. كل خطوة ممكن تتعاد من غير تكرار: نفس الرقم = نفس الصف. */
export async function push(n: NodeRow, packets: Packet[], waiting: number) {
  if (!Array.isArray(packets) || packets.length > 5000) throw new UserError("طلب مزامنة غير صالح");
  const lo = n.id * RANGE, hi = lo + RANGE, by = new Map<string, Row[]>();
  for (const p of packets) {
    if (!UP.includes(p.t)) throw new SyncReject(`table ${p.t}`);
    if (p.r) by.set(p.t, [...(by.get(p.t) ?? []), p.r]);
  }
  for (const [t, list] of by) if (list.some((r) => !Number.isInteger(r.id))) throw new SyncReject(`id in ${t}`);
  const mine = (r: Row) => (r.id as number) > lo && (r.id as number) < hi;
  const need = (t: string, ok: (r: Row) => boolean) => { const bad = by.get(t)?.find((r) => !ok(r)); if (bad) throw new SyncReject(`${t} ${bad.id}`); };
  need("sales", (r) => mine(r) && r.branch_id === n.branchId);
  for (const t of ["sale_items", "refunds", "stocktake_lines", "stocktake_results", "stock_movements", "audit_log", "customer_entries"]) need(t, mine);
  need("stocktakes", (r) => r.branch_id === n.branchId);
  need("transfers", (r) => (mine(r) ? r.from_branch === n.branchId : r.to_branch === n.branchId));

  await db.transaction(async (tx) => {
    await tx.execute(sql`select 1 from nodes where id = ${n.id} for update`);
    await tx.execute(sql`select set_config('asala.origin', ${String(n.id)}, true)`);
    const add = (t: string, tail: SQL, filter = sql``) => rows<Row>(sql`insert into ${id(t)} select * from ${populate(t, by.get(t)!)} x ${filter} ${tail}`, tx);
    const nothing = sql`on conflict (id) do nothing`;
    for (const t of UP) {
      const list = by.get(t);
      if (t === "attendance") for (const p of packets) if (p.t === t && p.del) await tx.execute(sql`delete from attendance a where a.id = ${Number(p.del) || 0} and exists (select 1 from employees e where e.id = a.employee_id and (e.branch_id is null or e.branch_id = ${n.branchId}))`);
      if (!list?.length) continue;
      if (t === "customers") {
        await freePhones(tx, list, false);
        await add(t, sql`on conflict (id) do update set name = excluded.name, phone = excluded.phone, notes = excluded.notes`);
      } else if (t === "sales") {
        const fresh = await add(t, sql`on conflict (id) do update set refunded = greatest(sales.refunded, excluded.refunded) returning discount_id, (xmax = 0) as fresh`);
        const used = new Map<number, number>();
        for (const f of fresh) if (f.fresh && f.discount_id) used.set(f.discount_id as number, (used.get(f.discount_id as number) ?? 0) + 1);
        for (const [d, c] of [...used].sort((a, b) => a[0] - b[0])) await tx.execute(sql`update discounts set used_count = used_count + ${c} where id = ${d}`);
      } else if (t === "sale_items") {
        await add(t, sql`on conflict (id) do update set returned_qty = greatest(sale_items.returned_qty, excluded.returned_qty)`, sql`where exists (select 1 from sales s where s.id = x.sale_id and s.branch_id = ${n.branchId})`);
      } else if (t === "transfers") {
        await add(t, nothing, sql`where x.id > ${lo} and x.id < ${hi}`);
        await tx.execute(sql`update transfers d set status = x.status, received_by = x.received_by, received_at = x.received_at from ${populate(t, list)} x where d.id = x.id and d.to_branch = ${n.branchId} and d.status = 'sent' and x.status = 'received'`);
      } else if (t === "transfer_items") {
        await add(t, nothing, sql`where x.id > ${lo} and x.id < ${hi} and exists (select 1 from transfers s where s.id = x.transfer_id and s.from_branch = ${n.branchId})`);
        await tx.execute(sql`update transfer_items d set received_qty = x.received_qty from ${populate(t, list)} x, transfers s where d.id = x.id and s.id = d.transfer_id and s.to_branch = ${n.branchId} and x.received_qty between 0 and d.qty`);
      } else if (t === "stocktakes") {
        // بعد اعتماد الويب مانقبلش غير «اتنفذ»
        await add(t, sql`on conflict (id) do update set status = excluded.status, note = excluded.note, zero_uncounted = excluded.zero_uncounted, approved_by = coalesce(excluded.approved_by, stocktakes.approved_by), done_at = excluded.done_at
          where stocktakes.status in ('counting', 'review') or excluded.status = 'done'`);
      } else if (t === "stocktake_lines") await add(t, sql`on conflict (id) do update set qty = excluded.qty, at = excluded.at`);
      else if (t === "attendance") {
        await add(t, sql`on conflict (employee_id, day) do update set check_in = excluded.check_in, check_out = excluded.check_out, late_minutes = excluded.late_minutes, overtime_minutes = excluded.overtime_minutes, note = excluded.note`);
      } else if (t === "stock_movements") {
        const foreign = await rows(sql`select 1 from ${populate(t, list)} x where x.shelf_id not in (${own({ id: n.id, branch: n.branchId })}) limit 1`, tx);
        if (foreign.length) throw new SyncReject("movement on another branch");
        const fresh = await add(t, sql`on conflict (id) do nothing returning variant_id, shelf_id, delta, pending_id`);
        const sum = new Map<string, { v: number; s: number; d: number }>();
        for (const f of fresh as { variant_id: number; shelf_id: number; delta: number }[]) { const k = `${f.variant_id}:${f.shelf_id}`, e = sum.get(k) ?? { v: f.variant_id, s: f.shelf_id, d: 0 }; e.d += f.delta; sum.set(k, e); }
        const totals = JSON.stringify([...sum.values()].sort((a, b) => a.v - b.v || a.s - b.s));
        await tx.execute(sql`update stock st set qty = st.qty + y.d from jsonb_to_recordset(${totals}::jsonb) y(v int, s int, d int) where st.variant_id = y.v and st.shelf_id = y.s`);
        await tx.execute(sql`insert into stock select y.v, y.s, y.d from jsonb_to_recordset(${totals}::jsonb) y(v int, s int, d int) where not exists (select 1 from stock st where st.variant_id = y.v and st.shelf_id = y.s)`);
        const got = (fresh as { pending_id: number | null }[]).flatMap((f) => (f.pending_id ? [f.pending_id] : []));
        if (got.length) {
          await tx.execute(sql`update pending_moves set applied = true where id in ${got}`);
          await tx.execute(sql`update stock_movements m set purchase_id = p.purchase_id from pending_moves p where p.id = m.pending_id and m.pending_id in ${got}`);
        }
      } else await add(t, nothing);
    }
    await tx.update(nodes).set({ lastSeen: new Date(), waiting: Math.max(0, Math.floor(Number(waiting) || 0)) }).where(eq(nodes.id, n.id));
  });
}
export { SyncReject };

/* ============ جهاز الفرع ============ */
export type SyncStatus = { at: string | null; ok: boolean; error: string; waiting: number; booting: number | null };
async function callServer<T>(node: { server: string; token?: string }, op: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${node.server}/api/sync/${op}`, { method: "POST", headers: { "content-type": "application/json", ...(node.token ? { authorization: `Bearer ${node.token}` } : {}) }, body: JSON.stringify({ protocol: PROTOCOL, ...(body as object) }), signal: AbortSignal.timeout(60_000), redirect: "error" });
  } catch { throw new UserError("مفيش اتصال بالويب"); }
  const r = await res.json().catch(() => null);
  if (!res.ok || !r) throw new UserError(r?.error ?? `الويب رد بخطأ ${res.status}`);
  return r as T;
}

export function cleanServer(input: string) {
  let u: URL;
  try { u = new URL(/^https?:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`); } catch { throw new UserError("رابط الويب مش صحيح"); }
  if (u.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(u.hostname)) throw new UserError("رابط الويب لازم يبدأ بـ https");
  return u.origin;
}
/** ربط جهاز جديد فاضي بفرع. التحميل بيكمل من مكانه لو النت قطع. */
export async function link(server: string, code: string) {
  const origin = cleanServer(server);
  if (await getState("node")) throw new UserError("الجهاز ده مربوط بالفعل");
  const p = await callServer<{ id: number; name: string; branchId: number; branch: string; token: string; canBackup: boolean }>({ server: origin }, "pair", { code });
  await db.transaction(async (tx) => {
    await setState("node", { id: p.id, branchId: p.branchId, branch: p.branch, server: origin, token: p.token, canBackup: p.canBackup } satisfies LinkedNode, tx);
    await setState("boot", { i: 0, offset: 0 }, tx);
    // الجهاز لازم يبدأ نضيف: الفرع الافتراضي والأدوار بتيجي من الويب
    await tx.execute(sql`truncate branches, roles, colors, sizes, settings cascade`);
    for (const t of SERIAL) await tx.execute(sql`select setval(pg_get_serial_sequence(${t}, 'id'), ${p.id * RANGE}, true)`);
  });
  forgetNode();
}

export async function wipeDevice() {
  await db.transaction(async (tx) => {
    const all = await rows<{ t: string }>(sql`select tablename t from pg_tables where schemaname = 'public'`, tx);
    await tx.execute(sql`truncate ${sql.join(all.map((x) => id(x.t)), sql`, `)} restart identity`);
    await tx.execute(sql`insert into branches (name) values ('الفرع الرئيسي')`);
  });
  forgetNode();
}

/**
 * اسم أو كود اتنقل من صف لصف على الويب (مثلًا رفين اتبدلوا): الصف القديم عندنا لسه ماسكه، فبنفضّيه مؤقتًا
 * وتعديله بيوصل بعده. من غير كده المزامنة تقف على «مكرر» ومابتكملش.
 */
const HELD: Record<string, { by: string[]; clear: string; nullable?: boolean }[]> = {
  branches: [{ by: ["name"], clear: "name" }], roles: [{ by: ["name"], clear: "name" }, { by: ["key"], clear: "key" }], users: [{ by: ["username"], clear: "username" }, { by: ["employee_id"], clear: "employee_id", nullable: true }],
  locations: [{ by: ["name"], clear: "name" }], shelves: [{ by: ["code"], clear: "code" }, { by: ["location_id", "rack", "level", "slot"], clear: "rack" }],
  categories: [{ by: ["name"], clear: "name" }, { by: ["code"], clear: "code" }], suppliers: [{ by: ["name"], clear: "name" }, { by: ["code"], clear: "code" }],
  products: [{ by: ["name"], clear: "name" }, { by: ["code"], clear: "code" }], variants: [{ by: ["sku"], clear: "sku" }, { by: ["barcode"], clear: "barcode" }, { by: ["product_id", "size", "color"], clear: "color" }],
  colors: [{ by: ["code"], clear: "code" }], sizes: [{ by: ["code"], clear: "code" }],
};
async function release(tx: Tx, t: string, part: Row[]) {
  const pk = down.get(t)!.pk[0];
  // حضور نفس العامل في نفس اليوم اتسجل على الجهاز وعلى الويب: نسخة الويب هي المعتمدة بعد ما اتبعتلها بتاعتنا
  if (t === "attendance") await tx.execute(sql`delete from attendance d using ${populate(t, part)} x where d.employee_id = x.employee_id and d.day = x.day and d.id <> x.id`);
  for (const h of HELD[t] ?? []) await tx.execute(sql`update ${id(t)} d set ${id(h.clear)} = ${h.nullable ? sql`null` : sql`'~' || d.${id(pk)}`} from ${populate(t, part)} x where ${sql.join(h.by.map((c) => sql`d.${id(c)} = x.${id(c)}`), sql` and `)} and d.${id(pk)} <> x.${id(pk)}`);
}

async function applyDown(tx: Tx, packets: Packet[], boot = false) {
  await tx.execute(sql`set local session_replication_role = replica`); // من غير triggers ولا تكرار تسجيل
  const by = new Map<string, Row[]>();
  for (const p of packets) {
    const d = down.get(p.t);
    if (!d) continue;
    if (p.del) await tx.execute(sql`delete from ${id(p.t)} x where ${sql.join(d.pk.map((k) => sql`x.${id(k)}::text`), sql` || ':' || `)} = ${p.del}`);
    else if (p.r) by.set(p.t, [...(by.get(p.t) ?? []), p.r]);
  }
  for (const d of DOWN) {
    const list = by.get(d.t);
    if (!list) continue;
    if (d.t === "customers") await freePhones(tx, list, true);
    for (let i = 0; i < list.length; i += 500) {
      const part = list.slice(i, i + 500);
      if (!boot) await release(tx, d.t, part);
      const cols = Object.keys(part[0]).filter((c) => !d.pk.includes(c));
      await tx.execute(sql`insert into ${id(d.t)} select * from ${populate(d.t, part)} on conflict (${sql.join(d.pk.map(id), sql`, `)}) do ${cols.length ? sql`update set ${sql.join(cols.map((c) => sql`${id(c)} = excluded.${id(c)}`), sql`, `)}` : sql`nothing`}`);
    }
  }
  // حركة اتسجلت على الويب لحظة ربط الجهاز: الرصيد = مجموع الحركات دايمًا
  const moved = [...new Set((by.get("stock_movements") ?? []).map((r) => r.variant_id as number))];
  if (moved.length && !boot) await tx.execute(sql`insert into stock select variant_id, shelf_id, greatest(0, sum(delta))::int from stock_movements where variant_id in ${moved} group by 1, 2 on conflict (variant_id, shelf_id) do update set qty = excluded.qty`);
  await tx.execute(sql`set local session_replication_role = origin`);
}

/** بضاعة وصلت من الويب وجرد اتعتمد من الويب: الجهاز ينفذهم على رصيده */
async function applyIncoming(node: LinkedNode) {
  const list = await db.select().from(pendingMoves).where(and(eq(pendingMoves.applied, false), sql`not exists (select 1 from ${stockMovements} m where m.pending_id = ${pendingMoves.id})`)).orderBy(pendingMoves.id).limit(2000);
  for (let i = 0; i < list.length; i += 200) await db.transaction(async (tx) => {
    for (const m of list.slice(i, i + 200)) {
      await moveStock(tx, { variantId: m.variantId, shelfId: m.shelfId, delta: m.delta, type: m.type, userId: m.userId, note: m.note, pendingId: m.id }, true);
      await tx.update(pendingMoves).set({ applied: true }).where(eq(pendingMoves.id, m.id));
    }
  });
  for (const s of await rows<{ id: number }>(sql`select id from stocktakes where status = 'approved' and branch_id = ${node.branchId}`)) await db.transaction((tx) => applyStocktake(tx, s.id));
}

export async function waitingCount() {
  const cur = (await getState<Cursor>("pushed")) ?? { x: "0", s: 0 };
  return (await rows<{ n: number }>(sql`select count(distinct tbl || pk)::int n from changes where (xid, seq) > (${cur.x}::xid8, ${cur.s}::bigint) and tbl in ${UP}`))[0].n;
}

let running: Promise<SyncStatus> | null = null;
export function syncNow(): Promise<SyncStatus> { return (running ??= run().finally(() => { running = null; })); }
async function run(): Promise<SyncStatus> {
  const prev = await getState<SyncStatus>("sync");
  const save = async (s: SyncStatus) => { await setState("sync", s); return s; };
  const node = await thisNode();
  if (!node) return { at: null, ok: true, error: "", waiting: 0, booting: null };
  try {
    let boot = await getState<{ i: number; offset: number } | null>("boot");
    while (boot) {
      const r: PullReply = await callServer(node, "pull", { boot, cursor: (await getState<Cursor>("pulled")) ?? undefined });
      await db.transaction(async (tx) => { await applyDown(tx, r.rows, true); await setState("pulled", r.cursor, tx); await setState("boot", r.boot, tx); });
      boot = r.boot;
      await save({ at: null, ok: true, error: "", waiting: 0, booting: boot ? Math.round((boot.i / DOWN.length) * 100) : null });
      if (!boot) await db.transaction(async (tx) => {
        await tx.execute(sql`set local session_replication_role = replica`);
        await tx.execute(sql`insert into nodes (id, branch_id, name, active) values (${node.id}, ${node.branchId}, ${node.branch}, true) on conflict (id) do update set active = true`);
        await tx.execute(sql`insert into stock select variant_id, shelf_id, sum(delta)::int from stock_movements group by 1, 2 having sum(delta) >= 0 on conflict (variant_id, shelf_id) do update set qty = excluded.qty`);
      });
    }
    await pushAll(node);
    for (let more = true; more; ) {
      const r: PullReply = await callServer(node, "pull", { cursor: await getState<Cursor>("pulled") });
      await db.transaction(async (tx) => { if (r.rows.length) await applyDown(tx, r.rows); await setState("pulled", r.cursor, tx); });
      if (r.canBackup !== node.canBackup) { node.canBackup = r.canBackup; await setState("node", node); }
      more = r.more;
    }
    await applyIncoming(node);
    await pushAll(node);
    await db.execute(sql`delete from changes where at < now() - interval '3 days' and (xid, seq) <= (${((await getState<Cursor>("pushed")) ?? { x: "0" }).x}::xid8, 0::bigint)`);
    return await save({ at: new Date().toISOString(), ok: true, error: "", waiting: await waitingCount(), booting: null });
  } catch (e) {
    if (!(e instanceof UserError)) console.error("sync:", e);
    return save({ at: prev?.at ?? null, ok: false, error: e instanceof UserError ? e.message : "المزامنة وقفت بسبب خطأ. هتتعاد لوحدها", waiting: await waitingCount().catch(() => 0), booting: prev?.booting ?? null });
  }
}
async function pushAll(node: LinkedNode) {
  for (let again = true; again; ) {
    const cur = (await getState<Cursor>("pushed")) ?? { x: "0", s: 0 }, log = await readLog(db, cur, UP, 600), last = log.at(-1), packets = await loadRows(db, log, UP);
    // حتى لو مفيش جديد بنبعت، عشان الويب يعرف إن الجهاز شغال
    await callServer(node, "push", { rows: packets, waiting: log.length === 600 ? await waitingCount() : 0 });
    if (last) await setState("pushed", { x: last.x, s: last.s });
    again = log.length === 600;
  }
}
