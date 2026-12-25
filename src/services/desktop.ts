import path from "node:path";
import { createRequire } from "node:module";
import { db } from "@/db";
import { roles, users } from "@/db/schema";
import { DEFAULT_ROLES } from "@/lib/permissions";
import { startWorker } from "./worker";

/** أول حاجة تطبيق الويندوز بيعملها: تحديث الجداول، وبعدها المزامنة والنسخ في الخلفية */
export async function prepareDesktop() {
  const req = createRequire(path.join(process.cwd(), "package.json"));
  const { migrate } = req("drizzle-orm/pglite/migrator") as typeof import("drizzle-orm/pglite/migrator");
  await migrate(db as never, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  if (!process.env.ASALA_NO_WORKER) startWorker();
  console.log("asala-ready");
}
export const needsSetup = async () => !!process.env.ASALA_DESKTOP && !(await db.$count(users));
export const ensureRoles = async () => { if (!(await db.$count(roles))) await db.insert(roles).values(DEFAULT_ROLES); };
