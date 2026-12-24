import { sql } from "drizzle-orm";
import type { Metadata } from "next";
import { saveCategory, saveColor, saveSize } from "@/actions/shop";
import { ActionForm, Modal } from "@/components/client";
import { Color, Field, one, Page, Panel, Table, Tabs, type Search } from "@/components/ui";
import { rows } from "@/db";
import { requirePerm } from "@/lib/auth";

export const metadata: Metadata = { title: "التكويد" };
const Code = ({ children }: { children: React.ReactNode }) => <b dir="ltr" className="n font-medium">{children}</b>;
const CodeInput = ({ v, optional }: { v?: string; optional?: boolean }) => <Field label="الكود" hint={v ? "التغيير بيمشي على الأصناف الجديدة بس. القديمة كودها ثابت عشان الملصقات المطبوعة" : optional ? "سيبه فاضي والنظام يقترح كود" : "حروف إنجليزي وأرقام، زي BLK"}><input name="code" className="input" dir="ltr" maxLength={8} required={!optional} defaultValue={v} /></Field>;

export default async function Coding({ searchParams }: { searchParams: Search }) {
  await requirePerm("products.manage");
  const asked = one((await searchParams).tab), tab = ["colors", "sizes"].includes(asked) ? asked : "categories";
  const [cats, colors, sizes, [ex]] = await Promise.all([
    tab === "categories" ? rows<{ id: number; name: string; code: string; next: number; n: number }>(sql`select c.id, c.name, c.code, c.last_no + 1 as next, count(p.id)::int n from categories c left join products p on p.category_id = c.id group by c.id order by c.name`) : [],
    tab === "colors" ? rows<{ name: string; code: string; hex: string | null; n: number }>(sql`select c.name, c.code, c.hex, count(v.id)::int n from colors c left join variants v on v.color = c.name group by c.name order by n desc, c.name`) : [],
    tab === "sizes" ? rows<{ name: string; code: string; sort: number; n: number }>(sql`select c.name, c.code, c.sort, count(v.id)::int n from sizes c left join variants v on v.size = c.name group by c.name order by c.sort, c.name`) : [],
    rows<{ sku: string; style: string; name: string; cat: string; size: string; color: string }>(sql`select v.sku, p.code as style, p.name, c.name cat, v.size, v.color from variants v join products p on p.id = v.product_id join categories c on c.id = p.category_id where v.sku like p.code || '-%-%' order by v.id limit 1`),
  ]);
  const parts = ex ? ex.sku.slice(ex.style.length + 1).split("-") : ["BLK", "85B"], style = (ex?.style ?? "BRA-0001").split("-");
  const legend: [string, string][] = [[style[0], `القسم: ${ex?.cat ?? "برا"}`], ...(style.length > 1 ? [[style.slice(1).join("-"), `الموديل: ${ex?.name ?? "برا قطن سادة"}`] as [string, string]] : []), [parts[0], `اللون: ${ex?.color ?? "أسود"}`], [parts.slice(1).join("-"), `المقاس: ${ex?.size ?? "85B"}`]];
  const add = tab === "colors" ? <Modal label="إضافة لون" title="لون جديد"><ActionForm action={saveColor.bind(null, null)} submit="إضافة اللون"><ColorFields /></ActionForm></Modal>
    : tab === "sizes" ? <Modal label="إضافة مقاس" title="مقاس جديد"><ActionForm action={saveSize.bind(null, null)} submit="إضافة المقاس"><SizeFields /></ActionForm></Modal>
      : <Modal label="إضافة قسم" title="قسم جديد"><ActionForm action={saveCategory.bind(null, null)} submit="إضافة القسم"><Field label="اسم القسم"><input name="name" className="input" required /></Field><CodeInput optional /></ActionForm></Modal>;
  return (
    <Page title="التكويد" note="كل صنف له كود ثابت بيتولد من القسم والموديل واللون والمقاس." actions={add}>
      <Panel className="mb-5"><dl dir="ltr" className="flex flex-wrap items-start justify-center gap-x-1 gap-y-3 px-4 py-5">
        {legend.map(([c, l], i) => <div key={i} className="flex items-start"><div className="text-center"><dt className="n rounded-md bg-wine-soft px-3 py-1 font-head text-xl font-semibold text-wine">{c}</dt><dd dir="rtl" className="mt-1 max-w-36 text-[.87rem] text-muted">{l}</dd></div>{i < legend.length - 1 && <span className="px-1 pt-1 font-head text-xl text-muted">-</span>}</div>)}
      </dl></Panel>
      <Tabs current={tab} items={[{ key: "categories", href: "/coding", label: "الأقسام" }, { key: "colors", href: "/coding?tab=colors", label: "الألوان" }, { key: "sizes", href: "/coding?tab=sizes", label: "المقاسات" }]} />
      <Panel>
        {tab === "categories" && <Table head={["القسم", "الكود", "المنتجات", "الموديل الجاي", ""]} empty="أضف أول قسم" count={cats.length}>{cats.map((c) => <tr key={c.id}><td>{c.name}</td><td><Code>{c.code}</Code></td><td className="n">{c.n}</td><td><span dir="ltr" className="n">{c.code}-{String(c.next).padStart(4, "0")}</span></td><td><Modal label="تعديل" title={`تعديل ${c.name}`} className="btn btn-2 btn-sm"><ActionForm action={saveCategory.bind(null, c.id)} submit="حفظ" stay><Field label="اسم القسم"><input name="name" className="input" required defaultValue={c.name} /></Field><CodeInput v={c.code} /></ActionForm></Modal></td></tr>)}</Table>}
        {tab === "colors" && <Table head={["اللون", "الكود", "الأصناف", ""]} empty="" count={colors.length}>{colors.map((c) => <tr key={c.name}><td><Color name={c.name} /></td><td><Code>{c.code}</Code></td><td className="n">{c.n}</td><td><Modal label="تعديل" title={`تعديل ${c.name}`} className="btn btn-2 btn-sm"><ActionForm action={saveColor.bind(null, c.name)} submit="حفظ" stay><ColorFields c={c} /></ActionForm></Modal></td></tr>)}</Table>}
        {tab === "sizes" && <Table head={["المقاس", "الكود", "الترتيب", "الأصناف", ""]} empty="" count={sizes.length}>{sizes.map((c) => <tr key={c.name}><td>{c.name}</td><td><Code>{c.code}</Code></td><td className="n">{c.sort}</td><td className="n">{c.n}</td><td><Modal label="تعديل" title={`تعديل ${c.name}`} className="btn btn-2 btn-sm"><ActionForm action={saveSize.bind(null, c.name)} submit="حفظ" stay><SizeFields c={c} /></ActionForm></Modal></td></tr>)}</Table>}
      </Panel>
    </Page>
  );
}
function ColorFields({ c }: { c?: { name: string; code: string; hex: string | null } }) {
  return <><Field label="اسم اللون"><input name="name" className="input" required maxLength={30} defaultValue={c?.name} /></Field><CodeInput v={c?.code} /><Field label="الدرجة"><input type="color" name="hex" className="input w-24 p-1" defaultValue={c?.hex ?? "#b0909f"} /></Field><label className="check"><input type="checkbox" name="print" defaultChecked={!!c && !c.hex} />منقوش أو أكتر من لون</label></>;
}
function SizeFields({ c }: { c?: { name: string; code: string; sort: number } }) {
  return <><Field label="المقاس"><input name="name" className="input" required maxLength={30} defaultValue={c?.name} /></Field><CodeInput v={c?.code} /><Field label="الترتيب" hint="الرقم الأقل يظهر الأول"><input name="sort" className="input n" inputMode="numeric" required defaultValue={c?.sort ?? 500} /></Field></>;
}
