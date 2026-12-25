"use client";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { toast } from "@/components/client";
import { Field, Panel, Table, Tag } from "@/components/ui";
import { build, ENTITIES, guess, type Built, type Entity, type FieldDef, type Mapping, type SourceTable } from "@/lib/access-map";
import { num } from "@/lib/format";
import type { Report } from "@/services/import";

type Maps = Partial<Record<Entity, Mapping | null>>;
type Reply = Report & { saved: boolean; errorCount: number; warningCount: number };
const show = (v: unknown) => (v === null || v === undefined ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 40));
async function post(url: string, data: unknown) {
  const body = await new Response(new Blob([JSON.stringify(data)]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer();
  if (body.byteLength > 4_000_000) throw new Error("البيانات كبيرة على مرة واحدة. انقل الأصناف الأول، وبعدها الأرصدة لوحدها");
  const res = await fetch(url, { method: "POST", body, headers: { "content-type": "application/octet-stream" } }).catch(() => { throw new Error("مفيش اتصال بالسيرفر. جرّب تاني، ومفيش حاجة هتتكرر"); });
  const r = await res.json().catch(() => null);
  if (!res.ok || !r) throw new Error(r?.error ?? "السيرفر ماردش صح. جرّب تاني");
  return r;
}

export function AccessImport({ colors, sizes }: { colors: string[]; sizes: string[] }) {
  const [tables, setTables] = useState<SourceTable[] | null>(null), [maps, setMaps] = useState<Maps>({}), [file, setFile] = useState(""), [password, setPassword] = useState(""), [busy, setBusy] = useState(""), [error, setError] = useState(""), [tab, setTab] = useState<Entity>("items");
  const [report, setReport] = useState<Reply | null>(null), [archived, setArchived] = useState<number | null>(null), input = useRef<HTMLInputElement>(null);
  const built = useMemo<Built | null>(() => { try { return tables && build(tables, maps, { colors, sizes }, file); } catch (e) { console.error(e); return null; } }, [tables, maps, colors, sizes, file]);

  async function open(f: File) {
    setError(""); setReport(null); setArchived(null); setBusy("read");
    try {
      if (f.size > 1_500_000_000) throw new Error("الملف أكبر من 1.5 جيجا");
      const [{ default: MDBReader }, { Buffer }] = await Promise.all([import("mdb-reader/browser"), import("buffer")]);
      await new Promise((r) => setTimeout(r, 30)); // الشاشة تقول «بيقرا» قبل الشغل التقيل
      let db;
      try { db = new MDBReader(Buffer.from(await f.arrayBuffer()) as never, password ? { password } : {}); } catch (e) { throw new Error(/password/i.test(String(e)) ? "الملف عليه كلمة سر. اكتبها فوق واختار الملف تاني" : "الملف ده مش قاعدة Access سليمة، أو مفتوح في برنامج تاني. اقفل Softmagic وانسخ الملف وجرّب النسخة"); }
      const out: SourceTable[] = [], failed: string[] = [];
      for (const name of db.getTableNames()) {
        try { const t = db.getTable(name); out.push({ name, columns: t.getColumnNames(), rows: t.getData() as SourceTable["rows"] }); } catch { failed.push(name); }
        await new Promise((r) => setTimeout(r));
      }
      if (!out.some((t) => t.rows.length)) throw new Error("الملف مفيهوش بيانات. ممكن يكون ملف البرنامج نفسه: دوّر على ملف البيانات، وغالبًا هو الأكبر حجمًا في فولدر البرنامج");
      if (failed.length) toast(`جداول ماتقرتش: ${failed.slice(0, 5).join("، ")}`, true);
      out.sort((a, b) => b.rows.length - a.rows.length);
      // نفس اختيارات الفرع اللي قبله لو الجداول هي هي
      let saved: Maps = {};
      try { saved = JSON.parse(localStorage.getItem("asala-access-map") ?? "{}"); } catch { /* مفيش */ }
      const ok = (m?: Mapping | null) => !!m && out.some((t) => t.name === m.table && Object.values(m.fields).every((p) => !p || m.header || t.columns.includes(p.col)));
      setTables(out); setFile(f.name); setMaps(Object.fromEntries(ENTITIES.map((e) => [e.key, ok(saved[e.key]) ? saved[e.key] : guess(out, e.key)])));
    } catch (e) { setTables(null); setError((e as Error).message); } finally { setBusy(""); }
  }
  const update = (e: Entity, m: Mapping | null) => { setReport(null); const next = { ...maps, [e]: m }; setMaps(next); try { localStorage.setItem("asala-access-map", JSON.stringify(next)); } catch { /* عادي */ } };
  const missing = ENTITIES.flatMap((e) => { const m = maps[e.key]; return m ? e.fields.filter((f) => f.required && !m.fields[f.key]).map((f) => `${e.title}: ${f.title}`) : []; });
  if (maps.balances && !maps.balances.fields.location && !maps.balances.fixed) missing.push("أرصدة المخازن: اسم المخزن أو الفرع");
  async function send(apply: boolean) {
    if (!built) return;
    setBusy(apply ? "save" : "check"); setError("");
    try {
      if (built.sheets.length) { const r: Reply = await post(`/api/import?kind=book${apply ? "&apply=1" : ""}`, { sheets: built.sheets }); setReport(r); if (r.errorCount) return; }
      if (apply && built.legacy.length) {
        let saved = 0;
        for (let i = 0; i < built.legacy.length; i += 4000) { saved += (await post("/api/import?kind=legacy", { rows: built.legacy.slice(i, i + 4000), last: i + 4000 >= built.legacy.length })).saved; setArchived(saved); }
      }
      if (apply) toast("البيانات اتنقلت");
    } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  }
  const def = ENTITIES.find((e) => e.key === tab)!, m = maps[tab] ?? null, base = tables?.find((t) => t.name === m?.table), head = tables?.find((t) => t.name === m?.header?.table);
  return (
    <>
      <Panel title="اختار ملف البيانات"><div className="grid gap-3 px-4 pb-4">
        <p className="text-muted">اقفل Softmagic الأول، وانسخ ملف ‎.mdb أو ‎.accdb من فولدر البرنامج واشتغل على النسخة. لو كل فرع له ملف، انقلهم واحد ورا التاني: الاختيارات بتتحفظ.</p>
        <div className="flex flex-wrap items-end gap-3"><Field label="كلمة سر الملف (لو موجودة)"><input type="password" className="input w-52" dir="ltr" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          <input ref={input} type="file" accept=".mdb,.accdb,.mde,.accde" className="sr-only" aria-label="ملف Access" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void open(f); }} />
          <button type="button" className="btn" disabled={!!busy} onClick={() => input.current?.click()}>{busy === "read" ? "بيقرا الملف…" : tables ? "ملف تاني" : "اختار الملف"}</button>{tables && <span className="text-muted">{file}: {tables.length} جدول</span>}</div>
        {error && <p role="alert" className="rounded-md bg-bad-soft px-3 py-2 text-bad">{error}</p>}</div></Panel>
      {tables && <>
        <div className="tabs">{ENTITIES.map((e) => <a key={e.key} href={`#${e.key}`} role="button" aria-current={tab === e.key ? "page" : undefined} onClick={(x) => { x.preventDefault(); setTab(e.key); }}>{e.title}{maps[e.key] ? ` (${num(tables.find((t) => t.name === maps[e.key]!.table)?.rows.length ?? 0)})` : ": مش هتتنقل"}</a>)}</div>
        <Panel title={def.title} side={<span className="text-muted">راجع اختيارات النظام وصححها</span>}><div className="grid gap-4 px-4 pb-4">
          <div className="grid gap-3 sm:grid-cols-2"><Field label="الجدول"><select className="input" value={m?.table ?? ""} onChange={(e) => update(tab, e.target.value ? pickFrom(tables, tab, e.target.value) : null)}><option value="">ماتنقلش {def.title}</option>{tables.map((t) => <option key={t.name} value={t.name}>{t.name} ({num(t.rows.length)} صف)</option>)}</select></Field>
            {tab === "sales" && m && <Field label="جدول رأس الفاتورة (التاريخ والعميل)"><select className="input" value={m.header?.table ?? ""} onChange={(e) => { const h = tables.find((t) => t.name === e.target.value); update(tab, { ...m, header: h ? { table: h.name, key: m.header?.key && h.columns.includes(m.header.key) ? m.header.key : h.columns[0], fk: m.header?.fk ?? m.fields.no?.col ?? base!.columns[0] } : undefined, fields: Object.fromEntries(Object.entries(m.fields).filter(([k]) => !def.fields.find((f) => f.key === k)?.header)) }); }}><option value="">كله في نفس الجدول</option>{tables.filter((t) => t.name !== m.table).map((t) => <option key={t.name}>{t.name}</option>)}</select></Field>}
            {m?.header && base && head && <><Field label={`عمود الربط في ${base.name}`}><Cols t={base} v={m.header.fk} on={(fk) => update(tab, { ...m, header: { ...m.header!, fk } })} /></Field><Field label={`بيساوي في ${head.name}`}><Cols t={head} v={m.header.key} on={(key) => update(tab, { ...m, header: { ...m.header!, key } })} /></Field></>}
            {(tab === "balances" || tab === "sales") && m && !m.fields[tab === "balances" ? "location" : "branch"] && <Field label="الملف ده تبع أنهي فرع؟" hint="اسم واحد لكل الصفوف"><input className="input" value={m.fixed ?? ""} onChange={(e) => update(tab, { ...m, fixed: e.target.value })} /></Field>}</div>
          {m && base && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{def.fields.map((f) => <FieldMap key={f.key} f={f} t={f.header && head ? head : base} tables={tables} m={m} on={(p) => update(tab, { ...m, fields: { ...m.fields, [f.key]: p } })} />)}</div>}
          {tab === "items" && m && <label className="check items-start"><input type="checkbox" className="mt-1" checked={!!m.split} onChange={(e) => update(tab, { ...m, split: e.target.checked })} /><span>استخرج المقاس واللون من آخر اسم الصنف. مثلًا «برا قطن 85B أسود» يبقى منتج «برا قطن» بمقاس ولون</span></label>}
        </div></Panel>
        {built && <Preview built={built} tab={tab} />}
        <Panel title="المراجعة والحفظ"><div className="grid gap-3 px-4 pb-4">
          <p>{[...(built?.sheets ?? []).map((s) => `${num(s.rows.length)} ${ENTITIES.find((e) => e.key === s.key)!.title}`), ...(built?.legacy.length ? [`${num(built.legacy.length)} سطر فواتير للأرشيف`] : [])].join("، ") || "مفيش بيانات مختارة"}</p>
          {(built?.notes.length ?? 0) > 0 && <ul className="grid gap-1 rounded-md bg-warn-soft px-4 py-3 text-warn">{built!.notes.map((n) => <li key={n}>{n}.</li>)}</ul>}
          {missing.length > 0 && <p className="text-bad">لازم تختار: {missing.join("، ")}</p>}
          <div className="flex flex-wrap gap-2"><button type="button" className="btn btn-2" disabled={!!busy || missing.length > 0 || !built} onClick={() => send(false)}>{busy === "check" ? "بيراجع…" : "مراجعة من غير حفظ"}</button><button type="button" className="btn" disabled={!!busy || missing.length > 0 || !built || report?.saved || (built.sheets.length > 0 ? !report || report.errorCount > 0 : !built.legacy.length)} onClick={() => send(true)}>{busy === "save" ? "بيحفظ…" : "حفظ في النظام"}</button></div>
          {report && <Table head={["", "الصفوف", "جديد", "هيتعدل", "من غير تغيير"]} empty="" count={report.sheets.length}>{report.sheets.map((s) => <tr key={s.name}><td>{s.name}</td><td className="n">{num(s.rows)}</td><td className="n">{num(s.create)}</td><td className="n">{num(s.update)}</td><td className="n">{num(s.same)}</td></tr>)}</Table>}
          {report && report.notes.map((n) => <p key={n}>{n}.</p>)}
          {report && report.errorCount > 0 && <><p><Tag tone="bad">{report.errorCount} خطأ، ومفيش حاجة اتحفظت</Tag></p><Table head={["", "الصف", "العمود", "المشكلة"]} empty="" count={report.errors.length}>{report.errors.map((e, i) => <tr key={i}><td>{e.sheet}</td><td className="n">{e.row}</td><td>{e.column}</td><td>{e.message}</td></tr>)}</Table></>}
          {archived !== null && <p>الأرشيف: {num(archived)} سطر جديد.</p>}
          {!busy && !error && (report?.saved || archived !== null) && <p className="rounded-md bg-good-soft px-3 py-2 text-good">البيانات اتنقلت. الخطوة الجاية: <Link className="font-semibold underline" href="/stocktakes">جرد افتتاحي لكل فرع ومخزن</Link> عشان الأرصدة القديمة تتظبط على الواقع.</p>}
        </div></Panel></>}
    </>
  );
}
/** جدول غير اللي النظام خمنه: نخمن أعمدته هو */
function pickFrom(tables: SourceTable[], e: Entity, name: string): Mapping {
  const def = ENTITIES.find((x) => x.key === e)!, t = tables.find((x) => x.name === name)!, g = guess(tables.map((x) => (x === t ? { ...x, name: def.tables[0] } : { ...x, name: def.tables.includes(x.name) ? `~${x.name}` : x.name })), e);
  const fix = (n: string) => (n === def.tables[0] ? name : n.replace(/^~/, ""));
  return g ? { ...g, table: name, header: g.header && { ...g.header, table: fix(g.header.table) }, fields: Object.fromEntries(Object.entries(g.fields).map(([k, p]) => [k, p && { ...p, via: p.via && { ...p.via, table: fix(p.via.table) } }])) } : { table: name, fields: {} };
}
const Cols = ({ t, v, on, empty }: { t: SourceTable; v: string; on: (v: string) => void; empty?: string }) => <select className="input" value={v} onChange={(e) => on(e.target.value)}>{empty !== undefined && <option value="">{empty}</option>}{t.columns.map((c) => <option key={c} value={c}>{c}{show(t.rows[0]?.[c]) && ` (${show(t.rows[0][c])})`}</option>)}</select>;
function FieldMap({ f, t, tables, m, on }: { f: FieldDef; t: SourceTable; tables: SourceTable[]; m: Mapping; on: (p: Mapping["fields"][string]) => void }) {
  const p = m.fields[f.key], v = tables.find((x) => x.name === p?.via?.table);
  return (
    <div className={`grid content-start gap-2 rounded-md border p-3 ${f.required && !p ? "border-bad" : "border-line"}`}>
      <label className="field"><span>{f.title}{f.required && " *"}</span><Cols t={t} v={p?.col ?? ""} empty="مش موجود" on={(col) => on(col ? { col } : undefined)} /></label>
      {p && f.link && <label className="field"><span className="font-normal text-muted">لو ده رقم، الاسم من جدول</span><select className="input" value={p.via?.table ?? ""} onChange={(e) => { const x = tables.find((y) => y.name === e.target.value); on({ col: p.col, via: x && { table: x.name, key: x.columns[0], label: x.columns[1] ?? x.columns[0] } }); }}><option value="">مش محتاج</option>{tables.map((x) => <option key={x.name}>{x.name}</option>)}</select></label>}
      {p?.via && v && <div className="grid grid-cols-2 gap-2"><label className="field"><span className="font-normal text-muted">الرقم</span><Cols t={v} v={p.via.key} on={(key) => on({ ...p, via: { ...p.via!, key } })} /></label><label className="field"><span className="font-normal text-muted">الاسم</span><Cols t={v} v={p.via.label} on={(label) => on({ ...p, via: { ...p.via!, label } })} /></label></div>}
    </div>
  );
}
function Preview({ built, tab }: { built: Built; tab: Entity }) {
  const def = ENTITIES.find((e) => e.key === tab)!, rows: Record<string, unknown>[] = tab === "sales" ? built.legacy : built.sheets.find((s) => s.key === tab)?.rows ?? [], cols = def.fields.filter((f) => rows.slice(0, 50).some((r) => r[f.key] !== null && r[f.key] !== undefined && r[f.key] !== ""));
  return <Panel title="كده هتدخل النظام" side={<span className="text-muted">أول 8 من {num(rows.length)}</span>}><Table head={cols.map((c) => c.title)} empty="مفيش صفوف بالاختيارات دي" count={rows.length}>{rows.slice(0, 8).map((r, i) => <tr key={i}>{cols.map((c) => <td key={c.key}>{show(r[c.key])}</td>)}</tr>)}</Table></Panel>;
}
