"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { giftLabel, MAX_GIFT } from "@/lib/discount";
import { createContext, useContext, useEffect, useId, useRef, useState, useTransition } from "react";
import { Logo } from "@/components/logo";
import type { Result } from "@/lib/action";

/* ---------- درجات الألوان من شاشة التكويد ---------- */
const Colors = createContext<Record<string, string>>({});
export const ColorProvider = ({ map, children }: { map: Record<string, string>; children: React.ReactNode }) => <Colors value={map}>{children}</Colors>;
export function Swatch({ name }: { name: string }) {
  const hex = useContext(Colors)[name];
  return <i className="swatch" title={name} style={{ background: hex ?? "repeating-linear-gradient(45deg,#cfc4cb 0 2px,#fff 2px 4px)" }} />;
}

/* ---------- رسائل ---------- */
export function toast(message: string, bad = false) {
  window.dispatchEvent(new CustomEvent("asala-toast", { detail: { message, bad } }));
}
export function Toaster() {
  const [t, set] = useState<{ message: string; bad: boolean; id: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = (e: Event) => set({ ...(e as CustomEvent).detail, id: Date.now() });
    window.addEventListener("asala-toast", on);
    return () => window.removeEventListener("asala-toast", on);
  }, []);
  useEffect(() => {
    if (!t) return;
    box.current?.showPopover?.(); // فوق أي نافذة مفتوحة
    const id = setTimeout(() => set(null), t.bad ? 7000 : 4000);
    return () => clearTimeout(id);
  }, [t]);
  return (
    <div role="status" aria-live="polite">
      {t && (
        <div key={t.id} ref={box} popover="manual" className={`no-print fixed inset-x-0 top-auto bottom-5 mx-auto w-max max-w-[92vw] rounded-lg px-4 py-3 font-medium text-white shadow-lg ${t.bad ? "bg-bad" : "bg-ink"}`}>
          {t.message}
        </div>
      )}
    </div>
  );
}

const OFFLINE: Result = { ok: false, error: "مفيش اتصال بالسيرفر. اتأكد من النت وجرّب تاني" };
export async function call(fn: () => Promise<Result>): Promise<Result> {
  try { return (await fn()) ?? OFFLINE; } catch { return OFFLINE; }
}

/* ---------- نموذج مربوط بعملية على السيرفر ---------- */
export function ActionForm({ action, submit, children, className = "", stay }: {
  action: (fd: FormData) => Promise<Result>; submit: string; children: React.ReactNode; className?: string; stay?: boolean;
}) {
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <form
      className={`grid gap-3 ${className}`}
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget, fd = new FormData(form);
        setError("");
        start(async () => {
          const r = await call(() => action(fd));
          if (!r.ok) return setError(r.error);
          if (r.message) toast(r.message);
          if (r.href) return router.push(r.href);
          if (!stay) form.reset();
          form.closest("dialog")?.close();
        });
      }}
    >
      {children}
      {error && <p role="alert" className="rounded-md bg-bad-soft px-3 py-2 text-bad">{error}</p>}
      <button className="btn justify-self-start" disabled={pending}>{pending ? "لحظة…" : submit}</button>
    </form>
  );
}

export function ActionButton({ action, children, confirm, className = "btn btn-2 btn-sm" }: {
  action: () => Promise<Result>; children: React.ReactNode; confirm?: string; className?: string;
}) {
  const [pending, start] = useTransition();
  return (
    <button type="button" className={className} disabled={pending} onClick={() => {
      if (confirm && !window.confirm(confirm)) return;
      start(async () => {
        const r = await call(action);
        toast(r.ok ? r.message ?? "تم" : r.error, !r.ok);
      });
    }}>{children}</button>
  );
}

export function Modal({ label, title, children, className = "btn" }: { label: React.ReactNode; title: string; children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const id = useId();
  useEffect(() => { if (open) ref.current?.showModal(); }, [open]);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>{label}</button>
      {open && (
        <dialog ref={ref} className="modal" aria-labelledby={id} onClose={() => setOpen(false)}>
          <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
            <h2 id={id}>{title}</h2>
            <button type="button" className="btn btn-2 btn-sm" onClick={() => ref.current?.close()}>إغلاق</button>
          </div>
          <div className="px-5 py-4">{children}</div>
        </dialog>
      )}
    </>
  );
}

/* ---------- القائمة ---------- */
export type NavGroup = { title: string; links: { href: string; label: string; count?: number }[] };
export function Nav({ groups }: { groups: NavGroup[] }) {
  const path = usePathname();
  const all = groups.flatMap((g) => g.links.map((l) => l.href));
  // أطول رابط مطابق هو الصفحة الحالية
  const current = all.filter((h) => path === h || (h !== "/" && path.startsWith(h + "/"))).sort((a, b) => b.length - a.length)[0];
  const box = useRef<HTMLElement>(null);
  // على الشاشات القصيرة القائمة بتلف، فالصفحة الحالية لازم تبان
  useEffect(() => { box.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" }); }, [current]);
  return (
    <nav ref={box} className="nav grid gap-2" aria-label="القائمة الرئيسية">
      {groups.map((g) => (
        <div key={g.title}>
          <p className="px-3 pb-1 text-[.8rem] text-[#c79db0]">{g.title}</p>
          {g.links.map((l) => (
            <Link key={l.href} href={l.href} aria-current={l.href === current ? "page" : undefined}>
              <span className="flex items-center justify-between">{l.label}{!!l.count && <b className="n rounded bg-[#f2c230] px-1.5 text-[.8rem] font-semibold text-wine-deep">{l.count}</b>}</span>
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}
export function MobileNav({ groups, footer }: { groups: NavGroup[]; footer: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  useEffect(() => setOpen(false), [path]);
  return (
    <div className="no-print sticky top-0 z-20 bg-wine-deep text-white lg:hidden">
      <div className="flex items-center justify-between px-4 py-1.5">
        <Link href="/"><Logo className="w-[4.6rem]" /></Link>
        <button type="button" className="btn btn-sm border-[#ffffff55] bg-transparent" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "إغلاق" : "القائمة"}</button>
      </div>
      {open && <div className="max-h-[calc(100dvh-3.2rem)] overflow-y-auto px-2 pb-4"><Nav groups={groups} />{footer}</div>}
    </div>
  );
}

export function AutoRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, seconds * 1000);
    return () => clearInterval(id);
  }, [router, seconds]);
  return null;
}
export const PrintButton = ({ children, className = "btn" }: { children: React.ReactNode; className?: string }) => <button type="button" className={className} onClick={() => window.print()}>{children}</button>;

/** فلتر بيطبق نفسه أول ما القيمة تتغير */
export function AutoSubmit({ children, className }: { children: React.ReactNode; className?: string }) {
  const router = useRouter(), path = usePathname();
  const [, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const go = (form: HTMLFormElement) => {
    const q = new URLSearchParams([...new FormData(form)].filter(([, v]) => v !== "") as [string, string][]);
    start(() => router.replace(`${path}?${q}`, { scroll: false }));
  };
  return (
    <form className={className} role="search" onSubmit={(e) => { e.preventDefault(); clearTimeout(timer.current); go(e.currentTarget); }}
      onChange={(e) => { const f = e.currentTarget; clearTimeout(timer.current); timer.current = setTimeout(() => go(f), (e.target as unknown as HTMLInputElement).type === "search" ? 350 : 0); }}>
      {children}
    </form>
  );
}

/** نطاق الخصم: يظهر حقل الاختيار المناسب بس */
export function DiscountTarget({ scope: s0, kind: k0, value, children }: { scope: string; kind: string; value: string; children: Record<string, React.ReactNode> }) {
  const [scope, setScope] = useState(s0), [kind, setKind] = useState(k0);
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="field"><span>نوع الخصم</span>
          <select name="kind" className="input" value={kind} onChange={(e) => setKind(e.target.value)}><option value="percent">نسبة %</option><option value="fixed">مبلغ ثابت</option><option value="gift">اشتري قطع وخد قطعة هدية</option></select></label>
        <label className="field"><span>{kind === "gift" ? "تشتري كام قطعة؟" : kind === "percent" ? "النسبة %" : "المبلغ بالجنيه"}</span>
          {kind === "gift" ? <select key="gift" name="value" className="input" defaultValue={k0 === "gift" ? value : "2"}>{Array.from({ length: MAX_GIFT }, (_, i) => <option key={i} value={i + 1}>{giftLabel(i + 1)}</option>)}</select>
            : <input key={kind} name="value" className="input n" inputMode="decimal" required defaultValue={k0 === kind ? value : ""} />}
          {kind === "gift" && <small>الهدية هي أرخص قطعة، ولو العدد اتكرر الهدية بتتكرر</small>}</label>
        <label className="field"><span>الخصم على إيه</span>
          <select name="scope" className="input" value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="all">{kind === "gift" ? "أي أصناف في المحل" : "الفاتورة كلها"}</option><option value="category">قسم معين</option><option value="product">منتج معين</option><option value="customer">عميل معين</option>
          </select></label>
        {children[scope]}
      </div>
    </>
  );
}
