import {
  AddAdminEmailGroupMemberBody,
  AddAdminEmailGroupMemberParams,
  AddAdminEmailGroupMemberResponse,
  BulkAddAdminEmailGroupMembersBody,
  BulkAddAdminEmailGroupMembersParams,
  BulkAddAdminEmailGroupMembersResponse,
  CreateAdminEmailGroupBody,
  CreateAdminEmailGroupResponse,
  DeleteAdminEmailGroupParams,
  GetAdminEmailGroupParams,
  GetAdminEmailGroupResponse,
  GetAdminEmailGroupSendParams,
  GetAdminEmailGroupSendResponse,
  ListAdminEmailGroupsResponse,
  ListAdminEmailGroupSendsResponse,
  RemoveAdminEmailGroupMemberParams,
  RemoveAdminEmailGroupMemberResponse,
  RetryAdminEmailGroupSendParams,
  RetryAdminEmailGroupSendResponse,
  SendAdminEmailGroupBody,
  SendAdminEmailGroupParams,
  SendAdminEmailGroupResponse,
  UpdateAdminEmailGroupBody,
  UpdateAdminEmailGroupParams,
  UpdateAdminEmailGroupResponse,
} from "@workspace/api-zod";
import {
  db,
  emailGroupContactsTable,
  emailGroupMembersTable,
  emailGroupSendRecipientsTable,
  emailGroupSendsTable,
  emailGroupsTable,
  gmailConnectionsTable,
  participantsTable,
  sessionsTable,
} from "@workspace/db";
import { and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  buildBrandedEmailMessage,
  buildPlainTextEmailHtml,
} from "../lib/branded-email";
import {
  decryptRefreshToken,
  getGmailOAuthConfig,
  GmailSetupError,
  refreshGmailAccessToken,
  sendGmailMessage,
} from "../lib/gmail";
import { requirePortalAdmin } from "../middlewares/requirePortalAdmin";
import { parseCcRecipients } from "../lib/cc-recipients";

const router: IRouter = Router();

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function normalizeGroupName(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "23505"
  );
}

function buildEmail(
  recipient: string,
  subject: string,
  body: string,
  senderEmail: string,
  cc: string[],
): string {
  const html = buildPlainTextEmailHtml(body);
  const language = /[\u0600-\u06ff]/i.test(`${subject}\n${body}`) ? "ar" : "en";
  return buildBrandedEmailMessage(recipient, subject, html, senderEmail, language, cc);
}

async function getGroupSummary(id: number) {
  const [summary] = await db
    .select({
      id: emailGroupsTable.id,
      name: emailGroupsTable.name,
      createdAt: emailGroupsTable.createdAt,
      memberCount: count(emailGroupMembersTable.id),
    })
    .from(emailGroupsTable)
    .leftJoin(
      emailGroupMembersTable,
      eq(emailGroupMembersTable.groupId, emailGroupsTable.id),
    )
    .where(eq(emailGroupsTable.id, id))
    .groupBy(emailGroupsTable.id);
  return summary;
}

async function getGroupMembers(id: number) {
  const rows = await db
    .select({
      id: emailGroupMembersTable.id,
      participantId: emailGroupMembersTable.participantId,
      contactId: emailGroupMembersTable.contactId,
      participantName: participantsTable.name,
      participantEmail: participantsTable.email,
      participantLanguage: participantsTable.language,
      contactEmail: emailGroupContactsTable.email,
    })
    .from(emailGroupMembersTable)
    .leftJoin(
      participantsTable,
      eq(emailGroupMembersTable.participantId, participantsTable.id),
    )
    .leftJoin(
      emailGroupContactsTable,
      eq(emailGroupMembersTable.contactId, emailGroupContactsTable.id),
    )
    .where(eq(emailGroupMembersTable.groupId, id))
    .orderBy(asc(emailGroupMembersTable.id));

  return rows.flatMap((row) => {
    const email = row.participantEmail ?? row.contactEmail;
    if (!email) return [];
    const isParticipant = row.participantId !== null;
    return [{
      id: row.id,
      source: isParticipant ? "participant" as const : "manual" as const,
      participantId: row.participantId,
      contactId: row.contactId,
      name: row.participantName,
      email,
      language:
        row.participantLanguage === "ar" || row.participantLanguage === "en"
          ? row.participantLanguage
          : null,
    }];
  });
}

async function addGroupMember(
  groupId: number,
  participantId: number | null,
  contactId: number | null,
) {
  const [member] = await db
    .insert(emailGroupMembersTable)
    .values({ groupId, participantId, contactId })
    .onConflictDoNothing()
    .returning({ id: emailGroupMembersTable.id });
  return member;
}

function parseGroupMember(row: {
  id: number;
  participantId: number | null;
  contactId: number | null;
  name: string | null;
  email: string;
  language: string | null;
}) {
  return AddAdminEmailGroupMemberResponse.parse({
    ...row,
    source: row.participantId !== null ? "participant" : "manual",
    language: row.language === "ar" || row.language === "en" ? row.language : null,
  });
}

router.get(
  "/admin/email-groups",
  requirePortalAdmin,
  async (_req, res): Promise<void> => {
    const groups = await db
      .select({
        id: emailGroupsTable.id,
        name: emailGroupsTable.name,
        createdAt: emailGroupsTable.createdAt,
        memberCount: count(emailGroupMembersTable.id),
      })
      .from(emailGroupsTable)
      .leftJoin(
        emailGroupMembersTable,
        eq(emailGroupMembersTable.groupId, emailGroupsTable.id),
      )
      .groupBy(emailGroupsTable.id)
      .orderBy(asc(emailGroupsTable.name));

    res.json(ListAdminEmailGroupsResponse.parse(groups));
  },
);

router.post(
  "/admin/email-groups",
  requirePortalAdmin,
  async (req, res): Promise<void> => {
    const parsed = CreateAdminEmailGroupBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const name = normalizeGroupName(parsed.data.name);
    if (!name) {
      res.status(400).json({ error: "Enter a group name." });
      return;
    }

    try {
      const [group] = await db
        .insert(emailGroupsTable)
        .values({ name })
        .returning({ id: emailGroupsTable.id });
      const summary = await getGroupSummary(group.id);
      if (!summary) {
        res.status(500).json({ error: "The email group could not be created." });
        return;
      }
      res.status(201).json(CreateAdminEmailGroupResponse.parse(summary));
    } catch (error) {
      if (isUniqueViolation(error)) {
        res.status(409).json({ error: "A group with this name already exists." });
        return;
      }
      throw error;
    }
  },
);

router.get(
  "/admin/email-groups/:id",
  requirePortalAdmin,
  async (req, res): Promise<void> => {
    const params = GetAdminEmailGroupParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const group = await getGroupSummary(params.data.id);
    if (!group) {
      res.status(404).json({ error: "Email group not found." });
      return;
    }
    res.json(
      GetAdminEmailGroupResponse.parse({
        group,
        members: await getGroupMembers(params.data.id),
      }),
    );
  },
);

router.patch(
  "/admin/email-groups/:id",
  requirePortalAdmin,
  async (req, res): Promise<void> => {
    const params = UpdateAdminEmailGroupParams.safeParse(req.params);
    const parsed = UpdateAdminEmailGroupBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const name = normalizeGroupName(parsed.data.name);
    if (!name) {
      res.status(400).json({ error: "Enter a group name." });
      return;
    }

    try {
      const [updated] = await db
        .update(emailGroupsTable)
        .set({ name })
        .where(eq(emailGroupsTable.id, params.data.id))
        .returning({ id: emailGroupsTable.id });
      if (!updated) {
        res.status(404).json({ error: "Email group not found." });
        return;
      }
      const summary = await getGroupSummary(updated.id);
      if (!summary) {
        res.status(404).json({ error: "Email group not found." });
        return;
      }
      res.json(UpdateAdminEmailGroupResponse.parse(summary));
    } catch (error) {
      if (isUniqueViolation(error)) {
        res.status(409).json({ error: "A group with this name already exists." });
        return;
      }
      throw error;
    }
  },
);

router.delete(
  "/admin/email-groups/:id",
  requirePortalAdmin,
  async (req, res): Promise<void> => {
    const params = DeleteAdminEmailGroupParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const deleted = await db.transaction(async (tx) => {
      const [group] = await tx
        .delete(emailGroupsTable)
        .where(eq(emailGroupsTable.id, params.data.id))
        .returning({ id: emailGroupsTable.id });
      if (group) {
        await tx
          .update(sessionsTable)
          .set({ reminderEmailGroupId: null })
          .where(eq(sessionsTable.reminderEmailGroupId, params.data.id));
      }
      return group;
    });
    if (!deleted) {
      res.status(404).json({ error: "Email group not found." });
      return;
    }
    res.sendStatus(204);
  },
);

router.post(
  "/admin/email-groups/:id/members",
  requirePortalAdmin,
  async (req, res): Promise<void> => {
    const params = AddAdminEmailGroupMemberParams.safeParse(req.params);
    const parsed = AddAdminEmailGroupMemberBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }

    const hasParticipant = parsed.data.participantId != null;
    const hasEmail = parsed.data.email != null;
    if (hasParticipant === hasEmail) {
      res.status(400).json({ error: "Select a participant or enter an email." });
      return;
    }
    const [group] = await db
      .select({ id: emailGroupsTable.id })
      .from(emailGroupsTable)
      .where(eq(emailGroupsTable.id, params.data.id))
      .limit(1);
    if (!group) {
      res.status(404).json({ error: "Email group not found." });
      return;
    }

    let participant: {
      id: number;
      name: string;
      email: string;
      language: string;
    } | undefined;
    let contactId: number | null = null;

    if (hasParticipant) {
      [participant] = await db
        .select({
          id: participantsTable.id,
          name: participantsTable.name,
          email: participantsTable.email,
          language: participantsTable.language,
        })
        .from(participantsTable)
        .where(eq(participantsTable.id, parsed.data.participantId!))
        .limit(1);
      if (!participant) {
        res.status(404).json({ error: "Participant not found." });
        return;
      }
    } else {
      const email = normalizeEmail(parsed.data.email!);
      [participant] = await db
        .select({
          id: participantsTable.id,
          name: participantsTable.name,
          email: participantsTable.email,
          language: participantsTable.language,
        })
        .from(participantsTable)
        .where(eq(participantsTable.email, email))
        .limit(1);

      if (!participant) {
        const [insertedContact] = await db
          .insert(emailGroupContactsTable)
          .values({ email })
          .onConflictDoNothing({ target: emailGroupContactsTable.email })
          .returning({ id: emailGroupContactsTable.id });
        if (insertedContact) {
          contactId = insertedContact.id;
        } else {
          const [existingContact] = await db
            .select({ id: emailGroupContactsTable.id })
            .from(emailGroupContactsTable)
            .where(eq(emailGroupContactsTable.email, email))
            .limit(1);
          if (!existingContact) {
            res.status(500).json({ error: "The email contact could not be saved." });
            return;
          }
          contactId = existingContact.id;
        }
      }
    }

    const email = participant?.email ?? normalizeEmail(parsed.data.email!);
    const existingRows = await db
      .select({
        participantEmail: participantsTable.email,
        contactEmail: emailGroupContactsTable.email,
      })
      .from(emailGroupMembersTable)
      .leftJoin(
        participantsTable,
        eq(emailGroupMembersTable.participantId, participantsTable.id),
      )
      .leftJoin(
        emailGroupContactsTable,
        eq(emailGroupMembersTable.contactId, emailGroupContactsTable.id),
      )
      .where(eq(emailGroupMembersTable.groupId, params.data.id));
    if (
      existingRows.some(
        (row) =>
          normalizeEmail(row.participantEmail ?? row.contactEmail ?? "") ===
          normalizeEmail(email),
      )
    ) {
      res.status(409).json({ error: "This recipient is already in the group." });
      return;
    }

    const member = await addGroupMember(
      params.data.id,
      participant?.id ?? null,
      contactId,
    );
    if (!member) {
      res.status(409).json({ error: "This recipient is already in the group." });
      return;
    }
    res.status(201).json(
      parseGroupMember({
        id: member.id,
        participantId: participant?.id ?? null,
        contactId,
        name: participant?.name ?? null,
        email,
        language: participant?.language ?? null,
      }),
    );
  },
);

router.post(
  "/admin/email-groups/:id/members/bulk",
  requirePortalAdmin,
  async (req, res): Promise<void> => {
    const params = BulkAddAdminEmailGroupMembersParams.safeParse(req.params);
    const parsed = BulkAddAdminEmailGroupMembersBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }

    const emails = [...new Set(parsed.data.emails.map(normalizeEmail))];
    const result = await db.transaction(async (tx) => {
      const [group] = await tx
        .select({ id: emailGroupsTable.id })
        .from(emailGroupsTable)
        .where(eq(emailGroupsTable.id, params.data.id))
        .limit(1);
      if (!group) return null;

      const existingRows = await tx
        .select({
          participantEmail: participantsTable.email,
          contactEmail: emailGroupContactsTable.email,
        })
        .from(emailGroupMembersTable)
        .leftJoin(
          participantsTable,
          eq(emailGroupMembersTable.participantId, participantsTable.id),
        )
        .leftJoin(
          emailGroupContactsTable,
          eq(emailGroupMembersTable.contactId, emailGroupContactsTable.id),
        )
        .where(eq(emailGroupMembersTable.groupId, params.data.id));
      const existingEmails = new Set(
        existingRows.map((row) =>
          normalizeEmail(row.participantEmail ?? row.contactEmail ?? ""),
        ),
      );
      const participantRows = await tx
        .select({
          id: participantsTable.id,
          name: participantsTable.name,
          email: participantsTable.email,
          language: participantsTable.language,
        })
        .from(participantsTable)
        .where(
          inArray(sql<string>`lower(${participantsTable.email})`, emails),
        );
      const participantsByEmail = new Map(
        participantRows.map((participant) => [
          normalizeEmail(participant.email),
          participant,
        ]),
      );
      const addedMembers: Array<ReturnType<typeof parseGroupMember>> = [];
      const alreadyPresent: string[] = [];

      for (const email of emails) {
        if (existingEmails.has(email)) {
          alreadyPresent.push(email);
          continue;
        }

        const participant = participantsByEmail.get(email);
        let contactId: number | null = null;
        if (!participant) {
          const [insertedContact] = await tx
            .insert(emailGroupContactsTable)
            .values({ email })
            .onConflictDoNothing({ target: emailGroupContactsTable.email })
            .returning({ id: emailGroupContactsTable.id });
          if (insertedContact) {
            contactId = insertedContact.id;
          } else {
            const [existingContact] = await tx
              .select({ id: emailGroupContactsTable.id })
              .from(emailGroupContactsTable)
              .where(eq(emailGroupContactsTable.email, email))
              .limit(1);
            if (!existingContact) {
              throw new Error("The email contact could not be saved.");
            }
            contactId = existingContact.id;
          }
        }

        const [member] = await tx
          .insert(emailGroupMembersTable)
          .values({
            groupId: params.data.id,
            participantId: participant?.id ?? null,
            contactId,
          })
          .onConflictDoNothing()
          .returning({ id: emailGroupMembersTable.id });
        if (!member) {
          alreadyPresent.push(email);
          continue;
        }

        existingEmails.add(email);
        addedMembers.push(parseGroupMember({
          id: member.id,
          participantId: participant?.id ?? null,
          contactId,
          name: participant?.name ?? null,
          email: participant?.email ?? email,
          language: participant?.language ?? null,
        }));
      }

      return { addedMembers, alreadyPresent };
    });

    if (!result) {
      res.status(404).json({ error: "Email group not found." });
      return;
    }

    res.json(BulkAddAdminEmailGroupMembersResponse.parse(result));
  },
);

router.delete(
  "/admin/email-groups/:id/members/:memberId",
  requirePortalAdmin,
  async (req, res): Promise<void> => {
    const params = RemoveAdminEmailGroupMemberParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const [removed] = await db
      .delete(emailGroupMembersTable)
      .where(
        and(
          eq(emailGroupMembersTable.groupId, params.data.id),
          eq(emailGroupMembersTable.id, params.data.memberId),
        ),
      )
      .returning({ id: emailGroupMembersTable.id });
    if (!removed) {
      res.status(404).json({ error: "Email group member not found." });
      return;
    }
    RemoveAdminEmailGroupMemberResponse.parse(undefined);
    res.sendStatus(204);
  },
);

router.post(
  "/admin/email-groups/:id/send",
  requirePortalAdmin,
  async (req, res): Promise<void> => {
    const params = SendAdminEmailGroupParams.safeParse(req.params);
    const parsed = SendAdminEmailGroupBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    let cc: string[];
    try {
      cc = parseCcRecipients(parsed.data.cc);
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : "Invalid CC address." });
      return;
    }
    if (!parsed.data.subject.trim() || !parsed.data.body.trim()) {
      res.status(400).json({ error: "Enter a subject and message." });
      return;
    }

    const [group] = await db
      .select({ id: emailGroupsTable.id, name: emailGroupsTable.name })
      .from(emailGroupsTable)
      .where(eq(emailGroupsTable.id, params.data.id))
      .limit(1);
    if (!group) {
      res.status(404).json({ error: "Email group not found." });
      return;
    }

    const rows = await db
      .select({
        id: emailGroupMembersTable.id,
        participantEmail: participantsTable.email,
        contactEmail: emailGroupContactsTable.email,
      })
      .from(emailGroupMembersTable)
      .leftJoin(
        participantsTable,
        eq(emailGroupMembersTable.participantId, participantsTable.id),
      )
      .leftJoin(
        emailGroupContactsTable,
        eq(emailGroupMembersTable.contactId, emailGroupContactsTable.id),
      )
      .where(eq(emailGroupMembersTable.groupId, params.data.id));

    const recipients = new Map<string, { email: string; memberId: number }>();
    for (const row of rows) {
      const email = row.participantEmail ?? row.contactEmail;
      if (email) {
        recipients.set(normalizeEmail(email), {
          email: normalizeEmail(email),
          memberId: row.id,
        });
      }
    }
    if (recipients.size === 0) {
      res.status(400).json({ error: "Add at least one recipient before sending." });
      return;
    }

    const [gmailConnection] = await db
      .select()
      .from(gmailConnectionsTable)
      .limit(1);
    if (!gmailConnection) {
      res.status(409).json({
        error: "Connect a Gmail mailbox in email settings before sending.",
      });
      return;
    }

    let accessToken: string;
    try {
      const config = getGmailOAuthConfig();
      const refreshToken = decryptRefreshToken(
        gmailConnection.encryptedRefreshToken,
        config.encryptionKey,
      );
      accessToken = await refreshGmailAccessToken(config, refreshToken);
    } catch (error) {
      res
        .status(error instanceof GmailSetupError ? 503 : 502)
        .json({
          error:
            error instanceof Error
              ? error.message
              : "Gmail could not authorize the mailbox.",
        });
      return;
    }

    const sendRecord = await db.transaction(async (tx) => {
      const [createdSend] = await tx
        .insert(emailGroupSendsTable)
        .values({
          groupId: group.id,
          groupName: group.name,
          subject: parsed.data.subject.trim(),
          body: parsed.data.body,
          cc: cc.join(", "),
          total: recipients.size,
        })
        .returning({ id: emailGroupSendsTable.id });
      const createdRecipients = await tx
        .insert(emailGroupSendRecipientsTable)
        .values(
          [...recipients.values()].map((recipient) => ({
            sendId: createdSend.id,
            email: recipient.email,
            status: "pending",
          })),
        )
        .returning({
          id: emailGroupSendRecipientsTable.id,
          email: emailGroupSendRecipientsTable.email,
        });
      return {
        id: createdSend.id,
        recipientIds: new Map(
          createdRecipients.map((recipient) => [recipient.email, recipient.id]),
        ),
      };
    });

    let sent = 0;
    let failed = 0;
    const recipientResults: Array<{ email: string; status: "sent" | "failed" }> = [];
    for (const recipient of recipients.values()) {
      let status: "sent" | "failed";
      try {
        await sendGmailMessage(
          accessToken,
          buildEmail(
            recipient.email,
            parsed.data.subject.trim(),
            parsed.data.body,
            gmailConnection.mailboxEmail,
            cc,
          ),
        );
        sent += 1;
        status = "sent";
      } catch (error) {
        failed += 1;
        status = "failed";
        req.log.warn(
          {
            groupId: params.data.id,
            memberId: recipient.memberId,
            error: error instanceof Error ? error.message : "Unknown Gmail error",
          },
          "Could not send custom email to group recipient",
        );
      }
      recipientResults.push({ email: recipient.email, status });
      const deliveryId = sendRecord.recipientIds.get(recipient.email);
      if (deliveryId === undefined) {
        throw new Error("The group email delivery record could not be found.");
      }
      await db
        .update(emailGroupSendRecipientsTable)
        .set({ status })
        .where(eq(emailGroupSendRecipientsTable.id, deliveryId));
    }

    res.json(
      SendAdminEmailGroupResponse.parse({
        sendId: sendRecord.id,
        total: recipients.size,
        sent,
        failed,
        recipients: recipientResults,
      }),
    );
  },
);

router.get(
  "/admin/email-group-sends",
  requirePortalAdmin,
  async (_req, res): Promise<void> => {
    const sends = await db
      .select({
        id: emailGroupSendsTable.id,
        groupId: emailGroupSendsTable.groupId,
        groupName: emailGroupSendsTable.groupName,
        subject: emailGroupSendsTable.subject,
        sentAt: emailGroupSendsTable.sentAt,
        total: emailGroupSendsTable.total,
        sent: sql<number>`count(${emailGroupSendRecipientsTable.id}) FILTER (WHERE ${emailGroupSendRecipientsTable.status} = 'sent')::int`,
        failed: sql<number>`count(${emailGroupSendRecipientsTable.id}) FILTER (WHERE ${emailGroupSendRecipientsTable.status} = 'failed')::int`,
        pending: sql<number>`count(${emailGroupSendRecipientsTable.id}) FILTER (WHERE ${emailGroupSendRecipientsTable.status} = 'pending')::int`,
      })
      .from(emailGroupSendsTable)
      .leftJoin(
        emailGroupSendRecipientsTable,
        eq(emailGroupSendRecipientsTable.sendId, emailGroupSendsTable.id),
      )
      .groupBy(emailGroupSendsTable.id)
      .orderBy(desc(emailGroupSendsTable.sentAt), desc(emailGroupSendsTable.id));

    res.json(ListAdminEmailGroupSendsResponse.parse(sends));
  },
);

router.post(
  "/admin/email-group-sends/:id/retry",
  requirePortalAdmin,
  async (req, res): Promise<void> => {
    const params = RetryAdminEmailGroupSendParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }

    const [send] = await db
      .select({
        id: emailGroupSendsTable.id,
        subject: emailGroupSendsTable.subject,
        body: emailGroupSendsTable.body,
        cc: emailGroupSendsTable.cc,
        total: emailGroupSendsTable.total,
      })
      .from(emailGroupSendsTable)
      .where(eq(emailGroupSendsTable.id, params.data.id))
      .limit(1);
    if (!send) {
      res.status(404).json({ error: "Group email send not found." });
      return;
    }
    if (send.body === null) {
      res.status(409).json({
        error: "This older send does not have saved message content and cannot be retried.",
      });
      return;
    }

    let cc: string[];
    try {
      cc = parseCcRecipients(send.cc);
    } catch (error) {
      res.status(409).json({
        error: error instanceof Error ? error.message : "The saved CC addresses are invalid.",
      });
      return;
    }

    const [gmailConnection] = await db
      .select()
      .from(gmailConnectionsTable)
      .limit(1);
    if (!gmailConnection) {
      res.status(409).json({
        error: "Connect a Gmail mailbox in email settings before retrying.",
      });
      return;
    }

    let accessToken: string;
    try {
      const config = getGmailOAuthConfig();
      const refreshToken = decryptRefreshToken(
        gmailConnection.encryptedRefreshToken,
        config.encryptionKey,
      );
      accessToken = await refreshGmailAccessToken(config, refreshToken);
    } catch (error) {
      res
        .status(error instanceof GmailSetupError ? 503 : 502)
        .json({
          error:
            error instanceof Error
              ? error.message
              : "Gmail could not authorize the mailbox.",
        });
      return;
    }

    const claimedRecipients = await db
      .update(emailGroupSendRecipientsTable)
      .set({ status: "pending" })
      .where(
        and(
          eq(emailGroupSendRecipientsTable.sendId, send.id),
          eq(emailGroupSendRecipientsTable.status, "failed"),
        ),
      )
      .returning({
        id: emailGroupSendRecipientsTable.id,
        email: emailGroupSendRecipientsTable.email,
      });
    if (claimedRecipients.length === 0) {
      res.status(409).json({ error: "This group send has no failed recipients to retry." });
      return;
    }

    for (const recipient of claimedRecipients) {
      let status: "sent" | "failed";
      try {
        await sendGmailMessage(
          accessToken,
          buildEmail(
            recipient.email,
            send.subject,
            send.body,
            gmailConnection.mailboxEmail,
            cc,
          ),
        );
        status = "sent";
      } catch (error) {
        status = "failed";
        req.log.warn(
          {
            sendId: send.id,
            recipientId: recipient.id,
            error: error instanceof Error ? error.message : "Unknown Gmail error",
          },
          "Could not retry custom email to group recipient",
        );
      }
      await db
        .update(emailGroupSendRecipientsTable)
        .set({ status })
        .where(eq(emailGroupSendRecipientsTable.id, recipient.id));
    }

    const recipients = await db
      .select({
        email: emailGroupSendRecipientsTable.email,
        status: emailGroupSendRecipientsTable.status,
      })
      .from(emailGroupSendRecipientsTable)
      .where(eq(emailGroupSendRecipientsTable.sendId, send.id))
      .orderBy(asc(emailGroupSendRecipientsTable.id));
    const sent = recipients.filter((recipient) => recipient.status === "sent").length;
    const failed = recipients.filter((recipient) => recipient.status === "failed").length;

    res.json(
      RetryAdminEmailGroupSendResponse.parse({
        sendId: send.id,
        total: send.total,
        sent,
        failed,
        recipients,
      }),
    );
  },
);

router.get(
  "/admin/email-group-sends/:id",
  requirePortalAdmin,
  async (req, res): Promise<void> => {
    const params = GetAdminEmailGroupSendParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }

    const [send] = await db
      .select({
        id: emailGroupSendsTable.id,
        groupId: emailGroupSendsTable.groupId,
        groupName: emailGroupSendsTable.groupName,
        subject: emailGroupSendsTable.subject,
        body: emailGroupSendsTable.body,
        sentAt: emailGroupSendsTable.sentAt,
        total: emailGroupSendsTable.total,
      })
      .from(emailGroupSendsTable)
      .where(eq(emailGroupSendsTable.id, params.data.id))
      .limit(1);
    if (!send) {
      res.status(404).json({ error: "Group email send not found." });
      return;
    }

    const recipients = await db
      .select({
        email: emailGroupSendRecipientsTable.email,
        status: emailGroupSendRecipientsTable.status,
      })
      .from(emailGroupSendRecipientsTable)
      .where(eq(emailGroupSendRecipientsTable.sendId, send.id))
      .orderBy(asc(emailGroupSendRecipientsTable.id));
    const sent = recipients.filter((recipient) => recipient.status === "sent").length;
    const failed = recipients.filter((recipient) => recipient.status === "failed").length;
    const pending = recipients.filter((recipient) => recipient.status === "pending").length;

    res.json(
      GetAdminEmailGroupSendResponse.parse({
        ...send,
        sent,
        failed,
        pending,
        recipients,
      }),
    );
  },
);

export default router;
