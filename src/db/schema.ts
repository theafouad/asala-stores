import { sql } from "drizzle-orm";
import {
  bigserial, boolean, check, customType, date, index, integer, jsonb, pgTable, primaryKey, serial, text, time, timestamp, uniqueIndex,
} from "drizzle-orm/pg-core";

// كل المبالغ بالقرش (integer). كل الأوقات timestamptz واليوم محسوب بتوقيت القاهرة.
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const roles = pgTable("roles", {
  id: serial().primaryKey(),
  key: text().unique(), // owner | accountant | cashier | warehouse، والأدوار الجديدة من غير key
  name: text().notNull().unique(),
  permissions: text().array().notNull().default(sql`'{}'::text[]`),
});

// الفرع أو المخزن المستقل. رصيد الفرع بيكتب فيه طرف واحد بس: الويب، أو جهاز الديسكتوب المربوط بيه.
export const branches = pgTable("branches", {
  id: serial().primaryKey(),
  name: text().notNull().unique(),
  kind: text().$type<"shop" | "warehouse">().notNull().default("shop"),
  phone: text().notNull().default(""),
  address: text().notNull().default(""),
  active: boolean().notNull().default(true),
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
  followShop: boolean("follow_shop").notNull().default(true), // بمواعيد المحل، ولو لأ بالوردية اللي فوق
  weeklyOff: integer("weekly_off").notNull().default(5), // 0 الأحد … 5 الجمعة
  annualLeave: integer("annual_leave").notNull().default(21),
  branchId: integer("branch_id").references(() => branches.id),
  createdAt: createdAt(),
}, (t) => [check("salary_positive", sql`${t.salary} >= 0`)]);

export const users = pgTable("users", {
  id: serial().primaryKey(),
  username: text().notNull().unique(),
  name: text().notNull(),
  passwordHash: text("password_hash").notNull(),
  roleId: integer("role_id").notNull().references(() => roles.id),
  employeeId: integer("employee_id").unique().references(() => employees.id),
  branchId: integer("branch_id").references(() => branches.id), // فاضي = كل الفروع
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
  overtimeMinutes: integer("overtime_minutes").notNull().default(0),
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
  legacyCode: text("legacy_code").notNull().default(""), // كوده في النظام القديم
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
  legacyCode: text("legacy_code").notNull().default(""),
  active: boolean().notNull().default(true),
}, (t) => [index("variants_legacy").on(t.legacyCode), uniqueIndex("variant_unique").on(t.productId, t.size, t.color)]);

export const locations = pgTable("locations", {
  id: serial().primaryKey(),
  name: text().notNull().unique(),
  branchId: integer("branch_id").notNull().references(() => branches.id),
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
  legacyCode: text("legacy_code").notNull().default(""),
  createdAt: createdAt(),
});

export const discounts = pgTable("discounts", {
  id: serial().primaryKey(),
  name: text().notNull(),
  kind: text().$type<"percent" | "fixed" | "gift">().notNull(),
  value: integer().notNull(), // نسبة مئوية، أو قرش، أو عدد القطع اللي قبل الهدية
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
  credit: integer().notNull().default(0), // الجزء الآجل من الإجمالي
  branchId: integer("branch_id").notNull().references(() => branches.id),
  payment: text().$type<"cash" | "card" | "instapay" | "wallet">().notNull(),
  createdAt: createdAt(),
}, (t) => [
  index("sales_branch").on(t.branchId, t.createdAt), check("credit_limit", sql`${t.credit} between 0 and ${t.total}`),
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
  toAccount: integer("to_account").notNull().default(0), // اتخصم من حساب العميل بدل ما يرجع نقدي
  restocked: boolean().notNull(),
  userId: integer("user_id").notNull().references(() => users.id),
  createdAt: createdAt(),
}, (t) => [index("refunds_created").on(t.createdAt), index("refunds_sale").on(t.saleId)]);

// حساب العميل: موجب = عليه لينا
export const customerEntries = pgTable("customer_entries", {
  id: serial().primaryKey(),
  customerId: integer("customer_id").notNull().references(() => customers.id),
  type: text().$type<"opening" | "sale" | "refund" | "payment">().notNull(),
  amount: integer().notNull(),
  method: text().$type<"cash" | "card" | "instapay" | "wallet">(),
  saleId: integer("sale_id").references(() => sales.id),
  branchId: integer("branch_id").references(() => branches.id),
  note: text().notNull().default(""),
  userId: integer("user_id").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [index("customer_entries_customer").on(t.customerId), uniqueIndex("customer_opening").on(t.customerId).where(sql`${t.type} = 'opening'`)]);

// تحويل بين فرعين: بيخرج من المرسل فورًا، ويدخل عند المستلم لما يستلمه
export const transfers = pgTable("transfers", {
  id: serial().primaryKey(),
  requestKey: text("request_key").notNull().unique(),
  fromBranch: integer("from_branch").notNull().references(() => branches.id),
  toBranch: integer("to_branch").notNull().references(() => branches.id),
  status: text().$type<"sent" | "received">().notNull().default("sent"),
  note: text().notNull().default(""),
  createdBy: integer("created_by").references(() => users.id),
  receivedBy: integer("received_by").references(() => users.id),
  receivedAt: timestamp("received_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index("transfers_to").on(t.toBranch, t.status), check("transfer_branches", sql`${t.fromBranch} <> ${t.toBranch}`)]);
export const transferItems = pgTable("transfer_items", {
  id: serial().primaryKey(),
  transferId: integer("transfer_id").notNull().references(() => transfers.id),
  variantId: integer("variant_id").notNull().references(() => variants.id),
  qty: integer().notNull(),
  receivedQty: integer("received_qty"),
}, (t) => [index("transfer_items_transfer").on(t.transferId), check("transfer_qty", sql`${t.qty} > 0`)]);

/* ---------- الجرد ---------- */
export const stocktakes = pgTable("stocktakes", {
  id: serial().primaryKey(),
  branchId: integer("branch_id").notNull().references(() => branches.id),
  locationId: integer("location_id").notNull().references(() => locations.id),
  byShelf: boolean("by_shelf").notNull().default(false),
  categoryId: integer("category_id").references(() => categories.id), // جرد قسم واحد
  status: text().$type<"counting" | "review" | "approved" | "done" | "cancelled">().notNull().default("counting"),
  zeroUncounted: boolean("zero_uncounted").notNull().default(false), // اللي ماتعدش = صفر
  note: text().notNull().default(""),
  createdBy: integer("created_by").references(() => users.id),
  approvedBy: integer("approved_by").references(() => users.id),
  doneAt: timestamp("done_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index("stocktakes_branch").on(t.branchId, t.status)]);
export const stocktakeLines = pgTable("stocktake_lines", {
  id: serial().primaryKey(),
  stocktakeId: integer("stocktake_id").notNull().references(() => stocktakes.id),
  variantId: integer("variant_id").notNull().references(() => variants.id),
  shelfId: integer("shelf_id").references(() => shelves.id),
  userId: integer("user_id").notNull().references(() => users.id),
  qty: integer().notNull(),
  at: timestamp({ withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("stocktake_line_unique").on(t.stocktakeId, t.variantId, sql`coalesce(${t.shelfId}, 0)`, t.userId), check("count_not_negative", sql`${t.qty} >= 0`)]);
export const stocktakeResults = pgTable("stocktake_results", {
  id: serial().primaryKey(),
  stocktakeId: integer("stocktake_id").notNull().references(() => stocktakes.id),
  variantId: integer("variant_id").notNull().references(() => variants.id),
  shelfId: integer("shelf_id").references(() => shelves.id),
  expected: integer().notNull(),
  counted: integer().notNull(),
  cost: integer().notNull(),
}, (t) => [index("stocktake_results_take").on(t.stocktakeId)]);

// فواتير النظام القديم: للبحث والتقارير بس
export const legacySales = pgTable("legacy_sales", {
  id: serial().primaryKey(),
  lineKey: text("line_key").notNull().unique(),
  branch: text().notNull().default(""),
  invoiceNo: text("invoice_no").notNull().default(""),
  day: date(),
  customer: text().notNull().default(""),
  item: text().notNull().default(""),
  variantId: integer("variant_id").references(() => variants.id),
  qty: integer().notNull().default(1),
  total: integer().notNull().default(0),
}, (t) => [index("legacy_day").on(t.day), index("legacy_invoice").on(t.invoiceNo)]);

/* ---------- المزامنة ---------- */
// جهاز ديسكتوب مربوط بفرع. رقمه بيحدد نطاق الأرقام بتاعه: id × 10,000,000
export const nodes = pgTable("nodes", {
  id: serial().primaryKey(),
  branchId: integer("branch_id").notNull().references(() => branches.id),
  name: text().notNull(),
  pairHash: text("pair_hash"),
  pairExpires: timestamp("pair_expires", { withTimezone: true }),
  tokenHash: text("token_hash").unique(),
  active: boolean().notNull().default(false), // بيبقى true بعد الربط، ومن ساعتها الجهاز هو صاحب رصيد الفرع
  canBackup: boolean("can_backup").notNull().default(false),
  lastSeen: timestamp("last_seen", { withTimezone: true }),
  waiting: integer().notNull().default(0), // عمليات على الجهاز لسه ماوصلتش
  createdAt: createdAt(),
}, (t) => [uniqueIndex("nodes_branch").on(t.branchId).where(sql`${t.active}`)]);
// بضاعة داخلة على فرع مربوط ومستنية جهازه يسجلها
export const pendingMoves = pgTable("pending_moves", {
  id: serial().primaryKey(),
  variantId: integer("variant_id").notNull().references(() => variants.id),
  shelfId: integer("shelf_id").notNull().references(() => shelves.id),
  delta: integer().notNull(),
  type: text().$type<"receive" | "transfer">().notNull(),
  purchaseId: integer("purchase_id"),
  note: text().notNull().default(""),
  userId: integer("user_id"),
  applied: boolean().notNull().default(false),
  createdAt: createdAt(),
}, (t) => [index("pending_shelf").on(t.shelfId), check("pending_positive", sql`${t.delta} > 0`)]);
export const localState = pgTable("local_state", { key: text().primaryKey(), value: jsonb().notNull() });
// سجل التغييرات، بيتملي من triggers في قاعدة البيانات
export const changes = pgTable("changes", {
  seq: bigserial({ mode: "number" }).primaryKey(),
  xid: customType<{ data: string }>({ dataType: () => "xid8" })().notNull().default(sql`pg_current_xact_id()`),
  tbl: text().notNull(),
  pk: text().notNull(),
  op: text().notNull(),
  origin: integer().notNull().default(0),
  at: timestamp({ withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("changes_order").on(t.xid, t.seq)]);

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
  transferId: integer("transfer_id").references(() => transfers.id),
  stocktakeId: integer("stocktake_id").references(() => stocktakes.id),
  pendingId: integer("pending_id").unique(),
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
