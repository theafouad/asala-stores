import { and, eq, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import Link from "next/link";
import { logout } from "@/actions/auth";
import { ColorProvider, MobileNav, Nav, Toaster, type NavGroup } from "@/components/client";
import { Logo } from "@/components/logo";
import { DeviceStatus } from "@/components/device";
import { ShiftTimer } from "@/components/shift-timer";
import { db, rows } from "@/db";
import { colors, leaves, transfers } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { isDesktop } from "@/lib/config";
import { getSettings } from "@/services/core";
import { getState, thisNode } from "@/services/nodes";
import type { SyncStatus } from "@/services/sync";
import type { BackupStatus } from "@/services/worker";
import { can, type Permission } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  const node = await thisNode();
  if (node && (await getState("boot"))) redirect("/setup");
  const [pending, palette, settings, since, coming, sync, backup] = await Promise.all([can(u, "hr.manage") ? db.$count(leaves, eq(leaves.status, "pending")) : 0, db.select().from(colors), getSettings(),
    u.employeeId ? rows<{ t: number }>(sql`select (extract(epoch from check_in) * 1000)::float8 t from attendance where employee_id = ${u.employeeId} and check_out is null and check_in > now() - interval '18 hours' order by id desc limit 1`) : [],
    can(u, "stock.manage") ? db.$count(transfers, and(eq(transfers.status, "sent"), node ?? u.branchId ? eq(transfers.toBranch, (node?.branchId ?? u.branchId)!) : undefined)) : 0,
    node ? getState<SyncStatus>("sync") : null, isDesktop() ? getState<BackupStatus>("backup") : null]);
  const all: [string, [string, string, Permission[], number?][]][] = [
    ["البيع", [["/", "الصفحة الرئيسية", ["analytics.view"]], ["/pos", "بيع جديد", ["pos.sell"]], ["/sales", "الفواتير", ["sales.view", "pos.sell"]], ["/customers", "العملاء", ["customers.manage"]], ["/discounts", "الخصومات", ["discounts.manage"]]]],
    ["المخزن", [["/products", "المنتجات", ["products.view"]], ["/shelves", "خريطة الرفوف", ["products.view"]], ["/stock", "الأرصدة", ["products.view"]], ["/stocktakes", "الجرد", ["stocktake.count", "stocktake.approve"]], ["/transfers", "تحويل بين الفروع", ["stock.manage"], coming], ["/movements", "حركة المخزن", ["stock.manage"]], ["/coding", "التكويد", ["products.manage"]]]],
    ["المشتريات", [["/suppliers", "الموردين", ["suppliers.manage"]], ["/purchases", "فواتير الشراء", ["suppliers.manage"]]]],
    ["العمال", [["/attendance", "الحضور والانصراف", ["hr.manage", "attendance.mark"]], ["/leaves", "الإجازات", ["hr.manage"], pending], ["/payroll", "المرتبات", ["payroll.manage"]], ["/employees", "بيانات العمال", ["hr.manage"]]]],
    ["الإدارة", [["/analytics", "التحليلات", ["analytics.view"]], ["/branches", "الفروع والأجهزة", ["branches.manage"]], ["/users", "المستخدمين والصلاحيات", ["users.manage"]], ["/audit", "سجل العمليات", ["audit.view"]], ["/import", "رفع بيانات", ["data.import"]], ["/backup", "النسخ الاحتياطي", ["backup.manage"]], ["/settings", "الإعدادات", ["settings.manage"]]]],
  ];
  const groups: NavGroup[] = all.map(([title, links]) => ({ title, links: links.filter((l) => l[2].some((p) => can(u, p))).map(([href, label, , count]) => ({ href, label, count })) })).filter((g) => g.links.length);
  const me = (
    <div className="mt-2 border-t border-[#ffffff26] pt-2">
      <ShiftTimer hours={settings.hours} since={since[0]?.t ?? null} />
      {isDesktop() && <DeviceStatus branch={node?.branch ?? null} sync={sync} backup={backup ? { ok: backup.ok, at: backup.at } : null} />}
      <div className="mt-1 border-t border-[#ffffff26] px-3 pt-2">
      <Link href="/me" className="block font-medium hover:underline">{u.name}</Link>
      <div className="flex items-center justify-between text-[.87rem] text-[#d9b9c8]"><span>{u.roleName}</span>
        <form action={logout}><button className="underline hover:text-white">خروج</button></form></div></div>
    </div>
  );
  return (
    <div className="lg:flex">
      <MobileNav groups={groups} footer={me} />
      <aside className="no-print sticky top-0 z-10 hidden h-dvh w-60 flex-none bg-wine-deep text-white lg:block">
        <div className="flex h-full flex-col px-2 py-3">
          <Link href="/" className="mb-2 self-center"><Logo className="w-24" /></Link>
          <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-color:#ffffff40_transparent] [scrollbar-width:thin]"><Nav groups={groups} /></div>
          <div className="flex-none">{me}</div>
        </div>
        <span className="lace-side" />
      </aside>
      <main className="print-plain mx-auto w-full max-w-[86rem] min-w-0 flex-1 px-4 py-5 lg:px-9 lg:py-7"><ColorProvider map={Object.fromEntries(palette.flatMap((c) => (c.hex ? [[c.name, c.hex]] : [])))}>{children}</ColorProvider></main>
      <Toaster />
    </div>
  );
}
