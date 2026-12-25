import { getUser } from "@/lib/auth";
import { UserError } from "@/lib/form";
import { openFile, restore } from "@/services/backup";
import { needsSetup } from "@/services/desktop";

export const maxDuration = 300;
/** استرجاع من ملف ‎.asala: للمالك، أو لجهاز ديسكتوب جديد لسه فاضي */
export async function POST(req: Request) {
  const origin = req.headers.get("origin"), fail = (error: string, status = 400) => Response.json({ error }, { status });
  if (!origin || new URL(origin).host !== (req.headers.get("x-forwarded-host") ?? req.headers.get("host"))) return fail("طلب مرفوض", 403);
  const u = await getUser();
  if (u?.roleKey !== "owner" && !(await needsSetup())) return fail("المالك بس يقدر يسترجع نسخة", 403);
  try {
    const fd = await req.formData(), f = fd.get("file");
    if (!(f instanceof File)) return fail("اختار ملف النسخة");
    if (u && String(fd.get("confirm") ?? "").trim() !== "استرجاع") return fail("اكتب «استرجاع» للتأكيد");
    const r = await restore(openFile(Buffer.from(await f.arrayBuffer()), String(fd.get("password") ?? "")));
    return Response.json({ ok: true, rows: r.rows });
  } catch (e) {
    if (e instanceof UserError) return fail(e.message);
    console.error("restore failed:", e);
    return fail("الاسترجاع فشل، والبيانات الحالية زي ما هي", 500);
  }
}
