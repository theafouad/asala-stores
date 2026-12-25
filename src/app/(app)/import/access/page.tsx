import type { Metadata } from "next";
import { Page } from "@/components/ui";
import { db } from "@/db";
import { colors, sizes } from "@/db/schema";
import { requirePerm } from "@/lib/auth";
import { getSettings } from "@/services/core";
import { AccessImport } from "./form";

export const metadata: Metadata = { title: "نقل من Softmagic" };
export default async function AccessPage() {
  await requirePerm("data.import");
  const [c, z, s] = await Promise.all([db.select({ n: colors.name }).from(colors), db.select({ n: sizes.name }).from(sizes), getSettings()]);
  return (
    <Page title="نقل من Softmagic" note="أو أي برنامج قاعدته Access. الملف بيتقرا على جهازك هنا، والبيانات اللي تختارها بس هي اللي بتتبعت.">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        {s.demo && <p className="rounded-md bg-warn-soft px-4 py-3 text-warn">النظام لسه عليه بيانات الديمو. امسحها الأول من «الإعدادات»، لأن المسح بعد النقل هيمسح بياناتك معاها.</p>}
        <AccessImport colors={c.map((x) => x.n)} sizes={z.map((x) => x.n)} />
      </div>
    </Page>
  );
}
