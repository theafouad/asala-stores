import { sql, type SQL } from "drizzle-orm";
import { rows } from "@/db";
import { addDays } from "@/lib/format";

export type Range = { from: string; to: string; branch?: number };
/** حدود اليوم بتوقيت القاهرة، ومكتوبة بشكل يستخدم فهرس created_at */
const within = (col: SQL, r: Range) => sql`${col} >= (${r.from}::timestamp at time zone 'Africa/Cairo') and ${col} < (${addDays(r.to, 1)}::timestamp at time zone 'Africa/Cairo') ${r.branch ? sql`and s.branch_id = ${r.branch}` : sql``}`;
const localDay = sql`(s.created_at at time zone 'Africa/Cairo')::date`;
// صافي السطر بعد الخصم والمرتجع
const netQty = sql`(i.qty - i.returned_qty)`;
const netRev = sql`((i.qty * i.price - i.discount)::float8 * (i.qty - i.returned_qty) / i.qty)`;
const lineJoin = sql`sale_items i join sales s on s.id = i.sale_id join variants v on v.id = i.variant_id join products p on p.id = v.product_id`;

export const summary = async (r: Range) => (await rows<{ revenue: number; cost: number; sales: number; units: number; discount: number; refunded: number }>(sql`
  with s as (select * from sales s where ${within(sql`s.created_at`, r)})
  select coalesce(sum(total - refunded), 0)::float8 revenue, count(*)::int sales, coalesce(sum(discount), 0)::float8 discount, coalesce(sum(refunded), 0)::float8 refunded,
    coalesce((select sum(${netQty} * i.cost) from sale_items i join s on s.id = i.sale_id), 0)::float8 cost,
    coalesce((select sum(${netQty}) from sale_items i join s on s.id = i.sale_id), 0)::int units from s`))[0];

export const daily = (r: Range) => rows<{ day: string; revenue: number; sales: number }>(sql`
  select to_char(d, 'YYYY-MM-DD') as day, coalesce(x.revenue, 0)::float8 revenue, coalesce(x.n, 0)::int sales
  from generate_series(${r.from}::date, ${r.to}::date, interval '1 day') d
  left join (select ${localDay} as day, sum(total - refunded) revenue, count(*) n from sales s where ${within(sql`s.created_at`, r)} group by 1) x on x.day = d::date order by d`);

export const topProducts = (r: Range, limit = 10) => rows<{ id: number; name: string; units: number; revenue: number; profit: number }>(sql`
  select p.id, p.name, sum(${netQty})::int units, sum(${netRev})::float8 revenue, sum(${netRev} - ${netQty} * i.cost)::float8 profit
  from ${lineJoin} where ${within(sql`s.created_at`, r)} group by p.id having sum(${netQty}) > 0 order by revenue desc limit ${limit}`);

export const byCategory = (r: Range) => rows<{ name: string; units: number; revenue: number; profit: number }>(sql`
  select c.name, sum(${netQty})::int units, sum(${netRev})::float8 revenue, sum(${netRev} - ${netQty} * i.cost)::float8 profit
  from ${lineJoin} join categories c on c.id = p.category_id where ${within(sql`s.created_at`, r)} group by c.id order by revenue desc`);

export const byAttribute = (r: Range, attr: "size" | "color") => rows<{ name: string; units: number }>(sql`
  select ${attr === "size" ? sql`v.size` : sql`v.color`} as name, sum(${netQty})::int units
  from ${lineJoin} where ${within(sql`s.created_at`, r)} group by 1 having sum(${netQty}) > 0 order by units desc limit 10`);

/** متوسط عدد الفواتير لكل يوم أسبوع وساعة */
export const heatmap = (r: Range) => rows<{ dow: number; hour: number; n: number }>(sql`
  with days as (select extract(dow from d)::int dow, count(*)::float8 n from generate_series(${r.from}::date, ${r.to}::date, interval '1 day') d group by 1),
  hits as (select extract(dow from t)::int dow, extract(hour from t)::int as hour, count(*)::float8 n
    from (select s.created_at at time zone 'Africa/Cairo' t from sales s where ${within(sql`s.created_at`, r)}) x group by 1, 2)
  select h.dow, h.hour, h.n / d.n as n from hits h join days d on d.dow = h.dow`);

export const bySeller = (r: Range) => rows<{ name: string; sales: number; revenue: number }>(sql`
  select u.name, count(*)::int sales, sum(s.total - s.refunded)::float8 revenue from sales s join users u on u.id = s.user_id
  where ${within(sql`s.created_at`, r)} group by u.id order by revenue desc`);

export const byBranch = (r: Range) => rows<{ name: string; sales: number; revenue: number }>(sql`
  select b.name, count(*)::int sales, sum(s.total - s.refunded)::float8 revenue from sales s join branches b on b.id = s.branch_id where ${within(sql`s.created_at`, r)} group by b.id order by revenue desc`);

export const byPayment = (r: Range) => rows<{ payment: "cash" | "card" | "instapay" | "wallet"; revenue: number; sales: number }>(sql`
  select payment, sum(total - refunded)::float8 revenue, count(*)::int sales from sales s where ${within(sql`s.created_at`, r)} group by 1 order by revenue desc`);

export const byDiscount = (r: Range) => rows<{ name: string; uses: number; given: number; revenue: number }>(sql`
  select discount_name as name, count(*)::int uses, sum(discount)::float8 given, sum(total - refunded)::float8 revenue
  from sales s where discount_id is not null and ${within(sql`s.created_at`, r)} group by discount_id, discount_name order by given desc`);

/** اللي هيخلص قريب بمعدل بيع آخر 30 يوم، والكمية اللي تكفي شهر */
export const reorder = (limit = 30) => rows<{ id: number; product_id: number; name: string; size: string; color: string; qty: number; sold: number; days: number | null; suggest: number }>(sql`
  with sold as (select i.variant_id, sum(${netQty})::int n from sale_items i join sales s on s.id = i.sale_id where s.created_at > now() - interval '30 days' group by 1),
  st as (select variant_id, sum(qty)::int n from stock group by 1)
  select v.id, p.id product_id, p.name, v.size, v.color, coalesce(st.n, 0) qty, coalesce(sold.n, 0) sold,
    case when coalesce(sold.n, 0) > 0 then (coalesce(st.n, 0) * 30.0 / sold.n)::float8 end as days,
    greatest(p.min_stock, coalesce(sold.n, 0)) + p.min_stock - coalesce(st.n, 0) as suggest
  from variants v join products p on p.id = v.product_id left join sold on sold.variant_id = v.id left join st on st.variant_id = v.id
  where v.active and p.active and (coalesce(st.n, 0) <= p.min_stock or coalesce(st.n, 0) * 30 < sold.n * 7)
  order by days nulls last, sold desc, v.id limit ${limit}`);

/** بضاعة عليها رصيد وماتباعش منها حاجة من 45 يوم */
export const deadStock = (limit = 20) => rows<{ id: number; name: string; units: number; value: number; last_sold: string | null }>(sql`
  with last as (select v.product_id pid, max(s.created_at) at from sale_items i join sales s on s.id = i.sale_id join variants v on v.id = i.variant_id group by 1)
  select p.id, p.name, sum(st.qty)::int units, (sum(st.qty) * p.cost)::float8 as value, to_char(l.at at time zone 'Africa/Cairo', 'YYYY-MM-DD') last_sold
  from stock st join variants v on v.id = st.variant_id join products p on p.id = v.product_id left join last l on l.pid = p.id
  where p.created_at < now() - interval '45 days' and (l.at is null or l.at < now() - interval '45 days')
  group by p.id, l.at having sum(st.qty) > 0 order by value desc limit ${limit}`);

export const stockValue = async () => (await rows<{ units: number; cost: number; price: number; low: number; out: number }>(sql`
  with q as (select v.id, p.cost, p.price, p.min_stock, coalesce(sum(st.qty), 0)::int n from variants v join products p on p.id = v.product_id left join stock st on st.variant_id = v.id where v.active and p.active group by v.id, p.id)
  select coalesce(sum(n), 0)::int units, coalesce(sum(n * cost), 0)::float8 as cost, coalesce(sum(n * price), 0)::float8 price,
    count(*) filter (where n > 0 and n <= min_stock)::int low, count(*) filter (where n = 0)::int out from q`))[0];
