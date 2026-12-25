"use client";
import { useState } from "react";
import { Field } from "./ui";
export function RestoreForm({ fresh }: { fresh?: boolean }) {
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  return (
    <form className="grid gap-3" onSubmit={async (e) => {
      e.preventDefault(); const fd = new FormData(e.currentTarget), f = fd.get("file") as File;
      if (!fresh && location.protocol === "https:" && f.size > 4_300_000) return setError("الملف أكبر من حد الرفع على الويب (4 ميجا). استرجعه بأمر restore من الدليل");
      setBusy(true); setError("");
      const res = await fetch("/api/restore", { method: "POST", body: fd }).catch(() => null), r = await res?.json().catch(() => null);
      setBusy(false);
      if (!res?.ok) return setError(r?.error ?? "الاسترجاع ماتمش. البيانات الحالية زي ما هي");
      location.href = "/login";
    }}>
      <div className="grid gap-3 sm:grid-cols-2"><Field label="ملف النسخة"><input type="file" name="file" accept=".asala" className="input" required /></Field><Field label="كلمة سر الملف (لو موجودة)"><input type="password" name="password" className="input" dir="ltr" autoComplete="off" /></Field>{!fresh && <Field label="اكتب: استرجاع"><input name="confirm" className="input" required autoComplete="off" /></Field>}</div>
      {error && <p role="alert" className="rounded-md bg-bad-soft px-3 py-2 text-bad">{error}</p>}
      <button className={`btn justify-self-start ${fresh ? "" : "btn-bad"}`} disabled={busy}>{busy ? "بيراجع وبيسترجع…" : "استرجاع من الملف"}</button>
    </form>
  );
}
