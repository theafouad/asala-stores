import "server-only";
import { revalidatePath } from "next/cache";
import { getUser } from "./auth";
import { UserError } from "./form";
import { can, type CurrentUser, type Permission } from "./permissions";

export type Result = { ok: true; message?: string; href?: string; id?: number } | { ok: false; error: string };

const UNIQUE: Record<string, string> = {
  users_username_unique: "اسم الدخول ده مستخدم قبل كده",
  users_employee_id_unique: "العامل ده مربوط بمستخدم تاني",
  products_name_unique: "فيه منتج بنفس الاسم",
  categories_name_unique: "القسم ده موجود",
  customers_phone_unique: "رقم التليفون ده متسجل لعميل تاني",
  categories_code_unique: "كود القسم ده مستخدم",
  colors_code_unique: "كود اللون ده مستخدم",
  colors_pkey: "اللون ده موجود",
  sizes_code_unique: "كود المقاس ده مستخدم",
  sizes_pkey: "المقاس ده موجود",
  products_code_unique: "كود الموديل ده مستخدم",
  variants_barcode_unique: "الباركود ده على صنف تاني",
  variants_sku_unique: "كود الصنف ده مستخدم",
  suppliers_name_unique: "فيه مورد بنفس الاسم",
  suppliers_code_unique: "كود المورد ده مستخدم",
  purchases_ref: "رقم الفاتورة ده متسجل للمورد قبل كده",
  shelves_code_unique: "كود الرف ده موجود",
  shelf_place: "المكان ده عليه رف بالفعل",
  locations_name_unique: "فيه مكان بنفس الاسم",
  roles_name_unique: "فيه دور بنفس الاسم",
  variant_unique: "المقاس واللون دول موجودين للمنتج",
  attendance_day: "الحضور متسجل للعامل في اليوم ده",
  holidays_pkey: "الإجازة الرسمية دي متسجلة",
  branches_name_unique: "فيه فرع بنفس الاسم",
  nodes_branch: "الفرع ده مربوط بجهاز تاني",
  payroll_paid_employee_id_month_pk: "مرتب الشهر ده اتصرف بالفعل",
};

/** كل عملية كتابة بتعدي من هنا: دخول ← صلاحية ← تنفيذ ← رسالة مفهومة */
export async function run(
  perm: Permission | Permission[] | null,
  fn: (user: CurrentUser) => Promise<Partial<Extract<Result, { ok: true }>> | string | void>,
  refresh = true,
): Promise<Result> {
  const user = await getUser();
  if (!user) return { ok: false, error: "انتهت الجلسة. سجّل الدخول تاني" };
  if (perm && ![perm].flat().some((p) => can(user, p))) return { ok: false, error: "مش من صلاحياتك" };
  try {
    const r = await fn(user);
    if (refresh) revalidatePath("/", "layout");
    return typeof r === "string" ? { ok: true, message: r } : { ...r, ok: true };
  } catch (e) {
    if (e instanceof UserError) return { ok: false, error: e.message };
    const pg = ((e as { cause?: unknown })?.cause ?? e) as { code?: string; constraint?: string };
    if (pg?.code === "23505") return { ok: false, error: UNIQUE[pg.constraint ?? ""] ?? "البيانات دي متسجلة قبل كده" };
    if (pg?.code === "23514" && pg.constraint === "qty_not_negative") return { ok: false, error: "الرصيد لا يكفي" };
    if (pg?.code === "23503") return { ok: false, error: "العنصر مرتبط ببيانات تانية أو مش موجود" };
    console.error("action failed:", e);
    return { ok: false, error: "حصل خطأ والعملية ماتسجلتش. جرّب تاني" };
  }
}
