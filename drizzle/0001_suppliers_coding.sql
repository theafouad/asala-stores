CREATE TABLE "colors" (
	"name" text PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"hex" text,
	CONSTRAINT "colors_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "purchase_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"purchase_id" integer NOT NULL,
	"variant_id" integer NOT NULL,
	"shelf_id" integer NOT NULL,
	"qty" integer NOT NULL,
	"cost" integer NOT NULL,
	CONSTRAINT "purchase_qty" CHECK ("purchase_items"."qty" > 0 and "purchase_items"."cost" >= 0)
);
--> statement-breakpoint
CREATE TABLE "purchases" (
	"id" serial PRIMARY KEY NOT NULL,
	"request_key" text NOT NULL,
	"kind" text NOT NULL,
	"supplier_id" integer NOT NULL,
	"ref_no" text DEFAULT '' NOT NULL,
	"day" date NOT NULL,
	"total" integer NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"user_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "purchases_request_key_unique" UNIQUE("request_key"),
	CONSTRAINT "purchase_total" CHECK ("purchases"."total" >= 0)
);
--> statement-breakpoint
CREATE TABLE "sizes" (
	"name" text PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"sort" integer DEFAULT 500 NOT NULL,
	CONSTRAINT "sizes_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "supplier_entries" (
	"id" serial PRIMARY KEY NOT NULL,
	"supplier_id" integer NOT NULL,
	"type" text NOT NULL,
	"amount" integer NOT NULL,
	"day" date NOT NULL,
	"method" text,
	"purchase_id" integer,
	"note" text DEFAULT '' NOT NULL,
	"user_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "suppliers" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"contact" text DEFAULT '' NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"address" text DEFAULT '' NOT NULL,
	"tax_no" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "suppliers_code_unique" UNIQUE("code"),
	CONSTRAINT "suppliers_name_unique" UNIQUE("name")
);
--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "code" text;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "last_no" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "code" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "supplier_id" integer;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "supplier_ref" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "purchase_id" integer;--> statement-breakpoint
ALTER TABLE "variants" ADD COLUMN "sku" text;--> statement-breakpoint
-- القاموس القياسي للألوان والمقاسات
INSERT INTO "colors" ("name", "code", "hex") VALUES
	('أسود', 'BLK', '#1f1b20'),
	('أبيض', 'WHT', '#ffffff'),
	('أوفوايت', 'OFW', '#f3ecdf'),
	('بيج', 'BEG', '#dcc3a5'),
	('كافيه', 'CAF', '#7b5640'),
	('بني', 'BRN', '#5a3a28'),
	('رمادي', 'GRY', '#8f8f98'),
	('نبيتي', 'BRG', '#6d1530'),
	('أحمر', 'RED', '#c0202f'),
	('وردي', 'PNK', '#eea6bd'),
	('فوشيا', 'FUS', '#c82a78'),
	('موف', 'MAU', '#8c6ba8'),
	('كحلي', 'NVY', '#1e2a52'),
	('لبني', 'SKY', '#a9cbe6'),
	('أزرق', 'BLU', '#2456a6'),
	('تركواز', 'TRQ', '#2b9c9c'),
	('زيتي', 'OLV', '#5e6440'),
	('أخضر', 'GRN', '#2f7d4f'),
	('أصفر', 'YLW', '#e8c53a'),
	('دهبي', 'GLD', '#c9a24b'),
	('سيمون', 'SLM', '#f0a58f'),
	('منقوش', 'PRT', null);--> statement-breakpoint
INSERT INTO "sizes" ("name", "code", "sort") VALUES
	('XS', 'XS', 10),
	('S', 'S', 20),
	('M', 'M', 30),
	('M/L', 'ML', 40),
	('L', 'L', 50),
	('XL', 'XL', 60),
	('XL/2XL', 'XL2XL', 70),
	('2XL', '2XL', 80),
	('3XL', '3XL', 90),
	('4XL', '4XL', 100),
	('5XL', '5XL', 110),
	('70A', '70A', 200),
	('70B', '70B', 201),
	('70C', '70C', 202),
	('70D', '70D', 203),
	('70E', '70E', 204),
	('75A', '75A', 210),
	('75B', '75B', 211),
	('75C', '75C', 212),
	('75D', '75D', 213),
	('75E', '75E', 214),
	('80A', '80A', 220),
	('80B', '80B', 221),
	('80C', '80C', 222),
	('80D', '80D', 223),
	('80E', '80E', 224),
	('85A', '85A', 230),
	('85B', '85B', 231),
	('85C', '85C', 232),
	('85D', '85D', 233),
	('85E', '85E', 234),
	('90A', '90A', 240),
	('90B', '90B', 241),
	('90C', '90C', 242),
	('90D', '90D', 243),
	('90E', '90E', 244),
	('95A', '95A', 250),
	('95B', '95B', 251),
	('95C', '95C', 252),
	('95D', '95D', 253),
	('95E', '95E', 254),
	('100A', '100A', 260),
	('100B', '100B', 261),
	('100C', '100C', 262),
	('100D', '100D', 263),
	('100E', '100E', 264),
	('مقاس واحد', 'OS', 900);--> statement-breakpoint
-- ألوان ومقاسات مستخدمة بالفعل ومش في القاموس
INSERT INTO "colors" ("name", "code") SELECT x.color, 'C' || lpad((row_number() over (order by x.color))::text, 2, '0') FROM (SELECT DISTINCT color FROM "variants") x WHERE NOT EXISTS (SELECT 1 FROM "colors" c WHERE c.name = x.color);--> statement-breakpoint
INSERT INTO "sizes" ("name", "code") SELECT y.size, CASE WHEN y.plain = '' OR length(y.plain) > 8 OR y.dup > 1 OR EXISTS (SELECT 1 FROM "sizes" z WHERE z.code = y.plain) THEN 'Z' || lpad(y.rn::text, 2, '0') ELSE y.plain END FROM (SELECT x.size, x.plain, count(*) over (partition by x.plain) dup, row_number() over (order by x.size) rn FROM (SELECT DISTINCT size, regexp_replace(upper(size), '[^A-Z0-9]', '', 'g') plain FROM "variants") x WHERE NOT EXISTS (SELECT 1 FROM "sizes" z WHERE z.name = x.size)) y;--> statement-breakpoint
-- تكويد الأقسام والموديلات والأصناف الموجودة
UPDATE "categories" SET "code" = coalesce((SELECT m.code FROM (VALUES ('برا', 'BRA'), ('أطقم', 'SET'), ('بيجامات', 'PJM'), ('قمصان نوم', 'NGT'), ('أرواب', 'ROB'), ('بانتي', 'PNT'), ('مشدات', 'SHP'), ('شرابات', 'HOS')) m(name, code) WHERE m.name = "categories"."name"), 'G' || lpad("id"::text, 2, '0'));--> statement-breakpoint
UPDATE "products" SET "code" = x.code FROM (SELECT p.id, c.code || '-' || lpad((row_number() over (partition by p.category_id order by p.id))::text, 4, '0') code FROM "products" p JOIN "categories" c ON c.id = p.category_id) x WHERE x.id = "products"."id";--> statement-breakpoint
UPDATE "categories" SET "last_no" = (SELECT count(*) FROM "products" p WHERE p.category_id = "categories"."id");--> statement-breakpoint
UPDATE "variants" SET "sku" = p.code || '-' || c.code || '-' || z.code FROM "products" p, "colors" c, "sizes" z WHERE p.id = "variants"."product_id" AND c.name = "variants"."color" AND z.name = "variants"."size";--> statement-breakpoint
ALTER TABLE "categories" ALTER COLUMN "code" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ALTER COLUMN "code" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "variants" ALTER COLUMN "sku" SET NOT NULL;--> statement-breakpoint
-- الصلاحيات الجديدة لدور المحاسب
UPDATE "roles" SET "permissions" = "permissions" || ARRAY['suppliers.manage', 'data.import'] WHERE "key" = 'accountant';--> statement-breakpoint
ALTER TABLE "purchase_items" ADD CONSTRAINT "purchase_items_purchase_id_purchases_id_fk" FOREIGN KEY ("purchase_id") REFERENCES "public"."purchases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_items" ADD CONSTRAINT "purchase_items_variant_id_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."variants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_items" ADD CONSTRAINT "purchase_items_shelf_id_shelves_id_fk" FOREIGN KEY ("shelf_id") REFERENCES "public"."shelves"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_entries" ADD CONSTRAINT "supplier_entries_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_entries" ADD CONSTRAINT "supplier_entries_purchase_id_purchases_id_fk" FOREIGN KEY ("purchase_id") REFERENCES "public"."purchases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_entries" ADD CONSTRAINT "supplier_entries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "purchase_items_purchase" ON "purchase_items" USING btree ("purchase_id");--> statement-breakpoint
CREATE INDEX "purchase_items_variant" ON "purchase_items" USING btree ("variant_id");--> statement-breakpoint
CREATE INDEX "purchases_supplier" ON "purchases" USING btree ("supplier_id","day");--> statement-breakpoint
CREATE INDEX "purchases_day" ON "purchases" USING btree ("day");--> statement-breakpoint
CREATE UNIQUE INDEX "purchases_ref" ON "purchases" USING btree ("supplier_id","ref_no") WHERE "purchases"."kind" = 'purchase' and "purchases"."ref_no" <> '';--> statement-breakpoint
CREATE INDEX "supplier_entries_supplier" ON "supplier_entries" USING btree ("supplier_id","day");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_opening" ON "supplier_entries" USING btree ("supplier_id") WHERE "supplier_entries"."type" = 'opening';--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_purchase_id_purchases_id_fk" FOREIGN KEY ("purchase_id") REFERENCES "public"."purchases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "products_supplier" ON "products" USING btree ("supplier_id");--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_code_unique" UNIQUE("code");--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_code_unique" UNIQUE("code");--> statement-breakpoint
ALTER TABLE "variants" ADD CONSTRAINT "variants_sku_unique" UNIQUE("sku");