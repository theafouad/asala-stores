import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/db";
import { roles, sessions, users } from "@/db/schema";
import { thisNode } from "@/services/nodes";
import { ALL_PERMISSIONS, can, CLOUD_ONLY, type CurrentUser, type Permission } from "./permissions";

const COOKIE = "asala_session";
const DAYS = 14;
const sha = (t: string) => createHash("sha256").update(t).digest("hex");

export async function startSession(userId: number) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + DAYS * 864e5);
  await db.insert(sessions).values({ tokenHash: sha(token), userId, expiresAt });
  const secure = (await headers()).get("x-forwarded-proto")?.startsWith("https") ?? false;
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: secure || !!process.env.VERCEL, path: "/", expires: expiresAt });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await db.delete(sessions).where(eq(sessions.tokenHash, sha(token)));
  jar.delete(COOKIE);
}

/** استعلام واحد لكل طلب، ومتخزن طول الطلب */
export const getUser = cache(async (): Promise<CurrentUser | null> => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [u] = await db
    .select({
      id: users.id, name: users.name, username: users.username, roleId: users.roleId, employeeId: users.employeeId, branchId: users.branchId,
      roleKey: roles.key, roleName: roles.name, permissions: roles.permissions,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .innerJoin(roles, eq(roles.id, users.roleId))
    .where(and(eq(sessions.tokenHash, sha(token)), gt(sessions.expiresAt, new Date()), eq(users.active, true)));
  if (!u) return null;
  const all = u.roleKey === "owner" ? ALL_PERMISSIONS : (u.permissions as Permission[]), node = await thisNode();
  if (!node) return { ...u, permissions: all };
  return { ...u, branchId: node.branchId, permissions: all.filter((p) => !CLOUD_ONLY.includes(p)) };
});

export async function requireUser() {
  return (await getUser()) ?? redirect("/login");
}
/** يكفي أي صلاحية من المذكورين */
export async function requirePerm(...perms: Permission[]) {
  const u = await requireUser();
  if (!perms.some((p) => can(u, p))) redirect("/denied");
  return u;
}
