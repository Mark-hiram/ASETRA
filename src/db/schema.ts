import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  fullName: text('full_name').notNull().default(''),
  avatarUrl: text('avatar_url').notNull().default(''),
  isPlatformSuperAdmin: boolean('is_platform_super_admin').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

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
    status: text('status').notNull().default('active'), // active | in_use | in_maintenance | in_transit | retired | disposed | missing
    photoUrl: text('photo_url').notNull().default(''),
    documentUrl: text('document_url').notNull().default(''),
    registeredByUserId: integer('registered_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('assets_org_code_idx').on(table.organisationId, table.assetCode)]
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

export const auditLogs = pgTable('audit_logs', {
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
});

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
