"use server";
import { and, eq, gt, lt, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { loginAttempts, sessions, users } from "@/db/schema";
import { run, type Result } from "@/lib/action";
import { endSession, startSession } from "@/lib/auth";
import { UserError } from "@/lib/form";
import { hashPassword, verifyPassword } from "@/lib/password";
import { audit } from "@/services/core";

// بصمة وهمية عشان وقت الرد ما يكشفش هل المستخدم موجود ولا لأ
const DUMMY = `${"0".repeat(32)}:${"0".repeat(64)}`;

export async function login(fd: FormData): Promise<Result> {
  const username = String(fd.get("username") ?? "").trim().toLowerCase().slice(0, 60);
  const password = String(fd.get("password") ?? "").slice(0, 200);
  if (!username || !password) return { ok: false, error: "اكتب اسم الدخول وكلمة السر" };
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
  const since = new Date(Date.now() - 15 * 60_000);
  const keys = [[`u:${username}|${ip}`, 8], [`ip:${ip}`, 40]] as const;
  try {
    for (const [key, max] of keys) {
      if ((await db.$count(loginAttempts, and(eq(loginAttempts.key, key), gt(loginAttempts.at, since)))) >= max)
        return { ok: false, error: "محاولات كتير غلط. استنى ربع ساعة وجرّب تاني" };
    }
    const [u] = await db.select().from(users).where(eq(users.username, username));
    const good = await verifyPassword(password, u?.passwordHash ?? DUMMY);
    if (!u || !good || !u.active) {
      await db.insert(loginAttempts).values(keys.map(([key]) => ({ key })));
      return { ok: false, error: "اسم الدخول أو كلمة السر غلط" };
    }
    await db.delete(loginAttempts).where(sql`${loginAttempts.key} = ${keys[0][0]} or ${loginAttempts.at} < ${since}`);
    await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
    await startSession(u.id);
    await audit(db, u, "دخول");
    return { ok: true, href: "/" };
  } catch (e) {
    console.error("login failed:", e);
    return { ok: false, error: "قاعدة البيانات مش متاحة دلوقتي. جرّب بعد شوية" };
  }
}

export async function logout() {
  await endSession();
  redirect("/login");
}

export async function changePassword(fd: FormData) {
  return run(null, async (user) => {
    const next = String(fd.get("next") ?? "");
    if (next.length < 8 || next.length > 200) throw new UserError("كلمة السر الجديدة 8 حروف على الأقل");
    const [u] = await db.select().from(users).where(eq(users.id, user.id));
    if (!(await verifyPassword(String(fd.get("current") ?? "").slice(0, 200), u.passwordHash))) throw new UserError("كلمة السر الحالية غلط");
    await db.update(users).set({ passwordHash: await hashPassword(next) }).where(eq(users.id, u.id));
    await db.delete(sessions).where(eq(sessions.userId, u.id));
    await startSession(u.id);
    return "كلمة السر اتغيرت، وأي جهاز تاني خرج من الحساب";
  });
}
