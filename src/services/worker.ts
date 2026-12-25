/** شغل الخلفية في تطبيق الويندوز: المزامنة والنسخ الاحتياطي. الويب مابيشغلش الملف ده. */
import fs from "node:fs/promises";
import path from "node:path";
import { db } from "@/db";
import { desktopConfig } from "@/lib/config";
import { backupTo } from "./backup";
import { getState, setState, thisNode } from "./nodes";
import { syncNow } from "./sync";

export type BackupStatus = { at: string; ok: boolean; error: string; ms: number; bytes: number; mirrorError: string; cloudAt?: string };
export async function backupNow(label: "auto" | "manual" | "close") {
  const c = desktopConfig();
  if (!c?.backupDir) return null;
  const prev = await getState<BackupStatus>("backup");
  try {
    const r = await backupTo(c.backupDir, label, c.mirrorDir);
    const s: BackupStatus = { at: new Date().toISOString(), ok: true, error: "", ms: r.ms, bytes: r.bytes, mirrorError: r.mirrorError, cloudAt: prev?.cloudAt };
    await setState("backup", s);
    return s;
  } catch (e) {
    console.error("backup:", e);
    const s: BackupStatus = { at: prev?.at ?? "", ok: false, error: (e as Error).message, ms: 0, bytes: 0, mirrorError: "", cloudAt: prev?.cloudAt };
    await setState("backup", s).catch(() => {});
    return s;
  }
}
/** نسخة يومية من الويب على الجهاز المحدد لكده: لو حصل أي حاجة للويب، النسخة عندك */
async function cloudCopy() {
  const node = await thisNode(), c = desktopConfig(), prev = await getState<BackupStatus>("backup");
  if (!node?.canBackup || !c?.backupDir || (prev?.cloudAt && Date.now() - Date.parse(prev.cloudAt) < 20 * 3600_000)) return;
  const res = await fetch(`${node.server}/api/backup`, { headers: { authorization: `Bearer ${node.token}` }, signal: AbortSignal.timeout(280_000), redirect: "error" });
  if (!res.ok) throw new Error(`cloud backup ${res.status}`);
  const dir = path.join(c.backupDir, "web"), name = `asala-web-${new Date().toISOString().slice(0, 10)}.asala`;
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, `${name}.tmp`), Buffer.from(await res.arrayBuffer()));
  await fs.rename(path.join(dir, `${name}.tmp`), path.join(dir, name));
  for (const old of (await fs.readdir(dir)).filter((f) => /^asala-web-.*\.asala$/.test(f)).sort().slice(0, -14)) await fs.unlink(path.join(dir, old));
  await setState("backup", { ...(prev ?? { at: "", ok: true, error: "", ms: 0, bytes: 0, mirrorError: "" }), cloudAt: new Date().toISOString() });
}

const g = globalThis as unknown as { __asalaWorker?: boolean };
export function startWorker() {
  if (g.__asalaWorker) return;
  g.__asalaWorker = true;
  const loop = (name: string, ms: () => number, fn: () => Promise<unknown>, first: number) => {
    const tick = async () => { try { await fn(); } catch (e) { console.error(`${name}:`, e); } setTimeout(tick, ms()); };
    setTimeout(tick, first);
  };
  // قفل التطبيق: نسخة أخيرة ومحاولة مزامنة، وبعدها قفل قاعدة البيانات بهدوء
  const port = (process as unknown as { parentPort?: { on(e: "message", fn: (m: { data: { type: string; backup: boolean } }) => void): void } }).parentPort;
  port?.on("message", async ({ data }) => {
    if (data?.type !== "close") return;
    const wait = (p: Promise<unknown>, ms: number) => Promise.race([p.catch(() => {}), new Promise((r) => setTimeout(r, ms))]);
    if (data.backup) { await wait(backupNow("close"), 30_000); if (await thisNode()) await wait(syncNow(), 8_000); }
    await wait((db as unknown as { $client: { close(): Promise<void> } }).$client.close(), 5_000);
    process.exit(0);
  });
  loop("sync", () => 15_000, async () => { if (await thisNode()) await syncNow(); }, 2_000);
  loop("backup", () => (desktopConfig()?.backupEvery ?? 60) * 60_000, () => backupNow("auto"), 90_000);
  loop("cloud backup", () => 30 * 60_000, cloudCopy, 5 * 60_000);
}
