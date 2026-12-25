"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { count } from "@/actions/ops";
import { call, toast } from "@/components/client";
import { digits, ItemPicker, lookup, type CatalogItem } from "@/components/item-picker";
import { Color, Panel, Table } from "@/components/ui";

type Line = { variantId: number; shelfId: number | null; qty: number };
const keyOf = (v: number, s: number | null) => `${v}:${s ?? 0}`;
/** صوت قصير: نغمة عالية = اتسجل، واطية = الباركود مش معروف */
let ctx: AudioContext | null = null;
function beep(ok: boolean) { try { ctx ??= new AudioContext(); const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = ok ? 1100 : 260; g.gain.value = 0.08; o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + (ok ? 0.07 : 0.3)); } catch { /* من غير صوت */ } }

export function Counter({ id, userId, items, saved, shelves }: { id: number; userId: number; items: CatalogItem[]; saved: Line[]; shelves: { id: number; code: string }[] | null }) {
  const [lines, setLines] = useState(() => new Map(saved.map((l) => [keyOf(l.variantId, l.shelfId), l])));
  const [shelf, setShelf] = useState<number | null>(null), [last, setLast] = useState<CatalogItem | null>(null), [unsent, setUnsent] = useState(0), [camera, setCamera] = useState(false), [canCam, setCanCam] = useState(false);
  const by = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const queue = useRef(new Map<string, Line>()), sending = useRef(false), store = `asala-count-${id}-${userId}`;

  // كل عدة بتتحفظ على الجهاز الأول، وبتتبعت في الخلفية. النت أو السيرفر لو وقعوا مايضيعش عد.
  const persist = () => { setUnsent(queue.current.size); try { if (queue.current.size) localStorage.setItem(store, JSON.stringify([...queue.current.values()])); else localStorage.removeItem(store); } catch { /* تخزين مقفول */ } };
  async function flush() {
    if (sending.current) return;
    sending.current = true;
    while (queue.current.size) {
      const [k, l] = queue.current.entries().next().value!, r = await call(() => count(id, l));
      if (!r.ok) { if (!r.error.includes("اتصال")) { toast(r.error, true); if (queue.current.get(k) === l) queue.current.delete(k); persist(); continue; } break; }
      if (queue.current.get(k) === l) queue.current.delete(k); // لو اتغيرت أثناء الإرسال بتتبعت تاني
      persist();
    }
    sending.current = false;
  }
  useEffect(() => {
    setCanCam("BarcodeDetector" in window && !!navigator.mediaDevices);
    try { for (const l of JSON.parse(localStorage.getItem(store) ?? "[]") as Line[]) { queue.current.set(keyOf(l.variantId, l.shelfId), l); setLines((m) => new Map(m).set(keyOf(l.variantId, l.shelfId), l)); } } catch { /* فاضي */ }
    persist(); void flush();
    const t = setInterval(() => void flush(), 5000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const latest = useRef(lines); latest.current = lines;
  function put(i: CatalogItem, qty: number) {
    if (shelves && !shelf) { beep(false); return toast("اختار الرف اللي بتعده الأول", true); }
    const k = keyOf(i.id, shelf), l = { variantId: i.id, shelfId: shelf, qty }, m = new Map(latest.current);
    m.delete(k); // آخر صنف اتعد بيطلع فوق
    const next = new Map([[k, l], ...m]);
    latest.current = next; setLines(next); setLast(i);
    queue.current.set(k, l); persist(); void flush();
  }
  const add = (i: CatalogItem) => { put(i, (latest.current.get(keyOf(i.id, shelf))?.qty ?? 0) + 1); if (!shelves || shelf) beep(true); };
  const miss = (c: string) => { beep(false); toast(`الباركود ${c} مش متسجل في الأصناف${items.length ? "" : " دي"}. حط القطعة على جنب`, true); };
  const shown = [...lines.values()].filter((l) => !shelves || l.shelfId === shelf), total = shown.reduce((s, l) => s + l.qty, 0);
  return (
    <>
      <div className="panel grid gap-3 p-4">
        {shelves && <label className="field max-w-xs"><span>الرف اللي بتعده</span><select className="input min-h-12" value={shelf ?? ""} onChange={(e) => setShelf(Number(e.target.value) || null)}><option value="">اختار الرف</option>{shelves.map((s) => <option key={s.id} value={s.id}>{s.code}{[...lines.values()].some((l) => l.shelfId === s.id) ? " (اتعد فيه)" : ""}</option>)}</select></label>}
        <ItemPicker items={items} onPick={add} onMiss={miss} placeholder="امسح باركود كل قطعة، أو اكتب اسم الصنف" />
        {canCam && <button type="button" className="btn btn-2 justify-self-start" onClick={() => setCamera(!camera)}>{camera ? "قفل الكاميرا" : "المسح بكاميرا الموبايل"}</button>}
        {camera && <Camera onCode={(c) => { const i = lookup(items, c); if (i) add(i); else miss(c); }} />}
        <p className="flex flex-wrap items-center justify-between gap-2"><span>{last ? <>آخر صنف: <b className="font-medium">{last.name} {last.size} {last.color}</b>، العدد <b className="n text-lg text-wine">{lines.get(keyOf(last.id, shelf))?.qty ?? 0}</b></> : "كل مسحة = قطعة. ولو عندك كمية كبيرة، امسح مرة وعدّل الرقم تحت."}</span><span className={unsent ? "text-warn" : "text-good"}>{unsent ? `${unsent} صنف لسه بيتبعت، ومحفوظين على الجهاز` : "كله محفوظ"}</span></p>
      </div>
      <Panel title={`اللي انت عديته${shelves && shelf ? ` على ${shelves.find((s) => s.id === shelf)?.code}` : ""}`} side={<span className="n">{shown.length} صنف، {total} قطعة</span>}>
        <Table head={["الصنف", "العدد"]} empty="لسه ماعديتش حاجة هنا" count={shown.length}>
          {shown.slice(0, 200).map((l) => { const i = by.get(l.variantId); return i && <tr key={keyOf(l.variantId, l.shelfId)}><td>{i.name}<div className="flex gap-2 text-muted"><span dir="ltr">{i.size}</span><Color name={i.color} /></div></td><td><input className="input n w-24" inputMode="numeric" aria-label={`عدد ${i.name} ${i.size} ${i.color}`} defaultValue={l.qty} key={l.qty} onBlur={(e) => { const v = digits(e.target.value); if (/^\d{1,6}$/.test(v)) { if (Number(v) !== l.qty) put(i, Number(v)); } else e.target.value = String(l.qty); }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} /></td></tr>; })}
        </Table>
      </Panel>
    </>
  );
}
type Detector = { detect(v: HTMLVideoElement): Promise<{ rawValue: string }[]> };
function Camera({ onCode }: { onCode: (c: string) => void }) {
  const video = useRef<HTMLVideoElement>(null), cb = useRef(onCode); cb.current = onCode;
  const [error, setError] = useState("");
  useEffect(() => {
    let stream: MediaStream | null = null, live = true, lastCode = "", lastAt = 0;
    const D = (window as unknown as { BarcodeDetector: new (o: object) => Detector }).BarcodeDetector, det = new D({ formats: ["ean_13", "ean_8", "upc_a", "code_128", "code_39", "qr_code"] });
    void (async () => {
      try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } }); } catch { return setError("اسمح للمتصفح يستخدم الكاميرا"); }
      if (!live || !video.current) return stream.getTracks().forEach((t) => t.stop());
      video.current.srcObject = stream; await video.current.play().catch(() => {});
      while (live) {
        const [r] = await det.detect(video.current).catch(() => []), now = Date.now();
        // نفس الباركود قدام الكاميرا مابيتعدش مرتين إلا بعد ثانية ونص
        if (r && (r.rawValue !== lastCode || now - lastAt > 1500)) { lastCode = r.rawValue; lastAt = now; cb.current(r.rawValue); }
        await new Promise((f) => setTimeout(f, 180));
      }
    })();
    return () => { live = false; stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return error ? <p className="text-bad">{error}</p> : <video ref={video} muted playsInline className="max-h-72 w-full max-w-md rounded-md bg-black object-cover" />;
}
