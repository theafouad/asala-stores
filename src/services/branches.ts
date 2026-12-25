import { cookies } from "next/headers";
import { asc, eq } from "drizzle-orm";
import { cache } from "react";
import { db } from "@/db";
import { branches } from "@/db/schema";
import type { CurrentUser } from "@/lib/permissions";
import { thisNode } from "./nodes";

export const allBranches = cache(() => db.select().from(branches).where(eq(branches.active, true)).orderBy(asc(branches.id)));
export const BRANCH_COOKIE = "asala_branch";
/** الفرع اللي المستخدم شغال عليه: فرعه الثابت، أو اللي اختاره لو مسموح له بكل الفروع */
export async function workBranch(u: CurrentUser) {
  const list = await allBranches(), node = await thisNode(), fixed = node?.branchId ?? u.branchId;
  const chosen = Number((await cookies()).get(BRANCH_COOKIE)?.value);
  const current = list.find((b) => b.id === fixed) ?? (fixed ? undefined : list.find((b) => b.id === chosen) ?? list.find((b) => b.kind === "shop") ?? list[0]);
  return { current, list, fixed: !!fixed };
}
