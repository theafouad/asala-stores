"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { send } from "@/actions/ops";
import { call, toast } from "@/components/client";
import { digits, ItemPicker, type CatalogItem } from "@/components/item-picker";
import { Field, Panel, Table } from "@/components/ui";
type Item = CatalogItem & { qty: number };
export function TransferForm({ from, branches, items }: { from: number; branches: { id: number; name: string }[]; items: Item[] }) {
  const [to, setTo] = useState(""), [note, setNote] = useState(""), [cart, setCart] = useState<Map<number, string>>(new Map()), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const key = useRef(""), router = useRouter(), by = new Map(items.map((i) => [i.id, i])), sig = JSON.stringify([to, note, [...cart]]);
  useEffect(() => { key.current = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}-${Math.random()}`; }, [sig]);
  const n = (v: string) => (/^\d{1,6}$/.test(digits(v)) ? Number(digits(v)) : NaN);
  const lines = [...cart].map(([id, q]) => ({ i: by.get(id)!, q })), bad = lines.some((l) => !(n(l.q) > 0) || n(l.q) > l.i.qty);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="panel grid gap-3 p-4 sm:grid-cols-2"><Field label="إلى فرع"><select className="input" value={to} onChange={(e) => setTo(e.target.value)}><option value="">اختار</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field><Field label="ملاحظة"><input className="input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Field></div>
      <ItemPicker items={items} placeholder="امسح الباركود أو اكتب اسم الصنف" onMiss={(c) => toast(`${c} مش موجود في رصيد الفرع`, true)} onPick={(i) => setCart((c) => { const m = new Map(c), v = (n(m.get(i.id) ?? "0") || 0) + 1; if (v > by.get(i.id)!.qty) toast(`المتاح ${by.get(i.id)!.qty} بس`, true); else m.set(i.id, String(v)); return m; })} />
      <Panel><Table head={["الصنف", "الموجود", "الكمية", ""]} empty="امسح أول صنف" count={lines.length}>{lines.map(({ i, q }) => <tr key={i.id}><td>{i.name} <span className="text-muted">{i.size}، {i.color}</span></td><td className="n">{i.qty}</td><td><input className={`input n w-24 ${!(n(q) > 0) || n(q) > i.qty ? "border-bad bg-bad-soft" : ""}`} inputMode="numeric" aria-label={`كمية ${i.name}`} value={q} onChange={(e) => setCart(new Map(cart).set(i.id, e.target.value))} /></td><td><button type="button" className="btn btn-bad btn-sm" onClick={() => { const m = new Map(cart); m.delete(i.id); setCart(m); }}>شيله</button></td></tr>)}</Table></Panel>
      {error && <p role="alert" className="rounded-md bg-bad-soft px-3 py-2 text-bad">{error}</p>}
      <button type="button" className="btn min-h-12 justify-self-start" disabled={busy || !to || !lines.length || bad} onClick={async () => {
        setBusy(true); setError("");
        const r = await call(() => send({ key: key.current, from, to: Number(to), note, items: lines.map((l) => ({ variantId: l.i.id, qty: n(l.q) })) }));
        setBusy(false);
        if (!r.ok) return setError(r.error);
        toast(r.message!); router.push(r.href!);
      }}>{busy ? "لحظة…" : `إرسال ${lines.reduce((s, l) => s + (n(l.q) || 0), 0)} قطعة`}</button>
    </div>
  );
}
