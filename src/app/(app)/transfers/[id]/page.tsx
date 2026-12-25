import { sql } from "drizzle-orm";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { receive } from "@/actions/ops";
import { ActionForm, PrintButton } from "@/components/client";
import { Color, Field, idOf, Page, Panel, Table, Tag } from "@/components/ui";
import { rows } from "@/db";
import { requirePerm } from "@/lib/auth";
import { dateTime, docNo } from "@/lib/format";
import { ownsBranch, thisNode } from "@/services/nodes";

export const metadata: Metadata = { title: "تحويل" };
export default async function Transfer({ params }: { params: Promise<{ id: string }> }) {
  const u = await requirePerm("stock.manage"), id = idOf((await params).id), only = (await thisNode())?.branchId ?? u.branchId;
  const [[t], items] = await Promise.all([
    rows<{ from: string; to: string; from_branch: number; to_branch: number; status: string; note: string; at: number; by: string | null; got_by: string | null; got_at: number | null }>(sql`select f.name as "from", b.name as "to", t.from_branch, t.to_branch, t.status, t.note, (extract(epoch from t.created_at) * 1000)::float8 at, u.name as by, r.name got_by, (extract(epoch from t.received_at) * 1000)::float8 got_at from transfers t join branches f on f.id = t.from_branch join branches b on b.id = t.to_branch left join users u on u.id = t.created_by left join users r on r.id = t.received_by where t.id = ${id}`),
    rows<{ id: number; sku: string; name: string; size: string; color: string; qty: number; got: number | null }>(sql`select i.id, v.sku, p.name, v.size, v.color, i.qty, i.received_qty got from transfer_items i join variants v on v.id = i.variant_id join products p on p.id = v.product_id where i.transfer_id = ${id} order by p.name, v.id`),
  ]);
  if (!t || (only && only !== t.from_branch && only !== t.to_branch)) notFound();
  const open = t.status === "sent", can = open && (!only || only === t.to_branch) && (await ownsBranch(t.to_branch));
  const shelves = can ? await rows<{ id: number; code: string; location: string }>(sql`select sh.id, sh.code, l.name as location from shelves sh join locations l on l.id = sh.location_id where l.branch_id = ${t.to_branch} order by l.sell_priority, sh.rack, sh.level, sh.slot`) : [];
  const table = <Table head={["كود الصنف", "الصنف", "المقاس", "اللون", "المبعوت", "المستلم"]} empty="" count={items.length}>{items.map((i) => <tr key={i.id}><td className="n" dir="ltr" style={{ textAlign: "right" }}>{i.sku}</td><td>{i.name}</td><td>{i.size}</td><td><Color name={i.color} /></td><td className="n">{i.qty}</td><td className="n">{can ? <input name={`r${i.id}`} className="input n w-24" inputMode="numeric" required defaultValue={i.qty} aria-label={`المستلم من ${i.name} ${i.size} ${i.color}`} /> : i.got === null ? "" : <>{i.got} {i.got < i.qty && <Tag tone="bad">ناقص {i.qty - i.got}</Tag>}</>}</td></tr>)}</Table>;
  return (
    <Page title={`تحويل ${docNo(id)}`} note={`${t.from} إلى ${t.to}، ${dateTime(new Date(t.at))}${t.by ? `، بعته ${t.by}` : ""}`} actions={<><Tag tone={open ? "warn" : "good"}>{open ? "في الطريق" : `استلمه ${t.got_by ?? ""} ${t.got_at ? dateTime(new Date(t.got_at)) : ""}`}</Tag><PrintButton className="btn btn-2">طباعة</PrintButton></>}>
      <h1 className="mb-3 hidden print:block">تحويل {docNo(id)}: {t.from} إلى {t.to}</h1>
      {t.note && <p className="panel mb-4 px-4 py-3">{t.note}</p>}
      {can ? <ActionForm action={receive.bind(null, id, t.to_branch)} submit="استلام التحويل" stay><Panel title="راجع الكميات اللي وصلت">{table}</Panel><div className="max-w-xs"><Field label="هتتحط على رف"><select name="shelfId" className="input" required defaultValue={shelves.length === 1 ? shelves[0].id : ""}><option value="">{shelves.length ? "اختار الرف" : "الفرع مفيهوش رفوف. أضفها من خريطة الرفوف"}</option>{shelves.map((s) => <option key={s.id} value={s.id}>{s.location} {s.code}</option>)}</select></Field></div></ActionForm>
        : <Panel>{table}</Panel>}
      {open && !can && <p className="mt-3 text-muted">{t.to} هيستلمه من عنده.</p>}
    </Page>
  );
}
