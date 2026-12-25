import { revalidatePath } from "next/cache";
import { getUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { gunzipSync } from "node:zlib";
import { UserError } from "@/lib/form";
import { readXlsx, XlsxError, type Cell, type SheetData } from "@/lib/xlsx";
import { importWorkbook, SHEETS } from "@/services/import";
import { saveLegacy } from "@/services/legacy";

export const maxDuration = 300;
const MAX = 4_000_000; // حد Vercel لحجم الطلب 4.5 ميجا
const fail = (error: string, status = 400) => Response.json({ error }, { status });

function fromJson(d: { sheets?: { key: string; rows: Record<string, Cell>[] }[] }): SheetData[] {
  if (!Array.isArray(d?.sheets)) throw new UserError("طلب غير صالح");
  return d.sheets.flatMap((s) => {
    const def = SHEETS.find((x) => x.key === s.key);
    if (!def || !Array.isArray(s.rows)) return [];
    return [{ name: def.name, rows: new Map<number, Cell[]>([[1, def.columns.map((c) => c.title)], ...s.rows.map((r, i) => [i + 2, def.columns.map((c) => r[c.key] ?? null)] as [number, Cell[]])]) }];
  });
}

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
    const q = new URL(req.url).searchParams, apply = q.get("apply") === "1", kind = q.get("kind");
    // محوّل Access بيبعت نفس الشيت القياسي كـ JSON مضغوط
    const data = kind ? JSON.parse(gunzipSync(bytes, { maxOutputLength: 200_000_000 }).toString()) : null;
    if (kind === "legacy") {
      if (!can(user, "analytics.view")) return fail("مش من صلاحياتك", 403);
      return Response.json({ saved: await saveLegacy(user, data.rows, !!data.last) });
    }
    const report = await importWorkbook(user, kind ? fromJson(data) : readXlsx(bytes), apply);
    const saved = apply && !report.errors.length;
    if (saved) revalidatePath("/", "layout");
    return Response.json({ ...report, saved, errorCount: report.errors.length, warningCount: report.warnings.length, errors: report.errors.slice(0, 200), warnings: report.warnings.slice(0, 100) });
  } catch (e) {
    if (e instanceof XlsxError || e instanceof UserError) return fail(e.message);
    console.error("import failed:", e);
    return fail("حصل خطأ ومفيش حاجة اتحفظت. جرّب تاني", 500);
  }
}
