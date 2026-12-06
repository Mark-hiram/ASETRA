CREATE TABLE "audit_campaign_item_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"campaign_id" integer NOT NULL,
	"campaign_item_id" integer NOT NULL,
	"asset_id" integer NOT NULL,
	"previous_status" text DEFAULT '' NOT NULL,
	"new_status" text DEFAULT '' NOT NULL,
	"previous_notes" text DEFAULT '' NOT NULL,
	"new_notes" text DEFAULT '' NOT NULL,
	"verification_id" integer,
	"changed_by_user_id" integer,
	"changed_by_name" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_finding_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"finding_id" integer NOT NULL,
	"change_type" text NOT NULL,
	"previous_status" text DEFAULT '' NOT NULL,
	"new_status" text DEFAULT '' NOT NULL,
	"previous_evidence_url" text DEFAULT '' NOT NULL,
	"new_evidence_url" text DEFAULT '' NOT NULL,
	"previous_photo_url" text DEFAULT '' NOT NULL,
	"new_photo_url" text DEFAULT '' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"changed_by_user_id" integer,
	"changed_by_name" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organisation_counters" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"counter_key" text NOT NULL,
	"last_value" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "platform_audit_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"actor_user_id" integer,
	"actor_email" text DEFAULT '' NOT NULL,
	"action" text NOT NULL,
	"target_organisation_id" integer,
	"target_entity_type" text DEFAULT '' NOT NULL,
	"target_entity_id" text DEFAULT '' NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"summary" text NOT NULL,
	"metadata_json" text DEFAULT '{}' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "platform_support_sessions" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"admin_user_id" integer NOT NULL,
	"admin_email" text NOT NULL,
	"reason" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"expires_at" timestamp NOT NULL,
	"ended_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "asset_assignments" DROP CONSTRAINT "asset_assignments_asset_id_assets_id_fk";
--> statement-breakpoint
ALTER TABLE "asset_transfers" DROP CONSTRAINT "asset_transfers_asset_id_assets_id_fk";
--> statement-breakpoint
ALTER TABLE "audit_campaign_items" DROP CONSTRAINT "audit_campaign_items_asset_id_assets_id_fk";
--> statement-breakpoint
ALTER TABLE "audit_findings" DROP CONSTRAINT "audit_findings_asset_id_assets_id_fk";
--> statement-breakpoint
ALTER TABLE "physical_verifications" DROP CONSTRAINT "physical_verifications_asset_id_assets_id_fk";
--> statement-breakpoint
ALTER TABLE "asset_transfers" ADD COLUMN "request_notes" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "asset_transfers" ADD COLUMN "approval_notes" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "asset_transfers" ADD COLUMN "dispatch_notes" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "asset_transfers" ADD COLUMN "receipt_notes" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "maintenance_schedules" ADD COLUMN "last_completed_cycle_due_date" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "audit_campaign_item_history" ADD CONSTRAINT "audit_campaign_item_history_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_campaign_item_history" ADD CONSTRAINT "audit_campaign_item_history_campaign_id_audit_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."audit_campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_campaign_item_history" ADD CONSTRAINT "audit_campaign_item_history_campaign_item_id_audit_campaign_items_id_fk" FOREIGN KEY ("campaign_item_id") REFERENCES "public"."audit_campaign_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_campaign_item_history" ADD CONSTRAINT "audit_campaign_item_history_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_campaign_item_history" ADD CONSTRAINT "audit_campaign_item_history_verification_id_physical_verifications_id_fk" FOREIGN KEY ("verification_id") REFERENCES "public"."physical_verifications"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_campaign_item_history" ADD CONSTRAINT "audit_campaign_item_history_changed_by_user_id_users_id_fk" FOREIGN KEY ("changed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_finding_history" ADD CONSTRAINT "audit_finding_history_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_finding_history" ADD CONSTRAINT "audit_finding_history_finding_id_audit_findings_id_fk" FOREIGN KEY ("finding_id") REFERENCES "public"."audit_findings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_finding_history" ADD CONSTRAINT "audit_finding_history_changed_by_user_id_users_id_fk" FOREIGN KEY ("changed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organisation_counters" ADD CONSTRAINT "organisation_counters_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_audit_logs" ADD CONSTRAINT "platform_audit_logs_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_audit_logs" ADD CONSTRAINT "platform_audit_logs_target_organisation_id_organisations_id_fk" FOREIGN KEY ("target_organisation_id") REFERENCES "public"."organisations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_support_sessions" ADD CONSTRAINT "platform_support_sessions_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_support_sessions" ADD CONSTRAINT "platform_support_sessions_admin_user_id_users_id_fk" FOREIGN KEY ("admin_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_campaign_item_hist_org_item_idx" ON "audit_campaign_item_history" USING btree ("organisation_id","campaign_item_id");--> statement-breakpoint
CREATE INDEX "audit_finding_hist_org_finding_idx" ON "audit_finding_history" USING btree ("organisation_id","finding_id");--> statement-breakpoint
CREATE UNIQUE INDEX "org_counters_org_key_idx" ON "organisation_counters" USING btree ("organisation_id","counter_key");--> statement-breakpoint
CREATE INDEX "platform_audit_logs_created_idx" ON "platform_audit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "platform_audit_logs_org_created_idx" ON "platform_audit_logs" USING btree ("target_organisation_id","created_at");--> statement-breakpoint
CREATE INDEX "platform_support_sessions_org_status_idx" ON "platform_support_sessions" USING btree ("organisation_id","status");--> statement-breakpoint
CREATE INDEX "platform_support_sessions_admin_status_idx" ON "platform_support_sessions" USING btree ("admin_user_id","status");--> statement-breakpoint
ALTER TABLE "asset_assignments" ADD CONSTRAINT "asset_assignments_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_transfers" ADD CONSTRAINT "asset_transfers_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_campaign_items" ADD CONSTRAINT "audit_campaign_items_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_findings" ADD CONSTRAINT "audit_findings_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "physical_verifications" ADD CONSTRAINT "physical_verifications_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "assignments_one_active_per_asset_idx" ON "asset_assignments" USING btree ("asset_id") WHERE "asset_assignments"."status" = 'active';--> statement-breakpoint
ALTER TABLE "asset_financials" ADD CONSTRAINT "asset_financials_residual_non_negative" CHECK ("asset_financials"."residual_value" >= 0);--> statement-breakpoint
ALTER TABLE "asset_financials" ADD CONSTRAINT "asset_financials_useful_life_positive" CHECK ("asset_financials"."useful_life_years" >= 1);--> statement-breakpoint
ALTER TABLE "asset_maintenance_history" ADD CONSTRAINT "asset_maint_hist_downtime_non_negative" CHECK ("asset_maintenance_history"."downtime_hours" >= 0);--> statement-breakpoint
ALTER TABLE "asset_maintenance_history" ADD CONSTRAINT "asset_maint_hist_total_cost_non_negative" CHECK ("asset_maintenance_history"."total_cost" >= 0);--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_purchase_cost_non_negative" CHECK ("assets"."purchase_cost" >= 0);--> statement-breakpoint
ALTER TABLE "depreciation_entries" ADD CONSTRAINT "depreciation_opening_bv_non_negative" CHECK ("depreciation_entries"."opening_book_value" >= 0);--> statement-breakpoint
ALTER TABLE "depreciation_entries" ADD CONSTRAINT "depreciation_expense_non_negative" CHECK ("depreciation_entries"."depreciation_expense" >= 0);--> statement-breakpoint
ALTER TABLE "depreciation_entries" ADD CONSTRAINT "depreciation_accumulated_non_negative" CHECK ("depreciation_entries"."accumulated_depreciation" >= 0);--> statement-breakpoint
ALTER TABLE "depreciation_entries" ADD CONSTRAINT "depreciation_closing_bv_non_negative" CHECK ("depreciation_entries"."closing_book_value" >= 0);--> statement-breakpoint
ALTER TABLE "financial_transactions" ADD CONSTRAINT "financial_tx_amount_non_negative" CHECK ("financial_transactions"."amount" >= 0);--> statement-breakpoint
ALTER TABLE "insurance_policies" ADD CONSTRAINT "insurance_policies_insured_non_negative" CHECK ("insurance_policies"."insured_value" >= 0);--> statement-breakpoint
ALTER TABLE "insurance_policies" ADD CONSTRAINT "insurance_policies_premium_non_negative" CHECK ("insurance_policies"."premium_amount" >= 0);--> statement-breakpoint
ALTER TABLE "maintenance_schedules" ADD CONSTRAINT "schedules_estimated_hours_non_negative" CHECK ("maintenance_schedules"."estimated_hours" >= 0);--> statement-breakpoint
ALTER TABLE "maintenance_schedules" ADD CONSTRAINT "schedules_interval_days_positive" CHECK ("maintenance_schedules"."interval_days" >= 1);--> statement-breakpoint
ALTER TABLE "service_contracts" ADD CONSTRAINT "service_contracts_value_non_negative" CHECK ("service_contracts"."contract_value" >= 0);--> statement-breakpoint
ALTER TABLE "spare_part_transactions" ADD CONSTRAINT "spare_part_tx_unit_cost_non_negative" CHECK ("spare_part_transactions"."unit_cost" >= 0);--> statement-breakpoint
ALTER TABLE "spare_part_transactions" ADD CONSTRAINT "spare_part_tx_total_cost_non_negative" CHECK ("spare_part_transactions"."total_cost" >= 0);--> statement-breakpoint
ALTER TABLE "spare_parts" ADD CONSTRAINT "spare_parts_unit_cost_non_negative" CHECK ("spare_parts"."unit_cost" >= 0);--> statement-breakpoint
ALTER TABLE "spare_parts" ADD CONSTRAINT "spare_parts_qty_non_negative" CHECK ("spare_parts"."quantity_on_hand" >= 0);--> statement-breakpoint
ALTER TABLE "spare_parts" ADD CONSTRAINT "spare_parts_min_stock_non_negative" CHECK ("spare_parts"."minimum_stock_level" >= 0);--> statement-breakpoint
ALTER TABLE "warranty_claims" ADD CONSTRAINT "warranty_claims_claim_amount_non_negative" CHECK ("warranty_claims"."claim_amount" >= 0);--> statement-breakpoint
ALTER TABLE "warranty_claims" ADD CONSTRAINT "warranty_claims_approved_amount_non_negative" CHECK ("warranty_claims"."approved_amount" >= 0);--> statement-breakpoint
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_labour_hours_non_negative" CHECK ("work_orders"."labour_hours" >= 0);--> statement-breakpoint
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_labour_cost_non_negative" CHECK ("work_orders"."labour_cost" >= 0);--> statement-breakpoint
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_parts_cost_non_negative" CHECK ("work_orders"."parts_cost" >= 0);--> statement-breakpoint
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_total_cost_non_negative" CHECK ("work_orders"."total_cost" >= 0);--> statement-breakpoint
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_downtime_hours_non_negative" CHECK ("work_orders"."downtime_hours" >= 0);