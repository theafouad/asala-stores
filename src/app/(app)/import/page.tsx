import type { Metadata } from "next";
import Link from "next/link";
import { Page, Panel } from "@/components/ui";
import { requirePerm } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { getSettings } from "@/services/core";
import { SHEETS } from "@/services/import";
import { ImportForm } from "./form";

export const metadata: Metadata = { title: "رفع بيانات Excel" };
export default async function ImportPage() {
  const u = await requirePerm("data.import"), s = await getSettings();
  const sheets = SHEETS.filter((d) => d.needs.every((p) => can(u, p)));
  return (
    <Page title="رفع بيانات Excel" note={`شيت واحد لـ: ${sheets.map((d) => d.name).join("، ")}.`}>
      <div className="grid max-w-5xl gap-4">
        {s.demo && <p className="rounded-md bg-warn-soft px-4 py-3 text-warn">النظام لسه عليه بيانات الديمو. لو هترفع بياناتك الحقيقية، خلّي المالك يمسح الديمو الأول من «الإعدادات»، لأن المسح بعد كده هيمسح بياناتك معاه.</p>}
        <Panel title="عندك برنامج قديم زي Softmagic؟"><div className="px-4 pb-4"><p className="mb-3 text-muted">انقل الأصناف والأرصدة والعملاء والموردين والفواتير القديمة من ملف Access مباشرة.</p><Link className="btn" href="/import/access">نقل من Softmagic أو Access</Link></div></Panel>
        <Panel title="نزّل الشيت واملاه"><div className="px-4 pb-4">
          <p className="mb-3 text-muted">الشيت فيه تعليمات وقوائم اختيار جاهزة. املا اللي محتاجه بس.</p>
          <div className="flex flex-wrap gap-2"><a className="btn" href="/api/template">تنزيل شيت فاضي</a><a className="btn btn-2" href="/api/template?data=1">تنزيل الشيت ببياناتي الحالية</a></div>
          <p className="mt-3 text-[.9rem] text-muted">«بياناتي الحالية» للتعديل بالجملة: مثلًا غيّر الأسعار في Excel وارفعه تاني.</p></div></Panel>
        <ImportForm />
      </div>
    </Page>
  );
}
