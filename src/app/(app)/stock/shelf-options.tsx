import { sql } from "drizzle-orm";
import { rows } from "@/db";
export type ShelfRow = { id: number; code: string; location: string; used: number; capacity: number };
export const shelfList = () => rows<ShelfRow>(sql`
  select sh.id, sh.code, l.name location, coalesce(sum(st.qty), 0)::int used, sh.capacity from shelves sh join locations l on l.id = sh.location_id left join stock st on st.shelf_id = sh.id
  group by sh.id, l.id order by l.sell_priority, sh.rack, sh.level, sh.slot`);
export const ShelfOptions = ({ list, except }: { list: ShelfRow[]; except?: number }) =>
  [...new Set(list.map((s) => s.location))].map((l) => <optgroup key={l} label={l}>{list.filter((s) => s.location === l && s.id !== except).map((s) => <option key={s.id} value={s.id}>{s.code} (فاضي {Math.max(0, s.capacity - s.used)})</option>)}</optgroup>);
