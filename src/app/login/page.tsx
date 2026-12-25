import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { login } from "@/actions/auth";
import { ActionForm } from "@/components/client";
import { Logo } from "@/components/logo";
import { Field } from "@/components/ui";
import { isDesktop } from "@/lib/config";
import { needsSetup } from "@/services/desktop";
import { getState } from "@/services/nodes";
import { getUser } from "@/lib/auth";

export const metadata: Metadata = { title: "تسجيل الدخول" };

export const dynamic = "force-dynamic";
export default async function Login() {
  if (await needsSetup() || (isDesktop() && (await getState("boot")))) redirect("/setup");
  if (await getUser()) redirect("/");
  return (
    <main className="grid min-h-dvh content-start md:grid-cols-[1fr_minmax(24rem,34rem)] md:content-stretch">
      <div className="relative bg-wine-deep text-white" style={{ "--lace": "#430f28" } as React.CSSProperties}>
        <div className="flex h-full flex-col items-center justify-center px-6 py-9 text-center md:px-14">
          <Logo large className="w-[min(15rem,70vw)] md:w-full md:max-w-[34rem]" />
          <p className="mt-4 text-lg md:mt-8 md:text-xl text-[#ecd9e2]">البيع والمخزن والعمال في مكان واحد</p>
        </div>
        <span className="lace-side max-md:hidden" />
        <div className="lace-bottom absolute inset-x-0 -bottom-[9px] md:hidden" />
      </div>
      <div className="flex flex-col justify-center px-6 py-12 md:px-14">
        <h1 className="mb-5">تسجيل الدخول</h1>
        <ActionForm action={login} submit="دخول" stay>
          <Field label="اسم الدخول"><input name="username" className="input" dir="ltr" autoComplete="username" autoCapitalize="none" required /></Field>
          <Field label="كلمة السر"><input name="password" type="password" className="input" dir="ltr" autoComplete="current-password" required /></Field>
        </ActionForm>
        {!process.env.VERCEL && !isDesktop() && !process.env.DATABASE_URL && (
          <div className="mt-8 border-t border-line pt-4 text-muted">
            <p>حسابات التجربة على جهازك، كلمة السر لكلهم <b dir="ltr" className="text-ink">asala123</b></p>
            <ul className="mt-1 grid grid-cols-2 gap-x-4">{[["wael", "المالك"], ["mohaseb", "المحاسب"], ["cashier", "كاشير"], ["makhzan", "أمين مخزن"]].map(([u, r]) => <li key={u}><b dir="ltr" className="text-ink">{u}</b> {r}</li>)}</ul>
          </div>
        )}
      </div>
    </main>
  );
}
