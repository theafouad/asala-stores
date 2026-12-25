import { eq, sql } from "drizzle-orm";
import { rows, type Tx } from "@/db";
import { categories, colors, sizes, variants } from "@/db/schema";
import { internalBarcode } from "@/lib/barcode";
import { autoCode, autoSizeCode, clean, cleanSize, makeSku, norm, styleCode, STYLE_RE } from "@/lib/coding";
import { UserError } from "@/lib/form";

/** أرقام جديدة من عداد الجدول، عشان الكود والباركود يتكتبوا مع الصف من أول مرة */
export async function newIds(tx: Tx, table: "variants" | "products" | "suppliers" | "customers", n: number) {
  if (!n) return [];
  return (await rows<{ id: number }>(sql`select nextval(pg_get_serial_sequence(${table}, 'id'))::int id from generate_series(1, ${n}::int)`, tx)).map((r) => r.id);
}

/** اسم موحد لكل لون من القاموس، والجديد بيتضاف له بكود تلقائي */
export async function resolveColors(tx: Tx, names: string[]) {
  const all = await tx.select().from(colors), taken = new Set(all.map((c) => c.code)), known = new Map(all.map((c) => [norm(c.name), c]));
  const out = new Map<string, { name: string; code: string }>();
  for (const raw of names) {
    let c = known.get(norm(raw));
    if (!c) {
      c = { name: clean(raw), code: autoCode(raw, taken), hex: null };
      await tx.insert(colors).values(c);
      taken.add(c.code); known.set(norm(raw), c);
    }
    out.set(raw, c);
  }
  return out;
}
export async function resolveSizes(tx: Tx, names: string[]) {
  const all = await tx.select().from(sizes), taken = new Set(all.map((c) => c.code)), known = new Map(all.map((c) => [norm(c.name), c]));
  const out = new Map<string, { name: string; code: string }>();
  for (const raw of names) {
    const name = cleanSize(raw);
    let z = known.get(norm(name));
    if (!z) {
      z = { name, code: autoSizeCode(name, taken), sort: 500 };
      await tx.insert(sizes).values(z);
      taken.add(z.code); known.set(norm(name), z);
    }
    out.set(raw, z);
  }
  return out;
}

export async function createCategoryRow(tx: Tx, name: string, code?: string) {
  const taken = new Set((await tx.select({ code: categories.code }).from(categories)).map((c) => c.code));
  if (code && taken.has(code)) throw new UserError(`كود القسم ${code} مستخدم`);
  const [c] = await tx.insert(categories).values({ name: clean(name), code: code || autoCode(name, taken) }).returning();
  return c;
}

/** كود الموديل الجاي في القسم. الزيادة ذرية، فمحدش بياخد نفس الرقم. */
export async function nextStyle(tx: Tx, categoryId: number) {
  for (;;) {
    const [c] = await tx.update(categories).set({ lastNo: sql`${categories.lastNo} + 1` }).where(eq(categories.id, categoryId)).returning();
    if (!c) throw new UserError("القسم مش موجود");
    const code = styleCode(c.code, c.lastNo);
    const [used] = await rows(sql`select 1 from products where code = ${code}`, tx);
    if (!used) return code;
  }
}
export function checkStyle(code: string) {
  const c = clean(code).toUpperCase();
  if (!STYLE_RE.test(c)) throw new UserError("كود الموديل حروف إنجليزي وأرقام وشرطة بس، من 2 إلى 20 حرف");
  return c;
}

/** إضافة مقاسات × ألوان لمنتج. الموجود بيتساب زي ما هو. */
export async function addVariants(tx: Tx, product: { id: number; code: string }, sizeNames: string[], colorNames: string[]) {
  if (sizeNames.length * colorNames.length > 200) throw new UserError("عدد المقاسات × الألوان كبير. أضفهم على دفعات");
  const cs = [...new Map([...(await resolveColors(tx, colorNames)).values()].map((c) => [c.name, c])).values()];
  const zs = [...new Map([...(await resolveSizes(tx, sizeNames)).values()].map((c) => [c.name, c])).values()];
  const have = new Set((await tx.select().from(variants).where(eq(variants.productId, product.id))).map((v) => `${norm(v.size)}|${norm(v.color)}`));
  const list = cs.flatMap((c) => zs.map((z) => ({ c, z }))).filter(({ c, z }) => !have.has(`${norm(z.name)}|${norm(c.name)}`));
  const ids = await newIds(tx, "variants", list.length);
  if (list.length) await tx.insert(variants).values(list.map(({ c, z }, i) => ({ id: ids[i], productId: product.id, size: z.name, color: c.name, sku: makeSku(product.code, c.code, z.code), barcode: internalBarcode(ids[i]) })));
  return list.length;
}
