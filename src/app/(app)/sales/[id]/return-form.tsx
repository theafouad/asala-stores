"use client";
import { useRef, useState } from "react";
import { returnSale } from "@/actions/shop";
import { call, toast } from "@/components/client";
import { refundFor } from "@/lib/discount";
import { egp } from "@/lib/format";

export function ReturnForm({ saleId, items }: { saleId: number; items: { id: number; name: string; size: string; color: string; qty: number; price: number; discount: number; returned: number }[] }) {
  const [n, setN] = useState<Record<number, number>>({});
  const [restock, setRestock] = useState(true), [reason, setReason] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const key = useRef(crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}-${Math.random()}`), root = useRef<HTMLDivElement>(null);
  const total = items.reduce((s, i) => s + refundFor(i, i.returned, i.returned + (n[i.id] ?? 0)), 0);
  const some = Object.values(n).some(Boolean);
  return (
    <div ref={root} className="grid gap-3">
      {items.map((i) => (
        <label key={i.id} className="flex items-center justify-between gap-3"><span>{i.name}<span className="block text-[.87rem] text-muted">{i.size}، {i.color}</span></span>
          <select className="input w-24" value={n[i.id] ?? 0} onChange={(e) => setN({ ...n, [i.id]: Number(e.target.value) })}>{Array.from({ length: i.qty - i.returned + 1 }, (_, k) => <option key={k} value={k}>{k}</option>)}</select></label>
      ))}
      <label className="field"><span>السبب</span><input className="input" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} /></label>
      <label className="check"><input type="checkbox" checked={restock} onChange={(e) => setRestock(e.target.checked)} />البضاعة سليمة وترجع الرف تتباع تاني</label>
      <p className="font-head text-lg font-semibold">يرجع للعميل {egp(total)}</p>
      {error && <p role="alert" className="rounded-md bg-bad-soft px-3 py-2 text-bad">{error}</p>}
      <button type="button" className="btn justify-self-start" disabled={!some || busy} onClick={async () => {
        setBusy(true); setError("");
        const r = await call(() => returnSale({ key: key.current, saleId, items: items.filter((i) => n[i.id]).map((i) => ({ itemId: i.id, qty: n[i.id] })), restock, reason }));
        setBusy(false);
        if (!r.ok) return setError(r.error);
        toast(r.message!); root.current?.closest("dialog")?.close();
      }}>{busy ? "لحظة…" : "تسجيل المرتجع"}</button>
    </div>
  );
}
