import { sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { saveEmployee } from "@/actions/people";
import { ActionForm, Modal } from "@/components/client";
import { Page, Panel, Table, Tag } from "@/components/ui";
import { db } from "@/db";
import { employees } from "@/db/schema";
import { requirePerm } from "@/lib/auth";
import { day, egp, WEEKDAYS } from "@/lib/format";
import { allBranches } from "@/services/branches";
import { can } from "@/lib/permissions";
import { EmployeeFields } from "./fields";

export const metadata: Metadata = { title: "بيانات العمال" };
export default async function Employees() {
  const u = await requirePerm("hr.manage"), pay = can(u, "payroll.manage");
  const list = await db.select().from(employees).orderBy(sql`${employees.leftOn} is not null`, employees.name);
  const brs = await allBranches();
  return (
    <Page title="بيانات العمال" actions={<Modal label="إضافة عامل" title="عامل جديد"><ActionForm action={saveEmployee.bind(null, null)} submit="إضافة العامل"><EmployeeFields brs={brs} showPay={pay} /></ActionForm></Modal>}>
      <Panel><Table head={["الاسم", "الوظيفة", "التليفون", "الوردية", "الراحة", ...(pay ? ["المرتب"] : []), "من يوم", ""]} empty="أضف أول عامل" count={list.length}>
        {list.map((e) => <tr key={e.id}><td><Link href={`/employees/${e.id}`}>{e.name}</Link></td><td>{e.jobTitle}</td><td className="n">{e.phone}</td><td className="n">{e.followShop ? "مواعيد المحل" : `${e.shiftStart.slice(0, 5)} إلى ${e.shiftEnd.slice(0, 5)}`}</td><td>{WEEKDAYS[e.weeklyOff]}</td>{pay && <td className="n">{egp(e.salary)}</td>}<td className="n">{day(e.hireDate)}</td><td>{e.leftOn && <Tag>ساب الشغل</Tag>}</td></tr>)}
      </Table></Panel>
    </Page>
  );
}
