import { eq, sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Modal, PrintButton } from "@/components/client";
import { PrintLogo } from "@/components/logo";
import { idOf, Page, Panel, Table } from "@/components/ui";
import { db, rows } from "@/db";
import { branches, customers, sales, users } from "@/db/schema";
import { requirePerm } from "@/lib/auth";
import { dateTime, docNo, egp, PAYMENTS } from "@/lib/format";
import { can } from "@/lib/permissions";
import { allBranches } from "@/services/branches";
import { ownsBranch } from "@/services/nodes";
import { getSettings } from "@/services/core";
import { ReturnForm } from "./return-form";

export const metadata: Metadata = { title: "فاتورة" };

export default async function Sale({ params }: { params: Promise<{ id: string }> }) {
  const u = await requirePerm("sales.view", "pos.sell");
  const id = idOf((await params).id);
  const [s] = await db.select({ s: sales, customer: customers.name, seller: users.name, branch: branches.name }).from(sales).innerJoin(users, eq(users.id, sales.userId)).innerJoin(branches, eq(branches.id, sales.branchId)).leftJoin(customers, eq(customers.id, sales.customerId)).where(eq(sales.id, id));
  if (!s) notFound();
  if (!can(u, "sales.view") && s.s.userId !== u.id) redirect("/denied");
  const [items, back, shop] = await Promise.all([
    rows<{ id: number; name: string; size: string; color: string; qty: number; price: number; discount: number; returned: number }>(sql`
      select i.id, p.name, v.size, v.color, i.qty, i.price, i.discount, i.returned_qty returned from sale_items i join variants v on v.id = i.variant_id join products p on p.id = v.product_id where i.sale_id = ${id} order by i.id`),
    rows<{ id: number; amount: number; reason: string; restocked: boolean; name: string; at: number }>(sql`
      select r.id, r.amount, r.reason, r.restocked, u.name, (extract(epoch from r.created_at) * 1000)::float8 at from refunds r join users u on u.id = r.user_id where r.sale_id = ${id} order by r.id`),
    getSettings(),
  ]);
  const many = (await allBranches()).length > 1, owns = await ownsBranch(s.s.branchId);
  const left = items.filter((i) => i.returned < i.qty);
  return (
    <Page title={`فاتورة ${docNo(id)}`} actions={<>
      {can(u, "sales.return") && owns && left.length > 0 && <Modal label="عمل مرتجع" title={`مرتجع من فاتورة ${docNo(id)}`} className="btn btn-2"><ReturnForm saleId={id} items={left} /></Modal>}
      <PrintButton>طباعة</PrintButton></>}>
      <div className="flex flex-wrap items-start gap-6">
        <div className="w-full max-w-[21rem]" style={{ "--lace": "#fff" } as React.CSSProperties}>
          <article className="bg-white px-5 pt-5 pb-4 text-[.93rem]">
            <header className="mb-3 text-center"><PrintLogo className="mx-auto mb-2 w-40" /><p className="font-head text-lg font-semibold">{shop.shopName}</p>{shop.address && <p>{shop.address}</p>}{shop.phone && <p className="n">{shop.phone}</p>}</header>
            <dl className="n grid grid-cols-[auto_1fr] gap-x-3 border-y border-line py-2"><dt>فاتورة رقم</dt><dd>{docNo(id)}</dd>{many && <><dt>الفرع</dt><dd>{s.branch}</dd></>}<dt>التاريخ</dt><dd>{dateTime(s.s.createdAt)}</dd><dt>الكاشير</dt><dd>{s.seller}</dd>{s.customer && <><dt>العميل</dt><dd>{s.customer}</dd></>}</dl>
            <table className="n my-2 w-full"><tbody>{items.map((i) => <tr key={i.id} className="align-top"><td className="py-1 whitespace-normal">{i.name}<div className="text-muted">{i.size}، {i.color}، {i.qty} × {egp(i.price)}</div></td><td className="py-1 text-end">{egp(i.qty * i.price)}</td></tr>)}</tbody></table>
            <dl className="n grid grid-cols-[1fr_auto] border-t border-line pt-2">
              {s.s.discount > 0 && <><dt>المجموع</dt><dd>{egp(s.s.subtotal)}</dd><dt className="whitespace-normal">{s.s.discountName}</dt><dd>{egp(-s.s.discount)}</dd></>}
              <dt className="font-head text-lg font-semibold">الإجمالي</dt><dd className="font-head text-lg font-semibold">{egp(s.s.total)}</dd>{s.s.credit < s.s.total && <><dt>{s.s.credit > 0 ? `مدفوع ${PAYMENTS[s.s.payment]}` : "الدفع"}</dt><dd>{s.s.credit > 0 ? egp(s.s.total - s.s.credit) : PAYMENTS[s.s.payment]}</dd></>}{s.s.credit > 0 && <><dt className="font-semibold">آجل على العميل</dt><dd className="font-semibold">{egp(s.s.credit)}</dd></>}
              {s.s.refunded > 0 && <><dt>مرتجع</dt><dd>{egp(-s.s.refunded)}</dd></>}
            </dl>
            {shop.receiptNote && <p className="mt-3 text-center text-[.85rem] text-muted">{shop.receiptNote}</p>}
          </article>
          <div className="lace-bottom no-print" />
        </div>
        {back.length > 0 && <Panel title="المرتجعات" className="no-print flex-1">
          <Table head={["الوقت", "المبلغ", "السبب", "البضاعة", "سجله"]} empty="" count={back.length}>{back.map((r) => <tr key={r.id}><td className="n">{dateTime(new Date(r.at))}</td><td className="n">{egp(r.amount)}</td><td>{r.reason || "من غير سبب"}</td><td>{r.restocked ? "رجعت الرف" : "ماتباعش تاني"}</td><td>{r.name}</td></tr>)}</Table></Panel>}
      </div>
      <Link href="/sales" className="no-print mt-6 inline-block text-wine underline">كل الفواتير</Link>
    </Page>
  );
}
