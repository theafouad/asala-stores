"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { syncAction } from "@/actions/ops";
import { AutoRefresh, call, toast } from "./client";
import { Field } from "./ui";

/** اللي تطبيق الويندوز بيسمح بيه للصفحة. مش موجود في المتصفح العادي ولا على الأجهزة التانية في الشبكة. */
export type Bridge = {
  get(): Promise<{ backupDir: string; mirrorDir: string; backupEvery: number; lan: boolean; port: number; urls: string[]; version: string }>;
  set(patch: { backupDir?: string; mirrorDir?: string; backupEvery?: number; lan?: boolean }): Promise<void>; pick(): Promise<string | null>; open(which: "backupDir" | "mirrorDir"): Promise<void>;
};
export const bridge = () => (window as unknown as { asala?: Bridge }).asala;

export function DeviceStatus({ branch, sync, backup }: { branch: string | null; sync: { ok: boolean; error: string; at: string | null; waiting: number } | null; backup: { ok: boolean; at: string } | null }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="px-3 py-1 text-[.85rem] text-[#d9b9c8]">
      {branch && <div className="flex items-center justify-between gap-2"><span title={sync?.error}>{!sync || sync.ok ? (sync?.waiting ? `${sync.waiting} مستني يتبعت` : "متزامن مع الويب") : <span className="text-[#f2c230]">أوفلاين{sync.waiting ? `، ${sync.waiting} مستني` : ""}</span>}</span>
        <button type="button" className="underline hover:text-white" disabled={busy} onClick={async () => { setBusy(true); const r = await call(syncAction); setBusy(false); toast(r.ok ? r.message ?? "" : r.error, !r.ok); }}>{busy ? "لحظة…" : "زامن"}</button></div>}
      {backup && !backup.ok && <Link href="/backup" className="text-[#f2c230] underline">النسخ الاحتياطي واقف</Link>}
      {!backup && <Link href="/backup" className="underline">لسه مفيش نسخة احتياطية</Link>}
      <AutoRefresh seconds={30} />
    </div>
  );
}

export function DeviceSettings({ linked }: { linked: boolean }) {
  const [c, setC] = useState<Awaited<ReturnType<Bridge["get"]>> | null>(null), [here, setHere] = useState(true);
  useEffect(() => { const b = bridge(); if (!b) return setHere(false); void b.get().then(setC); }, []);
  if (!here) return <p className="px-4 pb-4 text-muted">فولدر النسخ وإعدادات الجهاز بتتغير من شاشة التطبيق على الجهاز نفسه بس.</p>;
  if (!c) return <div className="skeleton m-4 h-24" />;
  const save = async (p: Parameters<Bridge["set"]>[0]) => { await bridge()!.set(p); setC(await bridge()!.get()); toast("اتحفظ"); };
  const Folder = ({ k, label, hint }: { k: "backupDir" | "mirrorDir"; label: string; hint: string }) => (
    <div className="field"><span>{label}</span><div className="flex flex-wrap items-center gap-2"><code dir="ltr" className="rounded bg-ground px-2 py-1">{c[k] || "مش محدد"}</code><button type="button" className="btn btn-2 btn-sm" onClick={async () => { const d = await bridge()!.pick(); if (d) await save({ [k]: d }); }}>اختار فولدر</button>{c[k] && <button type="button" className="btn btn-2 btn-sm" onClick={() => bridge()!.open(k)}>افتحه</button>}{k === "mirrorDir" && c[k] && <button type="button" className="btn btn-bad btn-sm" onClick={() => save({ mirrorDir: "" })}>إلغاء</button>}</div><small>{hint}</small></div>
  );
  return (
    <div className="grid gap-4 px-4 pb-4">
      <Folder k="backupDir" label="فولدر النسخ" hint="على هارد الجهاز" />
      <Folder k="mirrorDir" label="مكان تاني (مهم)" hint="فلاشة أو هارد خارجي أو فولدر Google Drive. لو الجهاز اتسرق أو الهارد وقع، دي اللي هترجعك" />
      <div className="max-w-xs"><Field label="نسخة تلقائية كل"><select className="input" value={c.backupEvery} onChange={(e) => save({ backupEvery: Number(e.target.value) })}><option value={15}>ربع ساعة</option><option value={60}>ساعة</option><option value={240}>4 ساعات</option><option value={1440}>يوم</option></select></Field></div>
      <label className="check items-start"><input type="checkbox" className="mt-1" checked={c.lan} onChange={(e) => save({ lan: e.target.checked })} /><span>أجهزة تانية في {linked ? "الفرع" : "المحل"} تشتغل على نفس البيانات من الشبكة الداخلية{c.lan && c.urls.length > 0 && <span className="block text-muted">افتح على الجهاز التاني: {c.urls.map((u) => <b key={u} dir="ltr" className="n me-2 text-ink select-all">{u}</b>)}</span>}<span className="block text-[.85rem] text-muted">فعّلها على شبكة المحل المقفولة بكلمة سر بس، مش على واي فاي للزباين. التغيير بيعيد تشغيل التطبيق.</span></span></label>
      <p className="text-[.85rem] text-muted">إصدار التطبيق <span dir="ltr">{c.version}</span></p>
    </div>
  );
}
