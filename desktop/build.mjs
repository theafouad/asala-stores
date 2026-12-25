/** بيجهز نسخة السيرفر اللي بتشتغل جوه تطبيق الويندوز: Next standalone + قاعدة البيانات المدمجة. */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, ".."), out = path.join(here, "server"), dist = path.join(root, ".next-desktop");
fs.rmSync(dist, { recursive: true, force: true });
fs.rmSync(out, { recursive: true, force: true });
const keepTs = fs.readFileSync(path.join(root, "tsconfig.json")); // next build بيعيد كتابة الملف ده
const env = { ...process.env, ASALA_BUILD_DESKTOP: "1" };
delete env.DATABASE_URL;
execFileSync(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "build"], { cwd: root, stdio: "inherit", env });
fs.writeFileSync(path.join(root, "tsconfig.json"), keepTs);

fs.cpSync(path.join(dist, "standalone"), out, { recursive: true, dereference: true });
// التتبع التلقائي بيفوّت ملفات من فولدر السيرفر، فبننسخه كامل
fs.cpSync(path.join(dist, "server"), path.join(out, ".next-desktop/server"), { recursive: true, dereference: true, force: true, filter: (f) => !/\.(nft\.json|map)$/.test(f) });
fs.cpSync(path.join(dist, "static"), path.join(out, ".next-desktop/static"), { recursive: true });
fs.cpSync(path.join(root, "public"), path.join(out, "public"), { recursive: true });
fs.cpSync(path.join(root, "drizzle"), path.join(out, "drizzle"), { recursive: true });
// بيتحملوا وقت التشغيل مش وقت البناء، فلازم يتنسخوا كاملين
const skip = /(\.map|\.d\.ts|\.d\.cts|\.d\.mts|\.tar\.gz|\.md)$/;
for (const pkg of ["@electric-sql/pglite", "drizzle-orm"]) fs.cpSync(path.join(root, "node_modules", pkg), path.join(out, "node_modules", pkg), { recursive: true, dereference: true, filter: (f) => !skip.test(f) });
// مكتبات الصور تبع نظام التشغيل اللي بنبني عليه، ومش مستخدمة
for (const d of ["@img", "sharp"]) fs.rmSync(path.join(out, "node_modules", d), { recursive: true, force: true });
for (const f of fs.readdirSync(out)) if (/^\.env|^\.data/.test(f)) fs.rmSync(path.join(out, f), { recursive: true, force: true });
for (const f of ["server.js", "drizzle/meta/_journal.json", "node_modules/@electric-sql/pglite/dist/pglite.wasm", "node_modules/next/package.json", ".next-desktop/BUILD_ID"]) if (!fs.existsSync(path.join(out, f))) throw new Error(`ناقص: ${f}`);
console.log("✔ desktop/server جاهز");
