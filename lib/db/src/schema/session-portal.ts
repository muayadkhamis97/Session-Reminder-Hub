import { createInsertSchema } from "drizzle-zod";
import { sql } from "drizzle-orm";
import {
  date,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  time,
  boolean,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { z } from "zod/v4";

export const sessionsTable = pgTable(
  "portal_sessions",
  {
    id: serial("id").primaryKey(),
    titleEn: text("title_en").notNull(),
    titleAr: text("title_ar").notNull(),
    descriptionEn: text("description_en").notNull().default(""),
    descriptionAr: text("description_ar").notNull().default(""),
    sessionDate: date("session_date", { mode: "string" }),
    startTime: time("start_time"),
    endTime: time("end_time"),
    cityEn: text("city_en"),
    cityAr: text("city_ar"),
    allGovernorates: boolean("all_governorates").notNull().default(false),
    targetGovernorates: text("target_governorates").array().notNull().default([]),
    publicLinkEnabled: boolean("public_link_enabled").notNull().default(false),
    accessEmailGroupIds: integer("access_email_group_ids").array().notNull().default([]),
    deliveryType: text("delivery_type"),
    venueEn: text("venue_en"),
    venueAr: text("venue_ar"),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    reminderEnabled: boolean("reminder_enabled").notNull().default(false),
    reminderLeadMinutes: integer("reminder_lead_minutes").notNull().default(1440),
    reminderCc: text("reminder_cc"),
    reminderEmailGroupId: integer("reminder_email_group_id"),
    reminderEmailGroupIds: integer("reminder_email_group_ids").array().notNull().default([]),
    reminderScheduleKey: text("reminder_schedule_key"),
    recordingUrl: text("recording_url"),
    zoomUrl: text("zoom_url"),
    showZoomLinkImmediately: boolean("show_zoom_link_immediately")
      .notNull()
      .default(false),
    recordingPublishedAt: timestamp("recording_published_at", {
      withTimezone: true,
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("portal_sessions_schedule_idx").on(
      table.sessionDate,
      table.cityEn,
      table.titleEn,
    ),
  ],
);

export const participantsTable = pgTable(
  "portal_participants",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    language: text("language").notNull().default("en"),
    governorate: text("governorate"),
    approvalStatus: text("approval_status").notNull().default("approved"),
    verificationTokenHash: text("verification_token_hash"),
    verificationExpiresAt: timestamp("verification_expires_at", {
      withTimezone: true,
    }),
    verificationRequestedAt: timestamp("verification_requested_at", {
      withTimezone: true,
    }),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    accessTokenHash: text("access_token_hash"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("portal_participants_email_idx").on(table.email),
    uniqueIndex("portal_participants_verification_token_idx").on(
      table.verificationTokenHash,
    ),
    uniqueIndex("portal_participants_access_token_idx").on(table.accessTokenHash),
  ],
);

export const reminderDeliveriesTable = pgTable(
  "portal_reminder_deliveries",
  {
    id: serial("id").primaryKey(),
    sessionId: integer("session_id")
      .notNull()
      .references(() => sessionsTable.id, { onDelete: "cascade" }),
    participantId: integer("participant_id")
      .$type<number | null>()
      .references(() => participantsTable.id, { onDelete: "cascade" }),
    recipientEmail: text("recipient_email"),
    recipientIsGroup: boolean("recipient_is_group").notNull().default(false),
    scheduleKey: text("schedule_key").notNull(),
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }).notNull(),
    status: text("status").notNull().default("pending"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    errorMessage: text("error_message"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("portal_reminder_delivery_schedule_idx").on(
      table.sessionId,
      table.participantId,
      table.scheduleKey,
    ),
    uniqueIndex("portal_reminder_delivery_recipient_idx").on(
      table.sessionId,
      table.recipientEmail,
      table.scheduleKey,
    ),
  ],
);

export const announcementSendsTable = pgTable("portal_announcement_sends", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id")
    .notNull()
    .references(() => sessionsTable.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const announcementDeliveriesTable = pgTable(
  "portal_announcement_deliveries",
  {
    id: serial("id").primaryKey(),
    sendId: integer("send_id")
      .notNull()
      .references(() => announcementSendsTable.id, { onDelete: "cascade" }),
    participantId: integer("participant_id").references(
      () => participantsTable.id,
      { onDelete: "set null" },
    ),
    name: text("name"),
    email: text("email").notNull(),
    status: text("status").notNull().default("pending"),
    errorMessage: text("error_message"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
);

export const viewingTable = pgTable(
  "portal_viewing",
  {
    id: serial("id").primaryKey(),
    sessionId: integer("session_id")
      .notNull()
      .references(() => sessionsTable.id, { onDelete: "cascade" }),
    participantId: integer("participant_id")
      .notNull()
      .references(() => participantsTable.id, { onDelete: "cascade" }),
    watchedSeconds: integer("watched_seconds").notNull().default(0),
    lastWatchedAt: timestamp("last_watched_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("portal_viewing_session_participant_idx").on(
      table.sessionId,
      table.participantId,
    ),
  ],
);

export const gmailConnectionsTable = pgTable("portal_gmail_connections", {
  id: integer("id").primaryKey().default(1),
  mailboxEmail: text("mailbox_email").notNull(),
  encryptedRefreshToken: text("encrypted_refresh_token").notNull(),
  connectedAt: timestamp("connected_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const gmailOAuthStatesTable = pgTable("portal_gmail_oauth_states", {
  stateHash: text("state_hash").primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const portalAdminEmailSettingsTable = pgTable(
  "portal_admin_email_settings",
  {
    id: integer("id").primaryKey().default(1),
    sharedCc: text("shared_cc").notNull().default(""),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
);

export const portalAdminCcPresetsTable = pgTable(
  "portal_admin_cc_presets",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    cc: text("cc").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("portal_admin_cc_presets_name_idx").on(sql`lower(${table.name})`),
  ],
);

export const portalAdminAccessTable = pgTable(
  "portal_admin_access",
  {
    email: text("email").primaryKey(),
    clerkInvitationId: text("clerk_invitation_id").notNull(),
    invitedByUserId: text("invited_by_user_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("portal_admin_access_invitation_idx").on(
      table.clerkInvitationId,
    ),
  ],
);

export const insertSessionSchema = createInsertSchema(sessionsTable).omit({
  id: true,
  createdAt: true,
});
export type InsertSession = z.infer<typeof insertSessionSchema>;
export type Session = typeof sessionsTable.$inferSelect;
export type Participant = typeof participantsTable.$inferSelect;
export type Viewing = typeof viewingTable.$inferSelect;
