import { createInsertSchema } from "drizzle-zod";
import {
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { z } from "zod/v4";

export const sessionsTable = pgTable("portal_sessions", {
  id: serial("id").primaryKey(),
  titleEn: text("title_en").notNull(),
  titleAr: text("title_ar").notNull(),
  descriptionEn: text("description_en").notNull().default(""),
  descriptionAr: text("description_ar").notNull().default(""),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  recordingUrl: text("recording_url"),
  recordingPublishedAt: timestamp("recording_published_at", {
    withTimezone: true,
  }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const participantsTable = pgTable(
  "portal_participants",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    language: text("language").notNull().default("en"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [uniqueIndex("portal_participants_email_idx").on(table.email)],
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

export const insertSessionSchema = createInsertSchema(sessionsTable).omit({
  id: true,
  createdAt: true,
});
export type InsertSession = z.infer<typeof insertSessionSchema>;
export type Session = typeof sessionsTable.$inferSelect;
export type Participant = typeof participantsTable.$inferSelect;
export type Viewing = typeof viewingTable.$inferSelect;
