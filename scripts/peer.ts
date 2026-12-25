/** جهاز فرع وهمي للاختبار: عملية مستقلة بقاعدة بياناتها، وبتاخد أوامر من test-sync */
import path from "node:path";
async function main() {
  const { sql } = await import("drizzle-orm");
  const { db, rows } = await import("@/db");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  await migrate(db as never, { migrationsFolder: "drizzle" });
  const sync = await import("@/services/sync"), sales = await import("@/services/sales"), st = await import("@/services/stocktake"), tr = await import("@/services/transfers"), cu = await import("@/services/customers"), hr = await import("@/services/hr"), bk = await import("@/services/backup");
  const { customers } = await import("@/db/schema");
  const ops: Record<string, (...a: never[]) => unknown> = {
    link: sync.link, sync: sync.syncNow, waiting: sync.waitingCount, wipe: sync.wipeDevice,
    sale: sales.createSale, refund: sales.returnItems, open: st.openStocktake, count: st.countItem, submit: st.submitStocktake, approve: st.approveStocktake, diffs: st.stocktakeDiffs,
    send: tr.sendTransfer, receive: tr.receiveTransfer, collect: cu.collect, checkIn: (id: number) => hr.checkIn(id),
    customer: async (name: string, phone: string) => (await db.insert(customers).values({ name, phone }).returning())[0].id,
    sql: (q: string) => rows(sql.raw(q)), backup: (dir: string) => bk.backupTo(dir, "manual", path.join(dir, "mirror")),
  };
  process.on("message", async (m: { n: number; op: string; args: never[] }) => {
    try { process.send!({ n: m.n, ok: (await ops[m.op](...m.args)) ?? null }); } catch (e) { process.send!({ n: m.n, error: (e as Error).message }); }
  });
  process.send!({ ready: true });
}
main().catch((e) => { console.error(e); process.exit(1); });
