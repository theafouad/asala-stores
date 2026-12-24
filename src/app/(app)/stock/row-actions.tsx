import { countStock, transferStock } from "@/actions/shop";
import { ActionForm, Modal } from "@/components/client";
import { Field } from "@/components/ui";
import { ShelfOptions, type ShelfRow } from "./shelf-options";

export function StockActions({ variantId, shelfId, qty, name, shelves }: { variantId: number; shelfId: number; qty: number; name: string; shelves: ShelfRow[] }) {
  return (
    <div className="flex gap-2">
      <Modal label="نقل" title={`نقل ${name}`} className="btn btn-2 btn-sm"><ActionForm action={transferStock.bind(null, variantId, shelfId)} submit="نقل">
        <Field label="إلى رف"><select name="to" className="input" required defaultValue=""><option value="">اختار الرف</option><ShelfOptions list={shelves} except={shelfId} /></select></Field>
        <Field label="الكمية" hint={`الموجود ${qty}`}><input name="qty" className="input n" inputMode="numeric" required defaultValue={qty} /></Field></ActionForm></Modal>
      <Modal label="جرد" title={`جرد ${name}`} className="btn btn-2 btn-sm"><ActionForm action={countStock.bind(null, variantId, shelfId, qty)} submit="تسجيل الجرد">
        <Field label="العدد الفعلي على الرف" hint={`المسجل ${qty}`}><input name="actual" className="input n" inputMode="numeric" required /></Field>
        <Field label="سبب الفرق"><input name="note" className="input" required placeholder="تالف، ناقص في العد" /></Field></ActionForm></Modal>
    </div>
  );
}
