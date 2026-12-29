import { relations, sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgSchema,
  pgTable,
  type PgTableFn,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  primaryKey,
  varchar,
} from "drizzle-orm/pg-core";

/* ------------------------------------------------------------------ */
/* Enums                                                               */
/* ------------------------------------------------------------------ */

/**
 * No longer what decides access (that is `users.role_id` → `roles`). ADMIN still marks the one
 * account that signs in with a username and password; everyone else is written as ASSOCIATE.
 */
export const userRole = pgEnum("user_role", ["ADMIN", "DUTY_OFFICER", "TL", "ASSOCIATE", "STORE"]);

/**
 * Which of the two stock closings a count belongs to (MORNING / EVENING; the
 * other values are no longer used, kept because Postgres cannot drop enum
 * values). Work shifts are configured in `work_shifts`.
 */
export const shift = pgEnum("shift", ["MORNING", "MID", "EVENING", "WEEK_OFF"]);

export const countStage = pgEnum("count_stage", ["OPENING", "CLOSING"]);

export const stockEntryStatus = pgEnum("stock_entry_status", ["PENDING", "OPENING_COMPLETED", "COMPLETED"]);

/**
 * A staff member's cash & card declaration: Submitted → (admin correction →
 * Edit pending → staff approves → Submitted) → Lock pending → staff OKs →
 * Locked. Drafts stay on the device until submitted.
 */
export const cashStatus = pgEnum("cash_status", ["SUBMITTED", "EDIT_PENDING", "LOCK_PENDING", "LOCKED"]);

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

/** Quantities support fractional units (kg, litres) with 3 decimal places. */
const quantity = (name: string) => numeric(name, { precision: 12, scale: 3 });

/* ------------------------------------------------------------------ */
/* Sections & accounts                                                 */
/* ------------------------------------------------------------------ */

export const sections = pgTable("sections", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 50 }).notNull().unique(),
  slug: varchar("slug", { length: 50 }).notNull().unique(),
  isActive: boolean("is_active").notNull().default(true),
  /** People rostered here count stock (if their role does): off for the Box Office. */
  countsStock: boolean("counts_stock").notNull().default(true),
  /** People rostered here declare cash & card (if their role does): off for the Kitchen. */
  declaresCash: boolean("declares_cash").notNull().default(true),
  /** Staff-chosen order (product ids) for one-by-one counting; unlisted products follow in admin order. */
  countOrder: uuid("count_order")
    .array()
    .notNull()
    .default(sql`'{}'::uuid[]`),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * What people can do (Admin → Roles; see apps/cashier/src/lib/permissions.ts). `permissions` maps an office
 * area to READ or EDIT (absent: no access). The one super role has everything.
 */
export const roles = pgTable(
  "roles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The starting roles' fixed key (super_admin, duty_officer, tl, cre, store); null for roles made in the app. */
    key: varchar("key", { length: 40 }).unique(),
    name: varchar("name", { length: 40 }).notNull(),
    isSuper: boolean("is_super").notNull().default(false),
    permissions: jsonb("permissions").notNull().default({}),
    onRoster: boolean("on_roster").notNull().default(false),
    countsStock: boolean("counts_stock").notNull().default(false),
    declaresCash: boolean("declares_cash").notNull().default(false),
    teamLeader: boolean("team_leader").notNull().default(false),
    locksStock: boolean("locks_stock").notNull().default(false),
    /** Not used any more (these three): Edit on Orders (`permissions.qr_orders`) covers all QR order work. */
    preparesOrders: boolean("prepares_orders").notNull().default(false),
    handsOverOrders: boolean("hands_over_orders").notNull().default(false),
    takesQrPayments: boolean("takes_qr_payments").notNull().default(false),
    /** QR ordering: may cancel orders, which refunds online payments (needs Edit on Orders). */
    cancelsOrders: boolean("cancels_orders").notNull().default(false),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("roles_name_unique").on(sql`lower(${t.name})`),
    uniqueIndex("roles_single_super")
      .on(t.isSuper)
      .where(sql`${t.isSuper}`),
    check("roles_floor_needs_roster", sql`${t.onRoster} OR NOT (${t.countsStock} OR ${t.teamLeader})`),
  ],
);

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Admin: a username. Staff: their 4-digit Staff ID. */
    username: varchar("username", { length: 50 }).notNull().unique(),
    /**
     * bcrypt hash of the admin password or the staff member's 4-digit PIN. Null until a PIN
     * is set (just added, or reset): someone with only staff work chooses it at their next
     * sign-in; for a role with office areas, cash or QR orders an admin sets it.
     */
    passwordHash: text("password_hash"),
    role: userRole("role").notNull().default("ASSOCIATE"),
    /** What this person can do. */
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "restrict" }),
    /** Where this person's permissions differ from their role's (Admin → Staff → Permissions); null: they follow the role. */
    accessChanges: jsonb("access_changes"),
    fullName: varchar("full_name", { length: 80 }).notNull(),
    isActive: boolean("is_active").notNull().default(true),
    passwordChangedAt: timestamp("password_changed_at", { withTimezone: true }).notNull().defaultNow(),
    ...timestamps,
  },
  (t) => [
    index("users_role_id_idx").on(t.roleId),
    // Exactly one admin account.
    uniqueIndex("users_single_admin")
      .on(t.role)
      .where(sql`${t.role} = 'ADMIN'`),
    check("users_staff_id_format", sql`${t.role} = 'ADMIN' OR ${t.username} ~ '^[0-9]{4}$'`),
    check("users_admin_password", sql`${t.role} <> 'ADMIN' OR ${t.passwordHash} IS NOT NULL`),
  ],
);

/** Server-side sessions. The cookie carries a signed reference to `id`. */
export const sessions = pgTable(
  "sessions",
  {
    id: varchar("id", { length: 64 }).primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sessions_user_id_idx").on(t.userId), index("sessions_expires_at_idx").on(t.expiresAt)],
);

/** Fixed-window login throttling, keyed by IP + username. */
export const loginAttempts = pgTable("login_attempts", {
  key: varchar("key", { length: 200 }).primaryKey(),
  attempts: integer("attempts").notNull().default(0),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull().defaultNow(),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
});

/* ------------------------------------------------------------------ */
/* Products                                                            */
/* ------------------------------------------------------------------ */

/**
 * Product categories (Bakery Items, MRP Items, Packing Items, HD…): the groups of the Stock
 * Closing Sheet. A product with a category is a Stock Closing product; the sheets list the
 * categories in `display_order`, each with its products in their `category_order`.
 */
export const productCategories = pgTable(
  "product_categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 60 }).notNull(),
    displayOrder: integer("display_order").notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex("product_categories_name_unique").on(sql`lower(${t.name})`)],
);

export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productName: varchar("product_name", { length: 120 }).notNull(),
    unit: varchar("unit", { length: 30 }).notNull(),
    isActive: boolean("is_active").notNull().default(true),
    /** Its category (null: no category, so not on the Stock Closing Sheet). */
    categoryId: uuid("category_id").references(() => productCategories.id, { onDelete: "restrict" }),
    /** Its place within the category (1, 2, 3…); null without a category. */
    categoryOrder: integer("category_order"),
    ...timestamps,
  },
  (t) => [uniqueIndex("products_name_unique").on(sql`lower(${t.productName})`), index("products_category_idx").on(t.categoryId, t.categoryOrder)],
);

/** Section ⇄ product assignment with an independent, admin-defined display order. */
export const sectionProducts = pgTable(
  "section_products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sectionId: uuid("section_id")
      .notNull()
      .references(() => sections.id, { onDelete: "restrict" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    displayOrder: integer("display_order").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("section_products_section_product_unique").on(t.sectionId, t.productId),
    index("section_products_order_idx").on(t.sectionId, t.displayOrder),
  ],
);

/* ------------------------------------------------------------------ */
/* Duty allocation                                                     */
/* ------------------------------------------------------------------ */

/**
 * Which duty team(s) — Lobby and/or Gold — a TL or associate works in on a
 * day, set by the admin on the daily roster. A TL may lead both teams (a
 * common TL) when there is no second TL. A TL allocates only the sheets of
 * their own team(s) that day.
 */
export const staffDayTeams = pgTable(
  "staff_day_teams",
  {
    businessDate: date("business_date", { mode: "string" }).notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sectionId: uuid("section_id")
      .notNull()
      .references(() => sections.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.businessDate, t.userId, t.sectionId] }), index("staff_day_teams_date_section_idx").on(t.businessDate, t.sectionId)],
);

/**
 * The work shifts the admin configures (Admin → Shifts): name, hours, what
 * the shift works as (Morning / Mid / Evening: decides the stock closing and
 * the duty slots), and when staff on it stop being able to enter cash and
 * stock. A shift used on a roster is archived, never deleted.
 */
export const workShifts = pgTable(
  "work_shifts",
  {
    /** MORNING / MID / EVENING for the first three; a generated id for the rest. */
    id: text("id").primaryKey(),
    name: varchar("name", { length: 40 }).notNull(),
    /** Tag on the allocation board, e.g. "M". */
    shortName: varchar("short_name", { length: 6 }).notNull(),
    /** Minutes after midnight (IST). An end at or before the start is the next day. */
    startMinute: integer("start_minute").notNull(),
    endMinute: integer("end_minute").notNull(),
    worksAs: text("works_as").notNull(),
    color: text("color").notNull().default("sky"),
    isActive: boolean("is_active").notNull().default(true),
    /** Cash declaration closes this long after the shift ends; null: open until the business day ends. */
    cashCloseMinutes: integer("cash_close_minutes"),
    /** Stock counts, receipts and rejections close this long after the shift ends; null: no limit. */
    stockCloseMinutes: integer("stock_close_minutes"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("work_shifts_name_unique").on(sql`lower(${t.name})`),
    check("work_shifts_minutes_check", sql`${t.startMinute} BETWEEN 0 AND 1439 AND ${t.endMinute} BETWEEN 0 AND 1439 AND ${t.startMinute} <> ${t.endMinute}`),
    check("work_shifts_works_as_check", sql`${t.worksAs} IN ('MORNING', 'MID', 'EVENING')`),
    check(
      "work_shifts_close_check",
      sql`(${t.cashCloseMinutes} IS NULL OR ${t.cashCloseMinutes} BETWEEN 0 AND 1440) AND (${t.stockCloseMinutes} IS NULL OR ${t.stockCloseMinutes} BETWEEN 0 AND 1440)`,
    ),
  ],
);

/** Each person's shift on a day, set by the admin (duty officer): a `work_shifts` id, or WEEK_OFF. */
export const staffShifts = pgTable(
  "staff_shifts",
  {
    businessDate: date("business_date", { mode: "string" }).notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    shift: text("shift").notNull(),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.businessDate, t.userId] }), index("staff_shifts_shift_idx").on(t.shift)],
);

/**
 * A day's duty sheet for one team (Lobby or Gold), edited on a board by the
 * admin and that team's TLs. Its shape is `AllocationData` in
 * apps/cashier/src/lib/allocation.ts.
 */
export const dutyAllocations = pgTable(
  "duty_allocations",
  {
    businessDate: date("business_date", { mode: "string" }).notNull(),
    /** The team's section (Lobby or Gold): the sheet this is. */
    sectionId: uuid("section_id")
      .notNull()
      .references(() => sections.id, { onDelete: "cascade" }),
    data: jsonb("data").notNull(),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.businessDate, t.sectionId] })],
);

/**
 * Who may count which section on a day — derived from the sheets on every
 * save (each sheet owns its rows), so access checks are a single indexed lookup.
 */
export const sectionAssignments = pgTable(
  "section_assignments",
  {
    businessDate: date("business_date", { mode: "string" }).notNull(),
    /** The sheet (team section) these rows came from. */
    sheetId: uuid("sheet_id")
      .notNull()
      .references(() => sections.id, { onDelete: "cascade" }),
    sectionId: uuid("section_id")
      .notNull()
      .references(() => sections.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.businessDate, t.sheetId, t.sectionId, t.userId] }), index("section_assignments_user_idx").on(t.userId, t.businessDate)],
);

/**
 * People the admin keeps in a section for every day instead of the daily sheets:
 * the Kitchen (`fixedSections` in apps/cashier/src/lib/allocation.ts). Each may count the section
 * every day except their week off, until the admin takes them off the list.
 */
export const sectionStaff = pgTable(
  "section_staff",
  {
    sectionId: uuid("section_id")
      .notNull()
      .references(() => sections.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    addedBy: uuid("added_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.sectionId, t.userId] }), index("section_staff_user_idx").on(t.userId)],
);

/** App-wide switches set by the admin, e.g. `test_mode` → { enabled, since, by }. */
export const appSettings = pgTable("app_settings", {
  key: varchar("key", { length: 40 }).primaryKey(),
  value: jsonb("value").notNull(),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

/** Money is integer paise (₹1 = 100). */
const paise = (name: string) => bigint(name, { mode: "number" });

/* ------------------------------------------------------------------ */
/* QR ordering setup (shared by real and test mode)                    */
/* ------------------------------------------------------------------ */

/*
 * QR ordering: guests scan a screen's QR code, pick their show, seat and delivery, and order
 * from the QR menu (the order flow of Qros, skyendinnovations/qros, built into this app).
 * Everything here is off until Admin → Settings → QR ordering is turned on, and only people
 * whose role opens the QR pages see them. These setup tables are shared like products and
 * sections; the orders themselves are day-to-day data (real and test).
 */

/** Groups of the guest menu (Popcorn, Beverages, Combos…), in `display_order`. */
export const qrCategories = pgTable(
  "qr_categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 60 }).notNull(),
    displayOrder: integer("display_order").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    ...timestamps,
  },
  (t) => [uniqueIndex("qr_categories_name_unique").on(sql`lower(${t.name})`)],
);

/**
 * Photos of menu items (JPEG or WebP, base64), made small by the browser before uploading. Kept
 * apart so lists never load the image. A new photo is a new row, so its address can be cached for good.
 */
export const qrMenuPhotos = pgTable(
  "qr_menu_photos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    mime: varchar("mime", { length: 20 }).notNull(),
    bytes: integer("bytes").notNull(),
    data: text("data").notNull(),
    uploadedBy: uuid("uploaded_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("qr_menu_photos_bytes", sql`${t.bytes} > 0 AND ${t.bytes} <= 524288`),
    check("qr_menu_photos_mime", sql`${t.mime} IN ('image/jpeg', 'image/webp')`),
  ],
);

/**
 * What a guest can order. The price is set in the app (by the duty
 * officer); `is_available` is the quick sold-out switch, `is_active` false archives the item.
 * With sizes (`qr_menu_item_sizes`) the guest picks one and pays its price; `price_paise` is then
 * the lowest of them. The sections that make it are in `qr_menu_item_sections`.
 */
export const qrMenuItems = pgTable(
  "qr_menu_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => qrCategories.id, { onDelete: "restrict" }),
    name: varchar("name", { length: 80 }).notNull(),
    description: varchar("description", { length: 200 }),
    pricePaise: paise("price_paise").notNull(),
    isVeg: boolean("is_veg").notNull().default(true),
    isAvailable: boolean("is_available").notNull().default(true),
    isActive: boolean("is_active").notNull().default(true),
    displayOrder: integer("display_order").notNull(),
    /** Not used any more: replaced by qr_menu_item_sections (migration 0034 copied it there). */
    prepSectionId: uuid("prep_section_id").references(() => sections.id, { onDelete: "set null" }),
    photoId: uuid("photo_id").references(() => qrMenuPhotos.id, { onDelete: "set null" }),
    /** How many can be sold by QR in a business day (null: no limit); reaching it shows the item as sold out. */
    dailyLimit: integer("daily_limit"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("qr_menu_items_name_unique").on(sql`lower(${t.name})`),
    index("qr_menu_items_category_idx").on(t.categoryId, t.displayOrder),
    check("qr_menu_items_price_range", sql`${t.pricePaise} >= 0 AND ${t.pricePaise} <= 10000000`),
    check("qr_menu_items_daily_limit_range", sql`${t.dailyLimit} IS NULL OR (${t.dailyLimit} >= 0 AND ${t.dailyLimit} <= 100000)`),
  ],
);

/** Sizes of a menu item with their own prices (Regular, Large…). `stock_factor`: how many times the item's stock products a size uses. */
export const qrMenuItemSizes = pgTable(
  "qr_menu_item_sizes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    menuItemId: uuid("menu_item_id")
      .notNull()
      .references(() => qrMenuItems.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 30 }).notNull(),
    pricePaise: paise("price_paise").notNull(),
    stockFactor: quantity("stock_factor").notNull().default("1"),
    displayOrder: integer("display_order").notNull(),
    /** Off: taken off the item (kept for the orders that used it). */
    isActive: boolean("is_active").notNull().default(true),
    ...timestamps,
  },
  (t) => [
    index("qr_menu_item_sizes_item_idx").on(t.menuItemId, t.displayOrder),
    check("qr_menu_item_sizes_price_range", sql`${t.pricePaise} >= 0 AND ${t.pricePaise} <= 10000000`),
    check("qr_menu_item_sizes_factor_positive", sql`${t.stockFactor} > 0`),
  ],
);

/**
 * The sections that make a menu item. None: every section makes it. An order's item goes to the
 * section serving the guest's seat when it makes the item, else to one that does (packages/qr/src/routing.ts).
 */
export const qrMenuItemSections = pgTable(
  "qr_menu_item_sections",
  {
    menuItemId: uuid("menu_item_id")
      .notNull()
      .references(() => qrMenuItems.id, { onDelete: "cascade" }),
    sectionId: uuid("section_id")
      .notNull()
      .references(() => sections.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.menuItemId, t.sectionId] })],
);

/** The stock products (and quantities) one menu item uses; a combo has several. */
export const qrMenuItemProducts = pgTable(
  "qr_menu_item_products",
  {
    menuItemId: uuid("menu_item_id")
      .notNull()
      .references(() => qrMenuItems.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    quantity: quantity("quantity").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.menuItemId, t.productId] }),
    index("qr_menu_item_products_product_idx").on(t.productId),
    check("qr_menu_item_products_quantity_positive", sql`${t.quantity} > 0`),
  ],
);

/**
 * Upsell rules (Admin → Upsell; the rules themselves are in packages/qr/src/upsell.ts). `strategy` says
 * which kind of rule it is: "upgrade" (when a guest adds the source item, or that size of it, suggest the
 * target under it, with a Replace or an Add button) is the first; later strategies add their key to the
 * check and keep their own choices in `settings`. A source without a size matches every size of the item.
 * One rule per strategy and source line. `priority`: smaller first, for strategies that show several.
 */
export const qrUpsells = pgTable(
  "qr_upsells",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    strategy: varchar("strategy", { length: 30 }).notNull().default("upgrade"),
    sourceItemId: uuid("source_item_id")
      .notNull()
      .references(() => qrMenuItems.id, { onDelete: "cascade" }),
    sourceSizeId: uuid("source_size_id").references(() => qrMenuItemSizes.id, { onDelete: "cascade" }),
    targetItemId: uuid("target_item_id")
      .notNull()
      .references(() => qrMenuItems.id, { onDelete: "cascade" }),
    targetSizeId: uuid("target_size_id").references(() => qrMenuItemSizes.id, { onDelete: "cascade" }),
    action: varchar("action", { length: 10 }).notNull(),
    /** Words over the suggestion ("Make it premium?"); null for the usual ones. */
    headline: varchar("headline", { length: 60 }),
    isActive: boolean("is_active").notNull().default(true),
    priority: integer("priority").notNull().default(0),
    settings: jsonb("settings").notNull().default({}),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("qr_upsells_source_unique").on(t.strategy, t.sourceItemId, sql`coalesce(${t.sourceSizeId}, '00000000-0000-0000-0000-000000000000'::uuid)`),
    index("qr_upsells_source_idx").on(t.sourceItemId),
    check("qr_upsells_strategy", sql`${t.strategy} IN ('upgrade')`),
    check("qr_upsells_action", sql`${t.action} IN ('replace', 'add')`),
  ],
);

/**
 * A screen guests order from. `token` is the random part of its QR code's address
 * (/q/<token>); changing it makes the old printed code stop working. `seat_rows` is the layout
 * ([{ row: "A", seats: 20 }, …]) and `blocked_seats` the seats nobody can sit in (["F12"]).
 * `row_sections` says which section serves which rows ([{ from: "D", to: "P", sectionId }]); every
 * other row, and orders collected at the counter, go to `serve_section_id`.
 */
export const qrScreens = pgTable(
  "qr_screens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 40 }).notNull(),
    token: varchar("token", { length: 32 }).notNull().unique(),
    seatRows: jsonb("seat_rows").notNull().default([]),
    blockedSeats: jsonb("blocked_seats").notNull().default([]),
    rowSections: jsonb("row_sections").notNull().default([]),
    serveSectionId: uuid("serve_section_id").references(() => sections.id, { onDelete: "set null" }),
    displayOrder: integer("display_order").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    ...timestamps,
  },
  (t) => [uniqueIndex("qr_screens_name_unique").on(sql`lower(${t.name})`)],
);

/**
 * A show on a screen on a business date, typed in daily (or copied from the previous day).
 * Guests can order for it from shortly before it starts until shortly before it ends
 * (windows in Settings).
 */
export const qrShows = pgTable(
  "qr_shows",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    screenId: uuid("screen_id")
      .notNull()
      .references(() => qrScreens.id, { onDelete: "restrict" }),
    businessDate: date("business_date", { mode: "string" }).notNull(),
    title: varchar("title", { length: 80 }).notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    intervalAt: timestamp("interval_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    isCancelled: boolean("is_cancelled").notNull().default(false),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [
    index("qr_shows_date_screen_idx").on(t.businessDate, t.screenId, t.startsAt),
    uniqueIndex("qr_shows_screen_start_unique").on(t.screenId, t.startsAt),
    check(
      "qr_shows_times_order",
      sql`${t.endsAt} > ${t.startsAt} AND (${t.intervalAt} IS NULL OR (${t.intervalAt} > ${t.startsAt} AND ${t.intervalAt} < ${t.endsAt}))`,
    ),
  ],
);

/**
 * The KG Cinemas Razorpay account for QR online payments (Admin → Payments, super admins only).
 * One row. The secrets are encrypted (packages/qr/src/secret-box.ts) and never sent to a browser.
 */
export const qrPaymentSettings = pgTable(
  "qr_payment_settings",
  {
    id: integer("id").primaryKey().default(1),
    keyId: varchar("key_id", { length: 60 }).notNull(),
    keySecretEnc: text("key_secret_enc").notNull(),
    /** Optional: null while no webhook is set up (then the app only asks Razorpay itself, see payment-safety.ts). */
    webhookSecretEnc: text("webhook_secret_enc"),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("qr_payment_settings_single_row", sql`${t.id} = 1`)],
);

/** Browsers of staff who asked for QR order alerts (Web Push): new orders for the kitchen, ready ones for the counter. */
export const qrPushSubscriptions = pgTable(
  "qr_push_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh: varchar("p256dh", { length: 200 }).notNull(),
    auth: varchar("auth", { length: 100 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("qr_push_subscriptions_endpoint_unique").on(t.endpoint), index("qr_push_subscriptions_user_idx").on(t.userId)],
);

/** Fixed-window limits on the public QR order form, keyed by what is limited (screen + IP, screen). */
export const qrRateLimits = pgTable("qr_rate_limits", {
  key: varchar("key", { length: 120 }).primaryKey(),
  hits: integer("hits").notNull().default(0),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull().defaultNow(),
});

/* ------------------------------------------------------------------ */
/* Day-to-day data: real (public) and test mode (schema "test")        */
/* ------------------------------------------------------------------ */

/**
 * The tables staff and the admin fill day to day: counts, receipts and
 * rejections, Vista uploads, cash & card and their audit trail. They exist
 * twice: in `public` (real data) and in the `test` schema (data entered while
 * test mode is on, see packages/core/src/test-mode.ts). Accounts, sections, products,
 * shifts, the roster and duty sheets are shared.
 */
function defineDataTables<S extends string | undefined>(pgTable: PgTableFn<S>) {
  const stockEntries = pgTable(
    "stock_entries",
    {
      id: uuid("id").primaryKey().defaultRandom(),
      sectionId: uuid("section_id")
        .notNull()
        .references(() => sections.id, { onDelete: "restrict" }),
      /** Business date in Asia/Kolkata (see packages/core/src/dates.ts). */
      businessDate: date("business_date", { mode: "string" }).notNull(),
      /** Each section is counted twice a day: the morning shift's closing and the evening shift's (night) closing. */
      shift: shift("shift").notNull(),
      status: stockEntryStatus("status").notNull().default("PENDING"),
      openingStaffName: varchar("opening_staff_name", { length: 80 }),
      closingStaffName: varchar("closing_staff_name", { length: 80 }),
      openingSubmittedAt: timestamp("opening_submitted_at", { withTimezone: true }),
      closingSubmittedAt: timestamp("closing_submitted_at", { withTimezone: true }),
      /** Set when admin closes the day's count; until then staff may edit their submissions. */
      closedAt: timestamp("closed_at", { withTimezone: true }),
      closedBy: uuid("closed_by").references(() => users.id, { onDelete: "set null" }),
      ...timestamps,
    },
    (t) => [
      check("stock_entries_closed_requires_completed", sql`${t.closedAt} IS NULL OR ${t.status} = 'COMPLETED'`),
      uniqueIndex("stock_entries_section_date_shift_unique").on(t.sectionId, t.businessDate, t.shift),
      check("stock_entries_shift_check", sql`${t.shift} IN ('MORNING', 'EVENING')`),
      index("stock_entries_date_idx").on(t.businessDate),
    ],
  );

  /**
   * One row per product counted. Product name, unit and display order are
   * snapshotted at opening time so later catalogue edits never rewrite history.
   * `adjustment_quantity` is an admin-authorised change (e.g. stock received)
   * between opening and closing; reduction = opening + adjustment − closing.
   */
  const stockEntryItems = pgTable(
    "stock_entry_items",
    {
      id: uuid("id").primaryKey().defaultRandom(),
      stockEntryId: uuid("stock_entry_id")
        .notNull()
        .references(() => stockEntries.id, { onDelete: "cascade" }),
      productId: uuid("product_id")
        .notNull()
        .references(() => products.id, { onDelete: "restrict" }),
      productName: varchar("product_name", { length: 120 }).notNull(),
      unit: varchar("unit", { length: 30 }).notNull(),
      displayOrder: integer("display_order").notNull(),
      /** Null when the day's opening was not counted (opening is optional; closing alone is enough). */
      openingQuantity: quantity("opening_quantity"),
      adjustmentQuantity: quantity("adjustment_quantity").notNull().default("0"),
      closingQuantity: quantity("closing_quantity"),
      /** Who counted each product (several staff may count one section together). */
      openingCountedBy: varchar("opening_counted_by", { length: 80 }),
      closingCountedBy: varchar("closing_counted_by", { length: 80 }),
      ...timestamps,
    },
    (t) => [
      uniqueIndex("stock_entry_items_entry_product_unique").on(t.stockEntryId, t.productId),
      index("stock_entry_items_product_idx").on(t.productId),
      check("stock_entry_items_opening_nonneg", sql`${t.openingQuantity} >= 0`),
      check("stock_entry_items_closing_nonneg", sql`${t.closingQuantity} IS NULL OR ${t.closingQuantity} >= 0`),
      check("stock_entry_items_available_nonneg", sql`${t.openingQuantity} + ${t.adjustmentQuantity} >= 0`),
      check(
        "stock_entry_items_closing_le_available",
        sql`${t.closingQuantity} IS NULL OR ${t.closingQuantity} <= ${t.openingQuantity} + ${t.adjustmentQuantity}`,
      ),
    ],
  );

  /**
   * Live, shared counting in progress: one row per product being counted for a
   * section's opening or closing. Every device signed in to the section reads
   * and writes these rows, so counts appear on all devices within seconds. A
   * row may also hold a short-lived "claim" (someone is counting this product
   * right now). Rows are removed when the stage is submitted.
   */
  const countDrafts = pgTable(
    "count_drafts",
    {
      sectionId: uuid("section_id")
        .notNull()
        .references(() => sections.id, { onDelete: "cascade" }),
      businessDate: date("business_date", { mode: "string" }).notNull(),
      shift: shift("shift").notNull(),
      stage: countStage("stage").notNull(),
      productId: uuid("product_id")
        .notNull()
        .references(() => products.id, { onDelete: "cascade" }),
      quantity: quantity("quantity"),
      countedBy: varchar("counted_by", { length: 80 }),
      claimedBy: varchar("claimed_by", { length: 80 }),
      claimDevice: uuid("claim_device"),
      claimedUntil: timestamp("claimed_until", { withTimezone: true }),
      updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (t) => [
      primaryKey({ columns: [t.sectionId, t.businessDate, t.shift, t.stage, t.productId] }),
      index("count_drafts_changes_idx").on(t.sectionId, t.businessDate, t.shift, t.stage, t.updatedAt),
      check("count_drafts_quantity_nonneg", sql`${t.quantity} IS NULL OR ${t.quantity} >= 0`),
    ],
  );

  /**
   * Stock received (receipt) and rejected (wastage) at a section during a shift,
   * entered by staff separately from the closing count. One row per product; a
   * blank is "none entered". They fill the Stock Closing Sheet's Received and
   * Wastage columns.
   */
  const stockMovements = pgTable(
    "stock_movements",
    {
      sectionId: uuid("section_id")
        .notNull()
        .references(() => sections.id, { onDelete: "restrict" }),
      businessDate: date("business_date", { mode: "string" }).notNull(),
      shift: shift("shift").notNull(),
      productId: uuid("product_id")
        .notNull()
        .references(() => products.id, { onDelete: "cascade" }),
      /** Snapshot, so reports keep the name if the product is renamed. */
      productName: varchar("product_name", { length: 120 }).notNull(),
      receipt: quantity("receipt"),
      rejection: quantity("rejection"),
      enteredBy: varchar("entered_by", { length: 80 }).notNull(),
      updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (t) => [
      primaryKey({ columns: [t.sectionId, t.businessDate, t.shift, t.productId] }),
      index("stock_movements_date_idx").on(t.businessDate),
      check("stock_movements_shift_check", sql`${t.shift} IN ('MORNING', 'EVENING')`),
      check("stock_movements_receipt_nonneg", sql`${t.receipt} IS NULL OR ${t.receipt} >= 0`),
      check("stock_movements_rejection_nonneg", sql`${t.rejection} IS NULL OR ${t.rejection} >= 0`),
    ],
  );

  const auditLogs = pgTable(
    "audit_logs",
    {
      id: uuid("id").primaryKey().defaultRandom(),
      userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
      action: varchar("action", { length: 60 }).notNull(),
      entityType: varchar("entity_type", { length: 40 }).notNull(),
      entityId: text("entity_id"),
      oldValue: jsonb("old_value"),
      newValue: jsonb("new_value"),
      createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (t) => [index("audit_logs_created_at_idx").on(t.createdAt.desc()), index("audit_logs_entity_idx").on(t.entityType, t.entityId)],
  );

  /**
   * The latest Vista Cost of Sales Report uploaded for a business date, location
   * (gold | lobby-lounge | kitchen; the Kitchen's is optional) and period (morning |
   * evening | day): each sheet product's Opening, Received, Sales, Wastage and Vista
   * Closing. Re-uploading replaces it.
   */
  const vistaUploads = pgTable(
    "vista_uploads",
    {
      id: uuid("id").primaryKey().defaultRandom(),
      businessDate: date("business_date", { mode: "string" }).notNull(),
      sheet: varchar("sheet", { length: 20 }).notNull(),
      period: varchar("period", { length: 10 }).notNull(),
      fileName: varchar("file_name", { length: 255 }).notNull(),
      /** [{ name, inReport, opening, received, sales, wastage, vistaClosing }] in sheet order. */
      rows: jsonb("rows").notNull(),
      uploadedBy: uuid("uploaded_by").references(() => users.id, { onDelete: "set null" }),
      uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (t) => [
      uniqueIndex("vista_uploads_date_sheet_period_unique").on(t.businessDate, t.sheet, t.period),
      check("vista_uploads_sheet_check", sql`${t.sheet} IN ('gold', 'lobby-lounge', 'kitchen')`),
      check("vista_uploads_period_check", sql`${t.period} IN ('morning', 'evening', 'day')`),
    ],
  );

  /**
   * The admin's Stock Closing work on one sheet: a business date, period
   * (morning | evening | day) and location (gold | lobby-lounge | kitchen). `adjustments`
   * holds the values the admin changed on the closing table (quantity, or null for
   * blank): Physical Closing by product (vistaKey of the sheet name), the staff
   * Receipt and Rejection by "receipt:" / "rejection:" + vistaKey (adjustmentKey in
   * apps/cashier/src/lib/closing-sheet.ts); the staff's own counts and entries are never rewritten. Locking freezes the sheet: `snapshot` keeps the final rows
   * exactly as shown and downloaded, and adjustments and Vista uploads are refused.
   */
  const closingSheets = pgTable(
    "closing_sheets",
    {
      id: uuid("id").primaryKey().defaultRandom(),
      businessDate: date("business_date", { mode: "string" }).notNull(),
      period: varchar("period", { length: 10 }).notNull(),
      sheet: varchar("sheet", { length: 20 }).notNull(),
      adjustments: jsonb("adjustments")
        .notNull()
        .default(sql`'{}'::jsonb`),
      /** Subtract the previous shift's difference from each product's variance (the sheet's checkbox). */
      carryShortage: boolean("carry_shortage").notNull().default(false),
      lockedAt: timestamp("locked_at", { withTimezone: true }),
      lockedBy: uuid("locked_by").references(() => users.id, { onDelete: "set null" }),
      /** The final sheet when locked: { rows, staffNames, counted, fromLobby (Kitchen) }. */
      snapshot: jsonb("snapshot"),
      ...timestamps,
    },
    (t) => [
      uniqueIndex("closing_sheets_date_period_sheet_unique").on(t.businessDate, t.period, t.sheet),
      check("closing_sheets_sheet_check", sql`${t.sheet} IN ('gold', 'lobby-lounge', 'kitchen')`),
      check("closing_sheets_period_check", sql`${t.period} IN ('morning', 'evening', 'day')`),
      check("closing_sheets_locked_snapshot", sql`${t.lockedAt} IS NULL OR ${t.snapshot} IS NOT NULL`),
    ],
  );

  /**
   * The physical opening of a section for a business date and shift (MORNING | EVENING),
   * entered by the store person or the admin: `figures` is { productId: quantity } for the
   * products counted (a product left out is blank). Without a row, the sheet carries the
   * opening forward from a closing count (apps/cashier/src/lib/operation-mode.ts openingSource).
   */
  const physicalOpenings = pgTable(
    "physical_openings",
    {
      id: uuid("id").primaryKey().defaultRandom(),
      businessDate: date("business_date", { mode: "string" }).notNull(),
      sectionId: uuid("section_id")
        .notNull()
        .references(() => sections.id, { onDelete: "restrict" }),
      shift: shift("shift").notNull(),
      figures: jsonb("figures")
        .notNull()
        .default(sql`'{}'::jsonb`),
      enteredBy: uuid("entered_by").references(() => users.id, { onDelete: "set null" }),
      enteredByName: varchar("entered_by_name", { length: 80 }),
      ...timestamps,
    },
    (t) => [
      uniqueIndex("physical_openings_date_section_shift_unique").on(t.businessDate, t.sectionId, t.shift),
      check("physical_openings_shift_check", sql`${t.shift} IN ('MORNING', 'EVENING')`),
    ],
  );

  /**
   * One per staff member per business date. Totals are computed on the server
   * from the note counts and the card amount. Once LOCKED, a database trigger
   * refuses any change or deletion (see migration 0013).
   */
  const cashDeclarations = pgTable(
    "cash_declarations",
    {
      id: uuid("id").primaryKey().defaultRandom(),
      userId: uuid("user_id")
        .notNull()
        .references(() => users.id, { onDelete: "restrict" }),
      businessDate: date("business_date", { mode: "string" }).notNull(),
      status: cashStatus("status").notNull().default("SUBMITTED"),
      cashTotalPaise: paise("cash_total_paise").notNull(),
      cardTotalPaise: paise("card_total_paise").notNull(),
      /**
       * Change cash handed to an evening person (Morning / Mid shifts): part of
       * the cash total, which is notes + coins + this, compared with Vista.
       */
      changeOutPaise: paise("change_out_paise").notNull().default(0),
      /**
       * Vouchers taken instead of cash (each with a live photo, see
       * cash_vouchers): part of the cash total too. A voucher the duty officer
       * or admin rejects is taken off here and off the cash total.
       */
      voucherPaise: paise("voucher_paise").notNull().default(0),
      submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
      /** Bumped on every change, so nobody acts on figures they have not seen. */
      version: integer("version").notNull().default(1),
      ...timestamps,
    },
    (t) => [
      uniqueIndex("cash_declarations_user_date_unique").on(t.userId, t.businessDate),
      index("cash_declarations_date_idx").on(t.businessDate),
      check("cash_declarations_cash_nonneg", sql`${t.cashTotalPaise} >= 0`),
      check("cash_declarations_card_nonneg", sql`${t.cardTotalPaise} >= 0`),
      check("cash_declarations_change_nonneg", sql`${t.changeOutPaise} >= 0 AND ${t.changeOutPaise} <= ${t.cashTotalPaise}`),
      check("cash_declarations_voucher_nonneg", sql`${t.voucherPaise} >= 0 AND ${t.changeOutPaise} + ${t.voucherPaise} <= ${t.cashTotalPaise}`),
    ],
  );

  /** Note counts of a declaration; denomination 1 is the coins line (its count is the coins amount in paise). */
  const cashDeclarationDenominations = pgTable(
    "cash_declaration_denominations",
    {
      declarationId: uuid("declaration_id")
        .notNull()
        .references(() => cashDeclarations.id, { onDelete: "cascade" }),
      denominationPaise: integer("denomination_paise").notNull(),
      count: integer("count").notNull(),
    },
    (t) => [
      primaryKey({ columns: [t.declarationId, t.denominationPaise] }),
      check("cash_denominations_allowed", sql`${t.denominationPaise} IN (50000, 20000, 10000, 5000, 2000, 1000, 1)`),
      check("cash_denominations_count_nonneg", sql`${t.count} >= 0`),
    ],
  );

  /**
   * The admin's Vista figures for a person and day (may be entered before the
   * person submits), and the result written when the record is locked.
   */
  const cashReconciliations = pgTable(
    "cash_reconciliations",
    {
      userId: uuid("user_id")
        .notNull()
        .references(() => users.id, { onDelete: "restrict" }),
      businessDate: date("business_date", { mode: "string" }).notNull(),
      expectedCashPaise: paise("expected_cash_paise"),
      expectedCardPaise: paise("expected_card_paise"),
      enteredBy: uuid("entered_by").references(() => users.id, { onDelete: "restrict" }),
      enteredAt: timestamp("entered_at", { withTimezone: true }).notNull().defaultNow(),
      updatedAt: timestamp("updated_at", { withTimezone: true })
        .notNull()
        .defaultNow()
        .$onUpdate(() => new Date()),
      cashDiffPaise: paise("cash_diff_paise"),
      cardDiffPaise: paise("card_diff_paise"),
      overallDiffPaise: paise("overall_diff_paise"),
      lockedBy: uuid("locked_by").references(() => users.id, { onDelete: "restrict" }),
      lockedAt: timestamp("locked_at", { withTimezone: true }),
    },
    (t) => [
      primaryKey({ columns: [t.userId, t.businessDate] }),
      check("cash_reconciliations_cash_nonneg", sql`${t.expectedCashPaise} IS NULL OR ${t.expectedCashPaise} >= 0`),
      check("cash_reconciliations_card_nonneg", sql`${t.expectedCardPaise} IS NULL OR ${t.expectedCardPaise} >= 0`),
    ],
  );

  /**
   * Requests the staff member must answer: EDIT (the admin corrected the figures:
   * Approve) and LOCK (the final figures: OK). Each keeps a snapshot of exactly
   * what the staff member was shown. One pending request per declaration.
   */
  const cashRequests = pgTable(
    "cash_requests",
    {
      id: uuid("id").primaryKey().defaultRandom(),
      declarationId: uuid("declaration_id")
        .notNull()
        .references(() => cashDeclarations.id, { onDelete: "cascade" }),
      kind: varchar("kind", { length: 10 }).notNull(),
      status: varchar("status", { length: 10 }).notNull().default("PENDING"),
      /** EDIT: { before: { counts, card }, after: { counts, card } } (counts keyed by denomination in paise). */
      changes: jsonb("changes"),
      cashPaise: paise("cash_paise").notNull(),
      cardPaise: paise("card_paise").notNull(),
      expectedCashPaise: paise("expected_cash_paise").notNull(),
      expectedCardPaise: paise("expected_card_paise").notNull(),
      requestedBy: uuid("requested_by").references(() => users.id, { onDelete: "restrict" }),
      requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
      respondedAt: timestamp("responded_at", { withTimezone: true }),
    },
    (t) => [
      index("cash_requests_declaration_idx").on(t.declarationId),
      uniqueIndex("cash_requests_one_pending")
        .on(t.declarationId)
        .where(sql`${t.status} = 'PENDING'`),
      check("cash_requests_kind_check", sql`${t.kind} IN ('EDIT', 'LOCK')`),
      check("cash_requests_status_check", sql`${t.status} IN ('PENDING', 'APPROVED', 'CANCELLED')`),
    ],
  );

  /**
   * The admin locked a record without asking the staff member (Admin →
   * Settings: staff OK before locking is off): they are told, and the notice
   * stays on their phone until they press OK (`seen_at`). Kept apart from the
   * locked record, which can never change.
   */
  const cashLockNotices = pgTable(
    "cash_lock_notices",
    {
      declarationId: uuid("declaration_id")
        .primaryKey()
        .references(() => cashDeclarations.id, { onDelete: "cascade" }),
      userId: uuid("user_id")
        .notNull()
        .references(() => users.id, { onDelete: "restrict" }),
      lockedBy: uuid("locked_by").references(() => users.id, { onDelete: "restrict" }),
      createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
      seenAt: timestamp("seen_at", { withTimezone: true }),
    },
    (t) => [index("cash_lock_notices_user_idx").on(t.userId)],
  );

  /**
   * Change cash a Morning / Mid person hands to an Evening person when they
   * close their cash. PENDING → the receiver ACCEPTED (or REJECTED: the giver
   * hands it to someone else or puts it back in their own cash) → RETURNED
   * (the receiver closed their cash and gave back the same amount) → CONFIRMED
   * by the admin (the giver is told; `giver_seen_at` when they press OK). The
   * admin can send a RETURNED one back to ACCEPTED with a note. At most one
   * handover that is not rejected per giver per day.
   */
  const cashHandovers = pgTable(
    "cash_handovers",
    {
      id: uuid("id").primaryKey().defaultRandom(),
      declarationId: uuid("declaration_id")
        .notNull()
        .references(() => cashDeclarations.id, { onDelete: "cascade" }),
      businessDate: date("business_date", { mode: "string" }).notNull(),
      fromUserId: uuid("from_user_id")
        .notNull()
        .references(() => users.id, { onDelete: "restrict" }),
      toUserId: uuid("to_user_id")
        .notNull()
        .references(() => users.id, { onDelete: "restrict" }),
      amountPaise: paise("amount_paise").notNull(),
      status: varchar("status", { length: 10 }).notNull().default("PENDING"),
      rejectNote: varchar("reject_note", { length: 300 }),
      returnedPaise: paise("returned_paise"),
      adminNote: varchar("admin_note", { length: 300 }),
      createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
      respondedAt: timestamp("responded_at", { withTimezone: true }),
      returnedAt: timestamp("returned_at", { withTimezone: true }),
      confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
      confirmedBy: uuid("confirmed_by").references(() => users.id, { onDelete: "restrict" }),
      giverSeenAt: timestamp("giver_seen_at", { withTimezone: true }),
      updatedAt: timestamp("updated_at", { withTimezone: true })
        .notNull()
        .defaultNow()
        .$onUpdate(() => new Date()),
    },
    (t) => [
      uniqueIndex("cash_handovers_one_active")
        .on(t.fromUserId, t.businessDate)
        .where(sql`${t.status} <> 'REJECTED'`),
      index("cash_handovers_to_idx").on(t.toUserId, t.businessDate),
      index("cash_handovers_date_idx").on(t.businessDate),
      check("cash_handovers_amount_pos", sql`${t.amountPaise} > 0`),
      check("cash_handovers_not_self", sql`${t.fromUserId} <> ${t.toUserId}`),
      check("cash_handovers_status_check", sql`${t.status} IN ('PENDING', 'ACCEPTED', 'REJECTED', 'RETURNED', 'CONFIRMED')`),
    ],
  );

  /**
   * A live camera photo of a voucher (JPEG, base64), taken in the app's own
   * camera screen: there is no file picker. Uploaded as soon as it is taken
   * (so a draft only keeps its id); attached to a voucher when the cash is
   * submitted. Kept apart so lists never load the image.
   */
  const cashVoucherPhotos = pgTable(
    "cash_voucher_photos",
    {
      id: uuid("id").primaryKey().defaultRandom(),
      uploadedBy: uuid("uploaded_by")
        .notNull()
        .references(() => users.id, { onDelete: "restrict" }),
      mime: varchar("mime", { length: 40 }).notNull(),
      bytes: integer("bytes").notNull(),
      width: integer("width"),
      height: integer("height"),
      data: text("data").notNull(),
      createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (t) => [
      index("cash_voucher_photos_uploader_idx").on(t.uploadedBy, t.createdAt),
      check("cash_voucher_photos_bytes", sql`${t.bytes} > 0 AND ${t.bytes} <= 1048576`),
    ],
  );

  /**
   * A voucher a staff member took instead of cash: its amount (part of their
   * cash total) and a live photo, or (while voucher photos are turned off in
   * Admin → Settings) a description. PENDING until a duty officer or the admin
   * VERIFIES it or REJECTS it (with a note; the amount is then taken off the
   * cash total). After a rejection the staff member can send a new photo,
   * which makes it PENDING again (the old photo is kept in `previous_photo_ids`).
   * A record cannot be locked while a voucher is pending.
   */
  const cashVouchers = pgTable(
    "cash_vouchers",
    {
      id: uuid("id").primaryKey().defaultRandom(),
      declarationId: uuid("declaration_id")
        .notNull()
        .references(() => cashDeclarations.id, { onDelete: "cascade" }),
      userId: uuid("user_id")
        .notNull()
        .references(() => users.id, { onDelete: "restrict" }),
      businessDate: date("business_date", { mode: "string" }).notNull(),
      amountPaise: paise("amount_paise").notNull(),
      /** The live photo; null when photos are turned off (Admin → Settings) and the voucher is described instead. */
      photoId: uuid("photo_id").references(() => cashVoucherPhotos.id, { onDelete: "restrict" }),
      /** What the voucher is for, as the staff member typed it (needed when there is no photo). */
      description: varchar("description", { length: 120 }),
      previousPhotoIds: jsonb("previous_photo_ids").$type<string[]>().notNull().default([]),
      status: varchar("status", { length: 10 }).notNull().default("PENDING"),
      note: varchar("note", { length: 300 }),
      verifiedBy: uuid("verified_by").references(() => users.id, { onDelete: "restrict" }),
      verifiedAt: timestamp("verified_at", { withTimezone: true }),
      ...timestamps,
    },
    (t) => [
      index("cash_vouchers_declaration_idx").on(t.declarationId),
      index("cash_vouchers_date_idx").on(t.businessDate),
      uniqueIndex("cash_vouchers_photo_unique").on(t.photoId),
      check("cash_vouchers_amount_pos", sql`${t.amountPaise} > 0`),
      check("cash_vouchers_photo_or_description", sql`${t.photoId} IS NOT NULL OR ${t.description} IS NOT NULL`),
      check("cash_vouchers_status_check", sql`${t.status} IN ('PENDING', 'VERIFIED', 'REJECTED')`),
    ],
  );

  /**
   * Vista's Cashier Shift Summary for a business date, as the admin last
   * confirmed it (Admin → Cash & card → Upload). `lines` holds every Vista user
   * with cash or card: [{ vistaId, vistaName, userId (null: no staff with that
   * Staff ID), cash, card, creditCard, paytm }] in paise. Once a date has a
   * report, only the staff in it with cash or card must declare: the list, the
   * reminders and the Excel follow it, and others are told they need not.
   */
  const cashVistaReports = pgTable("cash_vista_reports", {
    businessDate: date("business_date", { mode: "string" }).primaryKey(),
    fileName: varchar("file_name", { length: 255 }).notNull(),
    period: varchar("period", { length: 120 }).notNull(),
    lines: jsonb("lines").notNull(),
    uploadedBy: uuid("uploaded_by").references(() => users.id, { onDelete: "set null" }),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
  });

  /**
   * The admin lets someone declare cash after their shift's window closed
   * (until `until`).
   */
  const cashReopenings = pgTable(
    "cash_reopenings",
    {
      userId: uuid("user_id")
        .notNull()
        .references(() => users.id, { onDelete: "cascade" }),
      businessDate: date("business_date", { mode: "string" }).notNull(),
      until: timestamp("until", { withTimezone: true }).notNull(),
      grantedBy: uuid("granted_by").references(() => users.id, { onDelete: "set null" }),
      ...timestamps,
    },
    (t) => [primaryKey({ columns: [t.userId, t.businessDate] })],
  );

  /**
   * QR orders (see packages/qr/src/). Numbered per business date (`qr_order_counters`); prices are
   * copied from the menu when the order is placed. `guest_key` is the secret in the guest's
   * tracker link. Payment (`paid_*`) is taken online before the order is made (`payment_method`
   * 'online', see qr_online_payments): a trigger (migration 0041) refuses an order whose
   * `idempotency_key` doesn't name a paid checkout of the same amount. `show_id` is null unless show times are used.
   * `workflow` is how its sections work together, copied from Settings when it is placed, and
   * `status` follows its parts (qr_order_parts, packages/qr/src/routing.ts). `serve_section_id` is
   * the section that brings it to the guest.
   */
  const qrOrders = pgTable(
    "qr_orders",
    {
      id: uuid("id").primaryKey().defaultRandom(),
      businessDate: date("business_date", { mode: "string" }).notNull(),
      number: integer("number").notNull(),
      showId: uuid("show_id").references(() => qrShows.id, { onDelete: "restrict" }),
      workflow: varchar("workflow", { length: 10 }).notNull().default("parts"),
      serveSectionId: uuid("serve_section_id").references(() => sections.id, { onDelete: "set null" }),
      screenId: uuid("screen_id")
        .notNull()
        .references(() => qrScreens.id, { onDelete: "restrict" }),
      delivery: varchar("delivery", { length: 10 }).notNull(),
      seat: varchar("seat", { length: 4 }),
      status: varchar("status", { length: 12 }).notNull().default("placed"),
      guestName: varchar("guest_name", { length: 60 }).notNull(),
      guestPhone: varchar("guest_phone", { length: 15 }),
      notes: varchar("notes", { length: 200 }),
      subtotalPaise: paise("subtotal_paise").notNull(),
      /** Money off from a spend target (qr_spend_targets): the guest paid subtotal less this. */
      discountPaise: paise("discount_paise").notNull().default(0),
      idempotencyKey: varchar("idempotency_key", { length: 64 }).notNull(),
      guestKey: varchar("guest_key", { length: 32 }).notNull(),
      paidAt: timestamp("paid_at", { withTimezone: true }),
      paidBy: uuid("paid_by").references(() => users.id, { onDelete: "set null" }),
      paymentMethod: varchar("payment_method", { length: 10 }),
      handedOverAt: timestamp("handed_over_at", { withTimezone: true }),
      handedOverBy: uuid("handed_over_by").references(() => users.id, { onDelete: "set null" }),
      cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
      cancelledBy: uuid("cancelled_by").references(() => users.id, { onDelete: "set null" }),
      cancelReason: varchar("cancel_reason", { length: 200 }),
      ...timestamps,
    },
    (t) => [
      uniqueIndex("qr_orders_date_number_unique").on(t.businessDate, t.number),
      uniqueIndex("qr_orders_idempotency_unique").on(t.idempotencyKey),
      index("qr_orders_status_idx").on(t.status, t.createdAt),
      index("qr_orders_show_idx").on(t.showId),
      // The staff screens ask "anything new?" every few seconds: max(updated_at) reads this index only.
      index("qr_orders_updated_idx").on(t.updatedAt),
      check("qr_orders_delivery_valid", sql`${t.delivery} IN ('seat', 'interval', 'collect')`),
      check("qr_orders_status_valid", sql`${t.status} IN ('placed', 'accepted', 'preparing', 'ready', 'served', 'cancelled')`),
      check("qr_orders_seat_needed", sql`${t.delivery} = 'collect' OR ${t.seat} IS NOT NULL`),
      check("qr_orders_payment_method_valid", sql`${t.paymentMethod} IS NULL OR ${t.paymentMethod} IN ('cash', 'card', 'upi', 'online')`),
      check("qr_orders_paid_complete", sql`(${t.paidAt} IS NULL) = (${t.paymentMethod} IS NULL)`),
      check("qr_orders_subtotal_range", sql`${t.subtotalPaise} >= 0`),
      check("qr_orders_discount_range", sql`${t.discountPaise} >= 0 AND ${t.discountPaise} <= ${t.subtotalPaise}`),
      check("qr_orders_workflow_valid", sql`${t.workflow} IN ('parts', 'single', 'separate')`),
    ],
  );

  const qrOrderItems = pgTable(
    "qr_order_items",
    {
      id: uuid("id").primaryKey().defaultRandom(),
      orderId: uuid("order_id")
        .notNull()
        .references(() => qrOrders.id, { onDelete: "cascade" }),
      menuItemId: uuid("menu_item_id")
        .notNull()
        .references(() => qrMenuItems.id, { onDelete: "restrict" }),
      name: varchar("name", { length: 80 }).notNull(),
      pricePaise: paise("price_paise").notNull(),
      quantity: integer("quantity").notNull(),
      notes: varchar("notes", { length: 120 }),
      sizeId: uuid("size_id").references(() => qrMenuItemSizes.id, { onDelete: "set null" }),
      sizeName: varchar("size_name", { length: 30 }),
      /** The section this line was sent to when the order was placed. */
      prepSectionId: uuid("prep_section_id").references(() => sections.id, { onDelete: "set null" }),
      /** Its part of the order (qr_order_parts). */
      partNo: integer("part_no").notNull().default(1),
      /**
       * The stock products one of these used when it was ordered: [{ productId, name, unit, quantity }].
       * Kept so past days don't change with the menu's links. Null on orders from before it was kept.
       */
      stock: jsonb("stock"),
    },
    (t) => [index("qr_order_items_order_idx").on(t.orderId), check("qr_order_items_quantity_range", sql`${t.quantity} >= 1 AND ${t.quantity} <= 50`)],
  );

  /**
   * An order split by section: one part per section that makes something in it, each with its own
   * status and kitchen ticket. `printed_at` is claimed before an automatic print, so a ticket
   * prints once however many screens are open.
   */
  const qrOrderParts = pgTable(
    "qr_order_parts",
    {
      orderId: uuid("order_id")
        .notNull()
        .references(() => qrOrders.id, { onDelete: "cascade" }),
      partNo: integer("part_no").notNull(),
      sectionId: uuid("section_id").references(() => sections.id, { onDelete: "set null" }),
      status: varchar("status", { length: 12 }).notNull().default("placed"),
      readyAt: timestamp("ready_at", { withTimezone: true }),
      handedOverAt: timestamp("handed_over_at", { withTimezone: true }),
      handedOverBy: uuid("handed_over_by").references(() => users.id, { onDelete: "set null" }),
      printedAt: timestamp("printed_at", { withTimezone: true }),
      printedBy: uuid("printed_by").references(() => users.id, { onDelete: "set null" }),
      /** The section delivering the order fetched this part from the section that made it. */
      pickedUpAt: timestamp("picked_up_at", { withTimezone: true }),
      pickedUpBy: uuid("picked_up_by").references(() => users.id, { onDelete: "set null" }),
    },
    (t) => [
      primaryKey({ columns: [t.orderId, t.partNo] }),
      check("qr_order_parts_status_valid", sql`${t.status} IN ('placed', 'accepted', 'preparing', 'ready', 'served', 'cancelled')`),
    ],
  );

  /**
   * Interval Mode and timer mode of a section's Orders screen (packages/qr/src/batches.ts): while a
   * run is on, the section's new QR orders don't ring or print one by one; they are grouped by when
   * they arrived and printed as one staff KOT and one group KOT. Interval Mode is one group that ends
   * by itself `minutes` (20) after it starts; timer mode closes a group every `minutes` until it is
   * turned off or the business day ends (`ends_at`). Nothing has to run for a run to end: it is over
   * once `ends_at` (or `stopped_at`, when turned off early) has passed. At most one run per section
   * is not stopped; starting another stops it.
   */
  const qrBatchRuns = pgTable(
    "qr_batch_runs",
    {
      id: uuid("id").primaryKey().defaultRandom(),
      sectionId: uuid("section_id")
        .notNull()
        .references(() => sections.id, { onDelete: "cascade" }),
      mode: varchar("mode", { length: 10 }).notNull(),
      minutes: integer("minutes").notNull(),
      startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
      endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
      stoppedAt: timestamp("stopped_at", { withTimezone: true }),
      startedBy: uuid("started_by").references(() => users.id, { onDelete: "set null" }),
      stoppedBy: uuid("stopped_by").references(() => users.id, { onDelete: "set null" }),
    },
    (t) => [
      index("qr_batch_runs_section_idx").on(t.sectionId, t.startedAt),
      uniqueIndex("qr_batch_runs_one_open")
        .on(t.sectionId)
        .where(sql`${t.stoppedAt} IS NULL`),
      check("qr_batch_runs_mode_valid", sql`${t.mode} IN ('interval', 'timer')`),
      check("qr_batch_runs_minutes_range", sql`${t.minutes} >= 1 AND ${t.minutes} <= 60`),
      check("qr_batch_runs_ends_after_start", sql`${t.endsAt} > ${t.startedAt}`),
    ],
  );

  /** A group's KOTs were printed (`window_no`: its place in the run, from 0). Claimed first, so automatic printing happens on one screen only. */
  const qrBatchPrints = pgTable(
    "qr_batch_prints",
    {
      runId: uuid("run_id")
        .notNull()
        .references(() => qrBatchRuns.id, { onDelete: "cascade" }),
      windowNo: integer("window_no").notNull(),
      printedAt: timestamp("printed_at", { withTimezone: true }).notNull().defaultNow(),
      printedBy: uuid("printed_by").references(() => users.id, { onDelete: "set null" }),
    },
    (t) => [primaryKey({ columns: [t.runId, t.windowNo] }), check("qr_batch_prints_window_range", sql`${t.windowNo} >= 0`)],
  );

  /** The last order number given on a business date (gap-free numbering). */
  const qrOrderCounters = pgTable("qr_order_counters", {
    businessDate: date("business_date", { mode: "string" }).primaryKey(),
    last: integer("last").notNull(),
  });

  /** Every status change of an order: who and when (null user: the guest placed it). */
  const qrOrderEvents = pgTable(
    "qr_order_events",
    {
      id: uuid("id").primaryKey().defaultRandom(),
      orderId: uuid("order_id")
        .notNull()
        .references(() => qrOrders.id, { onDelete: "cascade" }),
      fromStatus: varchar("from_status", { length: 12 }),
      toStatus: varchar("to_status", { length: 12 }).notNull(),
      /** Set when one section's part moved; null when the whole order did. */
      partNo: integer("part_no"),
      note: varchar("note", { length: 200 }),
      userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
      createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (t) => [index("qr_order_events_order_idx").on(t.orderId, t.createdAt)],
  );

  /**
   * A guest's online checkout (Razorpay). The order is created only once the payment is confirmed,
   * by the browser's signed callback or Razorpay's webhook, whichever comes first. `request` is the
   * checked, priced checkout. Money to give back is in qr_refunds; the refund columns and the
   * 'refunded' status here are from before refunds were given in cash, and aren't written any more.
   */
  const qrOnlinePayments = pgTable(
    "qr_online_payments",
    {
      id: uuid("id").primaryKey().defaultRandom(),
      idempotencyKey: varchar("idempotency_key", { length: 64 }).notNull(),
      amountPaise: paise("amount_paise").notNull(),
      status: varchar("status", { length: 10 }).notNull().default("created"),
      razorpayOrderId: varchar("razorpay_order_id", { length: 40 }),
      razorpayPaymentId: varchar("razorpay_payment_id", { length: 40 }),
      /** The Razorpay key it was started with (rzp_live_… or rzp_test_…): whether real money was taken. */
      keyId: varchar("key_id", { length: 60 }),
      request: jsonb("request").notNull(),
      orderId: uuid("order_id").references(() => qrOrders.id, { onDelete: "set null" }),
      paidAt: timestamp("paid_at", { withTimezone: true }),
      refundId: varchar("refund_id", { length: 40 }),
      refundedPaise: paise("refunded_paise"),
      refundedAt: timestamp("refunded_at", { withTimezone: true }),
      refundedBy: uuid("refunded_by").references(() => users.id, { onDelete: "set null" }),
      /** When Razorpay was last asked whether an unconfirmed payment went through. */
      checkedAt: timestamp("checked_at", { withTimezone: true }),
      createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (t) => [
      uniqueIndex("qr_online_payments_idempotency_unique").on(t.idempotencyKey),
      uniqueIndex("qr_online_payments_rzp_order_unique").on(t.razorpayOrderId),
      // One Razorpay payment pays for one checkout.
      uniqueIndex("qr_online_payments_rzp_payment_unique").on(t.razorpayPaymentId),
      index("qr_online_payments_created_idx").on(t.createdAt),
      index("qr_online_payments_order_idx").on(t.orderId),
      check("qr_online_payments_status_valid", sql`${t.status} IN ('created', 'paid', 'refunded')`),
      check("qr_online_payments_amount_positive", sql`${t.amountPaise} > 0`),
    ],
  );

  /**
   * Money a guest must get back in cash (the app never refunds through Razorpay). `kind`:
   * - 'cancelled': an order, or parts of it, cancelled after it was paid.
   * - 'late': a payment found too late to make its order.
   * - 'double': a second payment for one checkout.
   * Open until someone in the office records that the cash was given (`given_at`).
   */
  const qrRefunds = pgTable(
    "qr_refunds",
    {
      id: uuid("id").primaryKey().defaultRandom(),
      kind: varchar("kind", { length: 10 }).notNull(),
      amountPaise: paise("amount_paise").notNull(),
      orderId: uuid("order_id").references(() => qrOrders.id, { onDelete: "set null" }),
      onlinePaymentId: uuid("online_payment_id").references(() => qrOnlinePayments.id, { onDelete: "set null" }),
      razorpayPaymentId: varchar("razorpay_payment_id", { length: 40 }),
      reason: varchar("reason", { length: 200 }),
      /** Who cancelled the order; null when the app found the payment itself. */
      createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
      createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
      givenAt: timestamp("given_at", { withTimezone: true }),
      givenBy: uuid("given_by").references(() => users.id, { onDelete: "set null" }),
      givenNote: varchar("given_note", { length: 200 }),
    },
    (t) => [
      // A late or second payment is recorded once, however often Razorpay reports it.
      uniqueIndex("qr_refunds_payment_unique")
        .on(t.razorpayPaymentId)
        .where(sql`${t.kind} <> 'cancelled'`),
      index("qr_refunds_open_idx")
        .on(t.createdAt)
        .where(sql`${t.givenAt} IS NULL`),
      index("qr_refunds_order_idx").on(t.orderId),
      index("qr_refunds_online_payment_idx").on(t.onlinePaymentId),
      check("qr_refunds_kind_valid", sql`${t.kind} IN ('cancelled', 'late', 'double')`),
      check("qr_refunds_amount_positive", sql`${t.amountPaise} > 0`),
      check("qr_refunds_given_complete", sql`${t.givenAt} IS NOT NULL OR (${t.givenBy} IS NULL AND ${t.givenNote} IS NULL)`),
    ],
  );

  /**
   * Spend targets (packages/qr/src/spend-target.ts): the one target a guest's phone, and their seat,
   * got for a show (`scope` "show:<id>"), or for the day without shows ("day:<date>"). Kept so taking
   * items out never brings a nearer one. `order_id`: the order that had the money off.
   */
  const qrSpendTargets = pgTable(
    "qr_spend_targets",
    {
      id: uuid("id").primaryKey().defaultRandom(),
      screenId: uuid("screen_id")
        .notNull()
        .references(() => qrScreens.id, { onDelete: "cascade" }),
      scope: varchar("scope", { length: 60 }).notNull(),
      device: varchar("device", { length: 64 }).notNull(),
      seat: varchar("seat", { length: 4 }),
      cartPaise: paise("cart_paise").notNull(),
      targetPaise: paise("target_paise").notNull(),
      rewardPaise: paise("reward_paise").notNull(),
      orderId: uuid("order_id").references(() => qrOrders.id, { onDelete: "set null" }),
      createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (t) => [
      uniqueIndex("qr_spend_targets_device_unique").on(t.screenId, t.scope, t.device),
      index("qr_spend_targets_seat_idx").on(t.screenId, t.scope, t.seat),
      index("qr_spend_targets_order_idx").on(t.orderId),
      check("qr_spend_targets_amounts", sql`${t.cartPaise} > 0 AND ${t.targetPaise} > ${t.cartPaise} AND ${t.rewardPaise} > 0`),
    ],
  );

  /** Not used any more: second payments are in qr_refunds. Kept until the owner agrees to drop it. */
  const qrExtraPayments = pgTable(
    "qr_extra_payments",
    {
      razorpayPaymentId: varchar("razorpay_payment_id", { length: 40 }).primaryKey(),
      onlinePaymentId: uuid("online_payment_id")
        .notNull()
        .references(() => qrOnlinePayments.id, { onDelete: "cascade" }),
      amountPaise: paise("amount_paise").notNull(),
      status: varchar("status", { length: 10 }).notNull().default("refunding"),
      refundId: varchar("refund_id", { length: 40 }),
      error: varchar("error", { length: 200 }),
      triedAt: timestamp("tried_at", { withTimezone: true }).notNull().defaultNow(),
      createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (t) => [
      index("qr_extra_payments_payment_idx").on(t.onlinePaymentId),
      check("qr_extra_payments_status_valid", sql`${t.status} IN ('refunding', 'refunded', 'failed')`),
    ],
  );

  return {
    stockEntries,
    stockEntryItems,
    countDrafts,
    stockMovements,
    auditLogs,
    vistaUploads,
    closingSheets,
    physicalOpenings,
    cashDeclarations,
    cashDeclarationDenominations,
    cashReconciliations,
    cashRequests,
    cashLockNotices,
    cashHandovers,
    cashReopenings,
    cashVistaReports,
    cashVoucherPhotos,
    cashVouchers,
    qrOrders,
    qrOrderItems,
    qrOrderParts,
    qrOrderCounters,
    qrOrderEvents,
    qrOnlinePayments,
    qrRefunds,
    qrSpendTargets,
    qrExtraPayments,
    qrBatchRuns,
    qrBatchPrints,
  };
}

const realTables = defineDataTables(pgTable);
export const {
  stockEntries,
  stockEntryItems,
  countDrafts,
  stockMovements,
  auditLogs,
  vistaUploads,
  closingSheets,
  physicalOpenings,
  cashDeclarations,
  cashDeclarationDenominations,
  cashReconciliations,
  cashRequests,
  cashLockNotices,
  cashHandovers,
  cashReopenings,
  cashVistaReports,
  cashVoucherPhotos,
  cashVouchers,
  qrOrders,
  qrOrderItems,
  qrOrderParts,
  qrOrderCounters,
  qrOrderEvents,
  qrOnlinePayments,
  qrRefunds,
  qrSpendTargets,
  qrExtraPayments,
  qrBatchRuns,
  qrBatchPrints,
} = realTables;

/** Test mode's copy of the data tables. */
export const testSchema = pgSchema("test");
const testTables = defineDataTables(testSchema.table);
export const {
  stockEntries: testStockEntries,
  stockEntryItems: testStockEntryItems,
  countDrafts: testCountDrafts,
  stockMovements: testStockMovements,
  auditLogs: testAuditLogs,
  vistaUploads: testVistaUploads,
  closingSheets: testClosingSheets,
  physicalOpenings: testPhysicalOpenings,
  cashDeclarations: testCashDeclarations,
  cashDeclarationDenominations: testCashDeclarationDenominations,
  cashReconciliations: testCashReconciliations,
  cashRequests: testCashRequests,
  cashLockNotices: testCashLockNotices,
  cashHandovers: testCashHandovers,
  cashReopenings: testCashReopenings,
  cashVistaReports: testCashVistaReports,
  cashVoucherPhotos: testCashVoucherPhotos,
  cashVouchers: testCashVouchers,
  qrOrders: testQrOrders,
  qrOrderItems: testQrOrderItems,
  qrOrderParts: testQrOrderParts,
  qrOrderCounters: testQrOrderCounters,
  qrOrderEvents: testQrOrderEvents,
  qrOnlinePayments: testQrOnlinePayments,
  qrRefunds: testQrRefunds,
  qrSpendTargets: testQrSpendTargets,
  qrExtraPayments: testQrExtraPayments,
  qrBatchRuns: testQrBatchRuns,
  qrBatchPrints: testQrBatchPrints,
} = testTables;

/** One set of data tables (real or test); both have the same columns. */
export type DataTables = typeof realTables;
export const REAL_TABLES: DataTables = realTables;
export const TEST_TABLES = testTables as unknown as DataTables;

/* ------------------------------------------------------------------ */
/* Relations (for relational queries)                                  */
/* ------------------------------------------------------------------ */

export const stockEntriesRelations = relations(stockEntries, ({ many, one }) => ({
  items: many(stockEntryItems),
  section: one(sections, { fields: [stockEntries.sectionId], references: [sections.id] }),
}));

export const stockEntryItemsRelations = relations(stockEntryItems, ({ one }) => ({
  entry: one(stockEntries, { fields: [stockEntryItems.stockEntryId], references: [stockEntries.id] }),
}));

export const testStockEntriesRelations = relations(testStockEntries, ({ many, one }) => ({
  items: many(testStockEntryItems),
  section: one(sections, { fields: [testStockEntries.sectionId], references: [sections.id] }),
}));

export const testStockEntryItemsRelations = relations(testStockEntryItems, ({ one }) => ({
  entry: one(testStockEntries, { fields: [testStockEntryItems.stockEntryId], references: [testStockEntries.id] }),
}));

export type Role = (typeof userRole.enumValues)[number];
export type StockEntryStatus = (typeof stockEntryStatus.enumValues)[number];
export type CashStatus = (typeof cashStatus.enumValues)[number];
