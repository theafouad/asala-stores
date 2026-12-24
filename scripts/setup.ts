/** تجهيز قاعدة البيانات: الجداول + أول بيانات. آمن يتشغل أكتر من مرة، وبيشتغل تلقائي مع كل رفع على Vercel. */
import fs from "node:fs";

for (const f of [".env.local", ".env"]) if (fs.existsSync(f)) process.loadEnvFile(f);
// الـ migration محتاج اتصال مباشر مش عن طريق الـ pooler (Neon بيوفره بالاسم ده)
if (process.env.DATABASE_URL && process.env.DATABASE_URL_UNPOOLED) process.env.DATABASE_URL = process.env.DATABASE_URL_UNPOOLED;

function stop(msg: string): never {
  console.error(`\n✖ ${msg}\n`);
  process.exit(1);
}

async function main() {
  const { VERCEL, DATABASE_URL, SEED_DEMO, DEMO_PASSWORD, ADMIN_USERNAME, ADMIN_PASSWORD } = process.env;
  if (VERCEL && !DATABASE_URL) stop("DATABASE_URL مش موجود. اربط قاعدة Neon بالمشروع من Storage وارفع تاني (راجع docs/02-الرفع-على-Vercel.md)");
  const { db } = await import("@/db");
  const { users, roles } = await import("@/db/schema");
  const { sql, eq } = await import("drizzle-orm");
  const { seedDemo, seedRoles, DEMO_USERS } = await import("@/db/seed");

  if (DATABASE_URL) {
    const { Client } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    const client = new Client({ connectionString: DATABASE_URL });
    await client.connect();
    await client.query("select pg_advisory_lock(727272)"); // رفعتين في نفس الوقت مايتخانقوش
    try {
      await migrate(drizzle(client), { migrationsFolder: "drizzle" });
      await firstData();
    } finally {
      await client.end();
    }
  } else {
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    await migrate(db as never, { migrationsFolder: "drizzle" });
    await firstData();
    await (db as unknown as { $client: { close(): Promise<void> } }).$client.close();
  }

  async function firstData() {
    if (await db.$count(users)) return console.log("✔ قاعدة البيانات جاهزة ومحدّثة");
    const demo = SEED_DEMO === "1" || (!VERCEL && !ADMIN_PASSWORD);
    if (demo) {
      if (VERCEL && (DEMO_PASSWORD ?? "").length < 8) stop("حط DEMO_PASSWORD (8 حروف على الأقل) في Environment Variables، لأن الموقع هيبقى مفتوح على الإنترنت");
      const password = DEMO_PASSWORD || "asala123";
      await seedDemo(db, password);
      await db.execute(sql`analyze`);
      console.log(`✔ بيانات الديمو جاهزة. الحسابات: ${DEMO_USERS.map((u) => u[0]).join(", ")}${VERCEL ? "" : `، كلمة السر: ${password}`}`);
    } else {
      if (!ADMIN_USERNAME || !/^[a-z0-9._-]{3,}$/.test(ADMIN_USERNAME) || (ADMIN_PASSWORD ?? "").length < 8)
        stop("حدد ADMIN_USERNAME (حروف إنجليزي صغيرة) و ADMIN_PASSWORD (8 حروف على الأقل) لحساب المالك، أو SEED_DEMO=1 للتجربة");
      const { hashPassword } = await import("@/lib/password");
      const passwordHash = await hashPassword(ADMIN_PASSWORD!);
      await db.transaction(async (tx) => {
        await seedRoles(tx);
        const [owner] = await tx.select().from(roles).where(eq(roles.key, "owner"));
        await tx.insert(users).values({ username: ADMIN_USERNAME, name: "الحاج وائل عبدالله", passwordHash, roleId: owner.id });
      });
      console.log(`✔ حساب المالك جاهز: ${ADMIN_USERNAME}`);
    }
  }
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
