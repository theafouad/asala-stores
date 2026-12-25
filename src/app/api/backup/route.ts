import { getUser } from "@/lib/auth";
import { desktopConfig } from "@/lib/config";
import { UserError } from "@/lib/form";
import { today } from "@/lib/format";
import { can } from "@/lib/permissions";
import { exportFile, openBackup } from "@/services/backup";
import { authNode } from "@/services/sync";

export const maxDuration = 300;
const file = (b: Buffer) => {
  let at = 0; // على أجزاء، عشان حد Vercel لحجم الرد الواحد
  return new Response(new ReadableStream({ pull(c) { if (at >= b.length) return c.close(); c.enqueue(new Uint8Array(b.subarray(at, (at += 262_144)))); } }), {
    headers: { "content-type": "application/octet-stream", "content-disposition": `attachment; filename="asala-backup-${today()}.asala"`, "cache-control": "no-store" },
  });
};
/** الجهاز المحدد كجهاز نسخ احتياطي */
export async function GET(req: Request) {
  const n = await authNode(req.headers.get("authorization"));
  return n?.canBackup ? file(await exportFile(null, "")) : new Response("غير مسموح", { status: 403 });
}
/** تنزيل نسخة من الشاشة، ومعاها كلمة سر اختيارية */
export async function POST(req: Request) {
  const u = await getUser(), origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== (req.headers.get("x-forwarded-host") ?? req.headers.get("host"))) return new Response("طلب مرفوض", { status: 403 });
  if (!u || !can(u, "backup.manage")) return new Response("مش من صلاحياتك", { status: 403 });
  try {
    const fd = await req.formData(), name = String(fd.get("name") ?? ""), dir = desktopConfig()?.backupDir;
    return file(await exportFile(name && dir ? await openBackup(dir, name) : null, String(fd.get("password") ?? "").slice(0, 200)));
  } catch (e) {
    if (e instanceof UserError) return new Response(e.message, { status: 400 });
    throw e;
  }
}
