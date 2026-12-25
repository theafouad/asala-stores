import { sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { createLocation, createRack } from "@/actions/shop";
import { ActionForm, AutoSubmit, Modal } from "@/components/client";
import { Color, Field, one, Page, Panel, Table, type Search } from "@/components/ui";
import { db, rows } from "@/db";
import { locations } from "@/db/schema";
import { requirePerm } from "@/lib/auth";
import { allBranches } from "@/services/branches";
import { thisNode } from "@/services/nodes";
import { can } from "@/lib/permissions";

export const metadata: Metadata = { title: "خريطة الرفوف" };
type S = { id: number; loc: number; rack: string; level: number; slot: number; code: string; capacity: number; used: number; names: string };

export default async function Shelves({ searchParams }: { searchParams: Search }) {
  const u = await requirePerm("products.view");
  const q = one((await searchParams).q), words = q.replace(/[%_\\]/g, "").split(/\s+/).filter(Boolean).slice(0, 6);
  const [locs, list, hits] = await Promise.all([
    db.select().from(locations).orderBy(locations.sellPriority, locations.id),
    rows<S>(sql`select sh.id, sh.location_id loc, sh.rack, sh.level, sh.slot, sh.code, sh.capacity, coalesce(sum(st.qty), 0)::int used, coalesce(string_agg(distinct p.name, '، ') filter (where st.qty > 0), '') names
      from shelves sh left join stock st on st.shelf_id = sh.id left join variants v on v.id = st.variant_id left join products p on p.id = v.product_id group by sh.id order by sh.rack, sh.level desc, sh.slot`),
    words.length ? rows<{ shelf: number; code: string; location: string; name: string; size: string; color: string; qty: number }>(sql`
      select sh.id shelf, sh.code, l.name as location, p.name, v.size, v.color, st.qty from stock st join variants v on v.id = st.variant_id join products p on p.id = v.product_id join shelves sh on sh.id = st.shelf_id join locations l on l.id = sh.location_id
      where st.qty > 0 and (v.barcode = ${q} or v.sku ilike ${`%${words.join(" ")}%`} or (${sql.join(words.map((w) => sql`(p.name || ' ' || v.size || ' ' || v.color) ilike ${`%${w}%`}`), sql` and `)})) order by l.sell_priority, sh.code, v.id limit 60`) : [],
  ]);
  const lit = new Set(hits.map((h) => h.shelf)), brs = await allBranches(), edit = can(u, "stock.manage") && !(await thisNode());
  return (
    <Page title="خريطة الرفوف" note="اكتب الصنف والمقاس واللون، والرف اللي عليه هينوّر. الشريط تحت كل رف بيوضح مليان قد إيه." actions={edit && <Modal label="إضافة مكان" title="مكان جديد" className="btn btn-2"><ActionForm action={createLocation} submit="إضافة المكان"><Field label="الفرع"><select name="branchId" className="input" required>{brs.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field><Field label="اسم المكان"><input name="name" className="input" required placeholder="مخزن الدور التاني" /></Field><Field label="ترتيب السحب عند البيع" hint="الرقم الأقل يتسحب منه الأول. المحل 1 والمخزن 2"><input name="sellPriority" className="input n" inputMode="numeric" required defaultValue={locs.length + 1} /></Field></ActionForm></Modal>}>
      <AutoSubmit className="mb-5"><input type="search" name="q" defaultValue={q} autoFocus className="input min-h-12 max-w-xl text-lg" aria-label="الصنف ده فين؟" placeholder="الصنف ده فين؟ مثلًا: بيجامة ستان XL كحلي" /></AutoSubmit>
      {words.length > 0 && <div className="mb-6"><Panel title={hits.length ? `موجود في ${lit.size} رف` : undefined}><Table head={["الرف", "المكان", "الصنف", "المقاس", "اللون", "الكمية"]} empty="الصنف ده مش على أي رف دلوقتي" count={hits.length}>{hits.map((h, i) => <tr key={i}><td className="n"><Link href={`/shelves/${h.shelf}`}>{h.code}</Link></td><td>{h.location}</td><td>{h.name}</td><td>{h.size}</td><td><Color name={h.color} /></td><td className="n">{h.qty}</td></tr>)}</Table></Panel></div>}
      <div className="grid gap-8">
        {locs.map((l) => {
          const mine = list.filter((s) => s.loc === l.id), racks = [...new Set(mine.map((s) => s.rack))];
          return (
            <section key={l.id}>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg">{l.name}{brs.length > 1 && <span className="font-sans text-base font-normal text-muted"> {brs.find((b) => b.id === l.branchId)?.name}</span>}</h2>
                {edit && <Modal label="إضافة استاند" title={`استاند جديد في ${l.name}`} className="btn btn-2 btn-sm"><ActionForm action={createRack.bind(null, l.id)} submit="إضافة الاستاند"><Field label="اسم الاستاند" hint="حرف أو كلمة قصيرة، وكود الرف هيبقى مثلًا F-2-3: الدور 2 الخانة 3"><input name="rack" className="input" dir="ltr" required maxLength={8} placeholder="F" /></Field><div className="grid grid-cols-3 gap-3"><Field label="الأدوار"><input name="levels" className="input n" inputMode="numeric" required defaultValue={4} /></Field><Field label="خانات الدور"><input name="slots" className="input n" inputMode="numeric" required defaultValue={4} /></Field><Field label="سعة الخانة"><input name="capacity" className="input n" inputMode="numeric" required defaultValue={90} /></Field></div></ActionForm></Modal>}</div>
              {!racks.length && <p className="text-muted">مفيش رفوف في المكان ده لسه.</p>}
              <div className="grid gap-x-8 gap-y-6 xl:grid-cols-2">
                {racks.map((r) => {
                  const cells = mine.filter((s) => s.rack === r), levels = [...new Set(cells.map((s) => s.level))], slots = Math.max(...cells.map((s) => s.slot));
                  return (
                    <div key={r} className="scroll">
                      <p className="mb-1 font-medium">استاند {r}</p>
                      <div className="min-w-[30rem] border-x-[5px] border-wine-deep">
                        {levels.map((lv) => (
                          <div key={lv} className="grid gap-1.5 border-b-[5px] border-wine-deep px-1.5 pt-2" style={{ gridTemplateColumns: `repeat(${slots}, minmax(0, 1fr))` }}>
                            {cells.filter((s) => s.level === lv).map((s) => {
                              const fill = Math.min(1, s.used / s.capacity), on = lit.has(s.id);
                              return (
                                <Link key={s.id} href={`/shelves/${s.id}`} title={`${s.code}: ${s.used} من ${s.capacity}${s.names ? `، ${s.names}` : ""}`} style={{ gridColumn: s.slot }}
                                  className={`relative block h-[4.7rem] overflow-hidden rounded-t-md border border-b-0 px-1.5 pt-1 text-[.8rem] leading-snug hover:border-wine ${on ? "border-wine bg-wine text-white" : lit.size ? "border-line bg-white opacity-50" : "border-line bg-white"}`}>
                                  {!on && <span className="absolute start-0 bottom-0 h-2 bg-[#cf7fa2]" style={{ width: `${fill * 100}%` }} aria-hidden />}
                                  <span className="relative flex justify-between"><b className="n font-semibold" dir="ltr">{s.code}</b><span className="n">{s.used || ""}</span></span>
                                  <span className="relative line-clamp-2">{s.names || <span className="text-muted">فاضي</span>}</span>
                                </Link>
                              );
                            })}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
        {!locs.length && <p className="text-muted">ابدأ بإضافة مكان، زي «المحل»، وبعدها أضف الاستاندات اللي فيه.</p>}
      </div>
    </Page>
  );
}
