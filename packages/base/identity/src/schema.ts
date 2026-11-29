import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  pgSchema,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

// Private to this module: never export it from index.ts. Other modules ask
// for what they need through the public functions of @ea/identity.
export const identitySchema = pgSchema("identity");

const tz = (name: string) => timestamp(name, { withTimezone: true });

// Better Auth tables. Columns follow what the Better Auth CLI generates for
// the options used in auth.ts (email + password, twoFactor, database rate limit).

export const user = identitySchema.table("user", {
  id: text("id").primaryKey(),
  // We collect no name: always "". Kept because Better Auth requires the field.
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").default(false).notNull(),
  // Never used: we collect no image.
  image: text("image"),
  createdAt: tz("created_at").defaultNow().notNull(),
  updatedAt: tz("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
  twoFactorEnabled: boolean("two_factor_enabled").default(false),
});

export const session = identitySchema.table(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: tz("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: tz("created_at").defaultNow().notNull(),
    updatedAt: tz("updated_at")
      .$onUpdate(() => new Date())
      .notNull(),
    // Required by Better Auth, but always stored as null (see auth.ts).
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [index("session_user_id_idx").on(table.userId)],
);

export const account = identitySchema.table(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: tz("access_token_expires_at"),
    refreshTokenExpiresAt: tz("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: tz("created_at").defaultNow().notNull(),
    updatedAt: tz("updated_at")
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("account_user_id_idx").on(table.userId)],
);

export const verification = identitySchema.table(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: tz("expires_at").notNull(),
    createdAt: tz("created_at").defaultNow().notNull(),
    updatedAt: tz("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
);

export const twoFactor = identitySchema.table(
  "two_factor",
  {
    id: text("id").primaryKey(),
    secret: text("secret").notNull(),
    backupCodes: text("backup_codes").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    verified: boolean("verified").default(true),
    failedVerificationCount: integer("failed_verification_count").default(0),
    lockedUntil: tz("locked_until"),
  },
  (table) => [
    index("two_factor_secret_idx").on(table.secret),
    index("two_factor_user_id_idx").on(table.userId),
  ],
);

export const rateLimit = identitySchema.table("rate_limit", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

// Memberships: who holds which role, with scope and validity.

export const membershipRole = identitySchema.enum("membership_role", [
  "student",
  "team",
]);
export const membershipScopeType = identitySchema.enum(
  "membership_scope_type",
  ["global", "institution"],
);

export const membership = identitySchema.table(
  "membership",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: membershipRole("role").notNull(),
    scopeType: membershipScopeType("scope_type").notNull(),
    scopeId: text("scope_id"),
    validFrom: tz("valid_from").defaultNow().notNull(),
    validUntil: tz("valid_until"),
    grantedBy: text("granted_by").references(() => user.id, {
      onDelete: "set null",
    }),
    revokedAt: tz("revoked_at"),
    createdAt: tz("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("membership_user_id_idx").on(table.userId),
    check(
      "membership_scope_id_iff_institution",
      sql`(${table.scopeType} = 'institution') = (${table.scopeId} IS NOT NULL)`,
    ),
    check(
      "membership_validity_window",
      sql`${table.validUntil} IS NULL OR ${table.validUntil} > ${table.validFrom}`,
    ),
  ],
);
