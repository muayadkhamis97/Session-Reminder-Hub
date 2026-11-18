import { sql } from "drizzle-orm";
import {
  check,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { participantsTable } from "./session-portal";

export const emailGroupsTable = pgTable(
  "portal_email_groups",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("portal_email_groups_name_idx").on(sql`lower(${table.name})`),
  ],
);

export const emailGroupContactsTable = pgTable(
  "portal_email_group_contacts",
  {
    id: serial("id").primaryKey(),
    email: text("email").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("portal_email_group_contacts_email_idx").on(table.email),
  ],
);

export const emailGroupMembersTable = pgTable(
  "portal_email_group_members",
  {
    id: serial("id").primaryKey(),
    groupId: integer("group_id")
      .notNull()
      .references(() => emailGroupsTable.id, { onDelete: "cascade" }),
    participantId: integer("participant_id").references(
      () => participantsTable.id,
      { onDelete: "cascade" },
    ),
    contactId: integer("contact_id").references(
      () => emailGroupContactsTable.id,
      { onDelete: "cascade" },
    ),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      "portal_email_group_member_target_check",
      sql`(${table.participantId} IS NOT NULL AND ${table.contactId} IS NULL) OR (${table.participantId} IS NULL AND ${table.contactId} IS NOT NULL)`,
    ),
    uniqueIndex("portal_email_group_participant_idx").on(
      table.groupId,
      table.participantId,
    ),
    uniqueIndex("portal_email_group_contact_idx").on(
      table.groupId,
      table.contactId,
    ),
  ],
);

export const emailGroupSendsTable = pgTable(
  "portal_email_group_sends",
  {
    id: serial("id").primaryKey(),
    groupId: integer("group_id"),
    groupName: text("group_name").notNull(),
    subject: text("subject").notNull(),
    body: text("body"),
    cc: text("cc").notNull().default(""),
    total: integer("total").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("portal_email_group_sends_sent_at_idx").on(table.sentAt),
  ],
);

export const emailGroupSendRecipientsTable = pgTable(
  "portal_email_group_send_recipients",
  {
    id: serial("id").primaryKey(),
    sendId: integer("send_id")
      .notNull()
      .references(() => emailGroupSendsTable.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    status: text("status").notNull().default("pending"),
  },
  (table) => [
    check(
      "portal_email_group_send_recipient_status_check",
      sql`${table.status} IN ('pending', 'sent', 'failed')`,
    ),
    index("portal_email_group_send_recipients_send_id_idx").on(table.sendId),
  ],
);
