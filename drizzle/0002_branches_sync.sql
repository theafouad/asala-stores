CREATE TABLE "branches" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"kind" text DEFAULT 'shop' NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"address" text DEFAULT '' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "branches_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "changes" (
	"seq" bigserial PRIMARY KEY NOT NULL,
	"xid" xid8 DEFAULT pg_current_xact_id() NOT NULL,
	"tbl" text NOT NULL,
	"pk" text NOT NULL,
	"op" text NOT NULL,
	"origin" integer DEFAULT 0 NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customer_entries" (
	"id" serial PRIMARY KEY NOT NULL,
	"customer_id" integer NOT NULL,
	"type" text NOT NULL,
	"amount" integer NOT NULL,
	"method" text,
	"sale_id" integer,
	"branch_id" integer,
	"note" text DEFAULT '' NOT NULL,
	"user_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "legacy_sales" (
	"id" serial PRIMARY KEY NOT NULL,
	"line_key" text NOT NULL,
	"branch" text DEFAULT '' NOT NULL,
	"invoice_no" text DEFAULT '' NOT NULL,
	"day" date,
	"customer" text DEFAULT '' NOT NULL,
	"item" text DEFAULT '' NOT NULL,
	"variant_id" integer,
	"qty" integer DEFAULT 1 NOT NULL,
	"total" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "legacy_sales_line_key_unique" UNIQUE("line_key")
);
--> statement-breakpoint
CREATE TABLE "local_state" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "nodes" (
	"id" serial PRIMARY KEY NOT NULL,
	"branch_id" integer NOT NULL,
	"name" text NOT NULL,
	"pair_hash" text,
	"pair_expires" timestamp with time zone,
	"token_hash" text,
	"active" boolean DEFAULT false NOT NULL,
	"can_backup" boolean DEFAULT false NOT NULL,
	"last_seen" timestamp with time zone,
	"waiting" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "nodes_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "pending_moves" (
	"id" serial PRIMARY KEY NOT NULL,
	"variant_id" integer NOT NULL,
	"shelf_id" integer NOT NULL,
	"delta" integer NOT NULL,
	"type" text NOT NULL,
	"purchase_id" integer,
	"note" text DEFAULT '' NOT NULL,
	"user_id" integer,
	"applied" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pending_positive" CHECK ("pending_moves"."delta" > 0)
);
--> statement-breakpoint
CREATE TABLE "stocktake_lines" (
	"id" serial PRIMARY KEY NOT NULL,
	"stocktake_id" integer NOT NULL,
	"variant_id" integer NOT NULL,
	"shelf_id" integer,
	"user_id" integer NOT NULL,
	"qty" integer NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "count_not_negative" CHECK ("stocktake_lines"."qty" >= 0)
);
--> statement-breakpoint
CREATE TABLE "stocktake_results" (
	"id" serial PRIMARY KEY NOT NULL,
	"stocktake_id" integer NOT NULL,
	"variant_id" integer NOT NULL,
	"shelf_id" integer,
	"expected" integer NOT NULL,
	"counted" integer NOT NULL,
	"cost" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stocktakes" (
	"id" serial PRIMARY KEY NOT NULL,
	"branch_id" integer NOT NULL,
	"location_id" integer NOT NULL,
	"by_shelf" boolean DEFAULT false NOT NULL,
	"category_id" integer,
	"status" text DEFAULT 'counting' NOT NULL,
	"zero_uncounted" boolean DEFAULT false NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"created_by" integer,
	"approved_by" integer,
	"done_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "transfer_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"transfer_id" integer NOT NULL,
	"variant_id" integer NOT NULL,
	"qty" integer NOT NULL,
	"received_qty" integer,
	CONSTRAINT "transfer_qty" CHECK ("transfer_items"."qty" > 0)
);
--> statement-breakpoint
CREATE TABLE "transfers" (
	"id" serial PRIMARY KEY NOT NULL,
	"request_key" text NOT NULL,
	"from_branch" integer NOT NULL,
	"to_branch" integer NOT NULL,
	"status" text DEFAULT 'sent' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"created_by" integer,
	"received_by" integer,
	"received_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transfers_request_key_unique" UNIQUE("request_key"),
	CONSTRAINT "transfer_branches" CHECK ("transfers"."from_branch" <> "transfers"."to_branch")
);
--> statement-breakpoint
ALTER TABLE "discounts" DROP CONSTRAINT "discount_uses";--> statement-breakpoint
ALTER TABLE "attendance" ADD COLUMN "overtime_minutes" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "legacy_code" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "follow_shop" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "branch_id" integer;--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "branch_id" integer;--> statement-breakpoint
ALTER TABLE "refunds" ADD COLUMN "to_account" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "credit" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "branch_id" integer;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "transfer_id" integer;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "stocktake_id" integer;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "pending_id" integer;--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "legacy_code" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "branch_id" integer;--> statement-breakpoint
ALTER TABLE "variants" ADD COLUMN "legacy_code" text DEFAULT '' NOT NULL;--> statement-breakpoint
-- كل اللي موجود قبل كده بيبقى تبع فرع واحد
INSERT INTO "branches" ("name") VALUES ('الفرع الرئيسي');--> statement-breakpoint
UPDATE "locations" SET "branch_id" = (SELECT min(id) FROM "branches");--> statement-breakpoint
UPDATE "sales" SET "branch_id" = (SELECT min(id) FROM "branches");--> statement-breakpoint
ALTER TABLE "locations" ALTER COLUMN "branch_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "sales" ALTER COLUMN "branch_id" SET NOT NULL;--> statement-breakpoint
UPDATE "roles" SET "permissions" = "permissions" || ARRAY['pos.credit', 'stocktake.count', 'stocktake.approve', 'attendance.mark', 'branches.manage', 'backup.manage'] WHERE "key" = 'accountant';--> statement-breakpoint
UPDATE "roles" SET "permissions" = "permissions" || ARRAY['stocktake.count'] WHERE "key" IN ('cashier', 'warehouse');--> statement-breakpoint
ALTER TABLE "customer_entries" ADD CONSTRAINT "customer_entries_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_entries" ADD CONSTRAINT "customer_entries_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_entries" ADD CONSTRAINT "customer_entries_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_entries" ADD CONSTRAINT "customer_entries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legacy_sales" ADD CONSTRAINT "legacy_sales_variant_id_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."variants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nodes" ADD CONSTRAINT "nodes_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pending_moves" ADD CONSTRAINT "pending_moves_variant_id_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."variants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pending_moves" ADD CONSTRAINT "pending_moves_shelf_id_shelves_id_fk" FOREIGN KEY ("shelf_id") REFERENCES "public"."shelves"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktake_lines" ADD CONSTRAINT "stocktake_lines_stocktake_id_stocktakes_id_fk" FOREIGN KEY ("stocktake_id") REFERENCES "public"."stocktakes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktake_lines" ADD CONSTRAINT "stocktake_lines_variant_id_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."variants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktake_lines" ADD CONSTRAINT "stocktake_lines_shelf_id_shelves_id_fk" FOREIGN KEY ("shelf_id") REFERENCES "public"."shelves"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktake_lines" ADD CONSTRAINT "stocktake_lines_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktake_results" ADD CONSTRAINT "stocktake_results_stocktake_id_stocktakes_id_fk" FOREIGN KEY ("stocktake_id") REFERENCES "public"."stocktakes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktake_results" ADD CONSTRAINT "stocktake_results_variant_id_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."variants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktake_results" ADD CONSTRAINT "stocktake_results_shelf_id_shelves_id_fk" FOREIGN KEY ("shelf_id") REFERENCES "public"."shelves"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktakes" ADD CONSTRAINT "stocktakes_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktakes" ADD CONSTRAINT "stocktakes_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktakes" ADD CONSTRAINT "stocktakes_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktakes" ADD CONSTRAINT "stocktakes_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktakes" ADD CONSTRAINT "stocktakes_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfer_items" ADD CONSTRAINT "transfer_items_transfer_id_transfers_id_fk" FOREIGN KEY ("transfer_id") REFERENCES "public"."transfers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfer_items" ADD CONSTRAINT "transfer_items_variant_id_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."variants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_from_branch_branches_id_fk" FOREIGN KEY ("from_branch") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_to_branch_branches_id_fk" FOREIGN KEY ("to_branch") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_received_by_users_id_fk" FOREIGN KEY ("received_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "changes_order" ON "changes" USING btree ("xid","seq");--> statement-breakpoint
CREATE INDEX "customer_entries_customer" ON "customer_entries" USING btree ("customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "customer_opening" ON "customer_entries" USING btree ("customer_id") WHERE "customer_entries"."type" = 'opening';--> statement-breakpoint
CREATE INDEX "legacy_day" ON "legacy_sales" USING btree ("day");--> statement-breakpoint
CREATE INDEX "legacy_invoice" ON "legacy_sales" USING btree ("invoice_no");--> statement-breakpoint
CREATE UNIQUE INDEX "nodes_branch" ON "nodes" USING btree ("branch_id") WHERE "nodes"."active";--> statement-breakpoint
CREATE INDEX "pending_shelf" ON "pending_moves" USING btree ("shelf_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stocktake_line_unique" ON "stocktake_lines" USING btree ("stocktake_id","variant_id",coalesce("shelf_id", 0),"user_id");--> statement-breakpoint
CREATE INDEX "stocktake_results_take" ON "stocktake_results" USING btree ("stocktake_id");--> statement-breakpoint
CREATE INDEX "stocktakes_branch" ON "stocktakes" USING btree ("branch_id","status");--> statement-breakpoint
CREATE INDEX "transfer_items_transfer" ON "transfer_items" USING btree ("transfer_id");--> statement-breakpoint
CREATE INDEX "transfers_to" ON "transfers" USING btree ("to_branch","status");--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_transfer_id_transfers_id_fk" FOREIGN KEY ("transfer_id") REFERENCES "public"."transfers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_stocktake_id_stocktakes_id_fk" FOREIGN KEY ("stocktake_id") REFERENCES "public"."stocktakes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sales_branch" ON "sales" USING btree ("branch_id","created_at");--> statement-breakpoint
CREATE INDEX "variants_legacy" ON "variants" USING btree ("legacy_code");--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_pending_id_unique" UNIQUE("pending_id");--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "credit_limit" CHECK ("sales"."credit" between 0 and "sales"."total");--> statement-breakpoint
-- سجل التغييرات: بيشتغل بس لما يكون فيه جهاز ديسكتوب مربوط. asala.origin = الجهاز اللي التغيير جاي منه
CREATE FUNCTION asala_log_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r jsonb; k text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM nodes) THEN RETURN NULL; END IF;
  r := to_jsonb(CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END);
  k := CASE WHEN TG_NARGS = 2 THEN (r ->> TG_ARGV[0]) || ':' || (r ->> TG_ARGV[1]) ELSE r ->> TG_ARGV[0] END;
  INSERT INTO changes (tbl, pk, op, origin) VALUES (TG_TABLE_NAME, k, left(TG_OP, 1), coalesce(nullif(current_setting('asala.origin', true), '')::int, 0));
  RETURN NULL;
END $$;--> statement-breakpoint
CREATE TRIGGER asala_changes AFTER INSERT OR UPDATE OR DELETE ON "roles" FOR EACH ROW EXECUTE FUNCTION asala_log_change('id');--> statement-breakpoint
CREATE TRIGGER asala_changes AFTER INSERT OR UPDATE OR DELETE ON "users" FOR EACH ROW EXECUTE FUNCTION asala_log_change('id');--> statement-breakpoint
CREATE TRIGGER asala_changes AFTER INSERT OR UPDATE OR DELETE ON "branches" FOR EACH ROW EXECUTE FUNCTION asala_log_change('id');--> statement-breakpoint
CREATE TRIGGER asala_changes AFTER INSERT OR UPDATE OR DELETE ON "locations" FOR EACH ROW EXECUTE FUNCTION asala_log_change('id');--> statement-breakpoint
CREATE TRIGGER asala_changes AFTER INSERT OR UPDATE OR DELETE ON "shelves" FOR EACH ROW EXECUTE FUNCTION asala_log_change('id');--> statement-breakpoint
CREATE TRIGGER asala_changes AFTER INSERT OR UPDATE OR DELETE ON "categories" FOR EACH ROW EXECUTE FUNCTION asala_log_change('id');--> statement-breakpoint
CREATE TRIGGER asala_changes AFTER INSERT OR UPDATE OR DELETE ON "colors" FOR EACH ROW EXECUTE FUNCTION asala_log_change('name');--> statement-breakpoint
CREATE TRIGGER asala_changes AFTER INSERT OR UPDATE OR DELETE ON "sizes" FOR EACH ROW EXECUTE FUNCTION asala_log_change('name');--> statement-breakpoint
CREATE TRIGGER asala_changes AFTER INSERT OR UPDATE OR DELETE ON "suppliers" FOR EACH ROW EXECUTE FUNCTION asala_log_change('id');--> statement-breakpoint
CREATE TRIGGER asala_changes AFTER INSERT OR UPDATE OR DELETE ON "products" FOR EACH ROW EXECUTE FUNCTION asala_log_change('id');--> statement-breakpoint
CREATE TRIGGER asala_changes AFTER INSERT OR UPDATE OR DELETE ON "variants" FOR EACH ROW EXECUTE FUNCTION asala_log_change('id');--> statement-breakpoint
CREATE TRIGGER asala_changes AFTER INSERT OR UPDATE OR DELETE ON "discounts" FOR EACH ROW EXECUTE FUNCTION asala_log_change('id');--> statement-breakpoint
CREATE TRIGGER asala_changes AFTER INSERT OR UPDATE OR DELETE ON "holidays" FOR EACH ROW EXECUTE FUNCTION asala_log_change('day');--> statement-breakpoint
CREATE TRIGGER asala_changes AFTER INSERT OR UPDATE OR DELETE ON "settings" FOR EACH ROW EXECUTE FUNCTION asala_log_change('id');--> statement-breakpoint
CREATE TRIGGER asala_changes AFTER INSERT OR UPDATE OR DELETE ON "employees" FOR EACH ROW EXECUTE FUNCTION asala_log_change('id');--> statement-breakpoint
CREATE TRIGGER asala_changes AFTER INSERT OR UPDATE OR DELETE ON "customers" FOR EACH ROW EXECUTE FUNCTION asala_log_change('id');--> statement-breakpoint
CREATE TRIGGER asala_changes AFTER INSERT OR UPDATE OR DELETE ON "customer_entries" FOR EACH ROW EXECUTE FUNCTION asala_log_change('id');--> statement-breakpoint
CREATE TRIGGER asala_changes AFTER INSERT OR UPDATE OR DELETE ON "sales" FOR EACH ROW EXECUTE FUNCTION asala_log_change('id');--> statement-breakpoint
CREATE TRIGGER asala_changes AFTER INSERT OR UPDATE OR DELETE ON "sale_items" FOR EACH ROW EXECUTE FUNCTION asala_log_change('id');--> statement-breakpoint
CREATE TRIGGER asala_changes AFTER INSERT OR UPDATE OR DELETE ON "refunds" FOR EACH ROW EXECUTE FUNCTION asala_log_change('id');--> statement-breakpoint
CREATE TRIGGER asala_changes AFTER INSERT OR UPDATE OR DELETE ON "stock" FOR EACH ROW EXECUTE FUNCTION asala_log_change('variant_id', 'shelf_id');--> statement-breakpoint
CREATE TRIGGER asala_changes AFTER INSERT OR UPDATE OR DELETE ON "stock_movements" FOR EACH ROW EXECUTE FUNCTION asala_log_change('id');--> statement-breakpoint
CREATE TRIGGER asala_changes AFTER INSERT OR UPDATE OR DELETE ON "attendance" FOR EACH ROW EXECUTE FUNCTION asala_log_change('id');--> statement-breakpoint
CREATE TRIGGER asala_changes AFTER INSERT OR UPDATE OR DELETE ON "transfers" FOR EACH ROW EXECUTE FUNCTION asala_log_change('id');--> statement-breakpoint
CREATE TRIGGER asala_changes AFTER INSERT OR UPDATE OR DELETE ON "transfer_items" FOR EACH ROW EXECUTE FUNCTION asala_log_change('id');--> statement-breakpoint
CREATE TRIGGER asala_changes AFTER INSERT OR UPDATE OR DELETE ON "stocktakes" FOR EACH ROW EXECUTE FUNCTION asala_log_change('id');--> statement-breakpoint
CREATE TRIGGER asala_changes AFTER INSERT OR UPDATE OR DELETE ON "stocktake_lines" FOR EACH ROW EXECUTE FUNCTION asala_log_change('id');--> statement-breakpoint
CREATE TRIGGER asala_changes AFTER INSERT OR UPDATE OR DELETE ON "stocktake_results" FOR EACH ROW EXECUTE FUNCTION asala_log_change('id');--> statement-breakpoint
CREATE TRIGGER asala_changes AFTER INSERT OR UPDATE OR DELETE ON "pending_moves" FOR EACH ROW EXECUTE FUNCTION asala_log_change('id');--> statement-breakpoint
CREATE TRIGGER asala_changes AFTER INSERT OR UPDATE OR DELETE ON "audit_log" FOR EACH ROW EXECUTE FUNCTION asala_log_change('id');