"use client";
import { useRef, useState } from "react";
import { toast } from "@/components/client";
import { Panel, Table, Tag } from "@/components/ui";
import { num } from "@/lib/format";
import type { Issue, Report } from "@/services/import";

type Reply = Report & { saved: boolean; errorCount: number; warningCount: number };

export function ImportForm() {
  const [file, setFile] = useState<File | null>(null), [report, setReport] = useState<Reply | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState<"" | "check" | "save">(""), [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  async function send(f: File, apply: boolean) {
    setBusy(apply ? "save" : "check"); setError(""); if (!apply) setReport(null);
    try {
      // القراءة هنا الأول: لو الملف اتغير على الجهاز بعد اختياره المتصفح بيرفض إرساله
      const body = await f.arrayBuffer().catch(() => null);
      if (!body) return setError("الملف اتغير على جهازك بعد ما اخترته. اختاره تاني");
      if (body.byteLength > 4_000_000) return setError("الملف أكبر من 4 ميجا. قسّمه على أكتر من ملف");
      const res = await fetch(`/api/import${apply ? "?apply=1" : ""}`, { method: "POST", body, headers: { "content-type": "application/octet-stream" } });
      const r = await res.json();
      if (!res.ok) return setError(r.error ?? "الملف ماترفعش");
      setReport(r);
      if (r.saved) toast("البيانات اتحفظت");
    } catch { setError("مفيش اتصال بالسيرفر. اتأكد من النت وجرّب تاني"); } finally { setBusy(""); }
  }
  const pick = (f?: File | null) => { if (!f) return; setFile(f); if (!/\.xlsx$/i.test(f.name)) { setReport(null); return setError("الملف لازم يكون ‎.xlsx. من Excel اختار «حفظ باسم» ونوع Excel Workbook"); } void send(f, false); };
  const changes = report?.sheets.reduce((s, x) => s + x.create + x.update, 0) ?? 0, edits = !!report?.notes.some((n) => n.includes("هتتعدل"));
  const list = (items: Issue[]) => items.map((e, i) => <tr key={i}><td>{e.sheet}</td><td className="n">{e.row || ""}</td><td>{e.column}</td><td>{e.message}</td></tr>);
  return (
    <>
      <Panel title="ارفع الشيت"><div className="px-4 pb-4">
        <div className={`rounded-lg border-2 border-dashed px-4 py-8 text-center ${over ? "border-wine bg-wine-soft" : "border-[#cfc4cb]"}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); if (!busy) pick(e.dataTransfer.files[0]); }}>
          <input ref={input} type="file" accept=".xlsx" className="sr-only" aria-label="ملف Excel" disabled={!!busy} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
          <button type="button" className="btn" disabled={!!busy} onClick={() => input.current?.click()}>{busy === "check" ? "بيراجع الملف…" : "اختار الملف"}</button>
          <p className="mt-2 text-muted">{file ? file.name : "أو اسحبه وارميه هنا. مفيش حاجة هتتحفظ قبل ما تراجع وتوافق."}</p>
        </div>
        {error && <p role="alert" className="mt-3 rounded-md bg-bad-soft px-3 py-2 text-bad">{error}</p>}
      </div></Panel>
      {report && <div role="status" className="grid gap-4">
        <Panel title={report.saved ? "اتحفظ" : report.errorCount ? report.errorCount === 1 ? "فيه غلطة واحدة لازم تتصلح" : `أخطاء لازم تتصلح: ${report.errorCount}` : "المراجعة تمام"} side={report.saved ? <Tag tone="good">البيانات في النظام دلوقتي</Tag> : report.errorCount ? <Tag tone="bad">مفيش حاجة اتحفظت</Tag> : <Tag tone="good">جاهز للحفظ</Tag>}>
          {report.sheets.length > 0 && <Table head={["الشيت", "الصفوف", "جديد", "هيتعدل", "من غير تغيير"]} empty="" count={report.sheets.length}>{report.sheets.map((s) => <tr key={s.name}><td>{s.name}</td><td className="n">{num(s.rows)}</td><td className="n">{num(s.create)}</td><td className="n">{num(s.update)}</td><td className="n">{num(s.same)}</td></tr>)}</Table>}
          <div className="grid gap-1 px-4 py-3">
            {report.openingQty > 0 && <p>رصيد افتتاحي للمخزن: <b className="n">{num(report.openingQty)}</b> قطعة.</p>}
            {report.notes.map((n) => <p key={n}>{n}.</p>)}
            {!report.saved && !report.errorCount && <div className="mt-2">{changes || edits ? <button type="button" className="btn min-h-12" disabled={!!busy} onClick={() => file && send(file, true)}>{busy === "save" ? "بيحفظ…" : "حفظ البيانات في النظام"}</button> : <p>كل البيانات دي موجودة في النظام زي ما هي، فمفيش حاجة تتحفظ.</p>}</div>}
          </div>
        </Panel>
        {report.errorCount > 0 && <Panel title="الأخطاء" side={<span className="text-muted">{report.errorCount > report.errors.length ? `أول ${report.errors.length}. ` : ""}صححها في Excel وارفع الملف تاني</span>}><Table head={["الشيت", "الصف", "العمود", "المشكلة"]} empty="" count={report.errors.length}>{list(report.errors)}</Table></Panel>}
        {report.warningCount > 0 && <Panel title="تنبيهات" side={<span className="text-muted">مابتمنعش الحفظ</span>}><Table head={["الشيت", "الصف", "العمود", "التنبيه"]} empty="" count={report.warnings.length}>{list(report.warnings)}</Table></Panel>}
      </div>}
    </>
  );
}
