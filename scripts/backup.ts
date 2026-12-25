/**
 * نسخ واسترجاع قاعدة الويب (Neon) من جهازك، لما الملف يكون أكبر من حد الرفع:
 *   npm run backup                              ينزل نسخة في الفولدر الحالي
 *   npm run restore -- ملف.asala --yes          يستبدل كل البيانات
 * كلمة السر من متغير BACKUP_PASSWORD، والقاعدة من DATABASE_URL في ‎.env.local
 */
import fs from "node:fs";
for (const f of [".env.local", ".env"]) if (fs.existsSync(f)) process.loadEnvFile(f);
if (process.env.DATABASE_URL_UNPOOLED && process.env.DATABASE_URL) process.env.DATABASE_URL = process.env.DATABASE_URL_UNPOOLED;
async function main() {
  const { exportFile, openFile, restore } = await import("@/services/backup"), [op, file] = process.argv.slice(2), password = process.env.BACKUP_PASSWORD ?? "";
  const where = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL).host : "القاعدة المحلية";
  if (op === "backup") {
    const name = `asala-backup-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.asala`;
    fs.writeFileSync(name, await exportFile(null, password));
    return console.log(`✔ ${name} من ${where}${password ? "، وعليه كلمة سر" : ""}`);
  }
  if (op !== "restore" || !file) throw new Error("استخدم backup أو restore ومعاه اسم الملف");
  const src = openFile(fs.readFileSync(file), password);
  if (!process.argv.includes("--yes")) return console.log(`النسخة بتاريخ ${src.m.at}. الاسترجاع هيمسح كل بيانات ${where}. للتأكيد زود ‎--yes`);
  const before = `asala-before-restore-${Date.now()}.asala`;
  fs.writeFileSync(before, await exportFile(null, password));
  console.log(`✔ الوضع الحالي اتحفظ في ${before}\n✔ اترجع ${(await restore(src)).rows} سجل. اربط أجهزة الفروع من جديد`);
}
main().then(() => process.exit(0), (e) => { console.error("✖", e.message); process.exit(1); });
