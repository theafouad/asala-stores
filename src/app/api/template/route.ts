import { getUser } from "@/lib/auth";
import { today } from "@/lib/format";
import { can } from "@/lib/permissions";
import { buildTemplate } from "@/services/import";

export async function GET(req: Request) {
  const user = await getUser(), data = new URL(req.url).searchParams.get("data") === "1";
  if (!user) return new Response("سجّل الدخول الأول", { status: 401 });
  if (!can(user, "data.import")) return new Response("مش من صلاحياتك", { status: 403 });
  return new Response(Buffer.from(await buildTemplate(user, data)), {
    headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename="asala-${data ? `data-${today()}` : "template"}.xlsx"`, "cache-control": "no-store" },
  });
}
