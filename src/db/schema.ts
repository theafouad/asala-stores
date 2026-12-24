import { sql } from "drizzle-orm";
import {
  boolean, check, date, index, integer, jsonb, pgTable, primaryKey, serial, text, time, timestamp, uniqueIndex,
} from "drizzle-orm/pg-core";

// كل المبالغ بالقرش (integer). كل الأوقات timestamptz واليوم محسوب بتوقيت القاهرة.
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const roles = pgTable("roles", {
  id: serial().primaryKey(),
  key: text().unique(), // owner | accountant | cashier | warehouse، والأدوار الجديدة من غير key
  name: text().notNull().unique(),
  permissions: text().array().notNull().default(sql`'{}'::text[]`),
});

export const employees = pgTable("employees", {
  id: serial().primaryKey(),
  name: text().notNull(),
  phone: text().notNull().default(""),
  jobTitle: text("job_title").notNull().default(""),
  salary: integer().notNull().default(0),
  hireDate: date("hire_date").notNull(),
  leftOn: date("left_on"),
  shiftStart: time("shift_start").notNull().default("10:00"),
  shiftEnd: time("shift_end").notNull().default("20:00"),
  weeklyOff: integer("weekly_off").notNull().default(5), // 0 الأحد … 5 الجمعة
  annualLeave: integer("annual_leave").notNull().default(21),
  createdAt: createdAt(),
}, (t) => [check("salary_positive", sql`${t.salary} >= 0`)]);

export const users = pgTable("users", {
  id: serial().primaryKey(),
  username: text().notNull().unique(),
  name: text().notNull(),
  passwordHash: text("password_hash").notNull(),
  roleId: integer("role_id").notNull().references(() => roles.id),
  employeeId: integer("employee_id").unique().references(() => employees.id),
  active: boolean().notNull().default(true),
  createdAt: createdAt(),
});

export const sessions = pgTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, (t) => [index("sessions_user").on(t.userId)]);

export const loginAttempts = pgTable("login_attempts", {
  id: serial().primaryKey(),
  key: text().notNull(),
  at: timestamp({ withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("login_attempts_key").on(t.key, t.at)]);

export const attendance = pgTable("attendance", {
  id: serial().primaryKey(),
  employeeId: integer("employee_id").notNull().references(() => employees.id),
  day: date().notNull(),
  checkIn: timestamp("check_in", { withTimezone: true }).notNull(),
  checkOut: timestamp("check_out", { withTimezone: true }),
  lateMinutes: integer("late_minutes").notNull().default(0),
  note: text().notNull().default(""),
}, (t) => [
  uniqueIndex("attendance_day").on(t.employeeId, t.day),
  index("attendance_by_day").on(t.day),
  check("out_after_in", sql`${t.checkOut} is null or ${t.checkOut} >= ${t.checkIn}`),
]);

export const holidays = pgTable("holidays", { day: date().primaryKey(), name: text().notNull() });

export const leaves = pgTable("leaves", {
  id: serial().primaryKey(),
  employeeId: integer("employee_id").notNull().references(() => employees.id),
  type: text().$type<"annual" | "casual" | "sick" | "unpaid">().notNull(),
  fromDay: date("from_day").notNull(),
  toDay: date("to_day").notNull(),
  days: integer().notNull(),
  reason: text().notNull().default(""),
  status: text().$type<"pending" | "approved" | "rejected">().notNull().default("pending"),
  reviewedBy: integer("reviewed_by").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [index("leaves_employee").on(t.employeeId, t.fromDay), index("leaves_status").on(t.status)]);

export const payrollEntries = pgTable("payroll_entries", {
  id: serial().primaryKey(),
  employeeId: integer("employee_id").notNull().references(() => employees.id),
  day: date().notNull(),
  type: text().$type<"bonus" | "deduction" | "advance">().notNull(),
  amount: integer().notNull(),
  reason: text().notNull(),
  createdBy: integer("created_by").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [index("payroll_entries_emp").on(t.employeeId, t.day), check("entry_positive", sql`${t.amount} > 0`)]);

// صورة ثابتة من مرتب الشهر وقت الصرف
export const payrollPaid = pgTable("payroll_paid", {
  employeeId: integer("employee_id").notNull().references(() => employees.id),
  month: text().notNull(), // YYYY-MM
  snapshot: jsonb().notNull(),
  net: integer().notNull(),
  paidBy: integer("paid_by").references(() => users.id),
  paidAt: timestamp("paid_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.employeeId, t.month] })]);

/* ---------- التكويد ---------- */
// كود الصنف (SKU) = كود الموديل - كود اللون - كود المقاس، مثلًا BRA-0001-BLK-85B
export const categories = pgTable("categories", {
  id: serial().primaryKey(),
  name: text().notNull().unique(),
  code: text().notNull().unique(), // BRA
  lastNo: integer("last_no").notNull().default(0), // آخر رقم موديل اتصرف في القسم
});
export const colors = pgTable("colors", { name: text().primaryKey(), code: text().notNull().unique(), hex: text() });
export const sizes = pgTable("sizes", { name: text().primaryKey(), code: text().notNull().unique(), sort: integer().notNull().default(500) });

/* ---------- الموردين ---------- */
export const suppliers = pgTable("suppliers", {
  id: serial().primaryKey(),
  code: text().notNull().unique(), // SUP-001
  name: text().notNull().unique(),
  contact: text().notNull().default(""),
  phone: text().notNull().default(""),
  address: text().notNull().default(""),
  taxNo: text("tax_no").notNull().default(""),
  notes: text().notNull().default(""),
  active: boolean().notNull().default(true),
  createdAt: createdAt(),
});

export const products = pgTable("products", {
  id: serial().primaryKey(),
  name: text().notNull().unique(),
  categoryId: integer("category_id").notNull().references(() => categories.id),
  price: integer().notNull(),
  cost: integer().notNull().default(0),
  minStock: integer("min_stock").notNull().default(3), // حد التنبيه لكل مقاس/لون
  code: text().notNull().unique(), // كود الموديل، ثابت بعد الإنشاء
  supplierId: integer("supplier_id").references(() => suppliers.id),
  supplierRef: text("supplier_ref").notNull().default(""), // كود الصنف عند المورد
  active: boolean().notNull().default(true),
  createdAt: createdAt(),
}, (t) => [index("products_category").on(t.categoryId), index("products_supplier").on(t.supplierId), check("price_positive", sql`${t.price} >= 0 and ${t.cost} >= 0`)]);

export const variants = pgTable("variants", {
  id: serial().primaryKey(),
  productId: integer("product_id").notNull().references(() => products.id),
  size: text().notNull(),
  color: text().notNull(),
  sku: text().notNull().unique(),
  barcode: text().notNull().unique(),
  active: boolean().notNull().default(true),
}, (t) => [uniqueIndex("variant_unique").on(t.productId, t.size, t.color)]);

export const locations = pgTable("locations", {
  id: serial().primaryKey(),
  name: text().notNull().unique(),
  sellPriority: integer("sell_priority").notNull().default(1), // الأقل يتباع منه الأول
});

export const shelves = pgTable("shelves", {
  id: serial().primaryKey(),
  locationId: integer("location_id").notNull().references(() => locations.id),
  rack: text().notNull(),
  level: integer().notNull(),
  slot: integer().notNull(),
  code: text().notNull().unique(),
  capacity: integer().notNull().default(40),
}, (t) => [uniqueIndex("shelf_place").on(t.locationId, t.rack, t.level, t.slot)]);

export const stock = pgTable("stock", {
  variantId: integer("variant_id").notNull().references(() => variants.id),
  shelfId: integer("shelf_id").notNull().references(() => shelves.id),
  qty: integer().notNull(),
}, (t) => [
  primaryKey({ columns: [t.variantId, t.shelfId] }),
  index("stock_shelf").on(t.shelfId),
  check("qty_not_negative", sql`${t.qty} >= 0`),
]);

export const customers = pgTable("customers", {
  id: serial().primaryKey(),
  name: text().notNull(),
  phone: text().unique(),
  notes: text().notNull().default(""),
  createdAt: createdAt(),
});

export const discounts = pgTable("discounts", {
  id: serial().primaryKey(),
  name: text().notNull(),
  kind: text().$type<"percent" | "fixed">().notNull(),
  value: integer().notNull(), // نسبة مئوية أو قرش
  scope: text().$type<"all" | "category" | "product" | "customer">().notNull(),
  targetId: integer("target_id"),
  minTotal: integer("min_total").notNull().default(0),
  startsOn: date("starts_on"),
  endsOn: date("ends_on"),
  maxUses: integer("max_uses"),
  usedCount: integer("used_count").notNull().default(0),
  active: boolean().notNull().default(true),
  createdBy: integer("created_by").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [
  check("discount_value", sql`${t.value} > 0 and (${t.kind} <> 'percent' or ${t.value} <= 100)`),
  check("discount_uses", sql`${t.maxUses} is null or ${t.usedCount} <= ${t.maxUses}`),
]);

export const sales = pgTable("sales", {
  id: serial().primaryKey(),
  requestKey: text("request_key").notNull().unique(), // يمنع تسجيل نفس الفاتورة مرتين
  customerId: integer("customer_id").references(() => customers.id),
  userId: integer("user_id").notNull().references(() => users.id),
  subtotal: integer().notNull(),
  discount: integer().notNull().default(0),
  discountId: integer("discount_id").references(() => discounts.id),
  discountName: text("discount_name"),
  total: integer().notNull(),
  refunded: integer().notNull().default(0),
  payment: text().$type<"cash" | "card" | "instapay" | "wallet">().notNull(),
  createdAt: createdAt(),
}, (t) => [
  index("sales_created").on(t.createdAt), index("sales_customer").on(t.customerId), index("sales_user").on(t.userId, t.createdAt),
  check("refund_limit", sql`${t.refunded} between 0 and ${t.total}`),
]);

export const saleItems = pgTable("sale_items", {
  id: serial().primaryKey(),
  saleId: integer("sale_id").notNull().references(() => sales.id),
  variantId: integer("variant_id").notNull().references(() => variants.id),
  qty: integer().notNull(),
  price: integer().notNull(),
  cost: integer().notNull(),
  discount: integer().notNull().default(0), // نصيب السطر من خصم الفاتورة
  returnedQty: integer("returned_qty").notNull().default(0),
}, (t) => [
  index("sale_items_sale").on(t.saleId), index("sale_items_variant").on(t.variantId),
  check("return_limit", sql`${t.returnedQty} between 0 and ${t.qty} and ${t.qty} > 0`),
]);

export const refunds = pgTable("refunds", {
  id: serial().primaryKey(),
  requestKey: text("request_key").notNull().unique(),
  saleId: integer("sale_id").notNull().references(() => sales.id),
  amount: integer().notNull(),
  reason: text().notNull().default(""),
  restocked: boolean().notNull(),
  userId: integer("user_id").notNull().references(() => users.id),
  createdAt: createdAt(),
}, (t) => [index("refunds_created").on(t.createdAt), index("refunds_sale").on(t.saleId)]);

// فواتير الشراء ومرتجعات الموردين
export const purchases = pgTable("purchases", {
  id: serial().primaryKey(),
  requestKey: text("request_key").notNull().unique(),
  kind: text().$type<"purchase" | "return">().notNull(),
  supplierId: integer("supplier_id").notNull().references(() => suppliers.id),
  refNo: text("ref_no").notNull().default(""), // رقم فاتورة المورد
  day: date().notNull(),
  total: integer().notNull(),
  note: text().notNull().default(""),
  userId: integer("user_id").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [
  index("purchases_supplier").on(t.supplierId, t.day), index("purchases_day").on(t.day),
  uniqueIndex("purchases_ref").on(t.supplierId, t.refNo).where(sql`${t.kind} = 'purchase' and ${t.refNo} <> ''`),
  check("purchase_total", sql`${t.total} >= 0`),
]);
export const purchaseItems = pgTable("purchase_items", {
  id: serial().primaryKey(),
  purchaseId: integer("purchase_id").notNull().references(() => purchases.id),
  variantId: integer("variant_id").notNull().references(() => variants.id),
  shelfId: integer("shelf_id").notNull().references(() => shelves.id),
  qty: integer().notNull(),
  cost: integer().notNull(),
}, (t) => [index("purchase_items_purchase").on(t.purchaseId), index("purchase_items_variant").on(t.variantId), check("purchase_qty", sql`${t.qty} > 0 and ${t.cost} >= 0`)]);
// حساب المورد: موجب = علينا له، سالب = اتدفع أو اترجع
export const supplierEntries = pgTable("supplier_entries", {
  id: serial().primaryKey(),
  supplierId: integer("supplier_id").notNull().references(() => suppliers.id),
  type: text().$type<"opening" | "purchase" | "return" | "payment">().notNull(),
  amount: integer().notNull(),
  day: date().notNull(),
  method: text().$type<"cash" | "card" | "instapay" | "wallet">(),
  purchaseId: integer("purchase_id").references(() => purchases.id),
  note: text().notNull().default(""),
  userId: integer("user_id").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [index("supplier_entries_supplier").on(t.supplierId, t.day), uniqueIndex("supplier_opening").on(t.supplierId).where(sql`${t.type} = 'opening'`)]);

export const stockMovements = pgTable("stock_movements", {
  id: serial().primaryKey(),
  variantId: integer("variant_id").notNull().references(() => variants.id),
  shelfId: integer("shelf_id").notNull().references(() => shelves.id),
  delta: integer().notNull(),
  type: text().$type<"receive" | "sale" | "return" | "transfer" | "adjust" | "supplier_return">().notNull(),
  saleId: integer("sale_id").references(() => sales.id),
  purchaseId: integer("purchase_id").references(() => purchases.id),
  note: text().notNull().default(""),
  userId: integer("user_id").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [
  index("movements_variant").on(t.variantId, t.createdAt), index("movements_created").on(t.createdAt),
  index("movements_sale").on(t.saleId),
]);

export const settings = pgTable("settings", { id: integer().primaryKey().default(1), data: jsonb().notNull() });

export const auditLog = pgTable("audit_log", {
  id: serial().primaryKey(),
  userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
  userName: text("user_name").notNull(),
  action: text().notNull(),
  details: text().notNull().default(""),
  createdAt: createdAt(),
}, (t) => [index("audit_created").on(t.createdAt)]);
