import Link from "next/link";
import { Swatch } from "./client";

export function Page({ title, note, actions, children }: { title: string; note?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <>
      <header className="no-print mb-5 flex flex-wrap items-end justify-between gap-3">
        <div><h1>{title}</h1>{note && <p className="text-muted">{note}</p>}</div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </header>
      {children}
    </>
  );
}
export function Panel({ title, side, children, className = "" }: { title?: string; side?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`panel min-w-0 ${className}`}>
      {(title || side) && <div className="panel-head"><h2>{title}</h2>{side}</div>}
      {children}
    </section>
  );
}
export function Table({ head, children, empty, count }: { head: React.ReactNode[]; children: React.ReactNode; empty: string; count: number }) {
  if (!count) return <p className="px-4 py-8 text-center text-muted">{empty}</p>;
  return <div className="scroll"><table className="table"><thead><tr>{head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;
}
export const Tag = ({ tone = "", children }: { tone?: "" | "good" | "warn" | "bad" | "wine"; children: React.ReactNode }) => <span className={`tag ${tone}`}>{children}</span>;
export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}
export const Color = ({ name }: { name: string }) => (
  <span className="inline-flex items-center gap-1.5"><Swatch name={name} />{name}</span>
);
export function Stats({ items }: { items: { label: string; value: string; note?: React.ReactNode }[] }) {
  return (
    <dl className="panel grid grid-cols-2 lg:flex">
      {items.map((s) => (
        <div key={s.label} className="flex-1 border-line px-4 py-3 not-first:lg:border-s">
          <dt className="text-[.87rem] text-muted">{s.label}</dt>
          <dd className="n font-head text-[1.3rem] font-semibold">{s.value}</dd>
          {s.note && <dd className="text-[.82rem] text-muted">{s.note}</dd>}
        </div>
      ))}
    </dl>
  );
}
export function Tabs({ items, current }: { items: { href: string; label: string; key: string }[]; current: string }) {
  return <nav className="tabs mb-4">{items.map((t) => <Link key={t.key} href={t.href} aria-current={t.key === current ? "page" : undefined}>{t.label}</Link>)}</nav>;
}
export function Pager({ page, more, params, path }: { page: number; more: boolean; params: Record<string, string | undefined>; path: string }) {
  if (page === 1 && !more) return null;
  const to = (p: number) => `${path}?${new URLSearchParams({ ...Object.fromEntries(Object.entries(params).filter(([, v]) => v)) as Record<string, string>, page: String(p) })}`;
  return (
    <div className="flex items-center justify-center gap-3 border-t border-line p-3">
      {page > 1 && <Link className="btn btn-2 btn-sm" href={to(page - 1)}>السابق</Link>}
      <span className="n text-muted">صفحة {page}</span>
      {more && <Link className="btn btn-2 btn-sm" href={to(page + 1)}>التالي</Link>}
    </div>
  );
}
export type Search = Promise<Record<string, string | string[] | undefined>>;
export const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim().slice(0, 80) ?? "";
export const pageOf = (v: string | string[] | undefined) => Math.min(10000, Math.max(1, Math.floor(Number(one(v))) || 1));
export const idOf = (v: string) => (/^\d{1,10}$/.test(v) && Number(v) < 2 ** 31 ? Number(v) : 0);
