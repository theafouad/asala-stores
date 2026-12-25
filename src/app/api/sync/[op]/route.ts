import { and, eq, gt } from "drizzle-orm";
import { db } from "@/db";
import { loginAttempts } from "@/db/schema";
import { isDesktop } from "@/lib/config";
import { UserError } from "@/lib/form";
import { authNode, pair, PROTOCOL, pull, push, SyncReject } from "@/services/sync";

export const maxDuration = 120;
const fail = (error: string, status = 400) => Response.json({ error }, { status });

export async function POST(req: Request, { params }: { params: Promise<{ op: string }> }) {
  const { op } = await params;
  if (isDesktop() && !process.env.ASALA_HUB) return fail("الجهاز ده مش سيرفر ويب", 404);
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return fail("طلب غير صالح");
  try {
    if (op === "pair") {
      const key = `pair:${req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local"}`;
      if ((await db.$count(loginAttempts, and(eq(loginAttempts.key, key), gt(loginAttempts.at, new Date(Date.now() - 15 * 60_000))))) >= 15) return fail("محاولات كتير. استنى ربع ساعة", 429);
      await db.insert(loginAttempts).values({ key });
      return Response.json(await pair(String(body.code ?? ""), body.protocol));
    }
    const n = await authNode(req.headers.get("authorization"));
    if (!n) return fail("الجهاز ده مابقاش مربوط بالويب. اربطه من جديد من شاشة «الفروع والأجهزة»", 401);
    if (body.protocol !== PROTOCOL) return fail("إصدار التطبيق مختلف عن الويب. نزّل آخر إصدار", 409);
    if (op === "pull") return Response.json(await pull(n, body));
    if (op === "push") { await push(n, body.rows, body.waiting); return Response.json({ ok: true }); }
    return fail("غير موجود", 404);
  } catch (e) {
    if (e instanceof UserError) return fail(e.message);
    if (e instanceof SyncReject) { console.error("sync rejected:", e.message); return fail(`الويب رفض بيانات مش تبع الفرع (${e.message})`, 422); }
    console.error("sync failed:", e);
    return fail("حصل خطأ في الويب أثناء المزامنة", 500);
  }
}
