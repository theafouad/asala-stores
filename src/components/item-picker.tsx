"use client";
import { useMemo, useRef, useState } from "react";
import { norm } from "@/lib/coding";
export type CatalogItem = { id: number; sku: string; barcode: string; legacy: string; name: string; size: string; color: string; qty?: number };
export const digits = (s: string) => s.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).trim();
/** بحث أو مسح: الباركود بيضيف فورًا، والاسم بيعرض اختيارات */
export function ItemPicker({ items, onPick, onMiss, placeholder }: { items: CatalogItem[]; onPick: (i: CatalogItem) => void; onMiss: (code: string) => void; placeholder: string }) {
  const [q, setQ] = useState(""), box = useRef<HTMLInputElement>(null);
  const codes = useMemo(() => { const m = new Map<string, CatalogItem>(); for (const i of items) { if (i.legacy) m.set(i.legacy.toUpperCase(), i); } for (const i of items) { m.set(i.sku, i); m.set(i.barcode.toUpperCase(), i); } return m; }, [items]);
  const hay = useMemo(() => items.map((i) => ({ i, h: norm(`${i.name} ${i.size} ${i.color} ${i.sku} ${i.barcode} ${i.legacy}`) })), [items]);
  const words = norm(digits(q)).split(" ").filter(Boolean), found = words.length ? hay.filter((x) => words.every((w) => x.h.includes(w))).slice(0, 12).map((x) => x.i) : [];
  const take = (i: CatalogItem) => { onPick(i); setQ(""); box.current?.focus(); };
  return (
    <div className="relative">
      <input ref={box} autoFocus type="search" className="input min-h-12 text-lg" aria-label={placeholder} placeholder={placeholder} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        const code = digits(q).toUpperCase(), hit = codes.get(code) ?? (found.length === 1 ? found[0] : undefined);
        if (hit) take(hit); else if (code && !found.length) { onMiss(code); setQ(""); }
      }} />
      {found.length > 0 && <ul className="absolute inset-x-0 top-full z-10 mt-1 max-h-80 overflow-y-auto rounded-md border border-line bg-white shadow-md">{found.map((i) => <li key={i.id}><button type="button" className="flex w-full justify-between gap-3 px-4 py-2 text-start hover:bg-ground" onClick={() => take(i)}><span>{i.name} <span className="text-muted">{i.size}، {i.color}</span></span><span className="n text-[.85rem] text-muted" dir="ltr">{i.qty === undefined ? i.sku : i.qty}</span></button></li>)}</ul>}
    </div>
  );
}
export const lookup = (items: CatalogItem[], code: string) => { const c = digits(code).toUpperCase(); return items.find((i) => i.barcode.toUpperCase() === c || i.sku === c) ?? items.find((i) => i.legacy && i.legacy.toUpperCase() === c); };
