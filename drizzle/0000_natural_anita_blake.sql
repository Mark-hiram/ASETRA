CREATE TABLE "asset_assignments" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"assignment_code" text NOT NULL,
	"asset_id" integer NOT NULL,
	"assignment_type" text DEFAULT 'issue' NOT NULL,
	"custodian_type" text DEFAULT 'staff' NOT NULL,
	"custodian_membership_id" integer,
	"custodian_department_id" integer,
	"custodian_name" text NOT NULL,
	"custodian_email" text DEFAULT '' NOT NULL,
	"previous_custodian_name" text DEFAULT '' NOT NULL,
	"issuing_officer_user_id" integer,
	"issuing_officer_name" text DEFAULT '' NOT NULL,
	"receiving_officer_name" text DEFAULT '' NOT NULL,
	"assigned_date" text NOT NULL,
	"expected_return_date" text DEFAULT '' NOT NULL,
	"returned_date" text DEFAULT '' NOT NULL,
	"condition_on_issue" text DEFAULT 'good' NOT NULL,
	"condition_on_return" text DEFAULT '' NOT NULL,
	"handover_notes" text DEFAULT '' NOT NULL,
	"return_notes" text DEFAULT '' NOT NULL,
	"handover_photo_url" text DEFAULT '' NOT NULL,
	"return_photo_url" text DEFAULT '' NOT NULL,
	"acknowledgement_status" text DEFAULT 'pending' NOT NULL,
	"acknowledged_by_user_id" integer,
	"acknowledged_by_name" text DEFAULT '' NOT NULL,
	"acknowledged_signature" text DEFAULT '' NOT NULL,
	"acknowledged_at" timestamp,
	"return_received_by_user_id" integer,
	"return_received_by_name" text DEFAULT '' NOT NULL,
	"returned_at" timestamp,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "asset_categories" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"name" text NOT NULL,
	"code" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"default_useful_life_years" integer DEFAULT 5 NOT NULL,
	"depreciation_method" text DEFAULT 'straight_line' NOT NULL,
	"requires_serial_number" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "asset_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"asset_id" integer NOT NULL,
	"event_type" text NOT NULL,
	"summary" text NOT NULL,
	"actor_user_id" integer,
	"actor_name" text DEFAULT 'System' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "asset_financials" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"asset_id" integer NOT NULL,
	"supplier_id" integer,
	"funding_source" text DEFAULT 'capex' NOT NULL,
	"acquisition_method" text DEFAULT 'purchase' NOT NULL,
	"purchase_reference" text DEFAULT '' NOT NULL,
	"invoice_url" text DEFAULT '' NOT NULL,
	"useful_life_years" integer DEFAULT 5 NOT NULL,
	"residual_value" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"depreciation_start_date" text DEFAULT '' NOT NULL,
	"depreciation_method" text DEFAULT 'straight_line' NOT NULL,
	"approved_book_value" numeric(14, 2),
	"approved_book_value_date" text DEFAULT '' NOT NULL,
	"approved_by_user_id" integer,
	"approved_by_name" text DEFAULT '' NOT NULL,
	"is_locked" boolean DEFAULT false NOT NULL,
	"replacement_threshold_percent" integer DEFAULT 65 NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "asset_maintenance_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"asset_id" integer NOT NULL,
	"work_order_id" integer,
	"fault_report_id" integer,
	"schedule_id" integer,
	"maintenance_type" text DEFAULT 'corrective' NOT NULL,
	"summary" text NOT NULL,
	"reported_by_name" text DEFAULT '' NOT NULL,
	"assigned_by_name" text DEFAULT '' NOT NULL,
	"performed_by_name" text DEFAULT '' NOT NULL,
	"approved_by_name" text DEFAULT '' NOT NULL,
	"downtime_hours" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"total_cost" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"status_at_event" text DEFAULT '' NOT NULL,
	"occurred_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "asset_transfers" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"transfer_code" text NOT NULL,
	"asset_id" integer NOT NULL,
	"from_branch_id" integer,
	"from_building_id" integer,
	"from_department_id" integer,
	"from_location_summary" text DEFAULT '' NOT NULL,
	"to_branch_id" integer,
	"to_building_id" integer,
	"to_department_id" integer,
	"to_floor" text DEFAULT '' NOT NULL,
	"to_room" text DEFAULT '' NOT NULL,
	"to_location_summary" text DEFAULT '' NOT NULL,
	"reason" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"requested_by_user_id" integer,
	"requested_by_name" text DEFAULT '' NOT NULL,
	"approved_by_user_id" integer,
	"approved_by_name" text DEFAULT '' NOT NULL,
	"approved_at" timestamp,
	"rejection_reason" text DEFAULT '' NOT NULL,
	"dispatched_by_user_id" integer,
	"dispatched_by_name" text DEFAULT '' NOT NULL,
	"dispatched_at" timestamp,
	"received_by_user_id" integer,
	"received_by_name" text DEFAULT '' NOT NULL,
	"received_at" timestamp,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "assets" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"asset_code" text NOT NULL,
	"qr_token" text NOT NULL,
	"name" text NOT NULL,
	"category_id" integer NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"serial_number" text DEFAULT '' NOT NULL,
	"manufacturer" text DEFAULT '' NOT NULL,
	"model" text DEFAULT '' NOT NULL,
	"purchase_date" text DEFAULT '' NOT NULL,
	"purchase_cost" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"supplier_name" text DEFAULT '' NOT NULL,
	"warranty_expiry_date" text DEFAULT '' NOT NULL,
	"branch_id" integer,
	"building_id" integer,
	"department_id" integer,
	"floor" text DEFAULT '' NOT NULL,
	"room" text DEFAULT '' NOT NULL,
	"custodian_name" text DEFAULT '' NOT NULL,
	"custodian_email" text DEFAULT '' NOT NULL,
	"condition" text DEFAULT 'good' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"photo_url" text DEFAULT '' NOT NULL,
	"document_url" text DEFAULT '' NOT NULL,
	"registered_by_user_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "assets_qr_token_unique" UNIQUE("qr_token")
);
--> statement-breakpoint
CREATE TABLE "audit_campaign_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"campaign_id" integer NOT NULL,
	"asset_id" integer NOT NULL,
	"verification_status" text DEFAULT 'pending' NOT NULL,
	"last_verification_id" integer,
	"verified_by_name" text DEFAULT '' NOT NULL,
	"verified_at" timestamp,
	"notes" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_campaigns" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"campaign_code" text NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"scope_type" text DEFAULT 'organisation' NOT NULL,
	"branch_id" integer,
	"department_id" integer,
	"category_id" integer,
	"assigned_auditor_membership_id" integer,
	"assigned_auditor_name" text DEFAULT '' NOT NULL,
	"start_date" text NOT NULL,
	"due_date" text NOT NULL,
	"status" text DEFAULT 'planned' NOT NULL,
	"total_target_assets" integer DEFAULT 0 NOT NULL,
	"verified_assets_count" integer DEFAULT 0 NOT NULL,
	"discrepancy_count" integer DEFAULT 0 NOT NULL,
	"created_by_user_id" integer,
	"created_by_name" text DEFAULT '' NOT NULL,
	"approved_by_user_id" integer,
	"approved_by_name" text DEFAULT '' NOT NULL,
	"approval_notes" text DEFAULT '' NOT NULL,
	"approved_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_findings" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"finding_code" text NOT NULL,
	"audit_campaign_id" integer,
	"verification_id" integer,
	"asset_id" integer,
	"finding_type" text NOT NULL,
	"severity" text DEFAULT 'medium' NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"evidence_url" text DEFAULT '' NOT NULL,
	"photo_url" text DEFAULT '' NOT NULL,
	"corrective_action" text DEFAULT '' NOT NULL,
	"assigned_to_membership_id" integer,
	"assigned_to_name" text DEFAULT '' NOT NULL,
	"due_date" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"reported_by_user_id" integer,
	"reported_by_name" text DEFAULT '' NOT NULL,
	"resolution_notes" text DEFAULT '' NOT NULL,
	"resolved_by_user_id" integer,
	"resolved_by_name" text DEFAULT '' NOT NULL,
	"resolved_at" timestamp,
	"approved_by_user_id" integer,
	"approved_by_name" text DEFAULT '' NOT NULL,
	"approved_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer,
	"actor_user_id" integer,
	"actor_email" text DEFAULT '' NOT NULL,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text DEFAULT '' NOT NULL,
	"summary" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "background_jobs" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer,
	"job_type" text NOT NULL,
	"status" text DEFAULT 'completed' NOT NULL,
	"items_processed" integer DEFAULT 0 NOT NULL,
	"summary" text NOT NULL,
	"triggered_by_user_id" integer,
	"triggered_by_name" text DEFAULT 'System' NOT NULL,
	"duration_ms" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "branches" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"name" text NOT NULL,
	"code" text NOT NULL,
	"city" text DEFAULT '' NOT NULL,
	"address" text DEFAULT '' NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"is_headquarters" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "buildings" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"branch_id" integer NOT NULL,
	"name" text NOT NULL,
	"code" text NOT NULL,
	"floors_count" integer DEFAULT 1 NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "departments" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"branch_id" integer,
	"name" text NOT NULL,
	"code" text NOT NULL,
	"cost_center" text DEFAULT '' NOT NULL,
	"head_name" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "depreciation_entries" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"asset_id" integer NOT NULL,
	"period_date" text NOT NULL,
	"method" text DEFAULT 'straight_line' NOT NULL,
	"opening_book_value" numeric(14, 2) NOT NULL,
	"depreciation_expense" numeric(14, 2) NOT NULL,
	"accumulated_depreciation" numeric(14, 2) NOT NULL,
	"closing_book_value" numeric(14, 2) NOT NULL,
	"basis_type" text DEFAULT 'estimated' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"recorded_by_user_id" integer,
	"recorded_by_name" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fault_reports" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"fault_code" text NOT NULL,
	"asset_id" integer NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"severity" text DEFAULT 'medium' NOT NULL,
	"reported_date" text NOT NULL,
	"location_summary" text DEFAULT '' NOT NULL,
	"photo_url" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'reported' NOT NULL,
	"reported_by_user_id" integer,
	"reported_by_name" text DEFAULT '' NOT NULL,
	"reviewed_by_user_id" integer,
	"reviewed_by_name" text DEFAULT '' NOT NULL,
	"assigned_technician_membership_id" integer,
	"assigned_technician_name" text DEFAULT '' NOT NULL,
	"resolution_notes" text DEFAULT '' NOT NULL,
	"resolved_at" timestamp,
	"closed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "financial_transactions" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"transaction_code" text NOT NULL,
	"asset_id" integer,
	"work_order_id" integer,
	"supplier_id" integer,
	"branch_id" integer,
	"department_id" integer,
	"category_id" integer,
	"transaction_type" text NOT NULL,
	"amount" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"currency" text DEFAULT 'USD' NOT NULL,
	"transaction_date" text NOT NULL,
	"reference_number" text DEFAULT '' NOT NULL,
	"document_url" text DEFAULT '' NOT NULL,
	"description" text NOT NULL,
	"approval_status" text DEFAULT 'recorded' NOT NULL,
	"approved_by_user_id" integer,
	"approved_by_name" text DEFAULT '' NOT NULL,
	"approved_at" timestamp,
	"created_by_user_id" integer,
	"created_by_name" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "insurance_policies" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"policy_code" text NOT NULL,
	"supplier_id" integer,
	"insurer_name" text NOT NULL,
	"policy_number" text NOT NULL,
	"coverage_type" text DEFAULT 'All Risk Equipment' NOT NULL,
	"insured_value" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"premium_amount" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"currency" text DEFAULT 'USD' NOT NULL,
	"start_date" text NOT NULL,
	"expiry_date" text NOT NULL,
	"document_url" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "maintenance_schedules" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"schedule_code" text NOT NULL,
	"title" text NOT NULL,
	"asset_id" integer,
	"category_id" integer,
	"frequency" text DEFAULT 'monthly' NOT NULL,
	"interval_days" integer DEFAULT 30 NOT NULL,
	"next_due_date" text NOT NULL,
	"last_completed_date" text DEFAULT '' NOT NULL,
	"assigned_technician_membership_id" integer,
	"assigned_technician_name" text DEFAULT '' NOT NULL,
	"estimated_hours" numeric(10, 2) DEFAULT '1.00' NOT NULL,
	"instructions" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_by_user_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"recipient_user_id" integer,
	"recipient_role" text,
	"category" text NOT NULL,
	"title" text NOT NULL,
	"message" text NOT NULL,
	"entity_type" text DEFAULT '' NOT NULL,
	"entity_id" text DEFAULT '' NOT NULL,
	"is_read" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "offline_sync_operations" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"user_id" integer NOT NULL,
	"operation_id" text NOT NULL,
	"operation_type" text NOT NULL,
	"entity_type" text DEFAULT '' NOT NULL,
	"entity_id" text DEFAULT '' NOT NULL,
	"client_base_updated_at" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'applied' NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organisation_memberships" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"user_id" integer,
	"invited_email" text NOT NULL,
	"full_name" text DEFAULT '' NOT NULL,
	"role" text DEFAULT 'staff_member' NOT NULL,
	"branch_id" integer,
	"department_id" integer,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "memberships_no_platform_super_admin_role" CHECK ("organisation_memberships"."role" <> 'platform_super_admin')
);
--> statement-breakpoint
CREATE TABLE "organisations" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"type" text NOT NULL,
	"registration_number" text DEFAULT '' NOT NULL,
	"email" text DEFAULT '' NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"address" text DEFAULT '' NOT NULL,
	"country" text DEFAULT '' NOT NULL,
	"currency" text DEFAULT 'USD' NOT NULL,
	"asset_id_prefix" text DEFAULT 'AST' NOT NULL,
	"subscription_plan" text DEFAULT 'starter' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"suspension_reason" text DEFAULT '' NOT NULL,
	"max_assets_limit" integer,
	"max_users_limit" integer,
	"created_by_user_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "organisations_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "physical_verifications" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"verification_code" text NOT NULL,
	"asset_id" integer,
	"audit_campaign_id" integer,
	"verification_method" text DEFAULT 'qr_scan' NOT NULL,
	"verification_outcome" text DEFAULT 'verified' NOT NULL,
	"expected_location_summary" text DEFAULT '' NOT NULL,
	"observed_branch_id" integer,
	"observed_building_id" integer,
	"observed_department_id" integer,
	"observed_room" text DEFAULT '' NOT NULL,
	"observed_location_summary" text DEFAULT '' NOT NULL,
	"expected_custodian_name" text DEFAULT '' NOT NULL,
	"observed_custodian_name" text DEFAULT '' NOT NULL,
	"expected_condition" text DEFAULT '' NOT NULL,
	"observed_condition" text DEFAULT '' NOT NULL,
	"unregistered_asset_label" text DEFAULT '' NOT NULL,
	"findings_notes" text DEFAULT '' NOT NULL,
	"photo_url" text DEFAULT '' NOT NULL,
	"verified_by_user_id" integer,
	"verified_by_name" text DEFAULT '' NOT NULL,
	"verified_date" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "platform_settings" (
	"id" serial PRIMARY KEY NOT NULL,
	"setting_key" text NOT NULL,
	"maintenance_mode" boolean DEFAULT false NOT NULL,
	"allow_public_org_registration" boolean DEFAULT true NOT NULL,
	"default_subscription_plan" text DEFAULT 'starter' NOT NULL,
	"support_email" text DEFAULT 'support@asetra.app' NOT NULL,
	"platform_notice" text DEFAULT '' NOT NULL,
	"webhook_url" text DEFAULT '' NOT NULL,
	"updated_by_user_id" integer,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "platform_settings_setting_key_unique" UNIQUE("setting_key")
);
--> statement-breakpoint
CREATE TABLE "service_contracts" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"contract_code" text NOT NULL,
	"supplier_id" integer,
	"provider_name" text NOT NULL,
	"title" text NOT NULL,
	"contract_type" text DEFAULT 'maintenance_sla' NOT NULL,
	"coverage_scope" text DEFAULT '' NOT NULL,
	"contract_value" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"currency" text DEFAULT 'USD' NOT NULL,
	"start_date" text NOT NULL,
	"renewal_date" text NOT NULL,
	"document_url" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "spare_part_transactions" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"spare_part_id" integer NOT NULL,
	"work_order_id" integer,
	"transaction_type" text NOT NULL,
	"quantity_delta" integer NOT NULL,
	"quantity_before" integer NOT NULL,
	"quantity_after" integer NOT NULL,
	"unit_cost" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"total_cost" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"reference_note" text DEFAULT '' NOT NULL,
	"performed_by_user_id" integer,
	"performed_by_name" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "spare_parts" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"part_code" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"category" text DEFAULT 'General' NOT NULL,
	"supplier_name" text DEFAULT '' NOT NULL,
	"unit" text DEFAULT 'pcs' NOT NULL,
	"unit_cost" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"quantity_on_hand" integer DEFAULT 0 NOT NULL,
	"minimum_stock_level" integer DEFAULT 5 NOT NULL,
	"storage_location" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "suppliers" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"supplier_code" text NOT NULL,
	"name" text NOT NULL,
	"supplier_type" text DEFAULT 'vendor' NOT NULL,
	"contact_name" text DEFAULT '' NOT NULL,
	"email" text DEFAULT '' NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"address" text DEFAULT '' NOT NULL,
	"tax_id" text DEFAULT '' NOT NULL,
	"supplied_products_services" text DEFAULT '' NOT NULL,
	"payment_terms" text DEFAULT 'Net 30' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"uid" text NOT NULL,
	"email" text NOT NULL,
	"full_name" text DEFAULT '' NOT NULL,
	"avatar_url" text DEFAULT '' NOT NULL,
	"is_platform_super_admin" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "users_uid_unique" UNIQUE("uid")
);
--> statement-breakpoint
CREATE TABLE "warranties" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"warranty_code" text NOT NULL,
	"asset_id" integer NOT NULL,
	"supplier_id" integer,
	"provider_name" text NOT NULL,
	"coverage_summary" text DEFAULT '' NOT NULL,
	"start_date" text NOT NULL,
	"expiry_date" text NOT NULL,
	"document_url" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "warranty_claims" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"claim_code" text NOT NULL,
	"warranty_id" integer NOT NULL,
	"asset_id" integer NOT NULL,
	"work_order_id" integer,
	"claim_date" text NOT NULL,
	"issue_summary" text NOT NULL,
	"claim_amount" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"approved_amount" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"status" text DEFAULT 'submitted' NOT NULL,
	"resolution_notes" text DEFAULT '' NOT NULL,
	"submitted_by_user_id" integer,
	"submitted_by_name" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work_orders" (
	"id" serial PRIMARY KEY NOT NULL,
	"organisation_id" integer NOT NULL,
	"work_order_code" text NOT NULL,
	"asset_id" integer NOT NULL,
	"fault_report_id" integer,
	"schedule_id" integer,
	"maintenance_type" text DEFAULT 'corrective' NOT NULL,
	"title" text NOT NULL,
	"diagnosis" text DEFAULT '' NOT NULL,
	"repair_instructions" text DEFAULT '' NOT NULL,
	"priority" text DEFAULT 'medium' NOT NULL,
	"due_date" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"assigned_technician_membership_id" integer,
	"assigned_technician_name" text DEFAULT '' NOT NULL,
	"maintenance_manager_membership_id" integer,
	"maintenance_manager_name" text DEFAULT '' NOT NULL,
	"labour_hours" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"labour_cost" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"parts_cost" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"total_cost" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"downtime_hours" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"completion_notes" text DEFAULT '' NOT NULL,
	"verified_by_user_id" integer,
	"verified_by_name" text DEFAULT '' NOT NULL,
	"verified_at" timestamp,
	"completed_at" timestamp,
	"created_by_user_id" integer,
	"created_by_name" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "asset_assignments" ADD CONSTRAINT "asset_assignments_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_assignments" ADD CONSTRAINT "asset_assignments_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_assignments" ADD CONSTRAINT "asset_assignments_custodian_membership_id_organisation_memberships_id_fk" FOREIGN KEY ("custodian_membership_id") REFERENCES "public"."organisation_memberships"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_assignments" ADD CONSTRAINT "asset_assignments_custodian_department_id_departments_id_fk" FOREIGN KEY ("custodian_department_id") REFERENCES "public"."departments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_assignments" ADD CONSTRAINT "asset_assignments_issuing_officer_user_id_users_id_fk" FOREIGN KEY ("issuing_officer_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_assignments" ADD CONSTRAINT "asset_assignments_acknowledged_by_user_id_users_id_fk" FOREIGN KEY ("acknowledged_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_assignments" ADD CONSTRAINT "asset_assignments_return_received_by_user_id_users_id_fk" FOREIGN KEY ("return_received_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_categories" ADD CONSTRAINT "asset_categories_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_events" ADD CONSTRAINT "asset_events_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_events" ADD CONSTRAINT "asset_events_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_events" ADD CONSTRAINT "asset_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_financials" ADD CONSTRAINT "asset_financials_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_financials" ADD CONSTRAINT "asset_financials_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_financials" ADD CONSTRAINT "asset_financials_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_financials" ADD CONSTRAINT "asset_financials_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_maintenance_history" ADD CONSTRAINT "asset_maintenance_history_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_maintenance_history" ADD CONSTRAINT "asset_maintenance_history_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_maintenance_history" ADD CONSTRAINT "asset_maintenance_history_work_order_id_work_orders_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."work_orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_maintenance_history" ADD CONSTRAINT "asset_maintenance_history_fault_report_id_fault_reports_id_fk" FOREIGN KEY ("fault_report_id") REFERENCES "public"."fault_reports"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_maintenance_history" ADD CONSTRAINT "asset_maintenance_history_schedule_id_maintenance_schedules_id_fk" FOREIGN KEY ("schedule_id") REFERENCES "public"."maintenance_schedules"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_transfers" ADD CONSTRAINT "asset_transfers_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_transfers" ADD CONSTRAINT "asset_transfers_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_transfers" ADD CONSTRAINT "asset_transfers_from_branch_id_branches_id_fk" FOREIGN KEY ("from_branch_id") REFERENCES "public"."branches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_transfers" ADD CONSTRAINT "asset_transfers_from_building_id_buildings_id_fk" FOREIGN KEY ("from_building_id") REFERENCES "public"."buildings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_transfers" ADD CONSTRAINT "asset_transfers_from_department_id_departments_id_fk" FOREIGN KEY ("from_department_id") REFERENCES "public"."departments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_transfers" ADD CONSTRAINT "asset_transfers_to_branch_id_branches_id_fk" FOREIGN KEY ("to_branch_id") REFERENCES "public"."branches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_transfers" ADD CONSTRAINT "asset_transfers_to_building_id_buildings_id_fk" FOREIGN KEY ("to_building_id") REFERENCES "public"."buildings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_transfers" ADD CONSTRAINT "asset_transfers_to_department_id_departments_id_fk" FOREIGN KEY ("to_department_id") REFERENCES "public"."departments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_transfers" ADD CONSTRAINT "asset_transfers_requested_by_user_id_users_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_transfers" ADD CONSTRAINT "asset_transfers_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_transfers" ADD CONSTRAINT "asset_transfers_dispatched_by_user_id_users_id_fk" FOREIGN KEY ("dispatched_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_transfers" ADD CONSTRAINT "asset_transfers_received_by_user_id_users_id_fk" FOREIGN KEY ("received_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_category_id_asset_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."asset_categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_building_id_buildings_id_fk" FOREIGN KEY ("building_id") REFERENCES "public"."buildings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_registered_by_user_id_users_id_fk" FOREIGN KEY ("registered_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_campaign_items" ADD CONSTRAINT "audit_campaign_items_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_campaign_items" ADD CONSTRAINT "audit_campaign_items_campaign_id_audit_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."audit_campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_campaign_items" ADD CONSTRAINT "audit_campaign_items_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_campaign_items" ADD CONSTRAINT "audit_campaign_items_last_verification_id_physical_verifications_id_fk" FOREIGN KEY ("last_verification_id") REFERENCES "public"."physical_verifications"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_campaigns" ADD CONSTRAINT "audit_campaigns_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_campaigns" ADD CONSTRAINT "audit_campaigns_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_campaigns" ADD CONSTRAINT "audit_campaigns_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_campaigns" ADD CONSTRAINT "audit_campaigns_category_id_asset_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."asset_categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_campaigns" ADD CONSTRAINT "audit_campaigns_assigned_auditor_membership_id_organisation_memberships_id_fk" FOREIGN KEY ("assigned_auditor_membership_id") REFERENCES "public"."organisation_memberships"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_campaigns" ADD CONSTRAINT "audit_campaigns_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_campaigns" ADD CONSTRAINT "audit_campaigns_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_findings" ADD CONSTRAINT "audit_findings_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_findings" ADD CONSTRAINT "audit_findings_audit_campaign_id_audit_campaigns_id_fk" FOREIGN KEY ("audit_campaign_id") REFERENCES "public"."audit_campaigns"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_findings" ADD CONSTRAINT "audit_findings_verification_id_physical_verifications_id_fk" FOREIGN KEY ("verification_id") REFERENCES "public"."physical_verifications"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_findings" ADD CONSTRAINT "audit_findings_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_findings" ADD CONSTRAINT "audit_findings_assigned_to_membership_id_organisation_memberships_id_fk" FOREIGN KEY ("assigned_to_membership_id") REFERENCES "public"."organisation_memberships"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_findings" ADD CONSTRAINT "audit_findings_reported_by_user_id_users_id_fk" FOREIGN KEY ("reported_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_findings" ADD CONSTRAINT "audit_findings_resolved_by_user_id_users_id_fk" FOREIGN KEY ("resolved_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_findings" ADD CONSTRAINT "audit_findings_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "background_jobs" ADD CONSTRAINT "background_jobs_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "background_jobs" ADD CONSTRAINT "background_jobs_triggered_by_user_id_users_id_fk" FOREIGN KEY ("triggered_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branches" ADD CONSTRAINT "branches_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "buildings" ADD CONSTRAINT "buildings_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "buildings" ADD CONSTRAINT "buildings_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "departments" ADD CONSTRAINT "departments_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "departments" ADD CONSTRAINT "departments_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "depreciation_entries" ADD CONSTRAINT "depreciation_entries_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "depreciation_entries" ADD CONSTRAINT "depreciation_entries_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "depreciation_entries" ADD CONSTRAINT "depreciation_entries_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fault_reports" ADD CONSTRAINT "fault_reports_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fault_reports" ADD CONSTRAINT "fault_reports_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fault_reports" ADD CONSTRAINT "fault_reports_reported_by_user_id_users_id_fk" FOREIGN KEY ("reported_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fault_reports" ADD CONSTRAINT "fault_reports_reviewed_by_user_id_users_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fault_reports" ADD CONSTRAINT "fault_reports_assigned_technician_membership_id_organisation_memberships_id_fk" FOREIGN KEY ("assigned_technician_membership_id") REFERENCES "public"."organisation_memberships"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_transactions" ADD CONSTRAINT "financial_transactions_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_transactions" ADD CONSTRAINT "financial_transactions_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_transactions" ADD CONSTRAINT "financial_transactions_work_order_id_work_orders_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."work_orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_transactions" ADD CONSTRAINT "financial_transactions_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_transactions" ADD CONSTRAINT "financial_transactions_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_transactions" ADD CONSTRAINT "financial_transactions_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_transactions" ADD CONSTRAINT "financial_transactions_category_id_asset_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."asset_categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_transactions" ADD CONSTRAINT "financial_transactions_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_transactions" ADD CONSTRAINT "financial_transactions_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insurance_policies" ADD CONSTRAINT "insurance_policies_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insurance_policies" ADD CONSTRAINT "insurance_policies_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_schedules" ADD CONSTRAINT "maintenance_schedules_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_schedules" ADD CONSTRAINT "maintenance_schedules_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_schedules" ADD CONSTRAINT "maintenance_schedules_category_id_asset_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."asset_categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_schedules" ADD CONSTRAINT "maintenance_schedules_assigned_technician_membership_id_organisation_memberships_id_fk" FOREIGN KEY ("assigned_technician_membership_id") REFERENCES "public"."organisation_memberships"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_schedules" ADD CONSTRAINT "maintenance_schedules_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_recipient_user_id_users_id_fk" FOREIGN KEY ("recipient_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offline_sync_operations" ADD CONSTRAINT "offline_sync_operations_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offline_sync_operations" ADD CONSTRAINT "offline_sync_operations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organisation_memberships" ADD CONSTRAINT "organisation_memberships_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organisation_memberships" ADD CONSTRAINT "organisation_memberships_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organisation_memberships" ADD CONSTRAINT "organisation_memberships_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organisation_memberships" ADD CONSTRAINT "organisation_memberships_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organisations" ADD CONSTRAINT "organisations_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "physical_verifications" ADD CONSTRAINT "physical_verifications_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "physical_verifications" ADD CONSTRAINT "physical_verifications_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "physical_verifications" ADD CONSTRAINT "physical_verifications_audit_campaign_id_audit_campaigns_id_fk" FOREIGN KEY ("audit_campaign_id") REFERENCES "public"."audit_campaigns"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "physical_verifications" ADD CONSTRAINT "physical_verifications_observed_branch_id_branches_id_fk" FOREIGN KEY ("observed_branch_id") REFERENCES "public"."branches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "physical_verifications" ADD CONSTRAINT "physical_verifications_observed_building_id_buildings_id_fk" FOREIGN KEY ("observed_building_id") REFERENCES "public"."buildings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "physical_verifications" ADD CONSTRAINT "physical_verifications_observed_department_id_departments_id_fk" FOREIGN KEY ("observed_department_id") REFERENCES "public"."departments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "physical_verifications" ADD CONSTRAINT "physical_verifications_verified_by_user_id_users_id_fk" FOREIGN KEY ("verified_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD CONSTRAINT "platform_settings_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_contracts" ADD CONSTRAINT "service_contracts_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_contracts" ADD CONSTRAINT "service_contracts_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "spare_part_transactions" ADD CONSTRAINT "spare_part_transactions_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "spare_part_transactions" ADD CONSTRAINT "spare_part_transactions_spare_part_id_spare_parts_id_fk" FOREIGN KEY ("spare_part_id") REFERENCES "public"."spare_parts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "spare_part_transactions" ADD CONSTRAINT "spare_part_transactions_work_order_id_work_orders_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."work_orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "spare_part_transactions" ADD CONSTRAINT "spare_part_transactions_performed_by_user_id_users_id_fk" FOREIGN KEY ("performed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "spare_parts" ADD CONSTRAINT "spare_parts_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "warranties" ADD CONSTRAINT "warranties_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "warranties" ADD CONSTRAINT "warranties_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "warranties" ADD CONSTRAINT "warranties_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "warranty_claims" ADD CONSTRAINT "warranty_claims_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "warranty_claims" ADD CONSTRAINT "warranty_claims_warranty_id_warranties_id_fk" FOREIGN KEY ("warranty_id") REFERENCES "public"."warranties"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "warranty_claims" ADD CONSTRAINT "warranty_claims_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "warranty_claims" ADD CONSTRAINT "warranty_claims_work_order_id_work_orders_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."work_orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "warranty_claims" ADD CONSTRAINT "warranty_claims_submitted_by_user_id_users_id_fk" FOREIGN KEY ("submitted_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_fault_report_id_fault_reports_id_fk" FOREIGN KEY ("fault_report_id") REFERENCES "public"."fault_reports"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_schedule_id_maintenance_schedules_id_fk" FOREIGN KEY ("schedule_id") REFERENCES "public"."maintenance_schedules"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_assigned_technician_membership_id_organisation_memberships_id_fk" FOREIGN KEY ("assigned_technician_membership_id") REFERENCES "public"."organisation_memberships"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_maintenance_manager_membership_id_organisation_memberships_id_fk" FOREIGN KEY ("maintenance_manager_membership_id") REFERENCES "public"."organisation_memberships"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_verified_by_user_id_users_id_fk" FOREIGN KEY ("verified_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "assignments_org_code_idx" ON "asset_assignments" USING btree ("organisation_id","assignment_code");--> statement-breakpoint
CREATE INDEX "assignments_org_asset_idx" ON "asset_assignments" USING btree ("organisation_id","asset_id");--> statement-breakpoint
CREATE INDEX "assignments_org_status_idx" ON "asset_assignments" USING btree ("organisation_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "categories_org_code_idx" ON "asset_categories" USING btree ("organisation_id","code");--> statement-breakpoint
CREATE UNIQUE INDEX "asset_financials_org_asset_idx" ON "asset_financials" USING btree ("organisation_id","asset_id");--> statement-breakpoint
CREATE INDEX "asset_maint_hist_org_asset_idx" ON "asset_maintenance_history" USING btree ("organisation_id","asset_id");--> statement-breakpoint
CREATE UNIQUE INDEX "transfers_org_code_idx" ON "asset_transfers" USING btree ("organisation_id","transfer_code");--> statement-breakpoint
CREATE INDEX "transfers_org_status_idx" ON "asset_transfers" USING btree ("organisation_id","status");--> statement-breakpoint
CREATE INDEX "transfers_org_asset_idx" ON "asset_transfers" USING btree ("organisation_id","asset_id");--> statement-breakpoint
CREATE UNIQUE INDEX "assets_org_code_idx" ON "assets" USING btree ("organisation_id","asset_code");--> statement-breakpoint
CREATE INDEX "assets_org_status_idx" ON "assets" USING btree ("organisation_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "audit_campaign_items_unique_idx" ON "audit_campaign_items" USING btree ("organisation_id","campaign_id","asset_id");--> statement-breakpoint
CREATE UNIQUE INDEX "audit_campaigns_org_code_idx" ON "audit_campaigns" USING btree ("organisation_id","campaign_code");--> statement-breakpoint
CREATE INDEX "audit_campaigns_org_status_idx" ON "audit_campaigns" USING btree ("organisation_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "audit_findings_org_code_idx" ON "audit_findings" USING btree ("organisation_id","finding_code");--> statement-breakpoint
CREATE INDEX "audit_findings_org_status_idx" ON "audit_findings" USING btree ("organisation_id","status");--> statement-breakpoint
CREATE INDEX "audit_logs_org_created_idx" ON "audit_logs" USING btree ("organisation_id","created_at");--> statement-breakpoint
CREATE INDEX "background_jobs_created_idx" ON "background_jobs" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "branches_org_code_idx" ON "branches" USING btree ("organisation_id","code");--> statement-breakpoint
CREATE UNIQUE INDEX "buildings_org_code_idx" ON "buildings" USING btree ("organisation_id","code");--> statement-breakpoint
CREATE UNIQUE INDEX "departments_org_code_idx" ON "departments" USING btree ("organisation_id","code");--> statement-breakpoint
CREATE INDEX "depreciation_org_asset_idx" ON "depreciation_entries" USING btree ("organisation_id","asset_id","period_date");--> statement-breakpoint
CREATE UNIQUE INDEX "faults_org_code_idx" ON "fault_reports" USING btree ("organisation_id","fault_code");--> statement-breakpoint
CREATE INDEX "faults_org_status_idx" ON "fault_reports" USING btree ("organisation_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "financial_tx_org_code_idx" ON "financial_transactions" USING btree ("organisation_id","transaction_code");--> statement-breakpoint
CREATE INDEX "financial_tx_org_asset_idx" ON "financial_transactions" USING btree ("organisation_id","asset_id");--> statement-breakpoint
CREATE INDEX "financial_tx_org_type_idx" ON "financial_transactions" USING btree ("organisation_id","transaction_type");--> statement-breakpoint
CREATE UNIQUE INDEX "insurance_policies_org_code_idx" ON "insurance_policies" USING btree ("organisation_id","policy_code");--> statement-breakpoint
CREATE INDEX "insurance_policies_org_expiry_idx" ON "insurance_policies" USING btree ("organisation_id","expiry_date");--> statement-breakpoint
CREATE UNIQUE INDEX "schedules_org_code_idx" ON "maintenance_schedules" USING btree ("organisation_id","schedule_code");--> statement-breakpoint
CREATE INDEX "schedules_org_due_idx" ON "maintenance_schedules" USING btree ("organisation_id","next_due_date");--> statement-breakpoint
CREATE INDEX "notifications_org_created_idx" ON "notifications" USING btree ("organisation_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "offline_sync_org_op_idx" ON "offline_sync_operations" USING btree ("organisation_id","operation_id");--> statement-breakpoint
CREATE INDEX "offline_sync_org_user_idx" ON "offline_sync_operations" USING btree ("organisation_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "memberships_org_email_idx" ON "organisation_memberships" USING btree ("organisation_id","invited_email");--> statement-breakpoint
CREATE UNIQUE INDEX "verifications_org_code_idx" ON "physical_verifications" USING btree ("organisation_id","verification_code");--> statement-breakpoint
CREATE INDEX "verifications_org_asset_idx" ON "physical_verifications" USING btree ("organisation_id","asset_id");--> statement-breakpoint
CREATE INDEX "verifications_org_campaign_idx" ON "physical_verifications" USING btree ("organisation_id","audit_campaign_id");--> statement-breakpoint
CREATE UNIQUE INDEX "service_contracts_org_code_idx" ON "service_contracts" USING btree ("organisation_id","contract_code");--> statement-breakpoint
CREATE INDEX "service_contracts_org_renewal_idx" ON "service_contracts" USING btree ("organisation_id","renewal_date");--> statement-breakpoint
CREATE INDEX "spare_part_tx_org_part_idx" ON "spare_part_transactions" USING btree ("organisation_id","spare_part_id");--> statement-breakpoint
CREATE UNIQUE INDEX "spare_parts_org_code_idx" ON "spare_parts" USING btree ("organisation_id","part_code");--> statement-breakpoint
CREATE UNIQUE INDEX "suppliers_org_code_idx" ON "suppliers" USING btree ("organisation_id","supplier_code");--> statement-breakpoint
CREATE INDEX "suppliers_org_status_idx" ON "suppliers" USING btree ("organisation_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "users_single_platform_super_admin_idx" ON "users" USING btree ("is_platform_super_admin") WHERE "users"."is_platform_super_admin" = true;--> statement-breakpoint
CREATE UNIQUE INDEX "warranties_org_code_idx" ON "warranties" USING btree ("organisation_id","warranty_code");--> statement-breakpoint
CREATE INDEX "warranties_org_expiry_idx" ON "warranties" USING btree ("organisation_id","expiry_date");--> statement-breakpoint
CREATE UNIQUE INDEX "warranty_claims_org_code_idx" ON "warranty_claims" USING btree ("organisation_id","claim_code");--> statement-breakpoint
CREATE INDEX "warranty_claims_org_warranty_idx" ON "warranty_claims" USING btree ("organisation_id","warranty_id");--> statement-breakpoint
CREATE UNIQUE INDEX "work_orders_org_code_idx" ON "work_orders" USING btree ("organisation_id","work_order_code");--> statement-breakpoint
CREATE INDEX "work_orders_org_status_idx" ON "work_orders" USING btree ("organisation_id","status");