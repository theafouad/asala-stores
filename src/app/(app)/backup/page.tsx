import type { Metadata } from "next";
import { backupAction, resetDevice, restoreBackup, verifyBackup } from "@/actions/ops";
import { ActionButton, ActionForm, Modal } from "@/components/client";
import { DeviceSettings } from "@/components/device";
import { RestoreForm } from "@/components/restore-form";
import { Field, Page, Panel, Stats, Table, Tag } from "@/components/ui";
import { requirePerm } from "@/lib/auth";
import { desktopConfig, isDesktop } from "@/lib/config";
import { dateTime, num } from "@/lib/format";
import { backupInfo } from "@/services/backup";
import { getState, thisNode } from "@/services/nodes";
import type { BackupStatus } from "@/services/worker";

export const metadata: Metadata = { title: "النسخ الاحتياطي" };
const LABEL: Record<string, string> = { auto: "تلقائي", manual: "بإيدك", close: "عند القفل", export: "ملف" };
const Download = ({ name }: { name?: string }) => (
  <form method="post" action="/api/backup" className="grid gap-3">{name && <input type="hidden" name="name" value={name} />}<Field label="كلمة سر للملف (اختياري)" hint="الملف فيه كل بيانات المحل. لو هتبعته أو تحطه على فلاشة، احميه. ولو نسيتها مش هيتفتح تاني"><input type="password" name="password" className="input" dir="ltr" autoComplete="new-password" /></Field><button className="btn justify-self-start">تنزيل النسخة</button></form>
);
export default async function Backup() {
  const u = await requirePerm("backup.manage"), owner = u.roleKey === "owner", desk = isDesktop(), dir = desktopConfig()?.backupDir ?? "";
  const [node, list, st] = await Promise.all([thisNode(), dir ? backupInfo(dir).catch(() => []) : [], desk ? getState<BackupStatus>("backup") : null]);
  return (
    <Page title="النسخ الاحتياطي" actions={desk ? <ActionButton action={backupAction} className="btn">نسخة دلوقتي</ActionButton> : undefined}>
      <div className="grid gap-4">
        {desk ? <>
          <Stats items={[{ label: "آخر نسخة", value: st?.at ? dateTime(new Date(st.at)) : "لسه", note: st && !st.ok ? <span className="text-bad">{st.error}</span> : st?.at ? `خدت ${(st.ms / 1000).toFixed(1)} ثانية، وزادت ${num(Math.ceil(st.bytes / 1024))} كيلو` : undefined }, { label: "عدد النسخ", value: num(list.length) }, ...(node?.canBackup ? [{ label: "آخر نسخة من الويب", value: st?.cloudAt ? dateTime(new Date(st.cloudAt)) : "لسه" }] : [])]} />
          {st?.mirrorError && <p className="rounded-md bg-warn-soft px-4 py-3 text-warn">المكان التاني مش متاح: {st.mirrorError}. وصّل الفلاشة أو اختار مكان غيره.</p>}
          <Panel title="الأماكن والمواعيد"><DeviceSettings linked={!!node} /></Panel>
          <Panel title="النسخ الموجودة" side={<span className="text-[.87rem] text-muted">كل نسخ آخر يومين، ونسخة لكل يوم لمدة شهر، ونسخة لكل شهر لمدة سنة</span>}><Table head={["الوقت", "النوع", "السجلات", "الفواتير", ""]} empty={dir ? "أول نسخة هتتعمل خلال دقايق" : "اختار فولدر النسخ الأول"} count={list.length}>
            {list.map((b) => <tr key={b.name}><td className="n">{dateTime(new Date(b.at))}</td><td>{LABEL[b.label] ?? b.label}</td><td className="n">{num(b.rows)}</td><td className="n">{num(b.sales)}</td><td><div className="flex flex-wrap gap-2"><ActionButton action={verifyBackup.bind(null, b.name)}>فحص</ActionButton><Modal label="ملف واحد" title="تصدير النسخة" className="btn btn-2 btn-sm"><Download name={b.name} /></Modal>{owner && !node && <ActionButton action={restoreBackup.bind(null, b.name)} confirm={`ترجع كل البيانات لوضعها يوم ${dateTime(new Date(b.at))}؟ أي حاجة اتسجلت بعدها هتختفي. هناخد نسخة من الوضع الحالي الأول.`} className="btn btn-bad btn-sm">استرجاع</ActionButton>}</div></td></tr>)}</Table></Panel>
        </> : <>
          <Panel title="تنزيل نسخة كاملة"><div className="max-w-xl px-4 pb-4"><Download /></div></Panel>
          <Panel title="نسخ تلقائي من الويب"><div className="grid gap-2 px-4 pb-4"><p>من «الفروع والأجهزة» خلّي جهاز ديسكتوب واحد موثوق ياخد نسخة يومية من الويب ويحتفظ بآخر 14 يوم.</p><p className="text-muted">وكمان Neon بيحتفظ بتاريخ القاعدة لمدة حسب خطتك، وتقدر ترجع لأي لحظة فيها من لوحة Neon.</p></div></Panel>
        </>}
        {owner && !node && <Panel title="استرجاع من ملف" side={<Tag tone="bad">بيستبدل كل البيانات</Tag>}><div className="max-w-xl px-4 pb-4"><p className="mb-3 text-muted">بعد الاسترجاع، أجهزة الفروع المربوطة لازم تتربط من جديد. خليها تزامن كل اللي عندها الأول.</p><RestoreForm /></div></Panel>}
        {node && <Panel title="ربط الجهاز من جديد"><div className="grid max-w-xl gap-3 px-4 pb-4"><p className="text-muted">لو بيانات الجهاز فيها مشكلة، فضّيه واربطه بكود جديد، وهينزّل بيانات {node.branch} من الويب.</p><ActionForm action={resetDevice} submit="تفريغ الجهاز"><Field label="اكتب: ربط من جديد"><input name="confirm" className="input" required autoComplete="off" /></Field><label className="check"><input type="checkbox" name="force" />موافق إن العمليات اللي ماوصلتش الويب تضيع (لو موجودة)</label></ActionForm></div></Panel>}
      </div>
    </Page>
  );
}
