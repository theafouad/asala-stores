"use server";
import { and, eq, sql } from "drizzle-orm";
import { db, rows } from "@/db";
import { attendance, employees, holidays, leaves, payrollEntries, roles, sessions, users } from "@/db/schema";
import { run } from "@/lib/action";
import { dayField, int, isDay, money, oneOf, optDay, phone, text, timeField, UserError } from "@/lib/form";
import { egp, ENTRY_TYPES, minutes, WEEKDAYS } from "@/lib/format";
import { hashPassword } from "@/lib/password";
import { ALL_PERMISSIONS, can, type CurrentUser, type Permission } from "@/lib/permissions";
import { assertMonthOpen, checkIn, checkOut, payMonth, requestLeave, reviewLeave, setAttendance } from "@/services/hr";
import { audit, saveSettings } from "@/services/core";

const ID = { min: 1, max: 2 ** 31 - 1 };

/* ---------- العمال ---------- */
export async function saveEmployee(id: number | null, fd: FormData) {
  return run("hr.manage", async (user) => {
    const seesPay = can(user, "payroll.manage");
    const v = {
      name: text(fd, "name", "اسم العامل", { max: 100 }), phone: phone(fd), jobTitle: text(fd, "jobTitle", "الوظيفة", { max: 60 }),
      hireDate: dayField(fd, "hireDate", "تاريخ التعيين"), leftOn: optDay(fd, "leftOn", "تاريخ ترك العمل"),
      shiftStart: timeField(fd, "shiftStart", "بداية الوردية"), shiftEnd: timeField(fd, "shiftEnd", "نهاية الوردية"),
      followShop: fd.get("followShop") === "on", branchId: fd.get("branchId") ? int(fd, "branchId", "الفرع", ID) : null, weeklyOff: int(fd, "weeklyOff", "يوم الراحة", { max: 6 }), annualLeave: int(fd, "annualLeave", "رصيد الإجازات", { max: 90 }),
      ...(seesPay ? { salary: money(fd, "salary", "المرتب") } : {}),
    };
    if (v.shiftStart === v.shiftEnd) throw new UserError("بداية الوردية ونهايتها نفس الساعة");
    if (v.leftOn && v.leftOn < v.hireDate) throw new UserError("تاريخ ترك العمل قبل التعيين");
    await db.transaction(async (tx) => {
      const [old] = id ? await tx.select().from(employees).where(eq(employees.id, id)).for("update") : [];
      if (id && !old) throw new UserError("العامل مش موجود");
      if (id) await tx.update(employees).set(v).where(eq(employees.id, id));
      else await tx.insert(employees).values(v);
      const pay = old && v.salary !== undefined && old.salary !== v.salary ? `، المرتب من ${egp(old.salary)} إلى ${egp(v.salary)}` : "";
      await audit(tx, user, id ? "تعديل عامل" : "إضافة عامل", v.name + pay);
    });
    return id ? "بيانات العامل اتحفظت" : "العامل اتضاف";
  });
}

/* ---------- الحضور ---------- */
const outMessage = (r: { overtimeMinutes: number }) => `الانصراف اتسجل${r.overtimeMinutes ? `، وقت إضافي ${minutes(r.overtimeMinutes)}` : ""}`;
const inMessage = (r: { name: string; late: number }) => `حضور ${r.name} اتسجل${r.late ? `، متأخر ${minutes(r.late)}` : ""}`;
export async function markIn(employeeId: number) {
  return run(["hr.manage", "attendance.mark"], async () => inMessage(await checkIn(employeeId)));
}
export async function markOut(employeeId: number) {
  return run(["hr.manage", "attendance.mark"], async () => outMessage(await checkOut(employeeId)));
}
const mine = (u: CurrentUser) => {
  if (!u.employeeId) throw new UserError("حسابك مش مربوط بعامل. كلّم المحاسب");
  return u.employeeId;
};
export async function selfIn() {
  return run("attendance.self", async (u) => inMessage(await checkIn(mine(u))));
}
export async function selfOut() {
  return run("attendance.self", async (u) => outMessage(await checkOut(mine(u))));
}
export async function editAttendance(employeeId: number, day: string, fd: FormData) {
  return run("hr.manage", async (user) => {
    if (!isDay(day)) throw new UserError("اختار اليوم");
    await setAttendance(user, {
      employeeId, day, inAt: timeField(fd, "in", "وقت الحضور"),
      outAt: fd.get("out") ? timeField(fd, "out", "وقت الانصراف") : null, note: text(fd, "note", "الملاحظة", { optional: true }),
    });
    return "الحضور اتعدل";
  });
}
export async function clearAttendance(employeeId: number, day: string) {
  return run("hr.manage", async (user) => {
    await db.delete(attendance).where(and(eq(attendance.employeeId, employeeId), eq(attendance.day, day)));
    await audit(db, user, "مسح حضور", `عامل ${employeeId} يوم ${day}`);
    return "تسجيل اليوم اتمسح";
  });
}
export async function addHoliday(fd: FormData) {
  return run(["hr.manage", "settings.manage"], async (user) => {
    const name = text(fd, "name", "اسم الإجازة", { max: 60 }), day = dayField(fd, "day", "اليوم");
    await db.insert(holidays).values({ day, name });
    await audit(db, user, "إضافة إجازة رسمية", `${name} ${day}`);
    return "الإجازة الرسمية اتضافت";
  });
}
export async function removeHoliday(day: string) {
  return run(["hr.manage", "settings.manage"], async (user) => {
    await db.delete(holidays).where(eq(holidays.day, day));
    await audit(db, user, "إلغاء إجازة رسمية", day);
    return "الإجازة الرسمية اتلغت";
  });
}

/* ---------- الإجازات ---------- */
function leaveInput(fd: FormData, employeeId: number) {
  return {
    employeeId, type: oneOf(fd, "type", "نوع الإجازة", ["annual", "casual", "sick", "unpaid"] as const),
    from: dayField(fd, "from", "أول يوم"), to: dayField(fd, "to", "آخر يوم"), reason: text(fd, "reason", "السبب", { optional: true, max: 300 }),
  };
}
export async function addLeave(fd: FormData) {
  return run("hr.manage", async () => { const l = await requestLeave(leaveInput(fd, int(fd, "employeeId", "العامل", ID))); return `الطلب اتسجل: ${l.days} يوم. وافق عليه من القائمة`; });
}
export async function selfLeave(fd: FormData) {
  return run(null, async (u) => { const l = await requestLeave(leaveInput(fd, mine(u))); return `طلبك اتبعت: ${l.days} يوم`; });
}
export async function decideLeave(id: number, approve: boolean) {
  return run("hr.manage", async (user) => { await reviewLeave(user, id, approve); return approve ? "الإجازة اتوافق عليها" : "الطلب اترفض"; });
}
export async function cancelLeave(id: number) {
  return run(null, async (user) => {
    await db.transaction(async (tx) => {
      const [l] = await tx.select().from(leaves).where(eq(leaves.id, id)).for("update");
      const own = l && l.employeeId === user.employeeId && l.status === "pending";
      if (!l || !(own || can(user, "hr.manage"))) throw new UserError("مش من صلاحياتك");
      await tx.delete(leaves).where(eq(leaves.id, id));
      await audit(tx, user, "إلغاء إجازة", `عامل ${l.employeeId}، ${l.days} يوم من ${l.fromDay}`);
    });
    return "الإجازة اتلغت";
  });
}

/* ---------- المرتبات ---------- */
export async function addEntry(fd: FormData) {
  return run("payroll.manage", async (user) => {
    const v = {
      employeeId: int(fd, "employeeId", "العامل", ID), type: oneOf(fd, "type", "نوع البند", ["bonus", "deduction", "advance"] as const),
      amount: money(fd, "amount", "المبلغ", { min: 1 }), day: dayField(fd, "day", "التاريخ"), reason: text(fd, "reason", "السبب"),
    };
    await db.transaction(async (tx) => {
      await assertMonthOpen(tx, v.employeeId, v.day);
      await tx.insert(payrollEntries).values({ ...v, createdBy: user.id });
      const [e] = await tx.select({ name: employees.name }).from(employees).where(eq(employees.id, v.employeeId));
      if (!e) throw new UserError("العامل مش موجود");
      await audit(tx, user, `${ENTRY_TYPES[v.type]} لعامل`, `${e.name}: ${egp(v.amount)}، ${v.reason}`);
    });
    return `اتسجل البند: ${ENTRY_TYPES[v.type]} ${egp(v.amount)}`;
  });
}
export async function deleteEntry(id: number) {
  return run("payroll.manage", async (user) => {
    await db.transaction(async (tx) => {
      const [x] = await tx.select().from(payrollEntries).where(eq(payrollEntries.id, id));
      if (!x) throw new UserError("البند اتمسح بالفعل");
      await assertMonthOpen(tx, x.employeeId, x.day);
      await tx.delete(payrollEntries).where(eq(payrollEntries.id, id));
      await audit(tx, user, "مسح بند مرتب", `عامل ${x.employeeId}: ${ENTRY_TYPES[x.type]} ${egp(x.amount)}`);
    });
    return "البند اتمسح";
  });
}
export async function paySalary(month: string, employeeId: number) {
  return run("payroll.manage", async (user) => { await payMonth(user, month, employeeId); return "المرتب اتصرف"; });
}

/* ---------- المستخدمين والأدوار ---------- */
async function assertCanControl(actor: CurrentUser, roleId: number) {
  const [r] = await db.select().from(roles).where(eq(roles.id, roleId));
  if (!r) throw new UserError("اختار الدور");
  if (r.key === "owner" && actor.roleKey !== "owner") throw new UserError("حساب المالك محدش يعدله غير المالك");
  if (r.permissions.some((p) => !can(actor, p as Permission)) && actor.roleKey !== "owner") throw new UserError("الدور ده صلاحياته أعلى من صلاحياتك");
  return r;
}
export async function saveUser(id: number | null, fd: FormData) {
  return run("users.manage", async (actor) => {
    const roleId = int(fd, "roleId", "الدور", ID);
    const username = text(fd, "username", "اسم الدخول", { max: 40 }).toLowerCase();
    if (!/^[a-z0-9._-]{3,}$/.test(username)) throw new UserError("اسم الدخول حروف إنجليزي وأرقام بس، 3 على الأقل");
    const password = String(fd.get("password") ?? "");
    if ((!id || password) && (password.length < 8 || password.length > 200)) throw new UserError("كلمة السر 8 حروف على الأقل");
    const v = {
      name: text(fd, "name", "الاسم", { max: 100 }), username, roleId, branchId: fd.get("branchId") ? int(fd, "branchId", "الفرع", ID) : null, active: id ? fd.get("active") === "on" : true,
      employeeId: fd.get("employeeId") ? int(fd, "employeeId", "العامل", ID) : null, ...(password ? { passwordHash: await hashPassword(password) } : {}),
    };
    const role = await assertCanControl(actor, roleId);
    await db.transaction(async (tx) => {
      if (!id) await tx.insert(users).values(v as typeof v & { passwordHash: string });
      else {
        const [old] = await tx.select().from(users).where(eq(users.id, id)).for("update");
        if (!old) throw new UserError("المستخدم مش موجود");
        await assertCanControl(actor, old.roleId);
        if (id === actor.id && (!v.active || roleId !== old.roleId)) throw new UserError("مينفعش توقف حسابك أو تغير دورك بنفسك");
        await tx.update(users).set(v).where(eq(users.id, id));
        if (!v.active || password) await tx.delete(sessions).where(eq(sessions.userId, id));
      }
      await audit(tx, actor, id ? "تعديل مستخدم" : "إضافة مستخدم", `${v.name} (${role.name})${v.active ? "" : "، موقوف"}${id && password ? "، كلمة سر جديدة" : ""}`);
    });
    return id ? "المستخدم اتحفظ" : "المستخدم اتضاف";
  });
}
export async function saveRole(id: number | null, fd: FormData) {
  return run("users.manage", async (actor) => {
    const permissions = ALL_PERMISSIONS.filter((p) => fd.get(p) === "on");
    const name = text(fd, "name", "اسم الدور", { max: 40 });
    if (!permissions.length) throw new UserError("اختار صلاحية واحدة على الأقل");
    if (permissions.some((p) => !can(actor, p))) throw new UserError("مينفعش تدي صلاحية مش معاك");
    if (id) {
      const r = await assertCanControl(actor, id);
      if (r.key === "owner") throw new UserError("دور المالك صلاحياته ثابتة");
      if (id === actor.roleId && !permissions.includes("users.manage")) throw new UserError("كده هتقفل على نفسك شاشة الصلاحيات");
      await db.update(roles).set({ name, permissions }).where(eq(roles.id, id));
    } else await db.insert(roles).values({ name, permissions });
    await audit(db, actor, id ? "تعديل صلاحيات" : "إضافة دور", `${name}: ${permissions.length} صلاحية`);
    return "الصلاحيات اتحفظت";
  });
}

/* ---------- الإعدادات ---------- */
export async function updateSettings(fd: FormData) {
  return run("settings.manage", async (user) => {
    await saveSettings(db, {
      shopName: text(fd, "shopName", "اسم المحل", { max: 60 }), phone: text(fd, "phone", "التليفون", { optional: true, max: 60 }),
      address: text(fd, "address", "العنوان", { optional: true }), receiptNote: text(fd, "receiptNote", "ملاحظة الفاتورة", { optional: true, max: 300 }),
      graceMinutes: int(fd, "graceMinutes", "سماح التأخير", { max: 120 }), monthDays: int(fd, "monthDays", "أيام الشهر", { min: 20, max: 31 }),
      absenceMultiplier: int(fd, "absenceMultiplier", "خصم يوم الغياب", { max: 5 }), deductLate: fd.get("deductLate") === "on", payOvertime: fd.get("payOvertime") === "on",
      hours: WEEKDAYS.map((d, i) => { const h = { start: timeField(fd, `start${i}`, `ميعاد فتح ${d}`), end: timeField(fd, `end${i}`, `ميعاد قفل ${d}`) }; if (h.start === h.end) throw new UserError(`${d}: ميعاد الفتح والقفل نفس الساعة`); return h; }),
    });
    await audit(db, user, "تعديل الإعدادات");
    return "الإعدادات اتحفظت";
  });
}

/** بداية التشغيل الحقيقي: مسح كل بيانات الديمو والاحتفاظ بالأدوار والإعدادات وحساب المالك */
export async function goLive(fd: FormData) {
  return run("settings.manage", async (user) => {
    if (user.roleKey !== "owner") throw new UserError("المالك بس هو اللي يقدر يمسح بيانات الديمو");
    if (text(fd, "confirm", "كلمة التأكيد") !== "امسح الديمو") throw new UserError("اكتب «امسح الديمو» بالظبط للتأكيد");
    const password = String(fd.get("password") ?? "");
    if (password.length < 8 || password.length > 200) throw new UserError("كلمة السر الجديدة 8 حروف على الأقل");
    const passwordHash = await hashPassword(password);
    await db.transaction(async (tx) => {
      // القفل + إعادة القراءة: ضغطتين مع بعض ماينفعش يمسحوا بيانات حقيقية بعد أول مسح
      const [s] = await rows<{ demo: boolean }>(sql`select coalesce((data->>'demo')::boolean, false) demo from settings where id = 1 for update`, tx);
      if (!s?.demo) throw new UserError("بيانات الديمو اتمسحت قبل كده");
      await tx.update(users).set({ employeeId: null, passwordHash }).where(eq(users.id, user.id));
      await tx.execute(sql`truncate stock_movements, stocktake_results, stocktake_lines, stocktakes, transfer_items, transfers, customer_entries, legacy_sales, pending_moves, changes, supplier_entries, purchase_items, purchases, suppliers, refunds, sale_items, sales, stock, variants, products, categories, shelves, locations, customers, discounts,
        payroll_paid, payroll_entries, leaves, attendance, holidays, audit_log, login_attempts, sessions restart identity`);
      await tx.execute(sql`delete from users where id <> ${user.id}`);
      await tx.execute(sql`delete from employees`);
      await tx.execute(sql`update users set branch_id = null`);
      await tx.execute(sql`delete from nodes`);
      await tx.execute(sql`delete from branches`);
      await tx.execute(sql`insert into branches (name) values ('الفرع الرئيسي')`);
      await saveSettings(tx, { demo: false });
      await audit(tx, user, "بداية التشغيل", "بيانات الديمو اتمسحت");
    });
    return { message: "النظام فاضي وجاهز. ادخل بكلمة السر الجديدة", href: "/login" };
  });
}
