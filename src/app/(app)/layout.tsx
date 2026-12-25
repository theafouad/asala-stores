import { eq } from "drizzle-orm";
import Link from "next/link";
import { logout } from "@/actions/auth";
import { ColorProvider, MobileNav, Nav, Toaster, type NavGroup } from "@/components/client";
import { Logo } from "@/components/logo";
import { db } from "@/db";
import { colors, leaves } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { can, type Permission } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  const [pending, palette] = await Promise.all([can(u, "hr.manage") ? db.$count(leaves, eq(leaves.status, "pending")) : 0, db.select().from(colors)]);
  const all: [string, [string, string, Permission[], number?][]][] = [
    ["البيع", [["/", "الصفحة الرئيسية", ["analytics.view"]], ["/pos", "بيع جديد", ["pos.sell"]], ["/sales", "الفواتير", ["sales.view", "pos.sell"]], ["/customers", "العملاء", ["customers.manage"]], ["/discounts", "الخصومات", ["discounts.manage"]]]],
    ["المخزن", [["/products", "المنتجات", ["products.view"]], ["/shelves", "خريطة الرفوف", ["products.view"]], ["/stock", "الأرصدة", ["products.view"]], ["/movements", "حركة المخزن", ["stock.manage"]], ["/coding", "التكويد", ["products.manage"]]]],
    ["المشتريات", [["/suppliers", "الموردين", ["suppliers.manage"]], ["/purchases", "فواتير الشراء", ["suppliers.manage"]]]],
    ["العمال", [["/attendance", "الحضور والانصراف", ["hr.manage"]], ["/leaves", "الإجازات", ["hr.manage"], pending], ["/payroll", "المرتبات", ["payroll.manage"]], ["/employees", "بيانات العمال", ["hr.manage"]]]],
    ["الإدارة", [["/analytics", "التحليلات", ["analytics.view"]], ["/users", "المستخدمين والصلاحيات", ["users.manage"]], ["/audit", "سجل العمليات", ["audit.view"]], ["/import", "رفع بيانات Excel", ["data.import"]], ["/settings", "الإعدادات", ["settings.manage"]]]],
  ];
  const groups: NavGroup[] = all.map(([title, links]) => ({ title, links: links.filter((l) => l[2].some((p) => can(u, p))).map(([href, label, , count]) => ({ href, label, count })) })).filter((g) => g.links.length);
  const me = (
    <div className="mt-3 border-t border-[#ffffff26] px-3 pt-3">
      <Link href="/me" className="block font-medium hover:underline">{u.name}</Link>
      <div className="flex items-center justify-between text-[.87rem] text-[#d9b9c8]"><span>{u.roleName}</span>
        <form action={logout}><button className="underline hover:text-white">خروج</button></form></div>
    </div>
  );
  return (
    <div className="lg:flex">
      <MobileNav groups={groups} footer={me} />
      <aside className="no-print sticky top-0 z-10 hidden h-dvh w-60 flex-none bg-wine-deep text-white lg:block">
        <div className="flex h-full flex-col overflow-y-auto px-2 py-3">
          <Link href="/" className="mb-2 self-center"><Logo className="w-24" /></Link>
          <Nav groups={groups} />
          <div className="mt-auto">{me}</div>
        </div>
        <span className="lace-side" />
      </aside>
      <main className="print-plain mx-auto w-full max-w-[86rem] min-w-0 flex-1 px-4 py-5 lg:px-9 lg:py-7"><ColorProvider map={Object.fromEntries(palette.flatMap((c) => (c.hex ? [[c.name, c.hex]] : [])))}>{children}</ColorProvider></main>
      <Toaster />
    </div>
  );
}
