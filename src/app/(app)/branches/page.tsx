import { sql } from "drizzle-orm";
import type { Metadata } from "next";
import { createDevice, saveBranch, setBackupDevice, unlinkDevice } from "@/actions/ops";
import { ActionButton, ActionForm, AutoRefresh, Modal } from "@/components/client";
import { Field, Page, Panel, Table, Tag } from "@/components/ui";
import { rows } from "@/db";
import { requirePerm } from "@/lib/auth";
import { dateTime, num } from "@/lib/format";
import { PairCode } from "./pair-code";

export const metadata: Metadata = { title: "الفروع والأجهزة" };
type B = { id: number; name: string; kind: "shop" | "warehouse"; phone: string; address: string; active: boolean; qty: number; waiting: number; places: string };
type N = { id: number; branch_id: number; name: string; active: boolean; paired: boolean; can_backup: boolean; seen: number | null; waiting: number };
const Fields = ({ b }: { b?: B }) => (
  <>
    <div className="grid gap-3 sm:grid-cols-2"><Field label="اسم الفرع"><input name="name" className="input" required maxLength={60} defaultValue={b?.name} /></Field><Field label="النوع"><select name="kind" className="input" defaultValue={b?.kind ?? "shop"}><option value="shop">محل بيبيع</option><option value="warehouse">مخزن مستقل</option></select></Field><Field label="التليفون"><input name="phone" className="input" inputMode="tel" defaultValue={b?.phone} /></Field></div>
    <Field label="العنوان"><input name="address" className="input" defaultValue={b?.address} /></Field>
    {b && <label className="check"><input type="checkbox" name="active" defaultChecked={b.active} />الفرع شغال</label>}
  </>
);
export default async function Branches() {
  const u = await requirePerm("branches.manage");
  const [list, devs] = await Promise.all([
    rows<B>(sql`select b.id, b.name, b.kind, b.phone, b.address, b.active, coalesce((select sum(st.qty) from stock st join shelves sh on sh.id = st.shelf_id join locations l on l.id = sh.location_id where l.branch_id = b.id), 0)::int qty,
      coalesce((select sum(p.delta) from pending_moves p join shelves sh on sh.id = p.shelf_id join locations l on l.id = sh.location_id where l.branch_id = b.id and not p.applied), 0)::int waiting, coalesce((select string_agg(name, '، ' order by sell_priority) from locations l where l.branch_id = b.id), '') places from branches b order by b.active desc, b.id`),
    rows<N>(sql`select id, branch_id, name, active, token_hash is not null paired, can_backup, (extract(epoch from last_seen) * 1000)::float8 seen, waiting from nodes order by active desc, id desc`),
  ]);
  const now = Date.now();
  return (
    <Page title="الفروع والأجهزة" note="كل فرع يا إما شغال من الويب، يا إما من جهاز ديسكتوب واحد مربوط بيه وبيشتغل من غير نت." actions={<Modal label="إضافة فرع" title="فرع جديد"><ActionForm action={saveBranch.bind(null, null)} submit="إضافة الفرع"><Fields /></ActionForm></Modal>}>
      <div className="grid gap-4">
        {list.map((b) => {
          const mine = devs.filter((d) => d.branch_id === b.id && (d.active || !d.paired)).slice(0, 3), on = mine.find((d) => d.active);
          return (
            <Panel key={b.id} title={b.name} side={<div className="flex flex-wrap items-center gap-2">{!b.active && <Tag>موقوف</Tag>}<Tag tone={on ? "wine" : "good"}>{on ? "شغال بجهاز ديسكتوب" : "شغال من الويب"}</Tag><Modal label="تعديل" title={`تعديل ${b.name}`} className="btn btn-2 btn-sm"><ActionForm action={saveBranch.bind(null, b.id)} submit="حفظ" stay><Fields b={b} /></ActionForm></Modal>
              {!on && <Modal label="إضافة جهاز" title={`جهاز جديد لـ ${b.name}`} className="btn btn-2 btn-sm"><ActionForm action={createDevice.bind(null, b.id)} submit="إضافة الجهاز"><p>بعد الربط، البيع والجرد وحركة مخزن الفرع بيتعملوا من الجهاز بس، والويب بيعرضهم. سجّل أرصدة أول المدة قبل الربط.</p><Field label="اسم الجهاز"><input name="name" className="input" required defaultValue={`كمبيوتر ${b.name}`} /></Field></ActionForm></Modal>}</div>}>
              <p className="px-4 pb-3 text-muted">{b.kind === "warehouse" ? "مخزن" : "محل"}، {num(b.qty)} قطعة{b.places && `، الأماكن: ${b.places}`}{b.waiting > 0 && `، و${num(b.waiting)} قطعة في الطريق مستنية جهاز الفرع`}</p>
              {mine.length > 0 && <Table head={["الجهاز", "الحالة", "آخر اتصال", "مستني يتبعت", ""]} empty="" count={mine.length}>{mine.map((d) => (
                <tr key={d.id}><td>{d.name} <span className="n text-muted">رقم {d.id}</span></td><td>{!d.active ? <Tag tone="warn">لسه ماتربطش</Tag> : d.seen && now - d.seen < 120_000 ? <Tag tone="good">متصل</Tag> : <Tag>من غير نت أو مقفول</Tag>}</td><td className="n">{d.seen ? dateTime(new Date(d.seen)) : ""}</td><td className="n">{d.active ? d.waiting : ""}</td>
                  <td><div className="flex flex-wrap gap-2">{!d.active && <PairCode id={d.id} />}
                    {d.active && (u.roleKey === "owner" || d.can_backup) && <ActionButton action={setBackupDevice.bind(null, d.id, !d.can_backup)} confirm={d.can_backup ? undefined : "الجهاز ده هياخد كل يوم نسخة كاملة من بيانات الويب، وفيها المرتبات وحسابات الموردين. متأكد؟"}>{d.can_backup ? "إيقاف نسخ الويب عليه" : "خلّيه ياخد نسخة من الويب"}</ActionButton>}
                    {d.active && <ActionButton action={unlinkDevice.bind(null, d.id)} confirm={`تفك ربط ${d.name}؟ اتأكد إن الجهاز زامن كل حاجة الأول${d.waiting ? `: لسه عليه ${d.waiting} عملية ماوصلتش وهتضيع من الويب` : ""}.`} className="btn btn-bad btn-sm">فك الربط</ActionButton>}</div></td></tr>))}</Table>}
            </Panel>
          );
        })}
      </div>
      <AutoRefresh seconds={20} />
    </Page>
  );
}
