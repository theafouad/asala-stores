import { desc, ilike, or } from "drizzle-orm";
import type { Metadata } from "next";
import { AutoSubmit } from "@/components/client";
import { one, Page, Pager, pageOf, Panel, Table, type Search } from "@/components/ui";
import { db } from "@/db";
import { auditLog } from "@/db/schema";
import { requirePerm } from "@/lib/auth";
import { dateTime } from "@/lib/format";

export const metadata: Metadata = { title: "سجل العمليات" };
const SIZE = 60;
export default async function Audit({ searchParams }: { searchParams: Search }) {
  await requirePerm("audit.view");
  const sp = await searchParams, q = one(sp.q), page = pageOf(sp.page), like = `%${q.replace(/[%_\\]/g, "")}%`;
  const list = await db.select().from(auditLog).where(q ? or(ilike(auditLog.userName, like), ilike(auditLog.action, like), ilike(auditLog.details, like)) : undefined).orderBy(desc(auditLog.id)).limit(SIZE + 1).offset((page - 1) * SIZE);
  return (
    <Page title="سجل العمليات" note="كل تعديل حساس بيتسجل هنا، ومحدش يقدر يمسحه من النظام. البيع والحضور اليومي ليهم شاشاتهم.">
      <Panel><AutoSubmit className="p-4"><input type="search" name="q" defaultValue={q} className="input max-w-72" aria-label="بحث" placeholder="مستخدم أو عملية" /></AutoSubmit>
        <Table head={["الوقت", "المستخدم", "العملية", "التفاصيل"]} empty="مفيش عمليات بالبحث ده" count={list.length}>{list.slice(0, SIZE).map((a) => <tr key={a.id}><td className="n">{dateTime(a.createdAt)}</td><td>{a.userName}</td><td>{a.action}</td><td>{a.details}</td></tr>)}</Table>
        <Pager page={page} more={list.length > SIZE} params={{ q }} path="/audit" /></Panel>
    </Page>
  );
}
