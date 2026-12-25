import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { setupAlone, setupLink } from "@/actions/ops";
import { ActionForm, AutoRefresh, Toaster } from "@/components/client";
import { Logo } from "@/components/logo";
import { RestoreForm } from "@/components/restore-form";
import { Field } from "@/components/ui";
import { needsSetup } from "@/services/desktop";
import { getState, thisNode } from "@/services/nodes";
import type { SyncStatus } from "@/services/sync";

export const metadata: Metadata = { title: "تجهيز الجهاز" };
export const dynamic = "force-dynamic";
export default async function Setup() {
  const node = await thisNode(), boot = node ? await getState("boot") : null, sync = await getState<SyncStatus>("sync");
  if (!boot && !(await needsSetup())) redirect("/login");
  return (
    <main className="mx-auto grid max-w-4xl gap-6 px-5 py-8">
      <Logo className="mx-auto w-44" />
      {boot ? (
        <section className="panel p-6 text-center"><h1>بيحمّل بيانات {node!.branch}</h1><p className="mt-2 text-muted">سيب التطبيق مفتوح والنت شغال. لو النت قطع هيكمل من مكانه.</p>
          <div className="mx-auto my-5 h-2 max-w-md overflow-hidden rounded-full bg-line"><div className="h-full bg-wine" style={{ width: `${sync?.booting ?? 3}%` }} /></div>{sync && !sync.ok && <p className="text-bad">{sync.error}. بيجرب تاني لوحده.</p>}<AutoRefresh seconds={2} /></section>
      ) : <>
        <h1 className="text-center">الجهاز ده هيشتغل إزاي؟</h1>
        <div className="grid items-start gap-5 md:grid-cols-2">
          <section className="panel p-5"><h2>جهاز فرع مربوط بالويب</h2><p className="my-2 text-muted">بيبيع ويجرد من غير نت، ويزامن مع الويب لوحده. كود الربط من الويب: «الفروع والأجهزة» ثم «إضافة جهاز».</p>
            <ActionForm action={setupLink} submit="ربط الجهاز"><Field label="رابط الويب"><input name="server" className="input" dir="ltr" required placeholder="asala-stores.vercel.app" /></Field><Field label="كود الربط"><input name="code" className="input n text-lg tracking-widest" dir="ltr" required autoComplete="off" placeholder="XXXXX-XXXXX" /></Field></ActionForm></section>
          <section className="panel p-5"><h2>جهاز مستقل من غير ويب</h2><p className="my-2 text-muted">النظام كله على الجهاز ده لوحده. اعمل حساب المالك.</p>
            <ActionForm action={setupAlone} submit="بدء الاستخدام"><Field label="اسمك"><input name="name" className="input" required /></Field><Field label="اسم الدخول" hint="حروف إنجليزي وأرقام"><input name="username" className="input" dir="ltr" required autoComplete="username" /></Field><Field label="كلمة السر" hint="8 حروف على الأقل"><input name="password" type="password" className="input" dir="ltr" required minLength={8} autoComplete="new-password" /></Field></ActionForm></section>
        </div>
        <details className="panel p-5"><summary className="font-medium">عندي نسخة احتياطية عايز أرجعها على الجهاز ده</summary><div className="mt-4"><RestoreForm fresh /></div></details></>}
      <Toaster />
    </main>
  );
}
