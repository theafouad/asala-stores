"use server";
/** الفروع والأجهزة، التحويلات، الجرد، المزامنة، النسخ الاحتياطي، وأول تشغيل */
import { eq, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { db } from "@/db";
import { branches, locations, nodes, users } from "@/db/schema";
import { run, type Result } from "@/lib/action";
import { startSession } from "@/lib/auth";
import { clean } from "@/lib/coding";
import { desktopConfig } from "@/lib/config";
import { int, oneOf, optInt, phone, text, UserError } from "@/lib/form";
import { docNo } from "@/lib/format";
import { hashPassword } from "@/lib/password";
import { openBackup, restore, verify } from "@/services/backup";
import { BRANCH_COOKIE } from "@/services/branches";
import { audit } from "@/services/core";
import { ensureRoles, needsSetup } from "@/services/desktop";
import { getState, thisNode } from "@/services/nodes";
import { approveStocktake, cancelStocktake, countItem, openStocktake, submitStocktake } from "@/services/stocktake";
import { link, newPairing, syncNow, waitingCount, wipeDevice } from "@/services/sync";
import { receiveTransfer, sendTransfer, type TransferInput } from "@/services/transfers";
import { backupNow } from "@/services/worker";

const ID = { min: 1, max: 2 ** 31 - 1 };

/* ---------- الفروع والأجهزة ---------- */
export async function setWorkBranch(id: number) {
  return run(null, async () => { (await cookies()).set(BRANCH_COOKIE, String(Math.floor(id)), { path: "/", sameSite: "lax", httpOnly: true, maxAge: 31536000 }); });
}
export async function saveBranch(id: number | null, fd: FormData) {
  return run("branches.manage", async (user) => {
    const v = { name: clean(text(fd, "name", "اسم الفرع", { max: 60 })), kind: oneOf(fd, "kind", "النوع", ["shop", "warehouse"] as const), phone: phone(fd), address: text(fd, "address", "العنوان", { optional: true }) };
    await db.transaction(async (tx) => {
      if (id) await tx.update(branches).set({ ...v, active: fd.get("active") === "on" }).where(eq(branches.id, id));
      else {
        const [b] = await tx.insert(branches).values(v).returning();
        const [{ n }] = (await tx.execute(sql`select coalesce(max(sell_priority), 0)::int + 1 n from locations`)).rows as { n: number }[];
        await tx.insert(locations).values({ name: v.name, branchId: b.id, sellPriority: n });
      }
      await audit(tx, user, id ? "تعديل فرع" : "إضافة فرع", v.name);
    });
    return id ? "الفرع اتحفظ" : "الفرع اتضاف. ضيف رفوفه من «خريطة الرفوف»";
  });
}
export async function createDevice(branchId: number, fd: FormData) {
  return run("branches.manage", async (user) => {
    const name = text(fd, "name", "اسم الجهاز", { max: 60 });
    const [n] = await db.insert(nodes).values({ branchId, name }).returning();
    await audit(db, user, "إضافة جهاز", name);
    return `${name} اتضاف. دوس «كود ربط» واكتبه على الجهاز`;
  });
}
export async function pairingCode(nodeId: number): Promise<Result & { code?: string }> {
  let code = "";
  const r = await run("branches.manage", async () => { code = await newPairing(nodeId); });
  return r.ok ? { ...r, code } : r;
}
export async function setBackupDevice(nodeId: number, on: boolean) {
  return run("branches.manage", async (user) => {
    if (user.roleKey !== "owner" && on) throw new UserError("المالك بس يقدر يدي جهاز نسخة كاملة من بيانات الويب");
    const [n] = await db.update(nodes).set({ canBackup: on }).where(eq(nodes.id, nodeId)).returning();
    await audit(db, user, on ? "جهاز نسخ احتياطي" : "إيقاف النسخ على جهاز", n?.name ?? "");
    return on ? "الجهاز هياخد نسخة يومية من الويب" : "النسخ على الجهاز اتوقف";
  });
}
export async function unlinkDevice(nodeId: number) {
  return run("branches.manage", async (user) => {
    const [n] = await db.update(nodes).set({ active: false, tokenHash: null, pairHash: null }).where(eq(nodes.id, nodeId)).returning();
    await audit(db, user, "فك ربط جهاز", n?.name ?? "");
    return "الجهاز اتفك، والفرع بقى يشتغل من الويب";
  });
}

/* ---------- التحويلات ---------- */
async function checkBranch(userBranch: number | null, branch: number) {
  if (userBranch && userBranch !== branch) throw new UserError("العملية دي تبع فرع تاني");
}
export async function send(input: TransferInput) {
  return run("stock.manage", async (user) => { await checkBranch(user.branchId, input?.from); const id = await sendTransfer(user, input); return { message: `تحويل ${docNo(id)} خرج من الفرع`, href: `/transfers/${id}` }; });
}
export async function receive(id: number, toBranch: number, fd: FormData) {
  return run("stock.manage", async (user) => {
    await checkBranch(user.branchId, toBranch);
    const items = [...fd.keys()].filter((k) => /^r\d+$/.test(k)).map((k) => ({ itemId: Number(k.slice(1)), qty: int(fd, k, "الكمية المستلمة") }));
    const missing = await receiveTransfer(user, id, int(fd, "shelfId", "الرف", ID), items);
    return missing ? `اتستلم، وناقص ${missing} قطعة عن المبعوت` : "التحويل اتستلم كامل";
  });
}

/* ---------- الجرد ---------- */
export async function newStocktake(fd: FormData) {
  return run("stocktake.approve", async (user) => {
    const id = await openStocktake(user, { locationId: int(fd, "locationId", "المكان", ID), byShelf: fd.get("byShelf") === "1", categoryId: optInt(fd, "categoryId", "القسم", ID), note: text(fd, "note", "الملاحظة", { optional: true }) });
    return { message: "الجرد اتفتح. ابدأوا العد", href: `/stocktakes/${id}` };
  });
}
/** من غير تحديث الصفحة: العد بيتبعت مع كل مسحة */
export async function count(id: number, i: { variantId: number; shelfId: number | null; qty: number }): Promise<Result> {
  return run(["stocktake.count", "stocktake.approve"], async (user) => { await countItem(user, id, { ...i, set: true }); }, false);
}
export async function finishCount(id: number, back: boolean) {
  return run("stocktake.approve", async (user) => { await submitStocktake(user, id, back); return back ? "رجع للعد" : "العد اتقفل. راجع الفروق"; });
}
export async function dropStocktake(id: number) {
  return run("stocktake.approve", async (user) => { await cancelStocktake(user, id); return "الجرد اتلغى، والأرصدة زي ما هي"; });
}
export async function approve(id: number, zero: boolean) {
  return run("stocktake.approve", async (user) => ((await approveStocktake(user, id, zero)) ? "الجرد اتعتمد والأرصدة اتظبطت" : "الجرد اتعتمد، وجهاز الفرع هينفذه مع أول مزامنة"));
}

/* ---------- المزامنة والنسخ ---------- */
export async function syncAction() {
  return run(null, async () => { const s = await syncNow(); if (!s.ok) throw new UserError(s.error); return "المزامنة تمت"; });
}
export async function backupAction() {
  return run("backup.manage", async () => {
    const s = await backupNow("manual");
    if (!s) throw new UserError("اختار فولدر النسخ الأول");
    if (!s.ok) throw new UserError(`النسخة ماتمتش: ${s.error}`);
    return `النسخة تمت في ${(s.ms / 1000).toFixed(1)} ثانية`;
  });
}
export async function verifyBackup(name: string) {
  return run("backup.manage", async () => { await verify(await openBackup(desktopConfig()?.backupDir ?? "", name)); return "النسخة سليمة وكاملة"; });
}
export async function restoreBackup(name: string) {
  const r = await run("backup.manage", async (user) => {
    if (user.roleKey !== "owner") throw new UserError("المالك بس يقدر يسترجع نسخة");
    const dir = desktopConfig()?.backupDir ?? "", src = await openBackup(dir, name);
    await verify(src);
    const safety = await backupNow("manual"); // نسخة من الوضع الحالي قبل أي حاجة
    if (!safety?.ok) throw new UserError("ماقدرناش ناخد نسخة من الوضع الحالي، فماسترجعناش حاجة");
    const done = await restore(src);
    return { message: `اترجع ${done.rows} سجل. ادخل من جديد`, href: "/login" };
  });
  return r;
}

/* ---------- أول تشغيل لتطبيق الويندوز ---------- */
export async function setupAlone(fd: FormData): Promise<Result> {
  try {
    if (!(await needsSetup()) || (await getState("node"))) throw new UserError("الجهاز اتجهز بالفعل");
    const username = text(fd, "username", "اسم الدخول", { max: 40 }).toLowerCase(), password = String(fd.get("password") ?? ""), name = text(fd, "name", "اسمك", { max: 100 });
    if (!/^[a-z0-9._-]{3,}$/.test(username)) throw new UserError("اسم الدخول حروف إنجليزي وأرقام بس، 3 على الأقل");
    if (password.length < 8) throw new UserError("كلمة السر 8 حروف على الأقل");
    await ensureRoles();
    const passwordHash = await hashPassword(password);
    const [u] = await db.transaction(async (tx) => {
      await tx.execute(sql`lock table users in exclusive mode`);
      if (await tx.$count(users)) throw new UserError("الجهاز اتجهز بالفعل");
      const [{ id: roleId }] = (await tx.execute(sql`select id from roles where key = 'owner'`)).rows as { id: number }[];
      return tx.insert(users).values({ username, name, passwordHash, roleId }).returning();
    });
    await startSession(u.id);
    return { ok: true, href: "/" };
  } catch (e) { if (e instanceof UserError) return { ok: false, error: e.message }; console.error(e); return { ok: false, error: "حصل خطأ. جرّب تاني" }; }
}
export async function setupLink(fd: FormData): Promise<Result> {
  try {
    if (!(await needsSetup()) || (await getState("node"))) throw new UserError("الجهاز اتجهز بالفعل");
    await link(text(fd, "server", "رابط الويب", { max: 200 }), text(fd, "code", "كود الربط", { max: 20 }));
    void syncNow();
    return { ok: true, message: "الجهاز اتربط. بيحمّل البيانات", href: "/setup" };
  } catch (e) { if (e instanceof UserError) return { ok: false, error: e.message }; console.error(e); return { ok: false, error: "حصل خطأ. جرّب تاني" }; }
}

/** تفريغ جهاز الفرع عشان يتربط من جديد. اللي لسه ماوصلش الويب بيضيع، فلازم يتأكد. */
export async function resetDevice(fd: FormData) {
  return run("backup.manage", async (user) => {
    if (!(await thisNode())) throw new UserError("الجهاز ده مش مربوط بفرع");
    if (text(fd, "confirm", "كلمة التأكيد") !== "ربط من جديد") throw new UserError("اكتب «ربط من جديد» بالظبط");
    const s = await syncNow(), left = await waitingCount();
    if (left && fd.get("force") !== "on") throw new UserError(`لسه ${left} عملية ماوصلتش الويب${s.ok ? "" : ` (${s.error})`}. زامن الأول، أو علّم على الموافقة إنها تضيع`);
    if (!(await backupNow("manual"))?.ok) throw new UserError("ماقدرناش ناخد نسخة احتياطية الأول. راجع فولدر النسخ");
    console.log("device reset by", user.name);
    await wipeDevice();
    return { message: "الجهاز فاضي. اربطه بكود جديد", href: "/setup" };
  });
}
