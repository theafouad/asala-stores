"use client";
import Link from "next/link";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { findCustomers, saveCustomer, sell } from "@/actions/shop";
import { call, Swatch, toast } from "@/components/client";
import { Color } from "@/components/ui";
import { norm as baseNorm } from "@/lib/coding";
import { computeDiscount, giftLabel, oneAwayFromGift, type DiscountRule } from "@/lib/discount";
import { docNo, egp, PAYMENTS } from "@/lib/format";

export type PosItem = { id: number; productId: number; categoryId: number; category: string; name: string; size: string; color: string; sku: string; barcode: string; price: number; qty: number; place: string; away: string };
type Customer = { id: number; name: string; phone: string | null };
type Pay = keyof typeof PAYMENTS;

// الكاشير ممكن يكتب من غير همزات أو بتاء مربوطة، والماسح ممكن يكتب أرقام عربي
const norm = (s: string) => baseNorm(s).replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join(""));

export function Pos({ items, discounts, canAddCustomer, branch, picker, canCredit }: { branch: { id: number; name: string }; picker: React.ReactNode; canCredit: boolean; items: PosItem[]; discounts: DiscountRule[]; canAddCustomer: boolean }) {
  const [q, setQ] = useState(""), dq = useDeferredValue(q);
  const [cat, setCat] = useState<number | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [cart, setCart] = useState<Map<number, number>>(new Map());
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [discountId, setDiscountId] = useState<number | null>(null);
  const [pay, setPay] = useState<Pay>("cash");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [done, setDone] = useState<{ id: number; total: number } | null>(null);
  const [cash, setCash] = useState(""), [onAccount, setOnAccount] = useState(false);
  const key = useRef(""), search = useRef<HTMLInputElement>(null);

  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const products = useMemo(() => {
    const m = new Map<number, { id: number; name: string; category: string; categoryId: number; price: number; list: PosItem[]; hay: string }>();
    for (const i of items) {
      const p = m.get(i.productId);
      if (p) { p.list.push(i); p.hay += ` ${i.barcode} ${i.sku.toLowerCase()} ${norm(i.color)}`; }
      else m.set(i.productId, { id: i.productId, name: i.name, category: i.category, categoryId: i.categoryId, price: i.price, list: [i], hay: norm(`${i.name} ${i.category} ${i.barcode} ${i.sku} ${i.color}`) });
    }
    return [...m.values()];
  }, [items]);
  const cats = useMemo(() => [...new Map(items.map((i) => [i.categoryId, i.category]))], [items]);
  const words = norm(dq).split(/\s+/).filter(Boolean);
  const shown = products.filter((p) => (cat === null || p.categoryId === cat) && words.every((w) => p.hay.includes(w)));

  const lines = [...cart].flatMap(([id, qty]) => { const i = byId.get(id); return i ? [{ ...i, stock: i.qty, qty }] : []; });
  const subtotal = lines.reduce((s, l) => s + l.price * l.qty, 0);
  const options = discounts.map((d) => ({ d, off: computeDiscount(d, lines, customer?.id ?? null).total })).filter((o) => o.off > 0);
  const chosen = options.find((o) => o.d.id === discountId), off = chosen?.off ?? 0, total = subtotal - off;
  const near = lines.length ? discounts.filter((d) => oneAwayFromGift(d, lines, customer?.id ?? null)) : [];
  const over = lines.some((l) => l.qty > l.stock);
  const paid = cash.trim() ? Math.round(Number(norm(cash)) * 100) : NaN, change = paid - total;
  const credit = onAccount ? Math.min(total, Math.max(0, total - (Number.isFinite(paid) ? paid : 0))) : 0;

  // أي تغيير في الفاتورة = طلب جديد، وإعادة المحاولة بنفس الفاتورة = نفس المفتاح
  const signature = JSON.stringify([[...cart], customer?.id, chosen?.d.id, pay, total, credit]);
  useEffect(() => { key.current = newKey(); setError(""); }, [signature]);

  function add(i: PosItem, n = 1) {
    const next = (cart.get(i.id) ?? 0) + n;
    if (n > 0 && next > i.qty) return toast(i.qty ? `المتاح ${i.qty} بس من ${i.name} ${i.size} ${i.color}` : "الصنف ده خلصان", true);
    setDone(null);
    setCart((c) => { const m = new Map(c); if (next <= 0) m.delete(i.id); else m.set(i.id, next); return m; });
  }
  function onScan(e: React.KeyboardEvent) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const code = norm(q), hit = items.find((i) => i.barcode.toLowerCase() === code || i.sku.toLowerCase() === code);
    if (hit) { add(hit); setQ(""); }
    else if (shown.length === 1) setOpen(shown[0].id);
    else if (/^\d{6,}$/.test(code)) { toast("الباركود ده مش متسجل", true); setQ(""); }
  }
  async function submit() {
    if (busy) return;
    setBusy(true); setError("");
    const r = await call(() => sell({ key: key.current, items: lines.map((l) => ({ variantId: l.id, qty: l.qty })), customerId: customer?.id ?? null, discountId: chosen?.d.id ?? null, payment: pay, expectedTotal: total, branchId: branch.id, credit }));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setDone({ id: r.id!, total });
    setCart(new Map()); setCustomer(null); setDiscountId(null); setPay("cash"); setCash(""); setOnAccount(false); setOpen(null); setQ("");
    search.current?.focus();
  }

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[1fr_23rem]">
      <section className="min-w-0">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h1>بيع جديد <span className="font-sans text-base font-normal text-muted">{branch.name}</span></h1>{picker}</div>
        <input ref={search} autoFocus className="input min-h-12 text-lg" type="search" aria-label="بحث أو مسح باركود" placeholder="امسح الباركود أو اكتب اسم الصنف أو كوده" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onScan} />
        <div className="my-3 flex gap-2 overflow-x-auto pb-1">
          {[[null, "الكل"] as const, ...cats].map(([id, name]) => (
            <button key={id ?? 0} type="button" aria-pressed={cat === id} onClick={() => setCat(id)} className={`btn btn-sm ${cat === id ? "" : "btn-2"}`}>{name}</button>
          ))}
        </div>
        <ul className="panel divide-y divide-line">
          {shown.slice(0, 60).map((p) => {
            const isOpen = open === p.id || shown.length === 1, stock = p.list.reduce((s, i) => s + i.qty, 0);
            const sizes = [...new Set(p.list.map((i) => i.size))], colors = [...new Set(p.list.map((i) => i.color))];
            return (
              <li key={p.id}>
                <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : p.id)} className="flex w-full items-center gap-3 px-4 py-3 text-start hover:bg-ground">
                  <span className="min-w-0 flex-1"><b className="font-medium">{p.name}</b><span className="mt-1 flex gap-1">{colors.map((c) => <Swatch key={c} name={c} />)}</span></span>
                  <span className={`text-[.87rem] ${stock ? "text-muted" : "text-bad"}`}>{stock ? `${stock} قطعة` : "خلصان"}</span>
                  <span className="n w-24 text-end font-medium">{egp(p.price)}</span>
                </button>
                {isOpen && (
                  <div className="scroll px-4 pb-4">
                    <table className="border-separate border-spacing-1">
                      <thead><tr><td />{sizes.map((s) => <th key={s} className="px-1 text-[.87rem] font-medium text-muted">{s}</th>)}</tr></thead>
                      <tbody>{colors.map((c) => (
                        <tr key={c}><th className="pe-3 text-start font-normal whitespace-nowrap"><Color name={c} /></th>
                          {sizes.map((s) => {
                            const i = p.list.find((x) => x.size === s && x.color === c), n = i ? cart.get(i.id) ?? 0 : 0;
                            return <td key={s}>{i && (
                              <button type="button" title={`${i.sku}، ${i.place || "مفيش رصيد هنا"}${i.away ? `. في فروع تانية: ${i.away}` : ""}`} disabled={!i.qty} onClick={() => add(i)} aria-label={`أضف ${p.name} ${s} ${c}، المتاح ${i.qty}`}
                                className={`n h-11 min-w-14 rounded-md border px-2 disabled:border-dashed disabled:bg-ground disabled:text-muted ${n ? "border-wine bg-wine-soft font-semibold text-wine" : "border-[#cfc4cb] bg-white enabled:hover:border-wine"}`}>
                                {i.qty ? (n ? `${n} / ${i.qty}` : i.qty) : "0"}
                              </button>)}</td>;
                          })}</tr>
                      ))}</tbody>
                    </table>
                    <p className="mt-1 text-[.85rem] text-muted">الرقم هو المتاح. اضغط عليه عشان تضيف قطعة.</p>
                    {p.list.some((i) => !i.qty && i.away) && <ul className="mt-1 text-[.87rem]">{p.list.filter((i) => !i.qty && i.away).slice(0, 6).map((i) => <li key={i.id}>{i.size} {i.color}: موجود في {i.away}</li>)}</ul>}
                  </div>
                )}
              </li>
            );
          })}
          {shown.length > 60 && <li className="px-4 py-3 text-center text-muted">فيه {shown.length - 60} منتج كمان. اكتب جزء من الاسم أو امسح الباركود.</li>}
          {!shown.length && <li className="px-4 py-8 text-center text-muted">مفيش صنف بالاسم ده. جرّب كلمة تانية أو قسم تاني.</li>}
        </ul>
      </section>

      <aside className="lg:sticky lg:top-6" style={{ "--lace": "#fff" } as React.CSSProperties}>
        <div className="rounded-t-lg bg-white px-4 pt-4 pb-3">
          <h2 className="mb-2">الفاتورة</h2>
          {done && <p role="status" className="mb-3 rounded-md bg-good-soft px-3 py-2 text-good">فاتورة {docNo(done.id)} اتسجلت، {egp(done.total)}. <Link className="font-semibold underline" href={`/sales/${done.id}`}>اطبعها</Link></p>}
          {!lines.length ? !done && <p className="py-6 text-center text-muted">امسح باركود أو اختار صنف عشان تبدأ</p> : (
            <ul className="max-h-[38vh] divide-y divide-line overflow-y-auto">
              {lines.map((l) => (
                <li key={l.id} className="py-2">
                  <div className="flex justify-between gap-2"><span>{l.name}</span><span className="n">{egp(l.price * l.qty)}</span></div>
                  <div className="mt-1 flex items-center justify-between gap-2 text-[.87rem] text-muted">
                    <span>{l.size}، {l.color}<span className="block">{l.place}</span></span>
                    <span className="flex flex-none items-center gap-1">
                      <button type="button" className="btn btn-2 btn-sm w-9 px-0" aria-label={`قلل ${l.name}`} onClick={() => add(l, -1)}>−</button>
                      <b className="n w-7 text-center text-ink">{l.qty}</b>
                      <button type="button" className="btn btn-2 btn-sm w-9 px-0" aria-label={`زود ${l.name}`} onClick={() => add({ ...l, qty: l.stock })}>+</button>
                    </span>
                  </div>
                  {l.qty > l.stock && <p className="text-[.87rem] text-bad">المتاح دلوقتي {l.stock} بس</p>}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 grid gap-3 border-t border-line pt-3">
            <CustomerPicker value={customer} onChange={setCustomer} canAdd={canAddCustomer} />
            <label className="field"><span>الخصم</span>
              <select className="input" value={chosen?.d.id ?? ""} disabled={!options.length} onChange={(e) => setDiscountId(Number(e.target.value) || null)}>
                <option value="">{options.length ? "من غير خصم" : lines.length ? "مفيش خصم متاح للفاتورة دي" : "أضف أصناف الأول"}</option>
                {options.map((o) => <option key={o.d.id} value={o.d.id}>{o.d.name} (−{egp(o.off)})</option>)}
              </select></label>
            {near.map((d) => <p key={d.id} className="rounded-md bg-wine-soft px-3 py-2 text-[.93rem] text-wine">{d.name}: ناقص قطعة واحدة وتاخد هدية{d.name.includes("هدية") ? "" : ` (${giftLabel(d.value)})`}</p>)}
            <fieldset className="grid grid-cols-4 gap-1"><legend className="mb-1 text-[.87rem] font-medium">الدفع</legend>
              {(Object.keys(PAYMENTS) as Pay[]).map((p) => <button key={p} type="button" aria-pressed={pay === p} onClick={() => setPay(p)} className={`btn btn-sm px-1 ${pay === p ? "" : "btn-2"}`}>{PAYMENTS[p]}</button>)}
            </fieldset>
            {canCredit && lines.length > 0 && <label className="check"><input type="checkbox" checked={onAccount} disabled={!customer} onChange={(e) => setOnAccount(e.target.checked)} />الباقي آجل على العميل{!customer && <span className="text-[.85rem] text-muted">(اختار العميل الأول)</span>}</label>}
            {(pay === "cash" || onAccount) && lines.length > 0 && <label className="flex items-center gap-2"><span className="flex-none">المدفوع</span><input className="input n" inputMode="decimal" value={cash} onChange={(e) => setCash(e.target.value)} />{!onAccount && cash && Number.isFinite(change) && <b className={`n flex-none ${change < 0 ? "text-bad" : ""}`}>{change < 0 ? "ناقص" : "الباقي"} {egp(Math.abs(change))}</b>}</label>}
            <dl className="n grid grid-cols-[1fr_auto] gap-y-1">
              {off > 0 && <><dt>قبل الخصم</dt><dd>{egp(subtotal)}</dd><dt>الخصم</dt><dd>{egp(-off)}</dd></>}
              <dt className="font-head text-lg font-semibold">الإجمالي</dt><dd className="font-head text-lg font-semibold">{egp(total)}</dd>
            </dl>
            {credit > 0 && <p className="flex justify-between rounded-md bg-warn-soft px-3 py-2 text-warn"><span>هيتسجل على {customer?.name}</span><b className="n">{egp(credit)}</b></p>}
            {error && <p role="alert" className="rounded-md bg-bad-soft px-3 py-2 text-bad">{error}</p>}
            <button type="button" className="btn min-h-12 text-lg" disabled={!lines.length || busy || over || (onAccount && !customer)} onClick={submit}>{busy ? "بيسجل…" : "تسجيل البيع"}</button>
          </div>
        </div>
        <div className="lace-bottom" />
      </aside>
    </div>
  );
}

function CustomerPicker({ value, onChange, canAdd }: { value: Customer | null; onChange: (c: Customer | null) => void; canAdd: boolean }) {
  const [q, setQ] = useState(""), [found, setFound] = useState<Customer[] | null>(null);
  const [adding, setAdding] = useState(false), [name, setName] = useState(""), [phone, setPhone] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => {
    if (q.trim().length < 2) return setFound(null);
    let live = true;
    const id = setTimeout(() => findCustomers(q.trim()).then((r) => live && setFound(r), () => {}), 250);
    return () => { live = false; clearTimeout(id); };
  }, [q]);
  if (value) return <div className="flex items-center justify-between gap-2"><span>العميل: <b className="font-medium">{value.name}</b></span><button type="button" className="text-wine underline" onClick={() => onChange(null)}>شيله</button></div>;
  if (adding) return (
    <div className="grid gap-2">
      <input className="input" aria-label="اسم العميل" placeholder="اسم العميل" value={name} onChange={(e) => setName(e.target.value)} />
      <input className="input" aria-label="التليفون" placeholder="التليفون" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
      <div className="flex gap-2">
        <button type="button" className="btn btn-sm" disabled={busy} onClick={async () => {
          const fd = new FormData(); fd.set("name", name); fd.set("phone", phone);
          setBusy(true); const r = await call(() => saveCustomer(null, fd)); setBusy(false);
          if (!r.ok) return toast(r.error, true);
          onChange({ id: r.id!, name: name.trim(), phone }); setAdding(false); setQ("");
        }}>إضافة العميل</button>
        <button type="button" className="btn btn-2 btn-sm" onClick={() => setAdding(false)}>رجوع</button>
      </div>
    </div>
  );
  return (
    <div className="field"><span>العميل (اختياري)</span>
      <input className="input" aria-label="ابحث عن عميل" placeholder="الاسم أو التليفون" value={q} onChange={(e) => setQ(e.target.value)} />
      {found && <ul className="rounded-md border border-line">{found.map((c) => <li key={c.id}><button type="button" className="flex w-full justify-between px-3 py-2 hover:bg-ground" onClick={() => { onChange(c); setQ(""); }}><span>{c.name}</span><span className="n text-muted">{c.phone}</span></button></li>)}
        {!found.length && <li className="px-3 py-2 text-muted">مش متسجل</li>}
        {canAdd && <li className="border-t border-line"><button type="button" className="w-full px-3 py-2 text-start text-wine" onClick={() => { setAdding(true); const d = /^[\d٠-٩+\s]+$/.test(q); setPhone(d ? q.trim() : ""); setName(d ? "" : q.trim()); }}>إضافة عميل جديد</button></li>}</ul>}
    </div>
  );
}
