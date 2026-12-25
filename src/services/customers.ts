import { sql } from "drizzle-orm";
import { db, rows, type Conn } from "@/db";
import { customerEntries } from "@/db/schema";
import { UserError } from "@/lib/form";
import { egp } from "@/lib/format";
import { audit, type Actor } from "./core";
import { thisNode } from "./nodes";

export async function customerBalance(id: number, conn: Conn = db) {
  return (await rows<{ b: number }>(sql`select coalesce(sum(amount), 0)::float8 b from customer_entries where customer_id = ${id}`, conn))[0].b;
}
export async function collect(user: Actor & { branchId?: number | null }, id: number, amount: number, method: "cash" | "card" | "instapay" | "wallet", note: string) {
  await db.transaction(async (tx) => {
    const [c] = await rows<{ name: string }>(sql`select name from customers where id = ${id} for update`, tx);
    if (!c) throw new UserError("العميل مش موجود");
    const b = await customerBalance(id, tx);
    if (amount > b) throw new UserError(b > 0 ? `العميل عليه ${egp(b)} بس` : "العميل مش عليه حاجة");
    await tx.insert(customerEntries).values({ customerId: id, type: "payment", amount: -amount, method, note, userId: user.id, branchId: (await thisNode(tx))?.branchId ?? user.branchId ?? null });
    await audit(tx, user, "تحصيل من عميل", `${c.name}: ${egp(amount)}`);
  });
}
