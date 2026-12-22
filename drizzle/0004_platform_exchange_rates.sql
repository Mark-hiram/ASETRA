CREATE TABLE IF NOT EXISTS "platform_exchange_rates" (
	"id" serial PRIMARY KEY NOT NULL,
	"currency" text NOT NULL UNIQUE,
	"rate_per_usd" numeric(18, 6) NOT NULL,
	"needs_review" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"updated_by_email" text DEFAULT 'Seeded — needs review' NOT NULL,
	CONSTRAINT "platform_exchange_rates_positive" CHECK ("rate_per_usd" > 0)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "platform_exchange_rate_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"currency" text NOT NULL,
	"old_rate_per_usd" numeric(18, 6) NOT NULL,
	"new_rate_per_usd" numeric(18, 6) NOT NULL,
	"actor_user_id" integer,
	"actor_email" text DEFAULT '' NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "subscription_invoices" ADD COLUMN IF NOT EXISTS "base_usd_amount" numeric(18, 2);--> statement-breakpoint
ALTER TABLE "subscription_invoices" ADD COLUMN IF NOT EXISTS "fx_rate_used" numeric(18, 6);--> statement-breakpoint
ALTER TABLE "subscription_invoices" ADD COLUMN IF NOT EXISTS "fx_rate_date" timestamp;--> statement-breakpoint
ALTER TABLE "subscription_invoices" ADD COLUMN IF NOT EXISTS "amount_overridden" boolean DEFAULT false NOT NULL;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "platform_exchange_rate_history" ADD CONSTRAINT "platform_exchange_rate_history_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "platform_exchange_rate_history_currency_created_idx" ON "platform_exchange_rate_history" USING btree ("currency","created_at");--> statement-breakpoint
INSERT INTO "platform_exchange_rates" ("currency", "rate_per_usd", "needs_review", "updated_by_email") VALUES
	('USD', 1.000000, false, 'System base currency'),
	('KES', 129.500000, true, 'Seeded — needs review'),
	('EUR', 0.920000, true, 'Seeded — needs review'),
	('GBP', 0.790000, true, 'Seeded — needs review'),
	('UGX', 3700.000000, true, 'Seeded — needs review'),
	('TZS', 2600.000000, true, 'Seeded — needs review'),
	('ZAR', 18.200000, true, 'Seeded — needs review'),
	('NGN', 1600.000000, true, 'Seeded — needs review'),
	('CAD', 1.390000, true, 'Seeded — needs review'),
	('AUD', 1.540000, true, 'Seeded — needs review')
ON CONFLICT ("currency") DO NOTHING;
