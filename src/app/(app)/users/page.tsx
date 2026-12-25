import { asc, sql } from "drizzle-orm";
import type { Metadata } from "next";
import { saveRole, saveUser } from "@/actions/people";
import { ActionForm, Modal } from "@/components/client";
import { Field, Page, Panel, Table, Tag } from "@/components/ui";
import { db } from "@/db";
import { employees, roles, users } from "@/db/schema";
import { requirePerm } from "@/lib/auth";
import { allBranches } from "@/services/branches";
import { ALL_PERMISSIONS, can, PERMISSIONS, type CurrentUser, type Permission } from "@/lib/permissions";

export const metadata: Metadata = { title: "المستخدمين والصلاحيات" };
type R = typeof roles.$inferSelect;

function RoleFields({ r, me }: { r?: R; me: CurrentUser }) {
  return (
    <>
      <Field label="اسم الدور"><input name="name" className="input" required defaultValue={r?.name} /></Field>
      {[...new Set(ALL_PERMISSIONS.map((p) => PERMISSIONS[p][0]))].map((g) => (
        <fieldset key={g}><legend className="font-medium">{g}</legend>{ALL_PERMISSIONS.filter((p) => PERMISSIONS[p][0] === g).map((p) => <label key={p} className="check"><input type="checkbox" name={p} defaultChecked={r?.permissions.includes(p)} disabled={!can(me, p)} />{PERMISSIONS[p][1]}</label>)}</fieldset>
      ))}
    </>
  );
}
function UserFields({ u, list, emps, brs }: { brs: { id: number; name: string }[]; u?: Omit<typeof users.$inferSelect, "passwordHash">; list: R[]; emps: { id: number; name: string }[] }) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="الاسم"><input name="name" className="input" required defaultValue={u?.name} /></Field>
        <Field label="اسم الدخول" hint="حروف إنجليزي وأرقام"><input name="username" className="input" dir="ltr" required autoComplete="off" defaultValue={u?.username} /></Field>
        <Field label="الدور"><select name="roleId" className="input" required defaultValue={u?.roleId ?? ""}><option value="">اختار</option>{list.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>
        <Field label={u ? "كلمة سر جديدة" : "كلمة السر"} hint={u ? "سيبها فاضية لو مش هتتغير" : "8 حروف على الأقل"}><input name="password" type="password" className="input" dir="ltr" autoComplete="new-password" minLength={8} required={!u} /></Field>
      </div>
      <Field label="الفرع" hint="الكاشير وأمين المخزن لازم يتربطوا بفرعهم. وبيدخلوا على جهاز الفرع بنفس كلمة السر"><select name="branchId" className="input" defaultValue={u?.branchId ?? ""}><option value="">كل الفروع</option>{brs.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
      <Field label="العامل المربوط" hint="عشان يشوف حضوره ومرتبه في «حسابي»"><select name="employeeId" className="input" defaultValue={u?.employeeId ?? ""}><option value="">مش مربوط</option>{emps.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></Field>
      {u && <label className="check"><input type="checkbox" name="active" defaultChecked={u.active} />الحساب شغال</label>}
    </>
  );
}

export default async function Users() {
  const me = await requirePerm("users.manage"), owner = me.roleKey === "owner";
  const [list, rs, emps] = await Promise.all([
    db.select({ id: users.id, name: users.name, username: users.username, roleId: users.roleId, employeeId: users.employeeId, branchId: users.branchId, active: users.active, createdAt: users.createdAt }).from(users).orderBy(sql`${users.active} desc`, users.id),
    db.select().from(roles).orderBy(roles.id), db.select({ id: employees.id, name: employees.name }).from(employees).orderBy(asc(employees.name)),
  ]);
  const brs = await allBranches();
  const reach = (r: R) => owner || (r.key !== "owner" && r.permissions.every((p) => can(me, p as Permission)));
  const mine = rs.filter(reach);
  return (
    <Page title="المستخدمين والصلاحيات" actions={<><Modal label="دور جديد" title="دور جديد" className="btn btn-2"><ActionForm action={saveRole.bind(null, null)} submit="إضافة الدور"><RoleFields me={me} /></ActionForm></Modal><Modal label="مستخدم جديد" title="مستخدم جديد"><ActionForm action={saveUser.bind(null, null)} submit="إضافة المستخدم"><UserFields brs={brs} list={mine} emps={emps} /></ActionForm></Modal></>}>
      <div className="grid gap-4">
        <Panel title="المستخدمين"><Table head={["الاسم", "اسم الدخول", "الدور", "الفرع", "الحالة", ""]} empty="" count={list.length}>
          {list.map((u) => { const r = rs.find((x) => x.id === u.roleId)!; return <tr key={u.id}><td>{u.name}</td><td dir="ltr" style={{ textAlign: "right" }}>{u.username}</td><td>{r.name}</td><td>{brs.find((b) => b.id === u.branchId)?.name ?? "كل الفروع"}</td><td>{u.active ? <Tag tone="good">شغال</Tag> : <Tag>موقوف</Tag>}</td><td>{reach(r) && <Modal label="تعديل" title={`تعديل ${u.name}`} className="btn btn-2 btn-sm"><ActionForm action={saveUser.bind(null, u.id)} submit="حفظ" stay><UserFields brs={brs} u={u} list={mine} emps={emps} /></ActionForm></Modal>}</td></tr>; })}</Table></Panel>
        <Panel title="صلاحيات كل دور">
          <div className="scroll"><table className="table"><thead><tr><th>الصلاحية</th>{rs.map((r) => <th key={r.id}><span className="flex items-center gap-2">{r.name}{r.key !== "owner" && reach(r) && <Modal label="تعديل" title={`صلاحيات ${r.name}`} className="btn btn-2 btn-sm"><ActionForm action={saveRole.bind(null, r.id)} submit="حفظ الصلاحيات" stay><RoleFields r={r} me={me} /></ActionForm></Modal>}</span></th>)}</tr></thead>
            <tbody>{ALL_PERMISSIONS.map((p) => <tr key={p}><td>{PERMISSIONS[p][1]}</td>{rs.map((r) => { const on = r.key === "owner" || r.permissions.includes(p); return <td key={r.id} className={on ? "font-medium text-good" : "text-muted"}>{on ? "مسموح" : "لا"}</td>; })}</tr>)}</tbody></table></div>
        </Panel>
      </div>
    </Page>
  );
}
