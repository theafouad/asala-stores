import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { gunzip as gunzipCb, gzip as gzipCb } from "node:zlib";
import { unzipSync, zipSync } from "fflate";
import { sql } from "drizzle-orm";
import { db, rows, type Conn } from "@/db";
import { UserError } from "@/lib/form";
import { RANGE, thisNode } from "./nodes";

/**
 * نسخ احتياطي بالبصمة: كل جدول بيتقسم أجزاء ثابتة، وكل جزء بيتخزن باسم بصمته.
 * الجزء اللي ماتغيرش موجود بالفعل فمابيتكتبش تاني: النسخة الجديدة بتاخد ثواني ومساحة صغيرة،
 * وكل نسخة لوحدها كاملة وتقدر ترجع لها.
 */
const gzip = promisify(gzipCb), gunzip = promisify(gunzipCb);
export const FORMAT = 1;
/** مرتبة: الأب قبل الابن. الجلسات وسجل المزامنة مابيتنسخوش */
export const TABLES = [
  "branches", "roles", "employees", "users", "categories", "colors", "sizes", "suppliers", "products", "variants", "locations", "shelves", "stock", "customers", "discounts", "holidays", "settings",
  "sales", "sale_items", "refunds", "customer_entries", "transfers", "transfer_items", "stocktakes", "stocktake_lines", "stocktake_results", "purchases", "purchase_items", "supplier_entries",
  "nodes", "pending_moves", "stock_movements", "attendance", "leaves", "payroll_entries", "payroll_paid", "legacy_sales", "audit_log", "local_state",
] as const;
export const SKIPPED = ["sessions", "login_attempts", "changes"];
const NO_ID = new Set(["colors", "sizes", "holidays", "stock", "payroll_paid", "local_state"]);
const PART = 2000;
type Part = { h: string; n: number };
export type Manifest = { format: number; app: "asala"; at: string; migrations: number; node: number | null; label: string; tables: Record<string, Part[]>; root: string };
export type Info = { name: string; at: string; rows: number; sales: number; size: number; label: string; ok: boolean };
const id = (n: string) => sql.identifier(n);
const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const migrationsNow = async (c: Conn = db) => (await rows<{ n: number }>(sql`select count(*)::int n from drizzle.__drizzle_migrations`, c))[0].n;

type Sink = { has(h: string): Promise<boolean> | boolean; put(h: string, gz: Buffer): Promise<void> | void };
/** لقطة واحدة متسقة: اللي بيتباع أثناء النسخ مابيخربش النسخة */
async function snapshot(sink: Sink, label: string): Promise<Manifest> {
  return db.transaction(async (tx) => {
    const tables: Manifest["tables"] = {};
    for (const t of TABLES) {
      const parts: Part[] = [];
      const save = async (body: string | null, n: number) => {
        if (!body) return;
        const h = sha(body);
        parts.push({ h, n });
        if (!(await sink.has(h))) await sink.put(h, await gzip(body, { level: 5 }));
      };
      if (NO_ID.has(t)) {
        for (let off = 0; ; off += PART * 5) {
          const [r] = await rows<{ b: string | null; n: number }>(sql`select string_agg(j, E'\n') b, count(*)::int n from (select to_jsonb(x)::text j from ${id(t)} x order by 1 limit ${PART * 5} offset ${off}) y`, tx);
          await save(r.b, r.n);
          if (r.n < PART * 5) break;
        }
      } else {
        const groups = await rows<{ g: number }>(sql`select distinct id / ${sql.raw(String(PART))} g from ${id(t)} order by 1`, tx);
        for (const { g } of groups) {
          const [r] = await rows<{ b: string; n: number }>(sql`select string_agg(to_jsonb(x)::text, E'\n' order by id) b, count(*)::int n from ${id(t)} x where id between ${g * PART} and ${g * PART + PART - 1}`, tx);
          await save(r.b, r.n);
        }
      }
      tables[t] = parts;
    }
    const at = new Date().toISOString();
    return { format: FORMAT, app: "asala" as const, at, migrations: await migrationsNow(tx), node: (await thisNode(tx))?.id ?? null, label, tables, root: sha(JSON.stringify(tables)) };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}

/* ---------- فولدر النسخ على الجهاز ---------- */
const chunk = (dir: string, h: string) => path.join(dir, "data", h.slice(0, 2), `${h}.gz`);
const exists = (p: string) => fs.access(p).then(() => true, () => false);
async function writeSafe(file: string, data: Buffer | string) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${randomBytes(4).toString("hex")}.tmp`, f = await fs.open(tmp, "w");
  try { await f.writeFile(data); await f.sync(); } finally { await f.close(); }
  await fs.rename(tmp, file); // الملف يظهر كامل أو مايظهرش
}
const nameOf = (at: string) => at.replace(/[:.]/g, "-");
export async function listBackups(dir: string): Promise<{ name: string; m: Manifest }[]> {
  const names = (await fs.readdir(path.join(dir, "snapshots")).catch(() => [] as string[])).filter((n) => n.endsWith(".json")).sort().reverse(), out = [];
  for (const n of names) {
    try { const m = JSON.parse(await fs.readFile(path.join(dir, "snapshots", n), "utf8")) as Manifest; if (m.app === "asala") out.push({ name: n.slice(0, -5), m }); } catch { /* ملف تالف بيتساب */ }
  }
  return out;
}
const countOf = (m: Manifest, t?: string) => Object.entries(m.tables).filter(([k]) => !t || k === t).reduce((s, [, p]) => s + p.reduce((a, x) => a + x.n, 0), 0);

let busy: Promise<unknown> = Promise.resolve();
/** عملية واحدة في المرة: نسخ أو تنضيف أو استرجاع */
function serial<T>(fn: () => Promise<T>): Promise<T> { const p = busy.then(fn, fn); busy = p.catch(() => {}); return p; }

export const backupTo = (dir: string, label: string, mirror = "") => serial(async () => {
  if (!dir) throw new UserError("اختار فولدر النسخ الاحتياطي");
  const t0 = Date.now(), seen = new Set<string>();
  let added = 0, bytes = 0;
  const [last] = await listBackups(dir);
  const m = await snapshot({
    has: async (h) => seen.has(h) || (seen.add(h), exists(chunk(dir, h))),
    put: async (h, gz) => { await writeSafe(chunk(dir, h), gz); added++; bytes += gz.length; },
  }, label);
  // مفيش أي تغيير من آخر نسخة تلقائية: مانعملش نسخة مكررة
  const same = label === "auto" && last?.m.root === m.root, name = same ? last.name : nameOf(m.at);
  if (!same) await writeSafe(path.join(dir, "snapshots", `${name}.json`), JSON.stringify(m));
  let mirrorError = "";
  if (mirror) await copyTo(dir, mirror, name).catch((e) => { mirrorError = (e as Error).message; });
  await prune(dir).catch((e) => console.error("backup prune:", e));
  return { name, same, added, bytes, ms: Date.now() - t0, rows: countOf(m), mirrorError };
});

/** نسخة تانية على فلاشة أو فولدر Google Drive: بيتنقل الناقص بس */
async function copyTo(dir: string, mirror: string, name: string) {
  const text = await fs.readFile(path.join(dir, "snapshots", `${name}.json`), "utf8"), m = JSON.parse(text) as Manifest;
  for (const p of Object.values(m.tables).flat()) if (!(await exists(chunk(mirror, p.h)))) await writeSafe(chunk(mirror, p.h), await fs.readFile(chunk(dir, p.h)));
  await writeSafe(path.join(mirror, "snapshots", `${name}.json`), text);
  await prune(mirror);
}

/** نحتفظ بـ: كل نسخ آخر يومين، ونسخة لكل يوم لـ 30 يوم، ونسخة لكل شهر لسنة، وكل النسخ اليدوية آخر 90 يوم */
export function keep(list: { name: string; at: string; label: string }[], now = Date.now()) {
  const out = new Set<string>(), days = new Set<string>(), months = new Set<string>();
  for (const b of [...list].sort((a, c) => (a.at < c.at ? 1 : -1))) {
    const age = (now - Date.parse(b.at)) / 864e5, d = b.at.slice(0, 10), mo = b.at.slice(0, 7);
    if (!out.size || age <= 2 || (b.label !== "auto" && age <= 90)) out.add(b.name);
    if (age <= 30 && !days.has(d)) { days.add(d); out.add(b.name); }
    if (age <= 366 && !months.has(mo)) { months.add(mo); out.add(b.name); }
  }
  return out;
}
async function prune(dir: string) {
  const all = await listBackups(dir), good = keep(all.map((b) => ({ name: b.name, at: b.m.at, label: b.m.label }))), drop = all.filter((b) => !good.has(b.name));
  if (!drop.length) return;
  // لو فيه ملف نسخة مش مقروء مانمسحش أجزاء: ممكن يكون محتاجها
  const files = (await fs.readdir(path.join(dir, "snapshots"))).filter((n) => n.endsWith(".json")).length;
  for (const b of drop) await fs.unlink(path.join(dir, "snapshots", `${b.name}.json`));
  if (files !== all.length) return;
  const used = new Set(all.filter((b) => good.has(b.name)).flatMap((b) => Object.values(b.m.tables).flat().map((p) => p.h)));
  for (const h of new Set(drop.flatMap((b) => Object.values(b.m.tables).flat().map((p) => p.h)))) if (!used.has(h)) await fs.unlink(chunk(dir, h)).catch(() => {});
}

type Source = { m: Manifest; get(h: string): Promise<Buffer> };
export async function openBackup(dir: string, name: string): Promise<Source> {
  if (!/^[\w-]{10,40}$/.test(name)) throw new UserError("النسخة مش موجودة");
  const m = JSON.parse(await fs.readFile(path.join(dir, "snapshots", `${name}.json`), "utf8").catch(() => { throw new UserError("النسخة مش موجودة"); })) as Manifest;
  return { m, get: (h) => fs.readFile(chunk(dir, h)).catch(() => { throw new UserError("جزء من النسخة ناقص. جرّب نسخة تانية أو المكان الاحتياطي"); }) };
}

/* ---------- ملف واحد ‎.asala ---------- */
const MAGIC = Buffer.from("ASALAENC1");
export async function exportFile(src: Source | null, password: string): Promise<Buffer> {
  const files: Record<string, Uint8Array> = {};
  let m: Manifest;
  if (src) { m = src.m; for (const p of Object.values(m.tables).flat()) files[`data/${p.h}.gz`] ??= await src.get(p.h); }
  else m = await snapshot({ has: (h) => `data/${h}.gz` in files, put: (h, gz) => { files[`data/${h}.gz`] = gz; } }, "export");
  files["manifest.json"] = Buffer.from(JSON.stringify(m));
  const zip = Buffer.from(zipSync(files, { level: 0 }));
  if (!password) return zip;
  const salt = randomBytes(16), iv = randomBytes(12), c = createCipheriv("aes-256-gcm", scryptSync(password, salt, 32), iv);
  return Buffer.concat([MAGIC, salt, iv, c.update(zip), c.final(), c.getAuthTag()]);
}
export function openFile(buf: Buffer, password: string): Source {
  if (buf.subarray(0, MAGIC.length).equals(MAGIC)) {
    if (!password) throw new UserError("النسخة دي عليها كلمة سر. اكتبها");
    const o = MAGIC.length, d = createDecipheriv("aes-256-gcm", scryptSync(password, buf.subarray(o, o + 16), 32), buf.subarray(o + 16, o + 28));
    d.setAuthTag(buf.subarray(-16));
    try { buf = Buffer.concat([d.update(buf.subarray(o + 28, -16)), d.final()]); } catch { throw new UserError("كلمة السر غلط أو الملف تالف"); }
  }
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(buf); } catch { throw new UserError("ده مش ملف نسخة احتياطية من أصالة"); }
  const m = files["manifest.json"] && (JSON.parse(Buffer.from(files["manifest.json"]).toString()) as Manifest);
  if (m?.app !== "asala") throw new UserError("ده مش ملف نسخة احتياطية من أصالة");
  return { m, get: async (h) => { const f = files[`data/${h}.gz`]; if (!f) throw new UserError("الملف ناقص"); return Buffer.from(f); } };
}

/** مراجعة النسخة: كل جزء موجود وبصمته سليمة */
export async function verify(src: Source, each?: (t: string, lines: string[]) => Promise<void>) {
  if (src.m.format !== FORMAT || sha(JSON.stringify(src.m.tables)) !== src.m.root) throw new UserError("النسخة تالفة أو من إصدار مختلف");
  for (const t of each ? TABLES : Object.keys(src.m.tables)) for (const p of src.m.tables[t] ?? []) {
    const body = await gunzip(await src.get(p.h)).catch(() => { throw new UserError("جزء من النسخة تالف"); });
    if (sha(body) !== p.h) throw new UserError("جزء من النسخة تالف");
    if (each) await each(t, body.toString().split("\n"));
  }
}

/** استرجاع كامل في معاملة واحدة: يا كل البيانات رجعت، يا القديم زي ما هو */
export const restore = (src: Source) => serial(async () => {
  await verify(src);
  if (src.m.migrations > (await migrationsNow())) throw new UserError("النسخة من إصدار أحدث من البرنامج. حدّث البرنامج الأول");
  const current = await thisNode();
  if (current || src.m.node) throw new UserError("الجهاز المربوط بيرجع بياناته من الويب نفسه. استخدم «ربط من جديد» بدل الاسترجاع");
  await db.transaction(async (tx) => {
    const cols = new Map<string, Set<string>>();
    for (const c of await rows<{ t: string; c: string }>(sql`select table_name t, column_name c from information_schema.columns where table_schema = 'public'`, tx)) cols.set(c.t, (cols.get(c.t) ?? new Set()).add(c.c));
    await tx.execute(sql`truncate ${sql.join([...TABLES, ...SKIPPED].map(id), sql`, `)}`);
    await verify(src, async (t, lines) => {
      // عمود جديد مش في النسخة القديمة بياخد قيمته الافتراضية
      const use = Object.keys(JSON.parse(lines[0])).filter((c) => cols.get(t)?.has(c)).map(id), list = sql.join(use, sql`, `);
      for (let i = 0; i < lines.length; i += 1000) await tx.execute(sql`insert into ${id(t)} (${list}) select ${list} from jsonb_populate_recordset(null::${id(t)}, ${`[${lines.slice(i, i + 1000).join(",")}]`}::jsonb)`);
    });
    // الأجهزة المربوطة لازم تتربط من جديد: سجل المزامنة القديم مابقاش يخص البيانات دي
    await tx.execute(sql`update nodes set active = false, token_hash = null, pair_hash = null`);
    await tx.execute(sql`delete from changes`);
    for (const t of [...TABLES, "login_attempts"]) if (!NO_ID.has(t)) await tx.execute(sql`select setval(pg_get_serial_sequence(${t}, 'id'), greatest(1, (select coalesce(max(id), 0) from ${id(t)} where id < ${RANGE})), (select count(*) > 0 from ${id(t)} where id < ${RANGE}))`);
  });
  return { rows: countOf(src.m), at: src.m.at };
});

export async function backupInfo(dir: string): Promise<Info[]> {
  return (await listBackups(dir)).map(({ name, m }) => ({ name, at: m.at, rows: countOf(m), sales: countOf(m, "sales"), size: 0, label: m.label, ok: true }));
}
