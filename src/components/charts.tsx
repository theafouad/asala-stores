"use client";
import { useEffect, useRef, useState } from "react";
import { Swatch } from "./client";

const nice = (max: number) => {
  if (max <= 0) return { top: 4, step: 1 };
  const raw = max / 4, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  return { top: Math.ceil(max / step) * step, step };
};
const compact = (n: number) => (n >= 10000 ? `${Math.round(n / 100) / 10}K` : n.toLocaleString("en-US", { maximumFractionDigits: 1 }));

/** خط واحد عبر الزمن. الزمن من الشمال لليمين. */
export function LineChart({ data, unit, label, height = 220 }: { data: { x: string; y: number; note?: string }[]; unit: string; label: string; height?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(700);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, e.contentRect.width)));
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, []);
  const m = { l: 46, r: 14, t: 12, b: 26 }, iw = w - m.l - m.r, ih = height - m.t - m.b;
  const { top, step } = nice(Math.max(...data.map((d) => d.y), 0));
  const X = (i: number) => m.l + (data.length > 1 ? (i / (data.length - 1)) * iw : iw / 2), Y = (v: number) => m.t + ih - (Math.max(0, v) / top) * ih;
  const line = data.map((d, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(d.y).toFixed(1)}`).join("");
  const every = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(iw / 80))));
  const cur = at === null ? null : data[at];
  return (
    <div ref={box} dir="ltr" className="relative px-2 pb-2" tabIndex={0} role="group" aria-label={`${label}. استخدم الأسهم للتنقل بين الأيام`}
      onKeyDown={(e) => {
        const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (d) { e.preventDefault(); setAt((a) => Math.min(data.length - 1, Math.max(0, (a ?? (d > 0 ? -1 : data.length)) + d))); }
      }} onBlur={() => setAt(null)}>
      <svg width="100%" height={height} viewBox={`0 0 ${w} ${height}`} role="img" aria-label={label} className="block touch-pan-y"
        onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setAt(Math.min(data.length - 1, Math.max(0, Math.round((((e.clientX - r.left) * w) / r.width - m.l) / (iw / Math.max(1, data.length - 1)))))); }}
        onPointerLeave={() => setAt(null)}>
        {Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step).map((v) => (
          <g key={v}><line x1={m.l} x2={w - m.r} y1={Y(v)} y2={Y(v)} stroke="#e8e1e6" /><text x={m.l - 8} y={Y(v) + 4} textAnchor="end" fontSize="11.5" fill="#6f5f69">{compact(v)}</text></g>
        ))}
        {data.map((d, i) => (i % every === 0 && (i === 0 || X(data.length - 1) - X(i) > 40 || i === data.length - 1)) && <text key={i} x={X(i)} y={height - 7} textAnchor={i ? "middle" : "start"} fontSize="11.5" fill="#6f5f69">{d.x}</text>)}
        <path d={`${line}L${X(data.length - 1)},${m.t + ih}L${X(0)},${m.t + ih}Z`} fill="#8c1d4b" opacity=".1" />
        <path d={line} fill="none" stroke="#8c1d4b" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {cur && <><line x1={X(at!)} x2={X(at!)} y1={m.t} y2={m.t + ih} stroke="#6f5f69" /><circle cx={X(at!)} cy={Y(cur.y)} r="5" fill="#8c1d4b" stroke="#fff" strokeWidth="2" /></>}
      </svg>
      {cur && (
        <div dir="rtl" role="status" className="pointer-events-none absolute top-1 rounded-md border border-line bg-white px-3 py-1.5 text-[.85rem] shadow-md" style={{ left: Math.min(Math.max(X(at!) - 65, 4), Math.max(4, w - 160)) }}>
          <b className="n">{cur.y.toLocaleString("en-US", { maximumFractionDigits: 0 })} {unit}</b><div className="text-muted">{cur.x}{cur.note && `، ${cur.note}`}</div>
        </div>
      )}
    </div>
  );
}

/** أعمدة أفقية: القيمة مكتوبة جنب كل عمود، والتفاصيل عند الوقوف عليه */
export function Bars({ data, format }: { data: { name: string; value: number; tip?: string; swatch?: boolean }[]; format?: "egp" | "n" }) {
  const max = Math.max(...data.map((d) => d.value), 1);
  if (!data.length) return <p className="px-4 pb-6 text-muted">مفيش بيانات في الفترة دي</p>;
  return (
    <ul className="grid gap-1 px-4 pb-4">
      {data.map((d) => (
        <li key={d.name} title={d.tip} className="grid grid-cols-[minmax(6.5rem,38%)_1fr] items-center gap-3 rounded py-1 hover:bg-ground">
          <span className="flex items-center gap-1.5">{d.swatch && <Swatch name={d.name} />}{d.name}</span>
          <span className="flex items-center gap-2">
            <span className="h-3.5 rounded-e-[4px] bg-wine" style={{ width: `max(2px, ${(Math.max(0, d.value) / max) * 68}%)` }} />
            <span className="n text-[.88rem]">{format === "egp" ? Math.round(d.value / 100).toLocaleString("en-US") : d.value.toLocaleString("en-US")}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

const RAMP = ["#f6edf2", "#ebcbd9", "#d998b5", "#bf5f8a", "#a03263", "#6d1539"];
export function Heat({ rows, cols, cells, unit }: { rows: string[]; cols: string[]; cells: number[][]; unit: string }) {
  const max = Math.max(...cells.flat(), 0.01);
  return (
    <div className="scroll px-4 pb-4">
      <table className="w-full min-w-[34rem] border-separate border-spacing-[2px] text-[.8rem]">
        <thead><tr><td />{cols.map((c) => <th key={c} className="font-normal text-muted">{c}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={r}><th className="pe-2 text-start font-medium whitespace-nowrap">{r}</th>
            {cells[i].map((v, j) => {
              const k = v <= 0 ? 0 : Math.min(5, Math.ceil((v / max) * 5));
              return <td key={j} title={`${r}، ${cols[j]}: ${v.toFixed(1)} ${unit}`} className="n h-8 rounded-[3px] text-center hover:outline-2 hover:outline-ink" style={{ background: RAMP[k], color: k >= 3 ? "#fff" : "#2a1a24" }}>{v >= 0.05 ? v.toFixed(1) : ""}</td>;
            })}</tr>
        ))}</tbody>
      </table>
    </div>
  );
}
