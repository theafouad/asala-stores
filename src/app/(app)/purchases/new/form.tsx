"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { savePurchase } from "@/actions/suppliers";
import { call, toast } from "@/components/client";
import { Color, Field } from "@/components/ui";
import { norm } from "@/lib/coding";
import { amount, egp, PAYMENTS } from "@/lib/format";

export type BuyItem = { id: number; sku: string; size: string; color: string; productId: number; code: string; name: string; cost: number; supplierId: number | null; ref: string; qty: number; shelf: number | null };
type Shelf = { id: number; code: string; location: string; used: number; capacity: number };
type Block = { productId: number; cost: string; shelf: string; qty: Record<number, string> };
const latin = (s: string) => s.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/٫/g, ".").replace(/[٬,\s]/g, "");
const piasters = (s: string) => (/^\d{1,7}(\.\d{1,2})?$/.test(latin(s)) ? Math.round(Number(latin(s)) * 100) : NaN);
const count = (s: string | undefined) => (!s?.trim() ? 0 : /^\d{1,6}$/.test(latin(s)) ? Number(latin(s)) : NaN);
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join(""));

export function PurchaseForm({ kind, sups, items, shelves, today, product, supplier }: { kind: "purchase" | "return"; sups: { id: number; name: string; code: string; balance: number }[]; items: BuyItem[]; shelves: Shelf[]; today: string; product: number; supplier: number }) {
  const buy = kind === "purchase", router = useRouter();
  const byProduct = useMemo(() => { const m = new Map<number, BuyItem[]>(); for (const i of items) m.set(i.productId, [...(m.get(i.productId) ?? []), i]); return m; }, [items]);
  const block = (id: number): Block => { const l = byProduct.get(id)!; return { productId: id, cost: amount(l[0].cost).replace(/,/g, ""), shelf: String(l.find((i) => i.shelf)?.shelf ?? ""), qty: {} }; };
  const [sup, setSup] = useState(supplier ? String(supplier) : ""), [ref, setRef] = useState(""), [day, setDay] = useState(today), [note, setNote] = useState("");
  const [blocks, setBlocks] = useState<Block[]>(product && byProduct.has(product) ? [block(product)] : []);
  const [q, setQ] = useState(""), [paid, setPaid] = useState(""), [method, setMethod] = useState<keyof typeof PAYMENTS>("cash"), [upd, setUpd] = useState(true);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const key = useRef("");
  const signature = JSON.stringify([sup, ref, day, note, blocks, paid, method, upd]);
  useEffect(() => { key.current = uuid(); }, [signature]); // نفس الفاتورة بنفس المفتاح مهما اتعاد إرسالها

  const words = norm(q).split(" ").filter(Boolean);
  const found = words.length ? [...byProduct.values()].filter((l) => !blocks.some((b) => b.productId === l[0].productId) && words.every((w) => norm(`${l[0].name} ${l[0].code} ${l[0].ref} ${l.map((i) => i.sku).join(" ")}`).includes(w))).sort((a, b) => Number(String(b[0].supplierId) === sup) - Number(String(a[0].supplierId) === sup)).slice(0, 8) : [];
  const set = (id: number, patch: Partial<Block>) => { setError(""); setBlocks((bs) => bs.map((b) => (b.productId === id ? { ...b, ...patch } : b))); };
  const units = (b: Block) => Object.values(b.qty).reduce((s, x) => s + count(x), 0);
  const total = blocks.reduce((s, b) => s + units(b) * piasters(b.cost), 0), pieces = blocks.reduce((s, b) => s + units(b), 0), owed = sups.find((s) => String(s.id) === sup);

  async function submit() {
    const bad = !sup ? "اختار المورد" : !blocks.length ? "أضف منتج واحد على الأقل" : blocks.some((b) => Number.isNaN(units(b))) ? "فيه كمية مكتوبة غلط" : !pieces ? "اكتب الكميات" : null;
    if (bad) return setError(bad);
    for (const b of blocks) if (units(b)) {
      const name = byProduct.get(b.productId)![0].name;
      if (Number.isNaN(piasters(b.cost))) return setError(`راجع سعر ${name}`);
      if (!b.shelf) return setError(`اختار الرف لـ ${name}`);
    }
    const pay = buy && paid.trim() ? piasters(paid) : 0;
    if (Number.isNaN(pay)) return setError("راجع المبلغ المدفوع");
    setBusy(true); setError("");
    const r = await call(() => savePurchase({ key: key.current, kind, supplierId: Number(sup), refNo: ref, day, note, paid: pay, method, updateCost: upd,
      items: blocks.flatMap((b) => Object.entries(b.qty).filter(([, n]) => count(n) > 0).map(([id, n]) => ({ variantId: Number(id), shelfId: Number(b.shelf), qty: count(n), cost: piasters(b.cost) }))) }));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    toast(r.message!); router.push(r.href!);
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <div className="panel grid gap-3 p-4 sm:grid-cols-3">
          <Field label="المورد"><select className="input" value={sup} onChange={(e) => setSup(e.target.value)}><option value="">اختار</option>{sups.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}</select></Field>
          <Field label={buy ? "رقم فاتورة المورد" : "رقم إذن المرتجع"}><input className="input" dir="ltr" maxLength={60} value={ref} onChange={(e) => setRef(e.target.value)} /></Field>
          <Field label="التاريخ"><input type="date" className="input" max={today} value={day} onChange={(e) => setDay(e.target.value)} /></Field>
        </div>
        <div className="relative">
          <input type="search" className="input min-h-12 text-lg" aria-label="إضافة منتج للفاتورة" placeholder="أضف منتج: اسمه أو كوده أو كوده عند المورد" value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && found[0]) { e.preventDefault(); setBlocks([...blocks, block(found[0][0].productId)]); setQ(""); } }} />
          {words.length > 0 && <ul className="absolute inset-x-0 top-full z-10 mt-1 rounded-md border border-line bg-white shadow-md">
            {found.map((l) => <li key={l[0].productId}><button type="button" className="flex w-full items-center justify-between gap-3 px-4 py-2 text-start hover:bg-ground" onClick={() => { setBlocks([...blocks, block(l[0].productId)]); setQ(""); }}><span>{l[0].name}</span><span className="n text-muted" dir="ltr">{l[0].code}</span></button></li>)}
            {!found.length && <li className="px-4 py-3 text-muted">مفيش منتج بالاسم ده، أو مضاف بالفعل. المنتج الجديد بيتضاف الأول من «المنتجات».</li>}</ul>}
        </div>
        {!blocks.length && <p className="panel px-4 py-8 text-center text-muted">أضف منتج من البحث، وهتظهر لك كل مقاساته وألوانه تكتب الكميات فيها.</p>}
        {blocks.map((b) => {
          const l = byProduct.get(b.productId)!, sizes = [...new Set(l.map((i) => i.size))], colors = [...new Set(l.map((i) => i.color))];
          return (
            <section key={b.productId} className="panel p-4">
              <div className="flex flex-wrap items-center justify-between gap-2"><h2>{l[0].name} <span className="n text-[.87rem] font-normal text-muted" dir="ltr">{l[0].code}</span></h2><button type="button" className="btn btn-bad btn-sm" onClick={() => setBlocks(blocks.filter((x) => x !== b))}>شيله</button></div>
              <div className="my-3 grid gap-3 sm:grid-cols-[10rem_1fr]">
                <Field label="سعر الشراء للقطعة"><input className="input n" inputMode="decimal" value={b.cost} onChange={(e) => set(b.productId, { cost: e.target.value })} /></Field>
                <Field label={buy ? "هتتحط على رف" : "هتخرج من رف"}><select className="input" value={b.shelf} onChange={(e) => set(b.productId, { shelf: e.target.value })}><option value="">اختار الرف</option>{[...new Set(shelves.map((s) => s.location))].map((loc) => <optgroup key={loc} label={loc}>{shelves.filter((s) => s.location === loc).map((s) => <option key={s.id} value={s.id}>{s.code}{buy ? ` (فاضي ${Math.max(0, s.capacity - s.used)})` : ` (عليه ${s.used})`}</option>)}</optgroup>)}</select></Field>
              </div>
              <div className="scroll"><table className="border-separate border-spacing-1"><thead><tr><td />{sizes.map((s) => <th key={s} className="text-[.87rem] font-medium text-muted">{s}</th>)}</tr></thead>
                <tbody>{colors.map((c) => <tr key={c}><th className="pe-3 text-start font-normal whitespace-nowrap"><Color name={c} /></th>{sizes.map((s) => { const i = l.find((x) => x.size === s && x.color === c); return <td key={s}>{i && <input className={`input n w-[4.6rem] text-center ${Number.isNaN(count(b.qty[i.id])) ? "border-bad bg-bad-soft" : ""}`} inputMode="numeric" aria-label={`كمية ${s} ${c}، الرصيد ${i.qty}`} title={`${i.sku}، الرصيد الحالي ${i.qty}`} placeholder={String(i.qty)} value={b.qty[i.id] ?? ""} onChange={(e) => set(b.productId, { qty: { ...b.qty, [i.id]: e.target.value } })} />}</td>; })}</tr>)}</tbody></table></div>
              <p className="mt-1 flex justify-between text-[.87rem] text-muted"><span>الرقم الباهت هو الرصيد الحالي.</span>{units(b) > 0 && <span className="n text-ink">{units(b)} قطعة، {Number.isNaN(piasters(b.cost)) ? "راجع السعر" : egp(units(b) * piasters(b.cost))}</span>}</p>
            </section>
          );
        })}
      </div>
      <aside className="panel grid gap-3 p-4 lg:sticky lg:top-6">
        <dl className="n grid grid-cols-[1fr_auto] gap-y-1"><dt>القطع</dt><dd>{Number.isNaN(pieces) ? "راجع الكميات" : pieces}</dd><dt className="font-head text-lg font-semibold">الإجمالي</dt><dd className="font-head text-lg font-semibold">{Number.isNaN(total) ? "راجع الأسعار" : egp(total)}</dd></dl>
        {owed && <p className="text-[.9rem] text-muted">رصيد {owed.name} دلوقتي: {owed.balance >= 0 ? "علينا" : "لينا"} <span className="n">{egp(Math.abs(owed.balance))}</span></p>}
        {buy && <>
          <Field label="اتدفع دلوقتي" hint="سيبه فاضي لو كله آجل"><input className="input n" inputMode="decimal" value={paid} onChange={(e) => setPaid(e.target.value)} /></Field>
          {paid && <Field label="طريقة الدفع"><select className="input" value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>{Object.entries(PAYMENTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>}
          <label className="check items-start"><input type="checkbox" className="mt-1" checked={upd} onChange={(e) => setUpd(e.target.checked)} /><span>خلّي تكلفة المنتج = سعر الشراء ده</span></label></>}
        <Field label="ملاحظة"><input className="input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {error && <p role="alert" className="rounded-md bg-bad-soft px-3 py-2 text-bad">{error}</p>}
        <button type="button" className="btn min-h-12" disabled={busy} onClick={submit}>{busy ? "بيسجل…" : buy ? "تسجيل الفاتورة" : "تسجيل المرتجع"}</button>
      </aside>
    </div>
  );
}
