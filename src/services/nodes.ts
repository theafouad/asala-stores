import { and, eq, sql } from "drizzle-orm";
import { db, rows, type Conn } from "@/db";
import { branches, localState, nodes } from "@/db/schema";
import { UserError } from "@/lib/form";

/** بيانات الربط المحفوظة على جهاز الفرع. مش موجودة على الويب ولا في الوضع المستقل. */
export type LinkedNode = { id: number; branchId: number; branch: string; server: string; token: string; canBackup: boolean };
export const RANGE = 10_000_000;

const memo = globalThis as unknown as { __asalaNode?: LinkedNode | null };
export async function thisNode(conn: Conn = db): Promise<LinkedNode | null> {
  if (!process.env.ASALA_DESKTOP) return null;
  if (memo.__asalaNode === undefined) {
    const [row] = await conn.select().from(localState).where(eq(localState.key, "node"));
    memo.__asalaNode = (row?.value as LinkedNode) ?? null;
  }
  return memo.__asalaNode;
}
export const forgetNode = () => { memo.__asalaNode = undefined; };
export async function getState<T>(key: string, conn: Conn = db): Promise<T | null> {
  const [row] = await conn.select().from(localState).where(eq(localState.key, key));
  return (row?.value as T) ?? null;
}
export async function setState(key: string, value: unknown, conn: Conn = db) {
  if (value === null) return void (await conn.delete(localState).where(eq(localState.key, key)));
  await conn.insert(localState).values({ key, value }).onConflictDoUpdate({ target: localState.key, set: { value: sql`excluded.value` } });
}

/** رقم الجهاز صاحب رصيد كل رف. 0 = الويب أو الوضع المستقل */
export async function shelfOwners(shelfIds: number[], conn: Conn) {
  const list = shelfIds.length ? await rows<{ id: number; branch: number; node: number }>(sql`
    select sh.id, l.branch_id branch, coalesce(n.id, 0) node from shelves sh join locations l on l.id = sh.location_id left join nodes n on n.branch_id = l.branch_id and n.active where sh.id in ${[...new Set(shelfIds)]}`, conn) : [];
  return new Map(list.map((x) => [x.id, x]));
}
export async function branchOwner(branchId: number, conn: Conn = db) {
  const [b] = await conn.select({ name: branches.name, node: nodes.id }).from(branches).leftJoin(nodes, and(eq(nodes.branchId, branches.id), eq(nodes.active, true))).where(eq(branches.id, branchId));
  return b ? { name: b.name, node: b.node ?? 0 } : null;
}
export async function ownsBranch(branchId: number, conn: Conn = db) {
  const b = await branchOwner(branchId, conn);
  return !!b && b.node === ((await thisNode(conn))?.id ?? 0);
}
/** أي عملية بتغير رصيد فرع لازم تتعمل من الطرف اللي بيملك الفرع */
export async function assertOwns(branchId: number, conn: Conn) {
  const b = await branchOwner(branchId, conn), me = (await thisNode(conn))?.id ?? 0;
  if (!b) throw new UserError("الفرع مش موجود");
  if (b.node !== me) throw new UserError(me ? `الجهاز ده مربوط بفرع تاني، ومايقدرش يغير رصيد ${b.name}` : `${b.name} شغال بجهاز الديسكتوب بتاعه. اعمل العملية دي من الجهاز`);
}
