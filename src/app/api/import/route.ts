import { revalidatePath } from "next/cache";
import { getUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { readXlsx, XlsxError } from "@/lib/xlsx";
import { importWorkbook } from "@/services/import";

export const maxDuration = 120;
const MAX = 4_000_000; // حد Vercel لحجم الطلب 4.5 ميجا
const fail = (error: string, status = 400) => Response.json({ error }, { status });

/** POST = مراجعة من غير حفظ، و ?apply=1 = مراجعة تاني ثم حفظ */
export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== (req.headers.get("x-forwarded-host") ?? req.headers.get("host"))) return fail("طلب مرفوض", 403);
  const user = await getUser();
  if (!user) return fail("انتهت الجلسة. سجّل الدخول تاني", 401);
  if (!can(user, "data.import")) return fail("مش من صلاحياتك", 403);
  if (Number(req.headers.get("content-length") ?? 0) > MAX) return fail("الملف أكبر من 4 ميجا. قسّمه على أكتر من ملف", 413);
  try {
    const bytes = new Uint8Array(await req.arrayBuffer());
    if (bytes.length > MAX) return fail("الملف أكبر من 4 ميجا. قسّمه على أكتر من ملف", 413);
    const apply = new URL(req.url).searchParams.get("apply") === "1", report = await importWorkbook(user, readXlsx(bytes), apply);
    const saved = apply && !report.errors.length;
    if (saved) revalidatePath("/", "layout");
    return Response.json({ ...report, saved, errorCount: report.errors.length, warningCount: report.warnings.length, errors: report.errors.slice(0, 200), warnings: report.warnings.slice(0, 100) });
  } catch (e) {
    if (e instanceof XlsxError) return fail(e.message);
    console.error("import failed:", e);
    return fail("حصل خطأ ومفيش حاجة اتحفظت. جرّب تاني", 500);
  }
}
