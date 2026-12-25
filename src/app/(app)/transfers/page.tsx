import { sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { Page, Panel, Table, Tag } from "@/components/ui";
import { rows } from "@/db";
import { requirePerm } from "@/lib/auth";
import { dateTime, docNo } from "@/lib/format";
import { thisNode } from "@/services/nodes";

export const metadata: Metadata = { title: "تحويل بين الفروع" };
export default async function Transfers() {
  const u = await requirePerm("stock.manage"), only = (await thisNode())?.branchId ?? u.branchId;
  const list = await rows<{ id: number; from: string; to: string; status: string; units: number; got: number | null; at: number; mine: boolean }>(sql`
    select t.id, f.name as "from", b.name as "to", t.status, (select sum(qty)::int from transfer_items i where i.transfer_id = t.id) units, (select sum(received_qty)::int from transfer_items i where i.transfer_id = t.id) got, (extract(epoch from t.created_at) * 1000)::float8 at, ${only ? sql`t.to_branch = ${only}` : sql`true`} mine
    from transfers t join branches f on f.id = t.from_branch join branches b on b.id = t.to_branch ${only ? sql`where ${only} in (t.from_branch, t.to_branch)` : sql``} order by (t.status = 'sent') desc, t.id desc limit 200`);
  return (
    <Page title="تحويل بين الفروع" actions={<Link className="btn" href="/transfers/new">تحويل جديد</Link>}>
      <Panel><Table head={["رقم", "الوقت", "من", "إلى", "القطع", "الحالة"]} empty="لسه مفيش تحويلات" count={list.length}>
        {list.map((t) => <tr key={t.id}><td className="n"><Link href={`/transfers/${t.id}`}>{docNo(t.id)}</Link></td><td className="n">{dateTime(new Date(t.at))}</td><td>{t.from}</td><td>{t.to}</td><td className="n">{t.units}</td><td>{t.status === "sent" ? <Tag tone="warn">{t.mine ? "مستني تستلمه" : "في الطريق"}</Tag> : <><Tag tone="good">اتستلم</Tag>{(t.got ?? 0) < t.units && <> <Tag tone="bad">ناقص {t.units - (t.got ?? 0)}</Tag></>}</>}</td></tr>)}</Table></Panel>
    </Page>
  );
}
