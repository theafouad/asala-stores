"use client";
import { useTransition } from "react";
import { setWorkBranch } from "@/actions/ops";
import { call, toast } from "./client";
export function BranchPicker({ list, current }: { list: { id: number; name: string }[]; current: number }) {
  const [busy, start] = useTransition();
  return (
    <select className="input w-44" aria-label="الفرع اللي شغال عليه" value={current} disabled={busy} onChange={(e) => { const id = Number(e.target.value); start(async () => { const r = await call(() => setWorkBranch(id)); if (!r.ok) toast(r.error, true); }); }}>
      {list.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
    </select>
  );
}
