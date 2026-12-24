import { type SQL } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { attachDatabasePool } from "@vercel/functions";
import { createRequire } from "node:module";
import path from "node:path";
import { Pool } from "pg";
import * as schema from "./schema";

export type DB = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
export type Conn = DB | Tx;

const store = globalThis as unknown as { __asalaDb?: DB };

function connect(): DB {
  const url = process.env.DATABASE_URL;
  if (url) {
    const pool = new Pool({ connectionString: url, max: 8, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 10_000 });
    pool.on("error", (e) => console.error("db pool:", e.message));
    if (process.env.VERCEL) attachDatabasePool(pool);
    return drizzle(pool, { schema });
  }
  if (process.env.VERCEL) throw new Error("DATABASE_URL is missing. Connect a Neon database to this Vercel project.");
  // تشغيل محلي: Postgres جوه المشروع من غير تثبيت
  const req = createRequire(path.join(process.cwd(), "package.json"));
  const { PGlite } = req("@electric-sql/pglite") as typeof import("@electric-sql/pglite");
  const { drizzle: lite } = req("drizzle-orm/pglite") as typeof import("drizzle-orm/pglite");
  return lite(new PGlite(process.env.PGLITE_DIR ?? path.join(process.cwd(), ".data")), { schema }) as unknown as DB;
}

/** الاتصال بيتفتح عند أول استخدام، فالـ build مش محتاج قاعدة بيانات. */
export const db: DB = new Proxy({} as DB, {
  get(_, prop) {
    const real = (store.__asalaDb ??= connect());
    const value = Reflect.get(real, prop, real);
    return typeof value === "function" ? value.bind(real) : value;
  },
});

/** استعلام SQL مباشر. حوّل الأرقام الكبيرة لـ float8 والتواريخ لنص داخل الاستعلام. */
export async function rows<T>(query: SQL, conn: Conn = db): Promise<T[]> {
  return (await conn.execute(query)).rows as T[];
}
