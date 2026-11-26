import {
  db,
  emailGroupContactsTable,
  emailGroupMembersTable,
  gmailConnectionsTable,
  participantsTable,
  reminderDeliveriesTable,
  sessionsTable,
} from "@workspace/db";
import { and, asc, count, eq, gt, inArray, isNotNull, lte, lt, notInArray, or, sql } from "drizzle-orm";
import { logger } from "./logger";
import {
  decryptRefreshToken,
  getGmailOAuthConfig,
  refreshGmailAccessToken,
  sendGmailMessage,
} from "./gmail";
import { buildBrandedEmailMessage } from "./branded-email";
import { sessionAudienceMatchSql } from "./governorate-access";
import { parseCcRecipients } from "./cc-recipients";

const POLL_INTERVAL_MS = 30_000;
const STALE_SEND_MS = 10 * 60 * 1000;
const SESSION_TIME_ZONE = "Asia/Damascus";
let workerStarted = false;
let pollRunning = false;

export async function getUpcomingReminderFailures(now = new Date()) {
  const failures = await db
    .select({
      sessionId: sessionsTable.id,
      titleEn: sessionsTable.titleEn,
      titleAr: sessionsTable.titleAr,
      startsAt: sessionsTable.startsAt,
      failedCount: count(),
    })
    .from(sessionsTable)
    .innerJoin(
      reminderDeliveriesTable,
      and(
        eq(reminderDeliveriesTable.sessionId, sessionsTable.id),
        eq(reminderDeliveriesTable.scheduleKey, sessionsTable.reminderScheduleKey),
      ),
    )
    .leftJoin(
      participantsTable,
      eq(reminderDeliveriesTable.participantId, participantsTable.id),
    )
    .where(
      and(
        eq(sessionsTable.reminderEnabled, true),
        isNotNull(sessionsTable.startsAt),
        gt(sessionsTable.startsAt, now),
        isNotNull(sessionsTable.reminderScheduleKey),
        eq(reminderDeliveriesTable.status, "failed"),
        or(
          eq(reminderDeliveriesTable.recipientIsGroup, true),
          and(
            eq(participantsTable.approvalStatus, "approved"),
            isNotNull(participantsTable.verifiedAt),
            sessionAudienceMatchSql(),
          ),
        ),
      ),
    )
    .groupBy(
      sessionsTable.id,
      sessionsTable.titleEn,
      sessionsTable.titleAr,
      sessionsTable.startsAt,
    )
    .orderBy(asc(sessionsTable.startsAt));

  return failures.flatMap((failure) =>
    failure.startsAt
      ? [{ ...failure, startsAt: failure.startsAt, failedCount: Number(failure.failedCount) }]
      : [],
  );
}

export function getSafeReminderFailureReason(error: unknown): string {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "";
  const normalized = message.toLowerCase();

  if (normalized.includes("server restart") || normalized.includes("did not finish")) {
    return "Delivery was interrupted by a server restart. You can retry it.";
  }
  if (normalized.includes("not configured")) {
    return "Gmail email is not configured. Ask a project owner to check the setup.";
  }
  if (normalized.includes("connect a gmail mailbox")) {
    return "Connect a Gmail mailbox before retrying.";
  }
  if (
    normalized.includes("reconnect") ||
    normalized.includes("saved gmail connection") ||
    normalized.includes("authorize") ||
    normalized.includes("refresh mailbox") ||
    normalized.includes("mailbox access")
  ) {
    return "Gmail access may have expired. Reconnect the mailbox and retry.";
  }
  if (normalized.includes("could not send")) {
    return "Gmail could not send this reminder. Check the connected mailbox and retry.";
  }
  return "Gmail could not send this reminder. Check the Gmail connection and retry.";
}

export function getReminderScheduleKey(
  startsAt: Date | null,
  leadMinutes: number,
): string | null {
  return startsAt ? `${startsAt.toISOString()}|${leadMinutes}` : null;
}

export function getReminderScheduledFor(
  startsAt: Date,
  leadMinutes: number,
): Date {
  return new Date(startsAt.getTime() - leadMinutes * 60_000);
}

export async function queueSessionReminderDeliveries(
  sessionId: number,
  scheduleKey: string,
  scheduledFor: Date,
): Promise<void> {
  const [session] = await db
    .select({
      reminderEmailGroupId: sessionsTable.reminderEmailGroupId,
      reminderEmailGroupIds: sessionsTable.reminderEmailGroupIds,
    })
    .from(sessionsTable)
    .where(eq(sessionsTable.id, sessionId))
    .limit(1);
  if (!session) return;

  const eligibleParticipants = await db
    .select({
      participantId: participantsTable.id,
      name: participantsTable.name,
      email: participantsTable.email,
      language: participantsTable.language,
    })
    .from(participantsTable)
    .innerJoin(sessionsTable, eq(sessionsTable.id, sessionId))
    .where(and(
      eq(participantsTable.approvalStatus, "approved"),
      isNotNull(participantsTable.verifiedAt),
      sessionAudienceMatchSql(),
    ));

  const reminderEmailGroupIds = session.reminderEmailGroupIds?.length
    ? session.reminderEmailGroupIds
    : session.reminderEmailGroupId == null
      ? []
      : [session.reminderEmailGroupId];
  const groupRecipients = reminderEmailGroupIds.length
    ? await db
        .select({
          participantId: emailGroupMembersTable.participantId,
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
        .where(inArray(emailGroupMembersTable.groupId, reminderEmailGroupIds))
    : [];

  const recipients = mergeReminderRecipients(
    eligibleParticipants,
    groupRecipients.map((member) => ({
      participantId: member.participantId,
      name: member.participantName,
      email: member.participantEmail ?? member.contactEmail,
      language: member.participantLanguage ?? "en",
    })),
  );
  const common = { sessionId, scheduleKey, scheduledFor };
  const participantRecipients = recipients.filter(
    (recipient) => recipient.participantId !== null,
  );
  const groupParticipantRecipients = participantRecipients.filter(
    (recipient) => recipient.recipientIsGroup,
  );
  const eligibleOnlyRecipients = participantRecipients.filter(
    (recipient) => !recipient.recipientIsGroup,
  );
  if (groupParticipantRecipients.length) {
    await db
      .insert(reminderDeliveriesTable)
      .values(
        groupParticipantRecipients.map((recipient) => ({
          ...common,
          participantId: recipient.participantId!,
          recipientEmail: recipient.email,
          recipientIsGroup: true,
        })),
      )
      .onConflictDoUpdate({
        target: [
          reminderDeliveriesTable.sessionId,
          reminderDeliveriesTable.participantId,
          reminderDeliveriesTable.scheduleKey,
        ],
        set: {
          recipientEmail: sql`excluded.recipient_email`,
          recipientIsGroup: true,
        },
      });
  }
  if (eligibleOnlyRecipients.length) {
    await db
      .insert(reminderDeliveriesTable)
      .values(
        eligibleOnlyRecipients.map((recipient) => ({
          ...common,
          participantId: recipient.participantId!,
          recipientEmail: recipient.email,
        })),
      )
      .onConflictDoUpdate({
        target: [
          reminderDeliveriesTable.sessionId,
          reminderDeliveriesTable.participantId,
          reminderDeliveriesTable.scheduleKey,
        ],
        set: {
          recipientEmail: sql`excluded.recipient_email`,
          recipientIsGroup: false,
        },
      });
  }
  const groupContactRecipients = recipients.filter(
    (recipient) => recipient.participantId === null,
  );
  if (groupContactRecipients.length) {
    await db
      .insert(reminderDeliveriesTable)
      .values(
        groupContactRecipients.map((recipient) => ({
          ...common,
          participantId: null,
          recipientEmail: recipient.email,
          recipientIsGroup: true,
        })),
      )
      .onConflictDoNothing();
  }
  const recipientEmails = recipients.map((recipient) => recipient.email);
  await db
    .delete(reminderDeliveriesTable)
    .where(
      and(
        eq(reminderDeliveriesTable.sessionId, sessionId),
        eq(reminderDeliveriesTable.scheduleKey, scheduleKey),
        eq(reminderDeliveriesTable.recipientIsGroup, true),
        inArray(reminderDeliveriesTable.status, ["pending", "failed"]),
        recipientEmails.length
          ? notInArray(reminderDeliveriesTable.recipientEmail, recipientEmails)
          : sql`true`,
      ),
    );
}

type ReminderRecipient = {
  participantId: number | null;
  name: string | null;
  email: string;
  language: string;
  recipientIsGroup: boolean;
};

function normalizeReminderEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function mergeReminderRecipients(
  eligibleParticipants: Array<{
    participantId: number;
    name: string;
    email: string;
    language: string;
  }>,
  groupRecipients: Array<{
    participantId: number | null;
    name: string | null;
    email: string | null;
    language: string;
  }>,
): ReminderRecipient[] {
  const recipients = new Map<string, ReminderRecipient>();
  for (const participant of eligibleParticipants) {
    const email = normalizeReminderEmail(participant.email);
    if (!email) continue;
    recipients.set(email, {
      participantId: participant.participantId,
      name: participant.name,
      email,
      language: participant.language,
      recipientIsGroup: false,
    });
  }
  for (const member of groupRecipients) {
    if (!member.email) continue;
    const email = normalizeReminderEmail(member.email);
    if (!email) continue;
    const existing = recipients.get(email);
    recipients.set(email, {
      participantId: existing?.participantId ?? member.participantId,
      name: existing?.name ?? member.name,
      email,
      language: existing?.language ?? member.language,
      recipientIsGroup: true,
    });
  }
  return [...recipients.values()];
}

export async function queueParticipantReminderDeliveries(
  participantId: number,
  schedules: Array<{
    sessionId: number;
    scheduleKey: string;
    scheduledFor: Date;
  }>,
): Promise<void> {
  if (!schedules.length) return;
  await db
    .insert(reminderDeliveriesTable)
    .values(
      schedules.map((schedule) => ({
        ...schedule,
        participantId,
      })),
    )
    .onConflictDoNothing();
}

export async function queueUpcomingParticipantReminderDeliveries(
  participantId: number,
  now = new Date(),
): Promise<void> {
  const schedules = await db
    .select({
      sessionId: sessionsTable.id,
      startsAt: sessionsTable.startsAt,
      leadMinutes: sessionsTable.reminderLeadMinutes,
      scheduleKey: sessionsTable.reminderScheduleKey,
    })
    .from(sessionsTable)
    .innerJoin(participantsTable, eq(participantsTable.id, participantId))
    .where(
      and(
        sessionAudienceMatchSql(),
        eq(sessionsTable.reminderEnabled, true),
        isNotNull(sessionsTable.startsAt),
        isNotNull(sessionsTable.reminderScheduleKey),
        gt(sessionsTable.startsAt, now),
      ),
    );
  await queueParticipantReminderDeliveries(
    participantId,
    schedules.flatMap((schedule) =>
      schedule.startsAt && schedule.scheduleKey
        ? [
            {
              sessionId: schedule.sessionId,
              scheduleKey: schedule.scheduleKey,
              scheduledFor: getReminderScheduledFor(
                schedule.startsAt,
                schedule.leadMinutes,
              ),
            },
          ]
        : [],
    ),
  );
}

export async function retryFailedSessionReminderDeliveries(
  session: Pick<
    typeof sessionsTable.$inferSelect,
    "id" | "titleEn" | "titleAr" | "startsAt" | "reminderScheduleKey" | "reminderCc" | "publicLinkEnabled"
  >,
  additionalCc: string[] = [],
): Promise<void> {
  const { id: sessionId, reminderScheduleKey: scheduleKey, startsAt } = session;
  if (!scheduleKey || !startsAt) return;

  const failedDeliveries = await db
    .select({
      id: reminderDeliveriesTable.id,
      participantId: reminderDeliveriesTable.participantId,
      recipientEmail: reminderDeliveriesTable.recipientEmail,
      participantEmail: participantsTable.email,
      name: participantsTable.name,
      language: participantsTable.language,
    })
    .from(reminderDeliveriesTable)
    .leftJoin(
      participantsTable,
      eq(reminderDeliveriesTable.participantId, participantsTable.id),
    )
    .innerJoin(sessionsTable, eq(reminderDeliveriesTable.sessionId, sessionsTable.id))
    .where(
      and(
        or(
          eq(reminderDeliveriesTable.recipientIsGroup, true),
          and(
            eq(participantsTable.approvalStatus, "approved"),
            isNotNull(participantsTable.verifiedAt),
            sessionAudienceMatchSql(),
          ),
        ),
        eq(reminderDeliveriesTable.sessionId, sessionId),
        eq(reminderDeliveriesTable.scheduleKey, scheduleKey),
        eq(reminderDeliveriesTable.status, "failed"),
      ),
    );
  if (!failedDeliveries.length) return;

  const openedForEmail = !session.publicLinkEnabled;
  if (openedForEmail) {
    await db
      .update(sessionsTable)
      .set({ publicLinkEnabled: true })
      .where(eq(sessionsTable.id, sessionId));
  }
  let successfulDeliveryCount = 0;
  let gmailCredentials: GmailCredentials;
  try {
    gmailCredentials = await getGmailCredentials();
  } catch (error) {
    const message = getSafeReminderFailureReason(error);
    await db
      .update(reminderDeliveriesTable)
      .set({ errorMessage: message })
      .where(
        and(
          eq(reminderDeliveriesTable.sessionId, sessionId),
          eq(reminderDeliveriesTable.scheduleKey, scheduleKey),
          eq(reminderDeliveriesTable.status, "failed"),
        ),
      );
    logger.warn(
      { sessionId, error: message },
      "Could not access Gmail to retry failed reminders",
    );
    if (openedForEmail) {
      await db
        .update(sessionsTable)
        .set({ publicLinkEnabled: false })
        .where(eq(sessionsTable.id, sessionId));
    }
    return;
  }

  for (const delivery of failedDeliveries) {
    const [claimed] = await db
      .update(reminderDeliveriesTable)
      .set({ status: "sending", errorMessage: null })
      .where(
        and(
          eq(reminderDeliveriesTable.id, delivery.id),
          eq(reminderDeliveriesTable.status, "failed"),
        ),
      )
      .returning({ id: reminderDeliveriesTable.id });
    if (!claimed) continue;

    try {
      await sendGmailMessage(
        gmailCredentials.accessToken,
        buildReminderMessage({
          name: delivery.name ?? "",
          email: delivery.recipientEmail ?? delivery.participantEmail ?? "",
          language: delivery.language ?? "en",
        }, {
          id: sessionId,
          titleEn: session.titleEn,
          titleAr: session.titleAr,
          startsAt,
        }, gmailCredentials.senderEmail, [
          ...parseCcRecipients(session.reminderCc),
          ...additionalCc,
        ]),
      );
      successfulDeliveryCount += 1;
      await db
        .update(reminderDeliveriesTable)
        .set({ status: "sent", sentAt: new Date(), errorMessage: null })
        .where(eq(reminderDeliveriesTable.id, delivery.id));
    } catch (error) {
      const message = getSafeReminderFailureReason(error);
      await db
        .update(reminderDeliveriesTable)
        .set({ status: "failed", errorMessage: message })
        .where(eq(reminderDeliveriesTable.id, delivery.id));
      logger.warn(
        { sessionId, participantId: delivery.participantId, error: message },
        "Could not retry scheduled participant reminder",
      );
    }
  }
  if (openedForEmail && successfulDeliveryCount === 0) {
    await db
      .update(sessionsTable)
      .set({ publicLinkEnabled: false })
      .where(eq(sessionsTable.id, sessionId));
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[char];
  });
}

function formatSessionDateTime(startsAt: Date, language: "en" | "ar"): string {
  return new Intl.DateTimeFormat(language === "ar" ? "ar" : "en", {
    dateStyle: "full",
    timeStyle: "short",
    timeZone: SESSION_TIME_ZONE,
  }).format(startsAt);
}

type GmailCredentials = { accessToken: string; senderEmail: string };

export function buildReminderMessage(
  participant: { name: string | null; email: string; language: string },
  session: { id: number; titleEn: string; titleAr: string; startsAt: Date },
  senderEmail: string,
  cc: string[] = [],
): string {
  const safeName = participant.name ? ` ${escapeHtml(participant.name)}` : "";
  const titleEn = escapeHtml(session.titleEn);
  const titleAr = escapeHtml(session.titleAr);
  const subject = `Session reminder / تذكير بالجلسة: ${session.titleEn} | ${session.titleAr}`;
  const body = `<p>Hello${safeName},</p>
    <p>This is a reminder for our upcoming session: <strong>${titleEn}</strong>.</p>
    <p>Session time: ${escapeHtml(formatSessionDateTime(session.startsAt, "en"))}</p>
    <hr style="border:0;border-top:1px solid #E7E4E1;margin:22px 0;">
    <div dir="rtl" style="text-align:center;">
      <p>مرحباً${safeName}،</p>
      <p>هذا تذكير بجلستنا القادمة: <strong>${titleAr}</strong>.</p>
      <p>موعد الجلسة: ${escapeHtml(formatSessionDateTime(session.startsAt, "ar"))}</p>
    </div>`;
  return buildBrandedEmailMessage(
    participant.email,
    subject,
    body,
    senderEmail,
    "both",
    cc,
  );
}

async function getGmailCredentials(): Promise<GmailCredentials> {
  const [connection] = await db.select().from(gmailConnectionsTable).limit(1);
  if (!connection)
    throw new Error("Connect a Gmail mailbox before scheduling reminders.");
  const config = getGmailOAuthConfig();
  const refreshToken = decryptRefreshToken(
    connection.encryptedRefreshToken,
    config.encryptionKey,
  );
  return {
    accessToken: await refreshGmailAccessToken(config, refreshToken),
    senderEmail: connection.mailboxEmail,
  };
}

export async function deliverDueReminders(): Promise<void> {
  const now = new Date();
  const sessions = await db
    .select()
    .from(sessionsTable)
    .where(
      and(
        eq(sessionsTable.reminderEnabled, true),
        isNotNull(sessionsTable.startsAt),
        gt(sessionsTable.startsAt, now),
      ),
    );
  const dueSchedules = sessions.flatMap((session) => {
    if (!session.startsAt || !session.reminderScheduleKey) return [];
    const scheduledFor = getReminderScheduledFor(
      session.startsAt,
      session.reminderLeadMinutes,
    );
    return scheduledFor <= now ? [{ session, scheduledFor }] : [];
  });
  if (!dueSchedules.length) return;

  let gmailCredentials: GmailCredentials;
  try {
    gmailCredentials = await getGmailCredentials();
  } catch (error) {
    const message = getSafeReminderFailureReason(error);
    for (const { session } of dueSchedules) {
      await db
        .update(reminderDeliveriesTable)
        .set({ status: "failed", errorMessage: message })
        .where(
          and(
            eq(reminderDeliveriesTable.sessionId, session.id),
            eq(
              reminderDeliveriesTable.scheduleKey,
              session.reminderScheduleKey!,
            ),
            eq(reminderDeliveriesTable.status, "pending"),
            lte(reminderDeliveriesTable.scheduledFor, now),
          ),
        );
    }
    logger.warn(
      { error: message },
      "Scheduled reminders could not access Gmail",
    );
    return;
  }

  for (const { session } of dueSchedules) {
    if (!session.startsAt || !session.reminderScheduleKey) continue;
    await queueSessionReminderDeliveries(
      session.id,
      session.reminderScheduleKey,
      getReminderScheduledFor(session.startsAt, session.reminderLeadMinutes),
    );
    const dueDeliveries = await db
      .select({
        id: reminderDeliveriesTable.id,
        participantId: reminderDeliveriesTable.participantId,
        recipientEmail: reminderDeliveriesTable.recipientEmail,
        participantEmail: participantsTable.email,
        name: participantsTable.name,
        language: participantsTable.language,
      })
      .from(reminderDeliveriesTable)
      .leftJoin(
        participantsTable,
        eq(reminderDeliveriesTable.participantId, participantsTable.id),
      )
      .innerJoin(sessionsTable, eq(reminderDeliveriesTable.sessionId, sessionsTable.id))
      .where(
        and(
          or(
            eq(reminderDeliveriesTable.recipientIsGroup, true),
            and(
              eq(participantsTable.approvalStatus, "approved"),
              isNotNull(participantsTable.verifiedAt),
              sessionAudienceMatchSql(),
            ),
          ),
          eq(reminderDeliveriesTable.sessionId, session.id),
          eq(reminderDeliveriesTable.scheduleKey, session.reminderScheduleKey),
          eq(reminderDeliveriesTable.status, "pending"),
          lte(reminderDeliveriesTable.scheduledFor, now),
        ),
      );

    const openedForEmail = dueDeliveries.length > 0 && !session.publicLinkEnabled;
    if (openedForEmail) {
      await db
        .update(sessionsTable)
        .set({ publicLinkEnabled: true })
        .where(eq(sessionsTable.id, session.id));
      session.publicLinkEnabled = true;
    }
    let successfulDeliveryCount = 0;
    for (const delivery of dueDeliveries) {
      const [claimed] = await db
        .update(reminderDeliveriesTable)
        .set({ status: "sending", errorMessage: null })
        .where(
          and(
            eq(reminderDeliveriesTable.id, delivery.id),
            eq(reminderDeliveriesTable.status, "pending"),
          ),
        )
        .returning({ id: reminderDeliveriesTable.id });
      if (!claimed) continue;

      try {
        await sendGmailMessage(
          gmailCredentials.accessToken,
          buildReminderMessage({
            name: delivery.name ?? "",
            email: delivery.recipientEmail ?? delivery.participantEmail ?? "",
            language: delivery.language ?? "en",
          }, {
            id: session.id,
            titleEn: session.titleEn,
            titleAr: session.titleAr,
            startsAt: session.startsAt,
          }, gmailCredentials.senderEmail, parseCcRecipients(session.reminderCc)),
        );
        successfulDeliveryCount += 1;
        await db
          .update(reminderDeliveriesTable)
          .set({ status: "sent", sentAt: new Date(), errorMessage: null })
          .where(eq(reminderDeliveriesTable.id, delivery.id));
      } catch (error) {
        const message = getSafeReminderFailureReason(error);
        await db
          .update(reminderDeliveriesTable)
          .set({ status: "failed", errorMessage: message })
          .where(eq(reminderDeliveriesTable.id, delivery.id));
        logger.warn(
          {
            sessionId: session.id,
            participantId: delivery.participantId,
            error: message,
          },
          "Could not send scheduled participant reminder",
        );
      }
    }
    if (openedForEmail && successfulDeliveryCount === 0) {
      await db
        .update(sessionsTable)
        .set({ publicLinkEnabled: false })
        .where(eq(sessionsTable.id, session.id));
      session.publicLinkEnabled = false;
    }
  }
}

async function pollScheduledReminders(): Promise<void> {
  if (pollRunning) return;
  pollRunning = true;
  try {
    await deliverDueReminders();
  } catch (error) {
    logger.error(
      {
        error:
          error instanceof Error ? error.message : "Unknown scheduler error",
      },
      "Scheduled reminder processing failed",
    );
  } finally {
    pollRunning = false;
  }
}

export function startScheduledReminderWorker(): void {
  if (workerStarted) return;
  workerStarted = true;
  void recoverStaleReminderDeliveries().then(() => {
    void pollScheduledReminders();
    const timer = setInterval(
      () => void pollScheduledReminders(),
      POLL_INTERVAL_MS,
    );
    timer.unref();
  });
}

export async function recoverStaleReminderDeliveries(
  now = new Date(),
): Promise<void> {
  const staleBefore = new Date(now.getTime() - STALE_SEND_MS);
  try {
    await db
      .update(reminderDeliveriesTable)
      .set({
        status: "failed",
        errorMessage: getSafeReminderFailureReason(
          "Delivery did not finish before the server restarted.",
        ),
      })
      .where(
        and(
          eq(reminderDeliveriesTable.status, "sending"),
          lt(reminderDeliveriesTable.updatedAt, staleBefore),
        ),
      );
  } catch (error) {
    logger.error(
      {
        error:
          error instanceof Error ? error.message : "Unknown database error",
      },
      "Could not recover interrupted scheduled reminders",
    );
  }
}
