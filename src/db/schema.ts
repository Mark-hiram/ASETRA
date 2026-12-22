import { relations, sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull(),
    fullName: text('full_name').notNull().default(''),
    avatarUrl: text('avatar_url').notNull().default(''),
    isPlatformSuperAdmin: boolean('is_platform_super_admin').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('users_single_platform_super_admin_idx')
      .on(table.isPlatformSuperAdmin)
      .where(sql`${table.isPlatformSuperAdmin} = true`),
  ]
);

export const organisations = pgTable('organisations', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  type: text('type').notNull(), // school | hospital | government | ngo | university | company
  registrationNumber: text('registration_number').notNull().default(''),
  email: text('email').notNull().default(''),
  phone: text('phone').notNull().default(''),
  address: text('address').notNull().default(''),
  country: text('country').notNull().default(''),
  currency: text('currency').notNull().default('USD'),
  assetIdPrefix: text('asset_id_prefix').notNull().default('AST'),
  subscriptionPlan: text('subscription_plan').notNull().default('starter'), // starter | professional | enterprise
  status: text('status').notNull().default('active'), // active | suspended | onboarding
  suspensionReason: text('suspension_reason').notNull().default(''),
  maxAssetsLimit: integer('max_assets_limit'),
  maxUsersLimit: integer('max_users_limit'),
  createdByUserId: integer('created_by_user_id').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const branches = pgTable(
  'branches',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    code: text('code').notNull(),
    city: text('city').notNull().default(''),
    address: text('address').notNull().default(''),
    phone: text('phone').notNull().default(''),
    isHeadquarters: boolean('is_headquarters').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('branches_org_code_idx').on(table.organisationId, table.code)]
);

export const buildings = pgTable(
  'buildings',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    branchId: integer('branch_id')
      .references(() => branches.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    code: text('code').notNull(),
    floorsCount: integer('floors_count').notNull().default(1),
    description: text('description').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('buildings_org_code_idx').on(table.organisationId, table.code)]
);

export const departments = pgTable(
  'departments',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    branchId: integer('branch_id').references(() => branches.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    code: text('code').notNull(),
    costCenter: text('cost_center').notNull().default(''),
    headName: text('head_name').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('departments_org_code_idx').on(table.organisationId, table.code)]
);

export const organisationMemberships = pgTable(
  'organisation_memberships',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    invitedEmail: text('invited_email').notNull(),
    fullName: text('full_name').notNull().default(''),
    role: text('role').notNull().default('staff_member'),
    branchId: integer('branch_id').references(() => branches.id, { onDelete: 'set null' }),
    departmentId: integer('department_id').references(() => departments.id, { onDelete: 'set null' }),
    status: text('status').notNull().default('active'), // active | invited | suspended
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('memberships_org_email_idx').on(table.organisationId, table.invitedEmail),
    check('memberships_no_platform_super_admin_role', sql`${table.role} <> 'platform_super_admin'`),
  ]
);

export const assetCategories = pgTable(
  'asset_categories',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    code: text('code').notNull(),
    description: text('description').notNull().default(''),
    defaultUsefulLifeYears: integer('default_useful_life_years').notNull().default(5),
    depreciationMethod: text('depreciation_method').notNull().default('straight_line'),
    requiresSerialNumber: boolean('requires_serial_number').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('categories_org_code_idx').on(table.organisationId, table.code)]
);

export const assets = pgTable(
  'assets',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    assetCode: text('asset_code').notNull(),
    qrToken: text('qr_token').notNull().unique(),
    name: text('name').notNull(),
    categoryId: integer('category_id')
      .references(() => assetCategories.id, { onDelete: 'restrict' })
      .notNull(),
    description: text('description').notNull().default(''),
    serialNumber: text('serial_number').notNull().default(''),
    manufacturer: text('manufacturer').notNull().default(''),
    model: text('model').notNull().default(''),
    purchaseDate: text('purchase_date').notNull().default(''), // YYYY-MM-DD
    purchaseCost: numeric('purchase_cost', { precision: 14, scale: 2 }).notNull().default('0.00'),
    supplierName: text('supplier_name').notNull().default(''),
    warrantyExpiryDate: text('warranty_expiry_date').notNull().default(''), // YYYY-MM-DD
    branchId: integer('branch_id').references(() => branches.id, { onDelete: 'set null' }),
    buildingId: integer('building_id').references(() => buildings.id, { onDelete: 'set null' }),
    departmentId: integer('department_id').references(() => departments.id, { onDelete: 'set null' }),
    floor: text('floor').notNull().default(''),
    room: text('room').notNull().default(''),
    custodianName: text('custodian_name').notNull().default(''),
    custodianEmail: text('custodian_email').notNull().default(''),
    condition: text('condition').notNull().default('good'), // excellent | good | fair | poor | damaged
    status: text('status').notNull().default('active'), // active | in_use | in_maintenance | in_transit | retired | disposed | missing | stolen
    photoUrl: text('photo_url').notNull().default(''),
    documentUrl: text('document_url').notNull().default(''),
    registeredByUserId: integer('registered_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('assets_org_code_idx').on(table.organisationId, table.assetCode),
    index('assets_org_status_idx').on(table.organisationId, table.status),
    check('assets_purchase_cost_non_negative', sql`${table.purchaseCost} >= 0`),
  ]
);

export const assetEvents = pgTable('asset_events', {
  id: serial('id').primaryKey(),
  organisationId: integer('organisation_id')
    .references(() => organisations.id, { onDelete: 'cascade' })
    .notNull(),
  assetId: integer('asset_id')
    .references(() => assets.id, { onDelete: 'cascade' })
    .notNull(),
  eventType: text('event_type').notNull(), // registered | updated | status_changed | assigned | qr_verified
  summary: text('summary').notNull(),
  actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  actorName: text('actor_name').notNull().default('System'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id').references(() => organisations.id, {
      onDelete: 'cascade',
    }),
    actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email').notNull().default(''),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull().default(''),
    summary: text('summary').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('audit_logs_org_created_idx').on(table.organisationId, table.createdAt)]
);

export const organisationCounters = pgTable(
  'organisation_counters',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    counterKey: text('counter_key').notNull(),
    lastValue: integer('last_value').notNull().default(0),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('org_counters_org_key_idx').on(table.organisationId, table.counterKey),
  ]
);

// Relations
export const usersRelations = relations(users, ({ many }) => ({
  memberships: many(organisationMemberships),
}));

export const organisationsRelations = relations(organisations, ({ many }) => ({
  memberships: many(organisationMemberships),
  branches: many(branches),
  buildings: many(buildings),
  departments: many(departments),
  categories: many(assetCategories),
  assets: many(assets),
}));

export const organisationMembershipsRelations = relations(organisationMemberships, ({ one }) => ({
  organisation: one(organisations, {
    fields: [organisationMemberships.organisationId],
    references: [organisations.id],
  }),
  user: one(users, {
    fields: [organisationMemberships.userId],
    references: [users.id],
  }),
  branch: one(branches, {
    fields: [organisationMemberships.branchId],
    references: [branches.id],
  }),
  department: one(departments, {
    fields: [organisationMemberships.departmentId],
    references: [departments.id],
  }),
}));

export const branchesRelations = relations(branches, ({ one, many }) => ({
  organisation: one(organisations, {
    fields: [branches.organisationId],
    references: [organisations.id],
  }),
  buildings: many(buildings),
  departments: many(departments),
}));

export const buildingsRelations = relations(buildings, ({ one }) => ({
  organisation: one(organisations, {
    fields: [buildings.organisationId],
    references: [organisations.id],
  }),
  branch: one(branches, {
    fields: [buildings.branchId],
    references: [branches.id],
  }),
}));

export const departmentsRelations = relations(departments, ({ one }) => ({
  organisation: one(organisations, {
    fields: [departments.organisationId],
    references: [organisations.id],
  }),
  branch: one(branches, {
    fields: [departments.branchId],
    references: [branches.id],
  }),
}));

export const assetCategoriesRelations = relations(assetCategories, ({ one, many }) => ({
  organisation: one(organisations, {
    fields: [assetCategories.organisationId],
    references: [organisations.id],
  }),
  assets: many(assets),
}));

export const assetsRelations = relations(assets, ({ one, many }) => ({
  organisation: one(organisations, {
    fields: [assets.organisationId],
    references: [organisations.id],
  }),
  category: one(assetCategories, {
    fields: [assets.categoryId],
    references: [assetCategories.id],
  }),
  branch: one(branches, {
    fields: [assets.branchId],
    references: [branches.id],
  }),
  building: one(buildings, {
    fields: [assets.buildingId],
    references: [buildings.id],
  }),
  department: one(departments, {
    fields: [assets.departmentId],
    references: [departments.id],
  }),
  events: many(assetEvents),
}));

export const assetEventsRelations = relations(assetEvents, ({ one }) => ({
  asset: one(assets, {
    fields: [assetEvents.assetId],
    references: [assets.id],
  }),
}));

export const maintenanceSchedules = pgTable(
  'maintenance_schedules',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    scheduleCode: text('schedule_code').notNull(),
    title: text('title').notNull(),
    assetId: integer('asset_id').references(() => assets.id, { onDelete: 'cascade' }),
    categoryId: integer('category_id').references(() => assetCategories.id, { onDelete: 'set null' }),
    frequency: text('frequency').notNull().default('monthly'), // daily | weekly | monthly | quarterly | annual | custom
    intervalDays: integer('interval_days').notNull().default(30),
    nextDueDate: text('next_due_date').notNull(), // YYYY-MM-DD
    lastCompletedDate: text('last_completed_date').notNull().default(''),
    lastCompletedCycleDueDate: text('last_completed_cycle_due_date').notNull().default(''),
    assignedTechnicianMembershipId: integer('assigned_technician_membership_id').references(
      () => organisationMemberships.id,
      { onDelete: 'set null' }
    ),
    assignedTechnicianName: text('assigned_technician_name').notNull().default(''),
    estimatedHours: numeric('estimated_hours', { precision: 10, scale: 2 }).notNull().default('1.00'),
    instructions: text('instructions').notNull().default(''),
    status: text('status').notNull().default('active'), // active | paused | completed
    createdByUserId: integer('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('schedules_org_code_idx').on(table.organisationId, table.scheduleCode),
    index('schedules_org_due_idx').on(table.organisationId, table.nextDueDate),
    check('schedules_estimated_hours_non_negative', sql`${table.estimatedHours} >= 0`),
    check('schedules_interval_days_positive', sql`${table.intervalDays} >= 1`),
  ]
);

export const faultReports = pgTable(
  'fault_reports',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    faultCode: text('fault_code').notNull(),
    assetId: integer('asset_id')
      .references(() => assets.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    severity: text('severity').notNull().default('medium'), // low | medium | high | critical
    reportedDate: text('reported_date').notNull(), // YYYY-MM-DD
    locationSummary: text('location_summary').notNull().default(''),
    photoUrl: text('photo_url').notNull().default(''),
    status: text('status').notNull().default('reported'), // reported | reviewed | assigned | in_progress | resolved | closed
    reportedByUserId: integer('reported_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    reportedByName: text('reported_by_name').notNull().default(''),
    reviewedByUserId: integer('reviewed_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    reviewedByName: text('reviewed_by_name').notNull().default(''),
    assignedTechnicianMembershipId: integer('assigned_technician_membership_id').references(
      () => organisationMemberships.id,
      { onDelete: 'set null' }
    ),
    assignedTechnicianName: text('assigned_technician_name').notNull().default(''),
    resolutionNotes: text('resolution_notes').notNull().default(''),
    resolvedAt: timestamp('resolved_at'),
    closedAt: timestamp('closed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('faults_org_code_idx').on(table.organisationId, table.faultCode),
    index('faults_org_status_idx').on(table.organisationId, table.status),
  ]
);

export const workOrders = pgTable(
  'work_orders',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    workOrderCode: text('work_order_code').notNull(),
    assetId: integer('asset_id')
      .references(() => assets.id, { onDelete: 'cascade' })
      .notNull(),
    faultReportId: integer('fault_report_id').references(() => faultReports.id, { onDelete: 'set null' }),
    scheduleId: integer('schedule_id').references(() => maintenanceSchedules.id, { onDelete: 'set null' }),
    maintenanceType: text('maintenance_type').notNull().default('corrective'), // corrective | preventive
    title: text('title').notNull(),
    diagnosis: text('diagnosis').notNull().default(''),
    repairInstructions: text('repair_instructions').notNull().default(''),
    priority: text('priority').notNull().default('medium'), // low | medium | high | critical
    dueDate: text('due_date').notNull(), // YYYY-MM-DD
    status: text('status').notNull().default('open'), // open | assigned | in_progress | pending_verification | completed | closed | cancelled
    assignedTechnicianMembershipId: integer('assigned_technician_membership_id').references(
      () => organisationMemberships.id,
      { onDelete: 'set null' }
    ),
    assignedTechnicianName: text('assigned_technician_name').notNull().default(''),
    maintenanceManagerMembershipId: integer('maintenance_manager_membership_id').references(
      () => organisationMemberships.id,
      { onDelete: 'set null' }
    ),
    maintenanceManagerName: text('maintenance_manager_name').notNull().default(''),
    labourHours: numeric('labour_hours', { precision: 10, scale: 2 }).notNull().default('0.00'),
    labourCost: numeric('labour_cost', { precision: 14, scale: 2 }).notNull().default('0.00'),
    partsCost: numeric('parts_cost', { precision: 14, scale: 2 }).notNull().default('0.00'),
    totalCost: numeric('total_cost', { precision: 14, scale: 2 }).notNull().default('0.00'),
    downtimeHours: numeric('downtime_hours', { precision: 10, scale: 2 }).notNull().default('0.00'),
    completionNotes: text('completion_notes').notNull().default(''),
    verifiedByUserId: integer('verified_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    verifiedByName: text('verified_by_name').notNull().default(''),
    verifiedAt: timestamp('verified_at'),
    completedAt: timestamp('completed_at'),
    createdByUserId: integer('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdByName: text('created_by_name').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('work_orders_org_code_idx').on(table.organisationId, table.workOrderCode),
    index('work_orders_org_status_idx').on(table.organisationId, table.status),
    check('work_orders_labour_hours_non_negative', sql`${table.labourHours} >= 0`),
    check('work_orders_labour_cost_non_negative', sql`${table.labourCost} >= 0`),
    check('work_orders_parts_cost_non_negative', sql`${table.partsCost} >= 0`),
    check('work_orders_total_cost_non_negative', sql`${table.totalCost} >= 0`),
    check('work_orders_downtime_hours_non_negative', sql`${table.downtimeHours} >= 0`),
  ]
);

export const spareParts = pgTable(
  'spare_parts',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    partCode: text('part_code').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    category: text('category').notNull().default('General'),
    supplierName: text('supplier_name').notNull().default(''),
    unit: text('unit').notNull().default('pcs'),
    unitCost: numeric('unit_cost', { precision: 14, scale: 2 }).notNull().default('0.00'),
    quantityOnHand: integer('quantity_on_hand').notNull().default(0),
    minimumStockLevel: integer('minimum_stock_level').notNull().default(5),
    storageLocation: text('storage_location').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('spare_parts_org_code_idx').on(table.organisationId, table.partCode),
    check('spare_parts_unit_cost_non_negative', sql`${table.unitCost} >= 0`),
    check('spare_parts_qty_non_negative', sql`${table.quantityOnHand} >= 0`),
    check('spare_parts_min_stock_non_negative', sql`${table.minimumStockLevel} >= 0`),
  ]
);

export const sparePartTransactions = pgTable(
  'spare_part_transactions',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    sparePartId: integer('spare_part_id')
      .references(() => spareParts.id, { onDelete: 'cascade' })
      .notNull(),
    workOrderId: integer('work_order_id').references(() => workOrders.id, { onDelete: 'set null' }),
    transactionType: text('transaction_type').notNull(), // received | issued | consumed | adjustment
    quantityDelta: integer('quantity_delta').notNull(),
    quantityBefore: integer('quantity_before').notNull(),
    quantityAfter: integer('quantity_after').notNull(),
    unitCost: numeric('unit_cost', { precision: 14, scale: 2 }).notNull().default('0.00'),
    totalCost: numeric('total_cost', { precision: 14, scale: 2 }).notNull().default('0.00'),
    referenceNote: text('reference_note').notNull().default(''),
    performedByUserId: integer('performed_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    performedByName: text('performed_by_name').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('spare_part_tx_org_part_idx').on(table.organisationId, table.sparePartId),
    check('spare_part_tx_unit_cost_non_negative', sql`${table.unitCost} >= 0`),
    check('spare_part_tx_total_cost_non_negative', sql`${table.totalCost} >= 0`),
  ]
);

export const assetMaintenanceHistory = pgTable(
  'asset_maintenance_history',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    assetId: integer('asset_id')
      .references(() => assets.id, { onDelete: 'cascade' })
      .notNull(),
    workOrderId: integer('work_order_id').references(() => workOrders.id, { onDelete: 'set null' }),
    faultReportId: integer('fault_report_id').references(() => faultReports.id, { onDelete: 'set null' }),
    scheduleId: integer('schedule_id').references(() => maintenanceSchedules.id, { onDelete: 'set null' }),
    maintenanceType: text('maintenance_type').notNull().default('corrective'), // preventive | corrective | fault | inspection
    summary: text('summary').notNull(),
    reportedByName: text('reported_by_name').notNull().default(''),
    assignedByName: text('assigned_by_name').notNull().default(''),
    performedByName: text('performed_by_name').notNull().default(''),
    approvedByName: text('approved_by_name').notNull().default(''),
    downtimeHours: numeric('downtime_hours', { precision: 10, scale: 2 }).notNull().default('0.00'),
    totalCost: numeric('total_cost', { precision: 14, scale: 2 }).notNull().default('0.00'),
    statusAtEvent: text('status_at_event').notNull().default(''),
    occurredAt: timestamp('occurred_at').defaultNow().notNull(),
  },
  (table) => [
    index('asset_maint_hist_org_asset_idx').on(table.organisationId, table.assetId),
    check('asset_maint_hist_downtime_non_negative', sql`${table.downtimeHours} >= 0`),
    check('asset_maint_hist_total_cost_non_negative', sql`${table.totalCost} >= 0`),
  ]
);

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    recipientUserId: integer('recipient_user_id').references(() => users.id, { onDelete: 'cascade' }),
    recipientRole: text('recipient_role'),
    category: text('category').notNull(), // fault_reported | task_assigned | upcoming_maintenance | overdue_task | repair_completed | low_stock
    title: text('title').notNull(),
    message: text('message').notNull(),
    entityType: text('entity_type').notNull().default(''),
    entityId: text('entity_id').notNull().default(''),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('notifications_org_created_idx').on(table.organisationId, table.createdAt)]
);

export const assetAssignments = pgTable(
  'asset_assignments',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    assignmentCode: text('assignment_code').notNull(),
    assetId: integer('asset_id')
      .references(() => assets.id, { onDelete: 'restrict' })
      .notNull(),
    assignmentType: text('assignment_type').notNull().default('issue'), // issue | handover | temporary_loan | reassignment
    custodianType: text('custodian_type').notNull().default('staff'), // staff | department
    custodianMembershipId: integer('custodian_membership_id').references(
      () => organisationMemberships.id,
      { onDelete: 'set null' }
    ),
    custodianDepartmentId: integer('custodian_department_id').references(() => departments.id, {
      onDelete: 'set null',
    }),
    custodianName: text('custodian_name').notNull(),
    custodianEmail: text('custodian_email').notNull().default(''),
    previousCustodianName: text('previous_custodian_name').notNull().default(''),
    issuingOfficerUserId: integer('issuing_officer_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    issuingOfficerName: text('issuing_officer_name').notNull().default(''),
    receivingOfficerName: text('receiving_officer_name').notNull().default(''),
    assignedDate: text('assigned_date').notNull(), // YYYY-MM-DD
    expectedReturnDate: text('expected_return_date').notNull().default(''), // YYYY-MM-DD
    returnedDate: text('returned_date').notNull().default(''), // YYYY-MM-DD
    conditionOnIssue: text('condition_on_issue').notNull().default('good'),
    conditionOnReturn: text('condition_on_return').notNull().default(''),
    handoverNotes: text('handover_notes').notNull().default(''),
    returnNotes: text('return_notes').notNull().default(''),
    handoverPhotoUrl: text('handover_photo_url').notNull().default(''),
    returnPhotoUrl: text('return_photo_url').notNull().default(''),
    acknowledgementStatus: text('acknowledgement_status').notNull().default('pending'), // pending | acknowledged | recorded_by_officer | returned | cancelled
    acknowledgedByUserId: integer('acknowledged_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    acknowledgedByName: text('acknowledged_by_name').notNull().default(''),
    acknowledgedSignature: text('acknowledged_signature').notNull().default(''),
    acknowledgedAt: timestamp('acknowledged_at'),
    returnReceivedByUserId: integer('return_received_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    returnReceivedByName: text('return_received_by_name').notNull().default(''),
    returnedAt: timestamp('returned_at'),
    status: text('status').notNull().default('active'), // active | returned | reassigned | cancelled
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('assignments_org_code_idx').on(table.organisationId, table.assignmentCode),
    uniqueIndex('assignments_one_active_per_asset_idx')
      .on(table.assetId)
      .where(sql`${table.status} = 'active'`),
    index('assignments_org_asset_idx').on(table.organisationId, table.assetId),
    index('assignments_org_status_idx').on(table.organisationId, table.status),
  ]
);

export const assetTransfers = pgTable(
  'asset_transfers',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    transferCode: text('transfer_code').notNull(),
    assetId: integer('asset_id')
      .references(() => assets.id, { onDelete: 'restrict' })
      .notNull(),
    fromBranchId: integer('from_branch_id').references(() => branches.id, { onDelete: 'set null' }),
    fromBuildingId: integer('from_building_id').references(() => buildings.id, {
      onDelete: 'set null',
    }),
    fromDepartmentId: integer('from_department_id').references(() => departments.id, {
      onDelete: 'set null',
    }),
    fromLocationSummary: text('from_location_summary').notNull().default(''),
    toBranchId: integer('to_branch_id').references(() => branches.id, { onDelete: 'set null' }),
    toBuildingId: integer('to_building_id').references(() => buildings.id, { onDelete: 'set null' }),
    toDepartmentId: integer('to_department_id').references(() => departments.id, {
      onDelete: 'set null',
    }),
    toFloor: text('to_floor').notNull().default(''),
    toRoom: text('to_room').notNull().default(''),
    toLocationSummary: text('to_location_summary').notNull().default(''),
    reason: text('reason').notNull(),
    status: text('status').notNull().default('pending'), // pending | approved | rejected | dispatched | received | cancelled
    requestedByUserId: integer('requested_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    requestedByName: text('requested_by_name').notNull().default(''),
    approvedByUserId: integer('approved_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    approvedByName: text('approved_by_name').notNull().default(''),
    approvedAt: timestamp('approved_at'),
    rejectionReason: text('rejection_reason').notNull().default(''),
    dispatchedByUserId: integer('dispatched_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    dispatchedByName: text('dispatched_by_name').notNull().default(''),
    dispatchedAt: timestamp('dispatched_at'),
    receivedByUserId: integer('received_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    receivedByName: text('received_by_name').notNull().default(''),
    receivedAt: timestamp('received_at'),
    requestNotes: text('request_notes').notNull().default(''),
    approvalNotes: text('approval_notes').notNull().default(''),
    dispatchNotes: text('dispatch_notes').notNull().default(''),
    receiptNotes: text('receipt_notes').notNull().default(''),
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('transfers_org_code_idx').on(table.organisationId, table.transferCode),
    index('transfers_org_status_idx').on(table.organisationId, table.status),
    index('transfers_org_asset_idx').on(table.organisationId, table.assetId),
  ]
);

export const auditCampaigns = pgTable(
  'audit_campaigns',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    campaignCode: text('campaign_code').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    scopeType: text('scope_type').notNull().default('organisation'), // organisation | branch | department | category | custom
    branchId: integer('branch_id').references(() => branches.id, { onDelete: 'set null' }),
    departmentId: integer('department_id').references(() => departments.id, {
      onDelete: 'set null',
    }),
    categoryId: integer('category_id').references(() => assetCategories.id, {
      onDelete: 'set null',
    }),
    assignedAuditorMembershipId: integer('assigned_auditor_membership_id').references(
      () => organisationMemberships.id,
      { onDelete: 'set null' }
    ),
    assignedAuditorName: text('assigned_auditor_name').notNull().default(''),
    startDate: text('start_date').notNull(), // YYYY-MM-DD
    dueDate: text('due_date').notNull(), // YYYY-MM-DD
    status: text('status').notNull().default('planned'), // planned | in_progress | pending_approval | approved | closed
    totalTargetAssets: integer('total_target_assets').notNull().default(0),
    verifiedAssetsCount: integer('verified_assets_count').notNull().default(0),
    discrepancyCount: integer('discrepancy_count').notNull().default(0),
    createdByUserId: integer('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdByName: text('created_by_name').notNull().default(''),
    approvedByUserId: integer('approved_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    approvedByName: text('approved_by_name').notNull().default(''),
    approvalNotes: text('approval_notes').notNull().default(''),
    approvedAt: timestamp('approved_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('audit_campaigns_org_code_idx').on(table.organisationId, table.campaignCode),
    index('audit_campaigns_org_status_idx').on(table.organisationId, table.status),
  ]
);

export const physicalVerifications = pgTable(
  'physical_verifications',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    verificationCode: text('verification_code').notNull(),
    assetId: integer('asset_id').references(() => assets.id, { onDelete: 'restrict' }),
    auditCampaignId: integer('audit_campaign_id').references(() => auditCampaigns.id, {
      onDelete: 'set null',
    }),
    verificationMethod: text('verification_method').notNull().default('qr_scan'), // qr_scan | manual
    verificationOutcome: text('verification_outcome').notNull().default('verified'), // verified | location_mismatch | custodian_mismatch | damaged | missing | unregistered | duplicate
    expectedLocationSummary: text('expected_location_summary').notNull().default(''),
    observedBranchId: integer('observed_branch_id').references(() => branches.id, {
      onDelete: 'set null',
    }),
    observedBuildingId: integer('observed_building_id').references(() => buildings.id, {
      onDelete: 'set null',
    }),
    observedDepartmentId: integer('observed_department_id').references(() => departments.id, {
      onDelete: 'set null',
    }),
    observedRoom: text('observed_room').notNull().default(''),
    observedLocationSummary: text('observed_location_summary').notNull().default(''),
    expectedCustodianName: text('expected_custodian_name').notNull().default(''),
    observedCustodianName: text('observed_custodian_name').notNull().default(''),
    expectedCondition: text('expected_condition').notNull().default(''),
    observedCondition: text('observed_condition').notNull().default(''),
    unregisteredAssetLabel: text('unregistered_asset_label').notNull().default(''),
    findingsNotes: text('findings_notes').notNull().default(''),
    photoUrl: text('photo_url').notNull().default(''),
    verifiedByUserId: integer('verified_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    verifiedByName: text('verified_by_name').notNull().default(''),
    verifiedDate: text('verified_date').notNull(), // YYYY-MM-DD
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('verifications_org_code_idx').on(table.organisationId, table.verificationCode),
    index('verifications_org_asset_idx').on(table.organisationId, table.assetId),
    index('verifications_org_campaign_idx').on(table.organisationId, table.auditCampaignId),
  ]
);

export const auditCampaignItems = pgTable(
  'audit_campaign_items',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    campaignId: integer('campaign_id')
      .references(() => auditCampaigns.id, { onDelete: 'cascade' })
      .notNull(),
    assetId: integer('asset_id')
      .references(() => assets.id, { onDelete: 'restrict' })
      .notNull(),
    verificationStatus: text('verification_status').notNull().default('pending'), // pending | verified | discrepancy | missing
    lastVerificationId: integer('last_verification_id').references(() => physicalVerifications.id, {
      onDelete: 'set null',
    }),
    verifiedByName: text('verified_by_name').notNull().default(''),
    verifiedAt: timestamp('verified_at'),
    notes: text('notes').notNull().default(''),
  },
  (table) => [
    uniqueIndex('audit_campaign_items_unique_idx').on(
      table.organisationId,
      table.campaignId,
      table.assetId
    ),
  ]
);

export const auditCampaignItemHistory = pgTable(
  'audit_campaign_item_history',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    campaignId: integer('campaign_id')
      .references(() => auditCampaigns.id, { onDelete: 'cascade' })
      .notNull(),
    campaignItemId: integer('campaign_item_id')
      .references(() => auditCampaignItems.id, { onDelete: 'restrict' })
      .notNull(),
    assetId: integer('asset_id')
      .references(() => assets.id, { onDelete: 'restrict' })
      .notNull(),
    previousStatus: text('previous_status').notNull().default(''),
    newStatus: text('new_status').notNull().default(''),
    previousNotes: text('previous_notes').notNull().default(''),
    newNotes: text('new_notes').notNull().default(''),
    verificationId: integer('verification_id').references(() => physicalVerifications.id, {
      onDelete: 'set null',
    }),
    changedByUserId: integer('changed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    changedByName: text('changed_by_name').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('audit_campaign_item_hist_org_item_idx').on(table.organisationId, table.campaignItemId),
  ]
);

export const auditFindings = pgTable(
  'audit_findings',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    findingCode: text('finding_code').notNull(),
    auditCampaignId: integer('audit_campaign_id').references(() => auditCampaigns.id, {
      onDelete: 'set null',
    }),
    verificationId: integer('verification_id').references(() => physicalVerifications.id, {
      onDelete: 'set null',
    }),
    assetId: integer('asset_id').references(() => assets.id, { onDelete: 'restrict' }),
    findingType: text('finding_type').notNull(), // missing_asset | incorrect_location | condition_change | unregistered_asset | duplicate_asset | custodian_discrepancy
    severity: text('severity').notNull().default('medium'), // low | medium | high | critical
    title: text('title').notNull(),
    description: text('description').notNull(),
    evidenceUrl: text('evidence_url').notNull().default(''),
    photoUrl: text('photo_url').notNull().default(''),
    correctiveAction: text('corrective_action').notNull().default(''),
    assignedToMembershipId: integer('assigned_to_membership_id').references(
      () => organisationMemberships.id,
      { onDelete: 'set null' }
    ),
    assignedToName: text('assigned_to_name').notNull().default(''),
    dueDate: text('due_date').notNull().default(''),
    status: text('status').notNull().default('open'), // open | in_progress | resolved | approved_closed
    reportedByUserId: integer('reported_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    reportedByName: text('reported_by_name').notNull().default(''),
    resolutionNotes: text('resolution_notes').notNull().default(''),
    resolvedByUserId: integer('resolved_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    resolvedByName: text('resolved_by_name').notNull().default(''),
    resolvedAt: timestamp('resolved_at'),
    approvedByUserId: integer('approved_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    approvedByName: text('approved_by_name').notNull().default(''),
    approvedAt: timestamp('approved_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('audit_findings_org_code_idx').on(table.organisationId, table.findingCode),
    index('audit_findings_org_status_idx').on(table.organisationId, table.status),
  ]
);

export const auditFindingHistory = pgTable(
  'audit_finding_history',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    findingId: integer('finding_id')
      .references(() => auditFindings.id, { onDelete: 'restrict' })
      .notNull(),
    changeType: text('change_type').notNull(),
    previousStatus: text('previous_status').notNull().default(''),
    newStatus: text('new_status').notNull().default(''),
    previousEvidenceUrl: text('previous_evidence_url').notNull().default(''),
    newEvidenceUrl: text('new_evidence_url').notNull().default(''),
    previousPhotoUrl: text('previous_photo_url').notNull().default(''),
    newPhotoUrl: text('new_photo_url').notNull().default(''),
    note: text('note').notNull().default(''),
    changedByUserId: integer('changed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    changedByName: text('changed_by_name').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('audit_finding_hist_org_finding_idx').on(table.organisationId, table.findingId)]
);

// ========================
// Phase 4: Financial Management, Suppliers, Warranties, Contracts, Insurance
// ========================
export const suppliers = pgTable(
  'suppliers',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    supplierCode: text('supplier_code').notNull(),
    name: text('name').notNull(),
    supplierType: text('supplier_type').notNull().default('vendor'), // vendor | service_provider | insurer | both
    contactName: text('contact_name').notNull().default(''),
    email: text('email').notNull().default(''),
    phone: text('phone').notNull().default(''),
    address: text('address').notNull().default(''),
    taxId: text('tax_id').notNull().default(''),
    suppliedProductsServices: text('supplied_products_services').notNull().default(''),
    paymentTerms: text('payment_terms').notNull().default('Net 30'),
    status: text('status').notNull().default('active'), // active | inactive
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('suppliers_org_code_idx').on(table.organisationId, table.supplierCode),
    index('suppliers_org_status_idx').on(table.organisationId, table.status),
  ]
);

export const assetFinancials = pgTable(
  'asset_financials',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    assetId: integer('asset_id')
      .references(() => assets.id, { onDelete: 'cascade' })
      .notNull(),
    supplierId: integer('supplier_id').references(() => suppliers.id, { onDelete: 'set null' }),
    fundingSource: text('funding_source').notNull().default('capex'), // capex | grant | donor | lease | internal_budget | other
    acquisitionMethod: text('acquisition_method').notNull().default('purchase'), // purchase | donation | lease_buyout | transfer_in | construction
    purchaseReference: text('purchase_reference').notNull().default(''),
    invoiceUrl: text('invoice_url').notNull().default(''),
    usefulLifeYears: integer('useful_life_years').notNull().default(5),
    residualValue: numeric('residual_value', { precision: 14, scale: 2 }).notNull().default('0.00'),
    depreciationStartDate: text('depreciation_start_date').notNull().default(''), // YYYY-MM-DD
    depreciationMethod: text('depreciation_method').notNull().default('straight_line'), // straight_line | reducing_balance
    approvedBookValue: numeric('approved_book_value', { precision: 14, scale: 2 }),
    approvedBookValueDate: text('approved_book_value_date').notNull().default(''),
    approvedByUserId: integer('approved_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    approvedByName: text('approved_by_name').notNull().default(''),
    isLocked: boolean('is_locked').notNull().default(false),
    replacementThresholdPercent: integer('replacement_threshold_percent').notNull().default(65),
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('asset_financials_org_asset_idx').on(table.organisationId, table.assetId),
    check('asset_financials_residual_non_negative', sql`${table.residualValue} >= 0`),
    check('asset_financials_useful_life_positive', sql`${table.usefulLifeYears} >= 1`),
  ]
);

export const financialTransactions = pgTable(
  'financial_transactions',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    transactionCode: text('transaction_code').notNull(),
    assetId: integer('asset_id').references(() => assets.id, { onDelete: 'set null' }),
    workOrderId: integer('work_order_id').references(() => workOrders.id, { onDelete: 'set null' }),
    supplierId: integer('supplier_id').references(() => suppliers.id, { onDelete: 'set null' }),
    branchId: integer('branch_id').references(() => branches.id, { onDelete: 'set null' }),
    departmentId: integer('department_id').references(() => departments.id, { onDelete: 'set null' }),
    categoryId: integer('category_id').references(() => assetCategories.id, { onDelete: 'set null' }),
    transactionType: text('transaction_type').notNull(), // acquisition | maintenance | repair | spare_parts | labour | service_contract | insurance_premium | other
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull().default('0.00'),
    currency: text('currency').notNull().default('USD'),
    transactionDate: text('transaction_date').notNull(), // YYYY-MM-DD
    referenceNumber: text('reference_number').notNull().default(''),
    documentUrl: text('document_url').notNull().default(''),
    description: text('description').notNull(),
    approvalStatus: text('approval_status').notNull().default('recorded'), // recorded | approved
    approvedByUserId: integer('approved_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    approvedByName: text('approved_by_name').notNull().default(''),
    approvedAt: timestamp('approved_at'),
    createdByUserId: integer('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdByName: text('created_by_name').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('financial_tx_org_code_idx').on(table.organisationId, table.transactionCode),
    index('financial_tx_org_asset_idx').on(table.organisationId, table.assetId),
    index('financial_tx_org_type_idx').on(table.organisationId, table.transactionType),
    check('financial_tx_amount_non_negative', sql`${table.amount} >= 0`),
  ]
);

export const depreciationEntries = pgTable(
  'depreciation_entries',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    assetId: integer('asset_id')
      .references(() => assets.id, { onDelete: 'cascade' })
      .notNull(),
    periodDate: text('period_date').notNull(), // YYYY-MM-DD
    method: text('method').notNull().default('straight_line'),
    openingBookValue: numeric('opening_book_value', { precision: 14, scale: 2 }).notNull(),
    depreciationExpense: numeric('depreciation_expense', { precision: 14, scale: 2 }).notNull(),
    accumulatedDepreciation: numeric('accumulated_depreciation', { precision: 14, scale: 2 }).notNull(),
    closingBookValue: numeric('closing_book_value', { precision: 14, scale: 2 }).notNull(),
    basisType: text('basis_type').notNull().default('estimated'), // estimated | approved
    notes: text('notes').notNull().default(''),
    recordedByUserId: integer('recorded_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    recordedByName: text('recorded_by_name').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('depreciation_org_asset_idx').on(table.organisationId, table.assetId, table.periodDate),
    check('depreciation_opening_bv_non_negative', sql`${table.openingBookValue} >= 0`),
    check('depreciation_expense_non_negative', sql`${table.depreciationExpense} >= 0`),
    check('depreciation_accumulated_non_negative', sql`${table.accumulatedDepreciation} >= 0`),
    check('depreciation_closing_bv_non_negative', sql`${table.closingBookValue} >= 0`),
  ]
);

export const warranties = pgTable(
  'warranties',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    warrantyCode: text('warranty_code').notNull(),
    assetId: integer('asset_id')
      .references(() => assets.id, { onDelete: 'cascade' })
      .notNull(),
    supplierId: integer('supplier_id').references(() => suppliers.id, { onDelete: 'set null' }),
    providerName: text('provider_name').notNull(),
    coverageSummary: text('coverage_summary').notNull().default(''),
    startDate: text('start_date').notNull(), // YYYY-MM-DD
    expiryDate: text('expiry_date').notNull(), // YYYY-MM-DD
    documentUrl: text('document_url').notNull().default(''),
    status: text('status').notNull().default('active'), // active | expired | claimed | void
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('warranties_org_code_idx').on(table.organisationId, table.warrantyCode),
    index('warranties_org_expiry_idx').on(table.organisationId, table.expiryDate),
  ]
);

export const warrantyClaims = pgTable(
  'warranty_claims',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    claimCode: text('claim_code').notNull(),
    warrantyId: integer('warranty_id')
      .references(() => warranties.id, { onDelete: 'cascade' })
      .notNull(),
    assetId: integer('asset_id')
      .references(() => assets.id, { onDelete: 'cascade' })
      .notNull(),
    workOrderId: integer('work_order_id').references(() => workOrders.id, { onDelete: 'set null' }),
    claimDate: text('claim_date').notNull(), // YYYY-MM-DD
    issueSummary: text('issue_summary').notNull(),
    claimAmount: numeric('claim_amount', { precision: 14, scale: 2 }).notNull().default('0.00'),
    approvedAmount: numeric('approved_amount', { precision: 14, scale: 2 }).notNull().default('0.00'),
    status: text('status').notNull().default('submitted'), // submitted | in_review | approved | rejected | settled
    resolutionNotes: text('resolution_notes').notNull().default(''),
    submittedByUserId: integer('submitted_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    submittedByName: text('submitted_by_name').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('warranty_claims_org_code_idx').on(table.organisationId, table.claimCode),
    index('warranty_claims_org_warranty_idx').on(table.organisationId, table.warrantyId),
    check('warranty_claims_claim_amount_non_negative', sql`${table.claimAmount} >= 0`),
    check('warranty_claims_approved_amount_non_negative', sql`${table.approvedAmount} >= 0`),
  ]
);

export const serviceContracts = pgTable(
  'service_contracts',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    contractCode: text('contract_code').notNull(),
    supplierId: integer('supplier_id').references(() => suppliers.id, { onDelete: 'set null' }),
    providerName: text('provider_name').notNull(),
    title: text('title').notNull(),
    contractType: text('contract_type').notNull().default('maintenance_sla'), // maintenance_sla | support | calibration | lease | other
    coverageScope: text('coverage_scope').notNull().default(''),
    contractValue: numeric('contract_value', { precision: 14, scale: 2 }).notNull().default('0.00'),
    currency: text('currency').notNull().default('USD'),
    startDate: text('start_date').notNull(), // YYYY-MM-DD
    renewalDate: text('renewal_date').notNull(), // YYYY-MM-DD
    documentUrl: text('document_url').notNull().default(''),
    status: text('status').notNull().default('active'), // active | expiring_soon | expired | terminated
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('service_contracts_org_code_idx').on(table.organisationId, table.contractCode),
    index('service_contracts_org_renewal_idx').on(table.organisationId, table.renewalDate),
    check('service_contracts_value_non_negative', sql`${table.contractValue} >= 0`),
  ]
);

export const insurancePolicies = pgTable(
  'insurance_policies',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    policyCode: text('policy_code').notNull(),
    supplierId: integer('supplier_id').references(() => suppliers.id, { onDelete: 'set null' }),
    insurerName: text('insurer_name').notNull(),
    policyNumber: text('policy_number').notNull(),
    coverageType: text('coverage_type').notNull().default('All Risk Equipment'),
    insuredValue: numeric('insured_value', { precision: 14, scale: 2 }).notNull().default('0.00'),
    premiumAmount: numeric('premium_amount', { precision: 14, scale: 2 }).notNull().default('0.00'),
    currency: text('currency').notNull().default('USD'),
    startDate: text('start_date').notNull(), // YYYY-MM-DD
    expiryDate: text('expiry_date').notNull(), // YYYY-MM-DD
    documentUrl: text('document_url').notNull().default(''),
    status: text('status').notNull().default('active'), // active | expired | cancelled
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('insurance_policies_org_code_idx').on(table.organisationId, table.policyCode),
    index('insurance_policies_org_expiry_idx').on(table.organisationId, table.expiryDate),
    check('insurance_policies_insured_non_negative', sql`${table.insuredValue} >= 0`),
    check('insurance_policies_premium_non_negative', sql`${table.premiumAmount} >= 0`),
  ]
);

// ========================
// Phase 5: Offline Synchronisation Ledger
// ========================
export const offlineSyncOperations = pgTable(
  'offline_sync_operations',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    operationId: text('operation_id').notNull(),
    operationType: text('operation_type').notNull(), // qr_verification | fault_report | work_order_update | transfer_draft
    entityType: text('entity_type').notNull().default(''),
    entityId: text('entity_id').notNull().default(''),
    clientBaseUpdatedAt: text('client_base_updated_at').notNull().default(''),
    status: text('status').notNull().default('applied'), // applied | conflict | rejected
    summary: text('summary').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('offline_sync_org_op_idx').on(table.organisationId, table.operationId),
    index('offline_sync_org_user_idx').on(table.organisationId, table.userId),
  ]
);

// ========================
// Phase 6: Platform Administration & Enterprise Monitoring
// ========================
export const platformSettings = pgTable('platform_settings', {
  id: serial('id').primaryKey(),
  settingKey: text('setting_key').notNull().unique(),
  maintenanceMode: boolean('maintenance_mode').notNull().default(false),
  allowPublicOrgRegistration: boolean('allow_public_org_registration').notNull().default(true),
  defaultSubscriptionPlan: text('default_subscription_plan').notNull().default('starter'),
  supportEmail: text('support_email').notNull().default('support@asetra.app'),
  platformNotice: text('platform_notice').notNull().default(''),
  webhookUrl: text('webhook_url').notNull().default(''),
  updatedByUserId: integer('updated_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const backgroundJobs = pgTable(
  'background_jobs',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id').references(() => organisations.id, {
      onDelete: 'cascade',
    }),
    jobType: text('job_type').notNull(), // expiry_scan | depreciation_batch | offline_sync | report_export | health_check
    status: text('status').notNull().default('completed'), // completed | warning | failed
    itemsProcessed: integer('items_processed').notNull().default(0),
    summary: text('summary').notNull(),
    triggeredByUserId: integer('triggered_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    triggeredByName: text('triggered_by_name').notNull().default('System'),
    durationMs: integer('duration_ms').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('background_jobs_created_idx').on(table.createdAt)]
);

export const platformAuditLogs = pgTable(
  'platform_audit_logs',
  {
    id: serial('id').primaryKey(),
    actorUserId: integer('actor_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    actorEmail: text('actor_email').notNull().default(''),
    action: text('action').notNull(),
    targetOrganisationId: integer('target_organisation_id').references(() => organisations.id, {
      onDelete: 'set null',
    }),
    targetEntityType: text('target_entity_type').notNull().default(''),
    targetEntityId: text('target_entity_id').notNull().default(''),
    reason: text('reason').notNull().default(''),
    summary: text('summary').notNull(),
    metadataJson: text('metadata_json').notNull().default('{}'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('platform_audit_logs_created_idx').on(table.createdAt),
    index('platform_audit_logs_org_created_idx').on(table.targetOrganisationId, table.createdAt),
  ]
);

export const platformSupportSessions = pgTable(
  'platform_support_sessions',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    adminUserId: integer('admin_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    adminEmail: text('admin_email').notNull(),
    reason: text('reason').notNull(),
    status: text('status').notNull().default('active'), // active | ended | expired
    expiresAt: timestamp('expires_at').notNull(),
    endedAt: timestamp('ended_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('platform_support_sessions_org_status_idx').on(table.organisationId, table.status),
    index('platform_support_sessions_admin_status_idx').on(table.adminUserId, table.status),
  ]
);

// ========================
// Phase 7: Subscriptions, Enforced Quotas & Manual Billing (No Online Payment Provider)
// ========================
export const subscriptionPlans = pgTable('subscription_plans', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(), // starter | professional | enterprise
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  monthlyPriceCents: integer('monthly_price_cents').notNull().default(0),
  annualPriceCents: integer('annual_price_cents').notNull().default(0),
  currency: text('currency').notNull().default('USD'),
  maxUsers: integer('max_users'),
  maxAssets: integer('max_assets'),
  maxBranches: integer('max_branches'),
  maxStorageBytes: bigint('max_storage_bytes', { mode: 'number' }),
  featuresJson: text('features_json').notNull().default('{}'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const organisationSubscriptions = pgTable(
  'organisation_subscriptions',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    planCode: text('plan_code').notNull().default('starter'),
    status: text('status').notNull().default('trial'), // trial | active | grace | suspended
    billingCycle: text('billing_cycle').notNull().default('monthly'), // monthly | annual
    trialEndsAt: timestamp('trial_ends_at'),
    currentPeriodStart: timestamp('current_period_start').defaultNow().notNull(),
    currentPeriodEnd: timestamp('current_period_end'),
    graceEndsAt: timestamp('grace_ends_at'),
    customMaxUsers: integer('custom_max_users'),
    customMaxAssets: integer('custom_max_assets'),
    customMaxBranches: integer('custom_max_branches'),
    customMaxStorageBytes: bigint('custom_max_storage_bytes', { mode: 'number' }),
    notes: text('notes').notNull().default(''),
    updatedByUserId: integer('updated_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('org_subscriptions_org_idx').on(table.organisationId)]
);

export const subscriptionHistory = pgTable(
  'subscription_history',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    eventType: text('event_type').notNull(), // trial_started | plan_changed | status_changed | limits_updated | upgrade_requested | upgrade_approved | upgrade_declined | invoice_recorded | lifecycle_transition
    previousPlanCode: text('previous_plan_code').notNull().default(''),
    newPlanCode: text('new_plan_code').notNull().default(''),
    previousStatus: text('previous_status').notNull().default(''),
    newStatus: text('new_status').notNull().default(''),
    reason: text('reason').notNull().default(''),
    actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email').notNull().default('System'),
    metadataJson: text('metadata_json').notNull().default('{}'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('subscription_history_org_created_idx').on(table.organisationId, table.createdAt)]
);

export const subscriptionUpgradeRequests = pgTable(
  'subscription_upgrade_requests',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    requestedByUserId: integer('requested_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    requestedByEmail: text('requested_by_email').notNull().default(''),
    currentPlanCode: text('current_plan_code').notNull(),
    requestedPlanCode: text('requested_plan_code').notNull(),
    billingCycle: text('billing_cycle').notNull().default('monthly'), // monthly | annual
    notes: text('notes').notNull().default(''),
    status: text('status').notNull().default('pending'), // pending | approved | declined | cancelled
    resolutionReason: text('resolution_reason').notNull().default(''),
    resolvedByUserId: integer('resolved_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    resolvedByEmail: text('resolved_by_email').notNull().default(''),
    resolvedAt: timestamp('resolved_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('subscription_upgrade_req_org_status_idx').on(table.organisationId, table.status),
  ]
);

export const subscriptionInvoices = pgTable(
  'subscription_invoices',
  {
    id: serial('id').primaryKey(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    invoiceNumber: text('invoice_number').notNull().unique(),
    planCode: text('plan_code').notNull(),
    billingCycle: text('billing_cycle').notNull().default('monthly'),
    amountCents: integer('amount_cents').notNull().default(0),
    currency: text('currency').notNull().default('USD'),
    baseUsdAmount: numeric('base_usd_amount', { precision: 18, scale: 2 }),
    fxRateUsed: numeric('fx_rate_used', { precision: 18, scale: 6 }),
    fxRateDate: timestamp('fx_rate_date'),
    amountOverridden: boolean('amount_overridden').notNull().default(false),
    periodStart: text('period_start').notNull(), // YYYY-MM-DD
    periodEnd: text('period_end').notNull(), // YYYY-MM-DD
    dueDate: text('due_date').notNull().default(''), // YYYY-MM-DD
    status: text('status').notNull().default('pending'), // pending | recorded_paid | void
    recordedManually: boolean('recorded_manually').notNull().default(true),
    paymentMethod: text('payment_method').notNull().default('bank_transfer'), // bank_transfer | mpesa | cash | other
    paymentMethodNote: text('payment_method_note')
      .notNull()
      .default('Manual / Offline Record — No Online Payment Provider'),
    paymentReference: text('payment_reference').notNull().default(''),
    notes: text('notes').notNull().default(''),
    voidReason: text('void_reason').notNull().default(''),
    replacedByInvoiceId: integer('replaced_by_invoice_id'),
    replacesInvoiceId: integer('replaces_invoice_id'),
    version: integer('version').notNull().default(1),
    previousSubscriptionStatus: text('previous_subscription_status').notNull().default(''),
    previousSubscriptionPeriodEnd: text('previous_subscription_period_end').notNull().default(''),
    appliedToSubscription: boolean('applied_to_subscription').notNull().default(false),
    lastEditedAt: timestamp('last_edited_at'),
    lastEditedByEmail: text('last_edited_by_email').notNull().default(''),
    issuedDate: text('issued_date').notNull(), // YYYY-MM-DD
    paidDate: text('paid_date').notNull().default(''),
    recordedByUserId: integer('recorded_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    recordedByEmail: text('recorded_by_email').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('subscription_invoices_org_created_idx').on(table.organisationId, table.createdAt),
    check('subscription_invoices_amount_non_negative', sql`${table.amountCents} >= 0`),
    check('subscription_invoices_version_positive', sql`${table.version} >= 1`),
  ]
);

export const invoiceRevisions = pgTable(
  'invoice_revisions',
  {
    id: serial('id').primaryKey(),
    invoiceId: integer('invoice_id')
      .references(() => subscriptionInvoices.id, { onDelete: 'restrict' })
      .notNull(),
    organisationId: integer('organisation_id')
      .references(() => organisations.id, { onDelete: 'cascade' })
      .notNull(),
    revisionNumber: integer('revision_number').notNull(),
    oldValuesJson: text('old_values_json').notNull(),
    newValuesJson: text('new_values_json').notNull(),
    changedFieldsJson: text('changed_fields_json').notNull(),
    actorUserId: integer('actor_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    actorEmail: text('actor_email').notNull().default(''),
    reason: text('reason').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('invoice_revisions_invoice_rev_idx').on(table.invoiceId, table.revisionNumber),
    index('invoice_revisions_org_created_idx').on(table.organisationId, table.createdAt),
  ]
);

export const platformExchangeRates = pgTable(
  'platform_exchange_rates',
  {
    id: serial('id').primaryKey(),
    currency: text('currency').notNull().unique(),
    ratePerUsd: numeric('rate_per_usd', { precision: 18, scale: 6 }).notNull(),
    needsReview: boolean('needs_review').notNull().default(true),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    updatedByEmail: text('updated_by_email').notNull().default('Seeded — needs review'),
  },
  (table) => [check('platform_exchange_rates_positive', sql`${table.ratePerUsd} > 0`)]
);

export const platformExchangeRateHistory = pgTable(
  'platform_exchange_rate_history',
  {
    id: serial('id').primaryKey(),
    currency: text('currency').notNull(),
    oldRatePerUsd: numeric('old_rate_per_usd', { precision: 18, scale: 6 }).notNull(),
    newRatePerUsd: numeric('new_rate_per_usd', { precision: 18, scale: 6 }).notNull(),
    actorUserId: integer('actor_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    actorEmail: text('actor_email').notNull().default(''),
    reason: text('reason').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('platform_exchange_rate_history_currency_created_idx').on(
      table.currency,
      table.createdAt
    ),
  ]
);


