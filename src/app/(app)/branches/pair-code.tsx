"use client";
import { useState } from "react";
import { pairingCode } from "@/actions/ops";
import { toast } from "@/components/client";
export function PairCode({ id }: { id: number }) {
  const [code, setCode] = useState(""), [busy, setBusy] = useState(false);
  if (code) return <span>اكتب على الجهاز: <b dir="ltr" className="n rounded bg-wine-soft px-2 py-1 font-head text-lg text-wine select-all">{code}</b> <span className="text-[.85rem] text-muted">صالح نص ساعة</span></span>;
  return <button type="button" className="btn btn-sm" disabled={busy} onClick={async () => { setBusy(true); const r = await pairingCode(id).catch(() => null); setBusy(false); if (r?.ok) setCode(r.code ?? ""); else toast(r?.ok === false ? r.error : "مفيش اتصال", true); }}>كود ربط</button>;
}
