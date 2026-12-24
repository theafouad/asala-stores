import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/client";
import { idOf, Page } from "@/components/ui";
import { db } from "@/db";
import { products, variants } from "@/db/schema";
import { requirePerm } from "@/lib/auth";
import { ean13Bits } from "@/lib/barcode";
import { egp } from "@/lib/format";

export const metadata: Metadata = { title: "باركود" };

export default async function Labels({ params }: { params: Promise<{ id: string }> }) {
  await requirePerm("products.view");
  const id = idOf((await params).id);
  const [p] = await db.select().from(products).where(eq(products.id, id));
  if (!p) notFound();
  const vs = (await db.select().from(variants).where(eq(variants.productId, id)).orderBy(variants.id)).filter((v) => v.active);
  return (
    <Page title={`باركود ${p.name}`} note="ملصق واحد لكل مقاس ولون. حدد عدد النسخ من شاشة الطباعة." actions={<PrintButton>طباعة</PrintButton>}>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-2">
        {vs.map((v) => { const bits = ean13Bits(v.barcode); return (
          <div key={v.id} className="break-inside-avoid border border-line bg-white p-2 text-center text-[.8rem] text-black">
            <p className="font-medium">{p.name}</p><p>{v.size}، {v.color}</p>
            {bits && <svg viewBox="0 0 113 40" className="mx-auto w-full" shapeRendering="crispEdges" aria-hidden>{[...bits].map((b, i) => b === "1" && <rect key={i} x={i + 11} width="1" height="40" />)}</svg>}
            <p dir="ltr" className="n">{v.barcode}</p><p dir="ltr" className="n font-medium">{v.sku}</p><p className="n font-semibold">{egp(p.price)}</p>
          </div>); })}
      </div>
    </Page>
  );
}
