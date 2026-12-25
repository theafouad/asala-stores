import { sql } from "drizzle-orm";
import { db, rows } from "@/db";
import { legacySales } from "@/db/schema";
import { isDay, UserError } from "@/lib/form";
import type { Actor } from "./core";
import { audit } from "./core";

export type LegacyRow = { key: string; branch: string; no: string; day: string | null; customer: string; item: string; code: string; qty: number; total: number };
const str = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
/** أرشيف فواتير النظام القديم. نفس السطر مرتين = سطر واحد. */
export async function saveLegacy(user: Actor, list: LegacyRow[], last: boolean) {
  if (!Array.isArray(list) || list.length > 5000) throw new UserError("طلب غير صالح");
  const codes = [...new Set(list.map((r) => str(r.code, 60).toUpperCase()).filter(Boolean))];
  const ids = new Map(codes.length ? (await rows<{ id: number; k: string }>(sql`select id, upper(barcode) k from variants where upper(barcode) in ${codes} union all select id, upper(legacy_code) from variants where upper(legacy_code) in ${codes}`)).map((v) => [v.k, v.id]) : []);
  const values = list.map((r) => ({ lineKey: str(r.key, 200), branch: str(r.branch, 60), invoiceNo: str(r.no, 40), day: r.day && isDay(r.day) ? r.day : null, customer: str(r.customer, 100), item: str(r.item, 200), variantId: ids.get(str(r.code, 60).toUpperCase()) ?? null, qty: Math.round(Number(r.qty) || 0), total: Math.min(2e9, Math.max(-2e9, Math.round((Number(r.total) || 0) * 100))) }));
  let saved = 0;
  for (let i = 0; i < values.length; i += 1000) saved += (await db.insert(legacySales).values(values.slice(i, i + 1000)).onConflictDoNothing().returning({ id: legacySales.id })).length;
  if (last) await audit(db, user, "أرشيف النظام القديم", `${await db.$count(legacySales)} سطر`);
  return saved;
}
