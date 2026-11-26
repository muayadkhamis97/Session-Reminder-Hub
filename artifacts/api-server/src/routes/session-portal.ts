import { createHash, randomBytes } from "node:crypto";
import {
  clerkClient,
  getAuth,
} from "@clerk/express";
import {
  ApproveAdminParticipantBody,
  ApproveAdminParticipantParams,
  ApproveAdminParticipantResponse,
  RemovePortalParticipantParams,
  RemovePortalStaffParams,
  UpdateParticipantGovernorateBody,
  UpdateParticipantGovernorateParams,
  UpdateParticipantGovernorateResponse,
  ImportParticipantGovernoratesBody,
  ImportParticipantGovernoratesResponse,
  CreateSessionBody,
  CreateSessionResponse,
  DeleteSessionParams,
  GetAdminTeamAccessResponse,
  GetAdminOverviewResponse,
  GetAdminSessionAnnouncementRecipientCountQueryParams,
  GetAdminSessionAnnouncementRecipientCountResponse,
  GetAdminSessionAnnouncementStatusParams,
  GetAdminSessionAnnouncementStatusResponse,
  GetAdminAnnouncementFailedRecipientsParams,
  GetAdminAnnouncementFailedRecipientsResponse,
  GetAdminSharedCcResponse,
  ListAdminCcPresetsResponse,
  CreateAdminCcPresetBody,
  CreateAdminCcPresetResponse,
  UpdateAdminCcPresetParams,
  UpdateAdminCcPresetBody,
  UpdateAdminCcPresetResponse,
  DeleteAdminCcPresetParams,
  ListAdminReminderFailuresResponse,
  GetAdminSessionReminderStatusParams,
  GetAdminSessionReminderStatusResponse,
  RetryAdminSessionRemindersParams,
  RetryAdminSessionRemindersBody,
  GetSessionAnalyticsParams,
  GetSessionAnalyticsResponse,
  GetSessionParams,
  GetSessionResponse,
  InvitePortalAdminBody,
  InvitePortalAdminResponse,
  ListParticipantsResponse,
  VerifyParticipantAccessBody,
  VerifyParticipantAccessResponse,
  ListSessionsResponse,
  RecordViewingTimeBody,
  RecordViewingTimeParams,
  RecordViewingTimeResponse,
  RegisterParticipantBody,
  RegisterParticipantResponse,
  SendAnnouncementBody,
  SendAnnouncementResponse,
  UpdateSessionBody,
  UpdateSessionParams,
  UpdateSessionResponse,
  RetryPortalAdminInvitationBody,
  RetryPortalAdminInvitationResponse,
  UpdateAdminSharedCcBody,
  UpdateAdminSharedCcResponse,
  ResendParticipantVerificationBody,
  ResendParticipantVerificationResponse,
} from "@workspace/api-zod";
import {
  db,
  emailGroupContactsTable,
  emailGroupMembersTable,
  emailGroupsTable,
  gmailConnectionsTable,
  gmailOAuthStatesTable,
  portalAdminAccessTable,
  portalAdminCcPresetsTable,
  portalAdminEmailSettingsTable,
  participantsTable,
  reminderDeliveriesTable,
  announcementDeliveriesTable,
  announcementSendsTable,
  type Session as PortalSession,
  sessionsTable,
  viewingTable,
} from "@workspace/db";
import { and, asc, count, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import {
  Router,
  type IRouter,
  type NextFunction,
  type RequestHandler,
} from "express";
import {
  createGoogleAuthorizationUrl,
  createOAuthState,
  decryptRefreshToken,
  encryptRefreshToken,
  exchangeAuthorizationCode,
  getAuthorizedMailbox,
  getGmailOAuthConfig,
  GmailSetupError,
  hashOAuthState,
  refreshGmailAccessToken,
} from "../lib/gmail";
import {
  getReminderScheduleKey,
  getReminderScheduledFor,
  getUpcomingReminderFailures,
  queueUpcomingParticipantReminderDeliveries,
  queueSessionReminderDeliveries,
  retryFailedSessionReminderDeliveries,
  getSafeReminderFailureReason,
} from "../lib/scheduled-reminders";
import { sendBrandedEmail } from "../lib/branded-email";
import {
  canAccessTraining,
  sessionAudienceMatchSql,
} from "../lib/governorate-access";
import {
  getParticipantEmailGroupIds,
  hasSessionEmailGroupAccess,
  participantCanAccessSessionGroups,
} from "../lib/participant-session-access";
import { normalizeZoomUrl } from "../lib/zoom-links";
import { isParticipantZoomVisible } from "../lib/zoom-availability";
import { importWorkshopZoomLinks } from "../lib/import-workshop-zoom-links";
import { resolveParticipantGovernorateAssignments } from "../lib/participant-governorate-import";
import { formatCcRecipients, parseCcRecipients } from "../lib/cc-recipients";
import { requirePortalAdmin as requireAdmin } from "../middlewares/requirePortalAdmin";

const router: IRouter = Router();
const GMAIL_STATE_LIFETIME_MS = 10 * 60 * 1000;
const PARTICIPANT_VERIFICATION_LIFETIME_MS = 30 * 60 * 1000;
const PARTICIPANT_VERIFICATION_RESEND_MS = 60 * 1000;
const PARTICIPANT_REGISTRATION_ACKNOWLEDGEMENT =
  "Your request has been received. If approved, an access link will be emailed to this address.";
const PARTICIPANT_VERIFICATION_RESEND_ACKNOWLEDGEMENT =
  "If this address can receive another access link, it will be sent shortly.";

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function normalizeCcPresetName(name: string): string {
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

function isVerifiedEmail(user: Awaited<ReturnType<typeof clerkClient.users.getUser>>, email: string): boolean {
  return user.emailAddresses.some(
    (address) =>
      normalizeEmail(address.emailAddress) === email &&
      address.verification?.status === "verified",
  );
}

function getClerkErrorCode(error: unknown): string | null {
  if (!error || typeof error !== "object" || !("errors" in error)) return null;
  const errors = (error as { errors?: Array<{ code?: string }> }).errors;
  return errors?.[0]?.code ?? null;
}

type PortalInvitationStatus = "valid" | "expired" | "accepted" | "revoked";

async function getPortalInvitationStatus(
  invitationId: string,
): Promise<PortalInvitationStatus> {
  const invitations = await clerkClient.invitations.getInvitationList({
    query: invitationId,
    limit: 1,
  });
  const invitation = invitations.data.find((item) => item.id === invitationId);
  if (!invitation) return "revoked";
  if (invitation.status === "pending") return "valid";
  return invitation.status;
}

router.get("/admin/team", requireAdmin, async (req, res): Promise<void> => {
  const records = await db
    .select()
    .from(portalAdminAccessTable)
    .orderBy(asc(portalAdminAccessTable.email));
  const bootstrapEmail = process.env.PORTAL_ADMIN_EMAIL
    ? normalizeEmail(process.env.PORTAL_ADMIN_EMAIL)
    : null;
  const invitedEmails = records
    .map((record) => record.email)
    .filter((email) => email !== bootstrapEmail);
  const activeEmails = new Set<string>();

  for (let index = 0; index < invitedEmails.length; index += 100) {
    const emailBatch = invitedEmails.slice(index, index + 100);
    const users = await clerkClient.users.getUserList({
      emailAddress: emailBatch,
      limit: 500,
    });
    for (const user of users.data) {
      const primaryEmail = user.primaryEmailAddress
        ? normalizeEmail(user.primaryEmailAddress.emailAddress)
        : null;
      if (
        primaryEmail &&
        emailBatch.includes(primaryEmail) &&
        isVerifiedEmail(user, primaryEmail)
      ) {
        activeEmails.add(primaryEmail);
      }
    }
  }

  const pendingRecords = records.filter(
    (record) =>
      record.email !== bootstrapEmail && !activeEmails.has(record.email),
  );
  const invitationStatuses = new Map<string, PortalInvitationStatus>();
  try {
    for (let index = 0; index < pendingRecords.length; index += 10) {
      const batch = pendingRecords.slice(index, index + 10);
      const statuses = await Promise.all(
        batch.map(async (record) => [
          record.email,
          await getPortalInvitationStatus(record.clerkInvitationId),
        ] as const),
      );
      for (const [email, status] of statuses) {
        invitationStatuses.set(email, status);
      }
    }
  } catch (error) {
    const code = getClerkErrorCode(error);
    req.log.error({ code }, "Clerk could not check administrator invitation status");
    res.status(502).json({
      error: "Clerk could not check administrator invitation status.",
    });
    return;
  }

  const admins = [
    ...(bootstrapEmail
      ? [
          {
            email: bootstrapEmail,
            status: "active" as const,
            invitationStatus: "accepted" as const,
            bootstrapOwner: true,
            createdAt: null,
          },
        ]
      : []),
    ...records
      .filter((record) => record.email !== bootstrapEmail)
      .map((record) => ({
        email: record.email,
        status: activeEmails.has(record.email) ? "active" as const : "pending" as const,
        invitationStatus: activeEmails.has(record.email)
          ? "accepted" as const
          : invitationStatuses.get(record.email) ?? "revoked" as const,
        bootstrapOwner: false,
        createdAt: record.createdAt,
      })),
  ];

  res.json(GetAdminTeamAccessResponse.parse({ admins }));
});

router.post(
  "/admin/team/invitations/retry",
  requireAdmin,
  async (req, res): Promise<void> => {
    const parsed = RetryPortalAdminInvitationBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Enter a valid email address." });
      return;
    }
    let cc: string[];
    try {
      cc = parseCcRecipients(parsed.data.cc);
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : "Invalid CC address." });
      return;
    }

    const email = normalizeEmail(parsed.data.email);
    const bootstrapEmail = process.env.PORTAL_ADMIN_EMAIL
      ? normalizeEmail(process.env.PORTAL_ADMIN_EMAIL)
      : null;
    if (email === bootstrapEmail) {
      res.status(409).json({
        error: "This address already belongs to the protected bootstrap administrator.",
      });
      return;
    }

    const [existing] = await db
      .select()
      .from(portalAdminAccessTable)
      .where(eq(portalAdminAccessTable.email, email))
      .limit(1);
    if (!existing) {
      res.status(404).json({
        error: "No saved administrator invitation exists for this address.",
      });
      return;
    }

    let isAlreadyActive = false;
    try {
      const users = await clerkClient.users.getUserList({
        emailAddress: [email],
        limit: 500,
      });
      isAlreadyActive = users.data.some((user) => {
        const primaryEmail = user.primaryEmailAddress
          ? normalizeEmail(user.primaryEmailAddress.emailAddress)
          : null;
        return (
          primaryEmail === email &&
          isVerifiedEmail(user, email)
        );
      });
    } catch (error) {
      const code = getClerkErrorCode(error);
      req.log.error({ code }, "Clerk could not check administrator access");
      res.status(502).json({ error: "Clerk could not check administrator access." });
      return;
    }
    if (isAlreadyActive) {
      res.status(409).json({
        error: "This address already has active administrator access.",
      });
      return;
    }

    let invitationStatus: PortalInvitationStatus;
    try {
      invitationStatus = await getPortalInvitationStatus(
        existing.clerkInvitationId,
      );
    } catch (error) {
      const code = getClerkErrorCode(error);
      req.log.error({ code }, "Clerk could not check administrator invitation status");
      res.status(502).json({
        error: "Clerk could not check administrator invitation status.",
      });
      return;
    }
    if (invitationStatus !== "expired") {
      res.status(409).json({
        error: "Only expired administrator invitations can be retried.",
      });
      return;
    }

    try {
      const invitations = await clerkClient.invitations.getInvitationList({
        query: email,
        limit: 100,
      });
      const otherPendingInvitation = invitations.data.some(
        (invitation) =>
          invitation.id !== existing.clerkInvitationId &&
          normalizeEmail(invitation.emailAddress) === email &&
          invitation.status === "pending",
      );
      if (otherPendingInvitation) {
        res.status(409).json({
          error: "A newer pending Clerk invitation already exists for this address.",
        });
        return;
      }
    } catch (error) {
      const code = getClerkErrorCode(error);
      req.log.error({ code }, "Clerk could not check for duplicate invitations");
      res.status(502).json({
        error: "Clerk could not check for another pending invitation.",
      });
      return;
    }

    const { userId } = getAuth(req);
    if (!userId) {
      res.status(401).json({ error: "Sign in is required." });
      return;
    }

    let emailCredentials: PortalEmailCredentials;
    try {
      emailCredentials = await getPortalEmailCredentials();
    } catch (error) {
      res.status(error instanceof GmailSetupError ? 503 : 502).json({
        error: errorMessage(error),
      });
      return;
    }

    let invitation: Awaited<
      ReturnType<typeof clerkClient.invitations.createInvitation>
    >;
    try {
      invitation = await clerkClient.invitations.createInvitation({
        emailAddress: email,
        expiresInDays: 30,
        ignoreExisting: true,
        notify: false,
        redirectUrl: new URL("/sign-up", getPublicOrigin(req)).toString(),
      });
    } catch (error) {
      const code = getClerkErrorCode(error);
      const status =
        error && typeof error === "object" && "status" in error
          ? Number((error as { status?: unknown }).status)
          : 0;
      if (status === 409 || status === 422 || code?.includes("exists")) {
        res.status(409).json({
          error: "A Clerk account or invitation already exists for this address.",
        });
        return;
      }
      req.log.error({ status, code }, "Clerk could not create a fresh portal admin invitation");
      res.status(502).json({
        error: "Clerk could not create the fresh invitation. Please try again.",
      });
      return;
    }

    let record: typeof portalAdminAccessTable.$inferSelect | undefined;
    try {
      [record] = await db
        .update(portalAdminAccessTable)
        .set({
          clerkInvitationId: invitation.id,
          invitedByUserId: userId,
        })
        .where(
          and(
            eq(portalAdminAccessTable.email, email),
            eq(
              portalAdminAccessTable.clerkInvitationId,
              existing.clerkInvitationId,
            ),
          ),
        )
        .returning();
    } catch (error) {
      try {
        await clerkClient.invitations.revokeInvitation(invitation.id);
      } catch (revokeError) {
        req.log.error(
          { err: revokeError },
          "Could not revoke an invitation after updating access failed",
        );
      }
      req.log.error({ err: error }, "Could not update the portal admin invitation");
      res.status(502).json({
        error: "The fresh invitation could not be saved. Please try again.",
      });
      return;
    }
    if (!record) {
      try {
        await clerkClient.invitations.revokeInvitation(invitation.id);
      } catch (revokeError) {
        req.log.error(
          { err: revokeError },
          "Could not revoke a duplicate portal admin invitation",
        );
      }
      res.status(409).json({
        error: "Another administrator refreshed this invitation. Reload the team list.",
      });
      return;
    }

    try {
      await sendAdminInvitationEmail(
        emailCredentials,
        record.email,
        invitation.url,
        cc,
      );
    } catch (error) {
      try {
        await db
          .update(portalAdminAccessTable)
          .set({
            clerkInvitationId: existing.clerkInvitationId,
            invitedByUserId: existing.invitedByUserId,
          })
          .where(
            and(
              eq(portalAdminAccessTable.email, email),
              eq(portalAdminAccessTable.clerkInvitationId, invitation.id),
            ),
          );
      } catch (rollbackError) {
        req.log.error(
          { err: rollbackError, invitationId: invitation.id },
          "Could not restore the previous administrator invitation after email delivery failed",
        );
      }
      try {
        await clerkClient.invitations.revokeInvitation(invitation.id);
      } catch (revokeError) {
        req.log.error(
          { err: revokeError, invitationId: invitation.id },
          "Could not revoke an unsent administrator invitation",
        );
      }
      req.log.error(
        { error: errorMessage(error), invitationId: invitation.id },
        "Branded portal administrator invitation could not be emailed",
      );
      res.status(502).json({
        error: "The branded invitation could not be sent. Check Gmail and try again.",
      });
      return;
    }

    res.json(
      RetryPortalAdminInvitationResponse.parse({
        email: record.email,
        status: "pending",
        invitationStatus: "valid",
        bootstrapOwner: false,
        createdAt: record.createdAt,
      }),
    );
  },
);

router.post(
  "/admin/team/invitations",
  requireAdmin,
  async (req, res): Promise<void> => {
    const parsed = InvitePortalAdminBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: "Enter a valid email address.",
      });
      return;
    }
    let cc: string[];
    try {
      cc = parseCcRecipients(parsed.data.cc);
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : "Invalid CC address." });
      return;
    }

    const email = normalizeEmail(parsed.data.email);
    const bootstrapEmail = process.env.PORTAL_ADMIN_EMAIL
      ? normalizeEmail(process.env.PORTAL_ADMIN_EMAIL)
      : null;
    if (email === bootstrapEmail) {
      res.status(409).json({
        error: "This address already belongs to the protected bootstrap administrator.",
      });
      return;
    }
    const [existing] = await db
      .select({ email: portalAdminAccessTable.email })
      .from(portalAdminAccessTable)
      .where(eq(portalAdminAccessTable.email, email))
      .limit(1);
    if (existing) {
      res.status(409).json({
        error: "This address already has portal administrator access or an invitation.",
      });
      return;
    }

    const { userId } = getAuth(req);
    if (!userId) {
      res.status(401).json({ error: "Sign in is required." });
      return;
    }

    let emailCredentials: PortalEmailCredentials;
    try {
      emailCredentials = await getPortalEmailCredentials();
    } catch (error) {
      res.status(error instanceof GmailSetupError ? 503 : 502).json({
        error: errorMessage(error),
      });
      return;
    }

    let invitation: Awaited<
      ReturnType<typeof clerkClient.invitations.createInvitation>
    >;
    try {
      invitation = await clerkClient.invitations.createInvitation({
        emailAddress: email,
        expiresInDays: 30,
        notify: false,
        redirectUrl: new URL("/sign-up", getPublicOrigin(req)).toString(),
      });
    } catch (error) {
      const code = getClerkErrorCode(error);
      const status =
        error && typeof error === "object" && "status" in error
          ? Number((error as { status?: unknown }).status)
          : 0;
      if (status === 409 || status === 422 || code?.includes("exists")) {
        res.status(409).json({
          error: "This email already has a Clerk account or pending invitation.",
        });
        return;
      }
      req.log.error({ status, code }, "Clerk could not create the portal admin invitation");
      res.status(502).json({
        error: "Clerk could not create the invitation. Please try again.",
      });
      return;
    }

    let [record]: (typeof portalAdminAccessTable.$inferSelect)[] = [];
    try {
      [record] = await db
        .insert(portalAdminAccessTable)
        .values({
          email,
          clerkInvitationId: invitation.id,
          invitedByUserId: userId,
        })
        .onConflictDoNothing()
        .returning();
    } catch (error) {
      try {
        await clerkClient.invitations.revokeInvitation(invitation.id);
      } catch (revokeError) {
        req.log.error("Could not revoke an invitation after saving access failed");
      }
      req.log.error("Could not save the portal admin invitation");
      res.status(502).json({
        error: "The invitation could not be saved. Please try again.",
      });
      return;
    }
    if (!record) {
      try {
        await clerkClient.invitations.revokeInvitation(invitation.id);
      } catch {
        req.log.error("Could not revoke a duplicate portal admin invitation");
      }
      res.status(409).json({
        error: "This address already has portal administrator access or an invitation.",
      });
      return;
    }

    try {
      await sendAdminInvitationEmail(
        emailCredentials,
        record.email,
        invitation.url,
        cc,
      );
    } catch (error) {
      try {
        await db
          .delete(portalAdminAccessTable)
          .where(
            and(
              eq(portalAdminAccessTable.email, email),
              eq(portalAdminAccessTable.clerkInvitationId, invitation.id),
            ),
          );
      } catch (rollbackError) {
        req.log.error(
          { err: rollbackError, invitationId: invitation.id },
          "Could not remove an unsent portal admin invitation record",
        );
      }
      try {
        await clerkClient.invitations.revokeInvitation(invitation.id);
      } catch (revokeError) {
        req.log.error(
          { err: revokeError, invitationId: invitation.id },
          "Could not revoke an unsent portal admin invitation",
        );
      }
      req.log.error(
        { error: errorMessage(error), invitationId: invitation.id },
        "Branded portal administrator invitation could not be emailed",
      );
      res.status(502).json({
        error: "The branded invitation could not be sent. Check Gmail and try again.",
      });
      return;
    }

    res
      .status(201)
      .json(
        InvitePortalAdminResponse.parse({
          email: record.email,
          status: "pending",
          invitationStatus: "valid",
          bootstrapOwner: false,
          createdAt: record.createdAt,
        }),
      );
  },
);

function getDriveEmbedUrl(input: string | null | undefined): string | null {
  if (!input) return null;
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error("Enter a valid Google Drive link.");
  }

  if (!["drive.google.com", "docs.google.com"].includes(url.hostname)) {
    throw new Error("Recordings must use a Google Drive link.");
  }
  const fileId =
    url.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/)?.[1] ??
    url.searchParams.get("id");
  if (!fileId || !/^[a-zA-Z0-9_-]{10,}$/.test(fileId)) {
    throw new Error("This Google Drive link does not include a valid file ID.");
  }
  return `https://drive.google.com/file/d/${fileId}/preview`;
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

async function sendEmail(
  accessToken: string,
  recipient: string,
  subject: string,
  html: string,
  senderEmail: string,
  language: "en" | "ar" | "both" = "en",
  cc: string[] = [],
): Promise<void> {
  await sendBrandedEmail(
    accessToken,
    recipient,
    subject,
    html,
    senderEmail,
    language,
    cc,
  );
}

function hashParticipantToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

type PortalEmailCredentials = {
  accessToken: string;
  senderEmail: string;
};

async function getPortalEmailCredentials(): Promise<PortalEmailCredentials> {
  const [gmailConnection] = await db.select().from(gmailConnectionsTable).limit(1);
  if (!gmailConnection) {
    throw new GmailSetupError(
      "Connect a Gmail mailbox in email settings before sending portal emails.",
    );
  }
  const config = getGmailOAuthConfig();
  const refreshToken = decryptRefreshToken(
    gmailConnection.encryptedRefreshToken,
    config.encryptionKey,
  );
  return {
    accessToken: await refreshGmailAccessToken(config, refreshToken),
    senderEmail: gmailConnection.mailboxEmail,
  };
}

async function sendAdminInvitationEmail(
  credentials: PortalEmailCredentials,
  email: string,
  invitationUrl: string | undefined,
  cc: string[],
): Promise<void> {
  if (!invitationUrl) {
    throw new Error("Clerk did not return an administrator invitation link.");
  }
  const safeUrl = escapeHtml(invitationUrl);
  const html = `<h1 style="margin:0 0 18px;font-size:24px;line-height:1.3;color:#262626;">You’re invited</h1>
    <p>You have been invited to manage the Skills to work Sessions Hub as a program administrator.</p>
    <p dir="rtl" style="text-align:center;">تمت دعوتك لإدارة بوابة مهارات للعمل بصفتك مسؤولاً عن البرنامج.</p>
    <p style="margin:26px 0;">
      <a href="${safeUrl}" style="display:inline-block;border-radius:7px;background:#C0212E;padding:13px 20px;color:#FFFFFF;font-weight:700;text-decoration:none;">Accept invitation · قبول الدعوة</a>
    </p>
    <p style="color:#686868;font-size:13px;">This invitation expires in 30 days. If the button does not work, copy this link into your browser:</p>
    <p dir="ltr" style="overflow-wrap:anywhere;font-size:12px;"><a href="${safeUrl}" style="color:#C0212E;">${safeUrl}</a></p>
    <p dir="rtl" style="text-align:center;color:#686868;font-size:13px;">تنتهي صلاحية الدعوة خلال 30 يوماً. إذا لم يعمل الزر، انسخ الرابط وافتحه في المتصفح.</p>`;
  await sendEmail(
    credentials.accessToken,
    email,
    "Invitation to Skills to work Sessions Hub | دعوة إلى مهارات للعمل",
    html,
    credentials.senderEmail,
    "both",
    cc,
  );
}

function getPublicOrigin(req: Parameters<RequestHandler>[0]): string {
  const protocol = req.protocol;
  const host = req.get("host");
  if (!host) throw new Error("The request host is unavailable.");
  return `${protocol}://${host}`;
}

function getGoogleRedirectUri(req: Parameters<RequestHandler>[0]): string {
  return new URL("/api/admin/gmail/callback", getPublicOrigin(req)).toString();
}

function getGmailPortalRedirect(req: Parameters<RequestHandler>[0], result: string): string {
  return new URL(`/admin?gmail=${encodeURIComponent(result)}`, getPublicOrigin(req)).toString();
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Gmail could not complete this request. Please try again.";
}

async function getApprovedParticipantFromRequest(
  req: Parameters<RequestHandler>[0],
): Promise<{ id: number; email: string; governorate: string | null } | null> {
  const authorization = req.get("authorization");
  const match = authorization?.match(/^Bearer ([A-Za-z0-9_-]{40,64})$/);
  if (!match) return null;

  const [participant] = await db
    .select({
      id: participantsTable.id,
      email: participantsTable.email,
      governorate: participantsTable.governorate,
    })
    .from(participantsTable)
    .where(
      and(
        eq(participantsTable.accessTokenHash, hashParticipantToken(match[1])),
        eq(participantsTable.approvalStatus, "approved"),
        isNotNull(participantsTable.verifiedAt),
      ),
    )
    .limit(1);
  return participant ?? null;
}

async function hasPortalAdminAccess(email: string): Promise<boolean> {
  const normalizedEmail = normalizeEmail(email);
  const configuredEmail = process.env.PORTAL_ADMIN_EMAIL?.trim().toLowerCase();
  if (normalizedEmail && normalizedEmail === configuredEmail) return true;
  if (!normalizedEmail) return false;

  const [access] = await db
    .select({ email: portalAdminAccessTable.email })
    .from(portalAdminAccessTable)
    .where(eq(portalAdminAccessTable.email, normalizedEmail))
    .limit(1);
  return Boolean(access);
}

const requireParticipantOrAdmin: RequestHandler = async (req, res, next) => {
  const participant = await getApprovedParticipantFromRequest(req);
  if (participant) {
    res.locals.participant = {
      ...participant,
      isPortalAdmin: await hasPortalAdminAccess(participant.email),
    };
    next();
    return;
  }
  const rawSessionId = req.params.id;
  const sessionId = typeof rawSessionId === "string" ? Number(rawSessionId) : NaN;
  if (req.method === "GET" && Number.isSafeInteger(sessionId) && sessionId > 0) {
    const [session] = await db
      .select({ publicLinkEnabled: sessionsTable.publicLinkEnabled })
      .from(sessionsTable)
      .where(eq(sessionsTable.id, sessionId))
      .limit(1);
    if (session?.publicLinkEnabled) {
      res.locals.publicSessionAccess = true;
      next();
      return;
    }
  }
  const adminNext: NextFunction = (error) => {
    if (error) {
      next(error);
      return;
    }
    res.locals.isPortalAdmin = true;
    next();
  };
  await requireAdmin(req, res, adminNext);
};

const SESSION_TIME_ZONE = "Asia/Damascus";

function formatDateInTimeZone(value: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: SESSION_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function formatTimeInTimeZone(value: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: SESSION_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(value);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? "";
  return `${part("hour")}:${part("minute")}`;
}

function normalizeTime(value: string | null | undefined): string | null {
  return value ? value.slice(0, 5) : null;
}

function sessionDateTime(date: string, time: string | null | undefined): Date | null {
  return time ? new Date(`${date}T${time}:00+03:00`) : null;
}

function normalizeSession<T extends PortalSession>(
  session: T,
): T & { sessionDate: string; startTime: string | null; endTime: string | null } {
  const sessionDate =
    session.sessionDate ??
    (session.startsAt ? formatDateInTimeZone(session.startsAt) : "");
  const reminderEmailGroupIds = session.reminderEmailGroupIds?.length
    ? session.reminderEmailGroupIds
    : session.reminderEmailGroupId == null
      ? []
      : [session.reminderEmailGroupId];
  return {
    ...session,
    reminderEmailGroupId: reminderEmailGroupIds[0] ?? null,
    reminderEmailGroupIds,
    accessEmailGroupIds: session.accessEmailGroupIds ?? [],
    allGovernorates: session.allGovernorates ?? false,
    targetGovernorates: session.targetGovernorates ?? [],
    publicLinkEnabled: session.publicLinkEnabled ?? false,
    showZoomLinkImmediately: session.showZoomLinkImmediately ?? false,
    sessionDate,
    startTime:
      normalizeTime(session.startTime) ??
      (session.startsAt ? formatTimeInTimeZone(session.startsAt) : null),
    endTime: normalizeTime(session.endTime),
  };
}

function getSessionReminderEmailGroupIds(input: {
  reminderEmailGroupId?: number | null;
  reminderEmailGroupIds?: number[];
}): number[] {
  const selected = input.reminderEmailGroupIds?.length
    ? input.reminderEmailGroupIds
    : input.reminderEmailGroupId == null
      ? []
      : [input.reminderEmailGroupId];
  return [...new Set(selected)];
}

async function allEmailGroupsExist(groupIds: number[]): Promise<boolean> {
  const selectedGroupIds = [...new Set(groupIds)];
  if (!selectedGroupIds.length) return true;
  const groups = await db
    .select({ id: emailGroupsTable.id })
    .from(emailGroupsTable)
    .where(inArray(emailGroupsTable.id, selectedGroupIds));
  return groups.length === selectedGroupIds.length;
}

function normalizeParticipantSession(session: PortalSession) {
  const normalized = normalizeSession(session);
  return isParticipantZoomVisible(session)
    ? normalized
    : { ...normalized, zoomUrl: null };
}

function formatSessionSchedule(
  session: Pick<PortalSession, "sessionDate" | "startTime" | "endTime" | "startsAt">,
  language: "en" | "ar",
): string {
  const date =
    session.sessionDate ??
    (session.startsAt ? formatDateInTimeZone(session.startsAt) : "");
  if (!date) return language === "ar" ? "التاريخ سيُحدّد لاحقًا" : "Date to be confirmed";

  const dateValue = new Date(`${date}T12:00:00+03:00`);
  const formattedDate = new Intl.DateTimeFormat(language === "ar" ? "ar" : "en", {
    dateStyle: "full",
    timeZone: SESSION_TIME_ZONE,
  }).format(dateValue);
  const startTime =
    normalizeTime(session.startTime) ??
    (session.startsAt ? formatTimeInTimeZone(session.startsAt) : null);
  if (!startTime) return formattedDate;

  const formatTime = (time: string) => {
    const value = sessionDateTime(date, time);
    return value
      ? new Intl.DateTimeFormat(language === "ar" ? "ar" : "en", {
          hour: "numeric",
          minute: "2-digit",
          timeZone: SESSION_TIME_ZONE,
        }).format(value)
      : time;
  };
  const endTime = normalizeTime(session.endTime);
  return `${formattedDate} · ${formatTime(startTime)}${
    endTime ? `–${formatTime(endTime)}` : ""
  }`;
}

function validateSessionTimes(
  startTime: string | null | undefined,
  endTime: string | null | undefined,
): string | null {
  if (!startTime && endTime) {
    return "Add a start time before setting an end time.";
  }
  if (startTime && endTime && endTime <= startTime) {
    return "End time must be later than start time.";
  }
  return null;
}

function isValidSessionDate(value: string): boolean {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

const scheduledDateExpression = sql<string>`
  coalesce(
    ${sessionsTable.sessionDate},
    (${sessionsTable.startsAt} at time zone 'Asia/Damascus')::date
  )
`;

router.get("/admin/gmail/status", requireAdmin, async (_req, res): Promise<void> => {
  const [connection] = await db
    .select({ mailboxEmail: gmailConnectionsTable.mailboxEmail })
    .from(gmailConnectionsTable)
    .limit(1);
  let configured = true;
  try {
    getGmailOAuthConfig();
  } catch {
    configured = false;
  }
  res.json({
    configured,
    connected: Boolean(connection),
    mailboxEmail: connection?.mailboxEmail ?? null,
  });
});

router.get("/admin/shared-cc", requireAdmin, async (_req, res): Promise<void> => {
  const [settings] = await db
    .select({ cc: portalAdminEmailSettingsTable.sharedCc })
    .from(portalAdminEmailSettingsTable)
    .limit(1);
  res.json(GetAdminSharedCcResponse.parse({ cc: settings?.cc ?? "" }));
});

router.get("/admin/cc-presets", requireAdmin, async (_req, res): Promise<void> => {
  let presets = await db
    .select()
    .from(portalAdminCcPresetsTable)
    .orderBy(asc(portalAdminCcPresetsTable.name));

  if (presets.length === 0) {
    const [legacySettings] = await db
      .select({
        id: portalAdminEmailSettingsTable.id,
        cc: portalAdminEmailSettingsTable.sharedCc,
      })
      .from(portalAdminEmailSettingsTable)
      .limit(1);
    if (legacySettings?.cc) {
      const legacyCc = formatCcRecipients(legacySettings.cc) ?? "";
      if (legacyCc) {
        await db
          .insert(portalAdminCcPresetsTable)
          .values({ name: "Shared CC", cc: legacyCc })
          .onConflictDoNothing();
      }
      await db
        .update(portalAdminEmailSettingsTable)
        .set({ sharedCc: "", updatedAt: new Date() })
        .where(eq(portalAdminEmailSettingsTable.id, legacySettings.id));
      presets = await db
        .select()
        .from(portalAdminCcPresetsTable)
        .orderBy(asc(portalAdminCcPresetsTable.name));
    }
  }
  res.json(ListAdminCcPresetsResponse.parse(presets));
});

router.post("/admin/cc-presets", requireAdmin, async (req, res): Promise<void> => {
  const parsed = CreateAdminCcPresetBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const name = normalizeCcPresetName(parsed.data.name);
  if (!name) {
    res.status(400).json({ error: "Enter a preset name." });
    return;
  }
  let cc: string;
  try {
    cc = formatCcRecipients(parsed.data.cc) ?? "";
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : "Invalid CC address.",
    });
    return;
  }
  if (!cc) {
    res.status(400).json({ error: "Add at least one CC address to this preset." });
    return;
  }
  try {
    const [preset] = await db
      .insert(portalAdminCcPresetsTable)
      .values({ name, cc })
      .returning();
    res.status(201).json(CreateAdminCcPresetResponse.parse(preset));
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "A CC preset with this name already exists." });
      return;
    }
    throw error;
  }
});

router.patch("/admin/cc-presets/:id", requireAdmin, async (req, res): Promise<void> => {
  const params = UpdateAdminCcPresetParams.safeParse(req.params);
  const parsed = UpdateAdminCcPresetBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const name = normalizeCcPresetName(parsed.data.name);
  if (!name) {
    res.status(400).json({ error: "Enter a preset name." });
    return;
  }
  let cc: string;
  try {
    cc = formatCcRecipients(parsed.data.cc) ?? "";
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : "Invalid CC address.",
    });
    return;
  }
  if (!cc) {
    res.status(400).json({ error: "Add at least one CC address to this preset." });
    return;
  }
  try {
    const [preset] = await db
      .update(portalAdminCcPresetsTable)
      .set({ name, cc, updatedAt: new Date() })
      .where(eq(portalAdminCcPresetsTable.id, params.data.id))
      .returning();
    if (!preset) {
      res.status(404).json({ error: "CC preset not found." });
      return;
    }
    res.json(UpdateAdminCcPresetResponse.parse(preset));
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "A CC preset with this name already exists." });
      return;
    }
    throw error;
  }
});

router.delete("/admin/cc-presets/:id", requireAdmin, async (req, res): Promise<void> => {
  const params = DeleteAdminCcPresetParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [preset] = await db
    .delete(portalAdminCcPresetsTable)
    .where(eq(portalAdminCcPresetsTable.id, params.data.id))
    .returning({ id: portalAdminCcPresetsTable.id });
  if (!preset) {
    res.status(404).json({ error: "CC preset not found." });
    return;
  }
  res.sendStatus(204);
});

router.put("/admin/shared-cc", requireAdmin, async (req, res): Promise<void> => {
  const parsed = UpdateAdminSharedCcBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  let sharedCc: string;
  try {
    sharedCc = formatCcRecipients(parsed.data.cc) ?? "";
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : "Invalid CC address.",
    });
    return;
  }

  const [settings] = await db
    .insert(portalAdminEmailSettingsTable)
    .values({ sharedCc })
    .onConflictDoUpdate({
      target: portalAdminEmailSettingsTable.id,
      set: { sharedCc, updatedAt: new Date() },
    })
    .returning({ cc: portalAdminEmailSettingsTable.sharedCc });
  res.json(UpdateAdminSharedCcResponse.parse({ cc: settings.cc }));
});

router.get("/admin/gmail/connect", requireAdmin, async (req, res): Promise<void> => {
  let config;
  try {
    config = getGmailOAuthConfig();
  } catch (error) {
    res.status(503).json({ error: errorMessage(error) });
    return;
  }
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: "Sign in is required." });
    return;
  }
  const now = new Date();
  await db
    .delete(gmailOAuthStatesTable)
    .where(lt(gmailOAuthStatesTable.expiresAt, now));
  const state = createOAuthState();
  await db.insert(gmailOAuthStatesTable).values({
    stateHash: hashOAuthState(state),
    clerkUserId: userId,
    expiresAt: new Date(now.getTime() + GMAIL_STATE_LIFETIME_MS),
  });
  res.redirect(
    302,
    createGoogleAuthorizationUrl(config, getGoogleRedirectUri(req), state),
  );
});

router.get("/admin/gmail/callback", requireAdmin, async (req, res): Promise<void> => {
  const { userId } = getAuth(req);
  const state = typeof req.query.state === "string" ? req.query.state : "";
  const code = typeof req.query.code === "string" ? req.query.code : "";
  const oauthError = typeof req.query.error === "string" ? req.query.error : "";
  if (!state || !userId) {
    res.redirect(302, getGmailPortalRedirect(req, "error"));
    return;
  }
  const now = new Date();
  const [validState] = await db
    .delete(gmailOAuthStatesTable)
    .where(
      and(
        eq(gmailOAuthStatesTable.stateHash, hashOAuthState(state)),
        eq(gmailOAuthStatesTable.clerkUserId, userId),
        gt(gmailOAuthStatesTable.expiresAt, now),
      ),
    )
    .returning({ stateHash: gmailOAuthStatesTable.stateHash });
  if (!validState) {
    res.redirect(302, getGmailPortalRedirect(req, "expired"));
    return;
  }
  if (oauthError || !code) {
    res.redirect(302, getGmailPortalRedirect(req, "cancelled"));
    return;
  }

  try {
    const config = getGmailOAuthConfig();
    const redirectUri = getGoogleRedirectUri(req);
    const tokens = await exchangeAuthorizationCode(config, code, redirectUri);
    const mailboxEmail = await getAuthorizedMailbox(tokens.accessToken);
    const encryptedRefreshToken = encryptRefreshToken(
      tokens.refreshToken,
      config.encryptionKey,
    );
    await db
      .insert(gmailConnectionsTable)
      .values({
        id: 1,
        mailboxEmail,
        encryptedRefreshToken,
      })
      .onConflictDoUpdate({
        target: gmailConnectionsTable.id,
        set: {
          mailboxEmail,
          encryptedRefreshToken,
          connectedAt: new Date(),
        },
      });
    res.redirect(302, getGmailPortalRedirect(req, "connected"));
  } catch (error) {
    req.log.warn(
      { error: error instanceof Error ? error.message : "Unknown Gmail error" },
      "Gmail authorization did not complete",
    );
    const result = error instanceof GmailSetupError ? "configuration" : "error";
    res.redirect(302, getGmailPortalRedirect(req, result));
  }
});

router.delete(
  "/admin/gmail/disconnect",
  requireAdmin,
  async (req, res): Promise<void> => {
    const { userId } = getAuth(req);
    if (userId) {
      await db
        .delete(gmailOAuthStatesTable)
        .where(eq(gmailOAuthStatesTable.clerkUserId, userId));
    }
    await db.delete(gmailConnectionsTable);
    res.sendStatus(204);
  },
);

router.get(
  "/sessions",
  requireParticipantOrAdmin,
  async (_req, res): Promise<void> => {
    const rows = await db
      .select()
      .from(sessionsTable)
      .orderBy(asc(scheduledDateExpression), asc(sessionsTable.startTime));
    const participant = res.locals.participant as
      | { id: number; email: string; governorate: string | null; isPortalAdmin?: boolean }
      | undefined;
    const isRestrictedParticipant = Boolean(participant && !participant.isPortalAdmin);
    let visibleRows = rows;
    if (participant && !participant.isPortalAdmin) {
      const requiresGroupMembership = rows.some(
        (session) => session.accessEmailGroupIds?.length,
      );
      const groupIds = requiresGroupMembership
        ? await getParticipantEmailGroupIds(participant)
        : new Set<number>();
      visibleRows = rows.filter(
        (session) =>
          canAccessTraining(participant.governorate, session) &&
          hasSessionEmailGroupAccess(groupIds, session),
      );
    }
    res.json(
      ListSessionsResponse.parse(
        visibleRows.map((session) =>
          isRestrictedParticipant
            ? normalizeParticipantSession(session)
            : normalizeSession(session),
        ),
      ),
    );
  },
);

router.get(
  "/sessions/:id",
  requireParticipantOrAdmin,
  async (req, res): Promise<void> => {
    const params = GetSessionParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const [session] = await db
      .select()
      .from(sessionsTable)
      .where(eq(sessionsTable.id, params.data.id));
    if (!session) {
      res.status(404).json({ error: "Session not found." });
      return;
    }
    const participant = res.locals.participant as
      | { id: number; email: string; governorate: string | null; isPortalAdmin?: boolean }
      | undefined;
    const isPortalAdmin = Boolean(participant?.isPortalAdmin || res.locals.isPortalAdmin);
    const publicSessionAccess = Boolean(session.publicLinkEnabled);
    if (!isPortalAdmin && !participant && !publicSessionAccess) {
      res.status(404).json({ error: "Session not found." });
      return;
    }
    const isRestrictedParticipant = !isPortalAdmin && (Boolean(participant) || publicSessionAccess);
    if (participant && !isPortalAdmin && !publicSessionAccess) {
      const canAccessGroups = await participantCanAccessSessionGroups(participant, session);
      if (
        !canAccessTraining(participant.governorate, session) ||
        !canAccessGroups
      ) {
        res.status(404).json({ error: "Session not found." });
        return;
      }
    }
    res.json(
      GetSessionResponse.parse(
        isRestrictedParticipant
          ? normalizeParticipantSession(session)
          : normalizeSession(session),
      ),
    );
  },
);

router.post("/admin/sessions/import-zoom-links", requireAdmin, async (_req, res): Promise<void> => {
  res.json(await importWorkshopZoomLinks());
});

router.post("/sessions", requireAdmin, async (req, res): Promise<void> => {
  const parsed = CreateSessionBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (!isValidSessionDate(parsed.data.sessionDate)) {
    res.status(400).json({ error: "Enter a valid session date." });
    return;
  }
  const timeError = validateSessionTimes(parsed.data.startTime, parsed.data.endTime);
  if (timeError) {
    res.status(400).json({ error: timeError });
    return;
  }
  const reminderEnabled = parsed.data.reminderEnabled ?? false;
  const reminderLeadMinutes = parsed.data.reminderLeadMinutes ?? 1440;
  const reminderEmailGroupIds = getSessionReminderEmailGroupIds(parsed.data);
  const accessEmailGroupIds = [...new Set(parsed.data.accessEmailGroupIds ?? [])];
  if (!(await allEmailGroupsExist([...reminderEmailGroupIds, ...accessEmailGroupIds]))) {
    res.status(400).json({ error: "Select existing email groups." });
    return;
  }
  let reminderCc: string | null;
  try {
    reminderCc = formatCcRecipients(parsed.data.reminderCc);
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : "Invalid CC address." });
    return;
  }
  const startsAt = sessionDateTime(parsed.data.sessionDate, parsed.data.startTime);
  if (reminderEnabled && !startsAt) {
    res.status(400).json({
      error: "Add a session start time before scheduling its reminder.",
    });
    return;
  }
  let recordingUrl: string | null;
  let zoomUrl: string | null;
  try {
    recordingUrl = getDriveEmbedUrl(parsed.data.recordingUrl);
    zoomUrl = normalizeZoomUrl(parsed.data.zoomUrl);
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : "Invalid recording link.",
    });
    return;
  }

  const [session] = await db
    .insert(sessionsTable)
    .values({
      titleEn: parsed.data.titleEn,
      titleAr: parsed.data.titleAr,
      descriptionEn: parsed.data.descriptionEn,
      descriptionAr: parsed.data.descriptionAr,
      sessionDate: parsed.data.sessionDate,
      startTime: parsed.data.startTime,
      endTime: parsed.data.endTime,
      cityEn: parsed.data.cityEn,
      cityAr: parsed.data.cityAr,
      allGovernorates:
        parsed.data.allGovernorates === true ||
        (parsed.data.targetGovernorates?.length ?? 0) === 4,
      targetGovernorates: [...new Set(parsed.data.targetGovernorates ?? [])],
      publicLinkEnabled: parsed.data.publicLinkEnabled ?? false,
      accessEmailGroupIds,
      deliveryType: parsed.data.deliveryType,
      venueEn: parsed.data.venueEn,
      venueAr: parsed.data.venueAr,
      startsAt,
      reminderEnabled,
      reminderLeadMinutes,
      reminderCc,
      reminderEmailGroupId: reminderEmailGroupIds[0] ?? null,
      reminderEmailGroupIds,
      reminderScheduleKey: reminderEnabled
        ? getReminderScheduleKey(startsAt, reminderLeadMinutes)
        : null,
      recordingUrl,
      zoomUrl,
      showZoomLinkImmediately: parsed.data.showZoomLinkImmediately ?? false,
      recordingPublishedAt: recordingUrl ? new Date() : null,
    })
    .returning();
  if (session.reminderEnabled && session.startsAt && session.reminderScheduleKey) {
    await queueSessionReminderDeliveries(
      session.id,
      session.reminderScheduleKey,
      getReminderScheduledFor(session.startsAt, session.reminderLeadMinutes),
    );
  }
  res.status(201).json(CreateSessionResponse.parse(normalizeSession(session)));
});

router.patch(
  "/sessions/:id",
  requireAdmin,
  async (req, res): Promise<void> => {
    const params = UpdateSessionParams.safeParse(req.params);
    const parsed = UpdateSessionBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }

    const [current] = await db
      .select()
      .from(sessionsTable)
      .where(eq(sessionsTable.id, params.data.id));
    if (!current) {
      res.status(404).json({ error: "Session not found." });
      return;
    }

    const update: Partial<typeof sessionsTable.$inferInsert> = { ...parsed.data };
    if (Object.hasOwn(parsed.data, "targetGovernorates")) {
      const targetGovernorates = [...new Set(parsed.data.targetGovernorates ?? [])];
      update.targetGovernorates = targetGovernorates;
      update.allGovernorates =
        parsed.data.allGovernorates === true || targetGovernorates.length === 4;
    }
    if (Object.hasOwn(parsed.data, "publicLinkEnabled")) {
      update.publicLinkEnabled = parsed.data.publicLinkEnabled ?? false;
    }
    if (
      Object.hasOwn(parsed.data, "reminderEmailGroupIds") ||
      Object.hasOwn(parsed.data, "reminderEmailGroupId")
    ) {
      const reminderEmailGroupIds = getSessionReminderEmailGroupIds(parsed.data);
      if (!(await allEmailGroupsExist(reminderEmailGroupIds))) {
        res.status(400).json({ error: "Select existing email groups." });
        return;
      }
      update.reminderEmailGroupIds = reminderEmailGroupIds;
      update.reminderEmailGroupId = reminderEmailGroupIds[0] ?? null;
    }
    if (Object.hasOwn(parsed.data, "accessEmailGroupIds")) {
      const accessEmailGroupIds = [...new Set(parsed.data.accessEmailGroupIds ?? [])];
      if (!(await allEmailGroupsExist(accessEmailGroupIds))) {
        res.status(400).json({ error: "Select existing email groups." });
        return;
      }
      update.accessEmailGroupIds = accessEmailGroupIds;
    }
    if (Object.hasOwn(parsed.data, "reminderCc")) {
      try {
        update.reminderCc = formatCcRecipients(parsed.data.reminderCc);
      } catch (error) {
        res.status(400).json({ error: error instanceof Error ? error.message : "Invalid CC address." });
        return;
      }
    }
    if (Object.hasOwn(parsed.data, "zoomUrl")) {
      try {
        update.zoomUrl = normalizeZoomUrl(parsed.data.zoomUrl);
      } catch (error) {
        res.status(400).json({ error: error instanceof Error ? error.message : "Invalid Zoom link." });
        return;
      }
    }
    const hasScheduleChange =
      Object.hasOwn(parsed.data, "sessionDate") ||
      Object.hasOwn(parsed.data, "startTime") ||
      Object.hasOwn(parsed.data, "endTime");
    if (hasScheduleChange) {
      const nextDate =
        parsed.data.sessionDate ??
        current.sessionDate ??
        (current.startsAt ? formatDateInTimeZone(current.startsAt) : "");
      const currentStartTime =
        normalizeTime(current.startTime) ??
        (current.startsAt ? formatTimeInTimeZone(current.startsAt) : null);
      const nextStartTime = Object.hasOwn(parsed.data, "startTime")
        ? parsed.data.startTime
        : currentStartTime;
      const nextEndTime = Object.hasOwn(parsed.data, "endTime")
        ? parsed.data.endTime
        : normalizeTime(current.endTime);
      if (!nextDate || !isValidSessionDate(nextDate)) {
        res.status(400).json({ error: "Enter a valid session date." });
        return;
      }
      const timeError = validateSessionTimes(nextStartTime, nextEndTime);
      if (timeError) {
        res.status(400).json({ error: timeError });
        return;
      }
      update.sessionDate = nextDate;
      update.startTime = nextStartTime;
      update.endTime = nextEndTime;
      update.startsAt = sessionDateTime(nextDate, nextStartTime);
    }
    const reminderEnabled =
      parsed.data.reminderEnabled ?? current.reminderEnabled;
    const reminderLeadMinutes =
      parsed.data.reminderLeadMinutes ?? current.reminderLeadMinutes;
    const nextStartsAt = hasScheduleChange
      ? (update.startsAt ?? null)
      : current.startsAt;
    if (reminderEnabled && !nextStartsAt) {
      res.status(400).json({
        error: "Add a session start time before scheduling its reminder.",
      });
      return;
    }
    const reminderScheduleKey = reminderEnabled
      ? getReminderScheduleKey(nextStartsAt, reminderLeadMinutes)
      : null;
    update.reminderEnabled = reminderEnabled;
    update.reminderLeadMinutes = reminderLeadMinutes;
    update.reminderScheduleKey = reminderScheduleKey;
    if (Object.hasOwn(parsed.data, "recordingUrl")) {
      try {
        update.recordingUrl = getDriveEmbedUrl(parsed.data.recordingUrl);
      } catch (error) {
        res.status(400).json({
          error:
            error instanceof Error ? error.message : "Invalid recording link.",
        });
        return;
      }
      update.recordingPublishedAt = update.recordingUrl ? new Date() : null;
    }

    const [session] = await db
      .update(sessionsTable)
      .set(update)
      .where(eq(sessionsTable.id, params.data.id))
      .returning();
    if (!session) {
      res.status(404).json({ error: "Session not found." });
      return;
    }
    if (session.reminderEnabled && session.startsAt && session.reminderScheduleKey) {
      await queueSessionReminderDeliveries(
        session.id,
        session.reminderScheduleKey,
        getReminderScheduledFor(session.startsAt, session.reminderLeadMinutes),
      );
    }
    res.json(UpdateSessionResponse.parse(normalizeSession(session)));
  },
);

router.delete(
  "/sessions/:id",
  requireAdmin,
  async (req, res): Promise<void> => {
    const params = DeleteSessionParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const [deleted] = await db
      .delete(sessionsTable)
      .where(eq(sessionsTable.id, params.data.id))
      .returning({ id: sessionsTable.id });
    if (!deleted) {
      res.status(404).json({ error: "Session not found." });
      return;
    }
    res.sendStatus(204);
  },
);

router.post("/participants", async (req, res): Promise<void> => {
  const parsed = RegisterParticipantBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const email = normalizeEmail(parsed.data.email);
  let [participant] = await db
    .select()
    .from(participantsTable)
    .where(eq(participantsTable.email, email))
    .limit(1);
  if (!participant) {
    try {
      [participant] = await db
        .insert(participantsTable)
        .values({
          name: parsed.data.name.trim(),
          email,
          language: parsed.data.language,
          approvalStatus: "pending",
        })
        .returning();
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "23505"
      ) {
        [participant] = await db
          .select()
          .from(participantsTable)
          .where(eq(participantsTable.email, email))
          .limit(1);
      } else {
        throw error;
      }
    }
  }
  if (!participant) {
    res.status(500).json({ error: "Participant registration could not be saved." });
    return;
  }

  res.status(200).json(
    RegisterParticipantResponse.parse({
      message: PARTICIPANT_REGISTRATION_ACKNOWLEDGEMENT,
    }),
  );
});

router.post("/participants/resend-verification", async (req, res): Promise<void> => {
  const parsed = ResendParticipantVerificationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const email = normalizeEmail(parsed.data.email);
  const now = new Date();
  const verificationToken = randomBytes(32).toString("base64url");
  const verificationHash = hashParticipantToken(verificationToken);
  const [participant] = await db
    .update(participantsTable)
    .set({
      verificationTokenHash: verificationHash,
      verificationExpiresAt: new Date(
        now.getTime() + PARTICIPANT_VERIFICATION_LIFETIME_MS,
      ),
      verificationRequestedAt: now,
    })
    .where(
      and(
        eq(participantsTable.email, email),
        eq(participantsTable.approvalStatus, "approved"),
        isNull(participantsTable.verifiedAt),
        or(
          isNull(participantsTable.verificationRequestedAt),
          lt(
            participantsTable.verificationRequestedAt,
            new Date(now.getTime() - PARTICIPANT_VERIFICATION_RESEND_MS),
          ),
        ),
      ),
    )
    .returning({
      id: participantsTable.id,
      name: participantsTable.name,
      email: participantsTable.email,
      governorate: participantsTable.governorate,
      language: participantsTable.language,
    });

  if (participant) {
    try {
      const emailCredentials = await getPortalEmailCredentials();
      const verificationUrl = new URL(
        `/?verify=${encodeURIComponent(verificationToken)}`,
        getPublicOrigin(req),
      ).toString();
      const subject = "Verify your email / أكد بريدك الإلكتروني";
      const name = escapeHtml(participant.name);
      const safeUrl = escapeHtml(verificationUrl);
      const html = `<p>Hello ${name},</p><p>Use the link below to verify your email and activate your registration in the Jusoor Career Development Program:</p><p><a href="${safeUrl}">Verify email address</a></p><p>This one-time link expires in 30 minutes.</p>
        <hr style="border:0;border-top:1px solid #E7E4E1;margin:22px 0;">
        <div dir="rtl" style="text-align:center;"><p>مرحباً ${name}،</p><p>استخدم الرابط أدناه لتأكيد بريدك الإلكتروني وتفعيل تسجيلك في برنامج جسور للتطوير المهني:</p><p><a href="${safeUrl}">تأكيد البريد الإلكتروني</a></p><p>ينتهي هذا الرابط لمرة واحدة خلال 30 دقيقة.</p></div>`;
      await sendEmail(
        emailCredentials.accessToken,
        participant.email,
        subject,
        html,
        emailCredentials.senderEmail,
        "both",
      );
    } catch {
      req.log.error(
        { participantId: participant.id },
        "Participant verification email could not be resent",
      );
      await db
        .update(participantsTable)
        .set({
          verificationTokenHash: null,
          verificationExpiresAt: null,
        })
        .where(
          and(
            eq(participantsTable.id, participant.id),
            eq(participantsTable.verificationTokenHash, verificationHash),
          ),
        );
    }
  }

  res.status(200).json(
    ResendParticipantVerificationResponse.parse({
      message: PARTICIPANT_VERIFICATION_RESEND_ACKNOWLEDGEMENT,
    }),
  );
});

router.post("/participants/verify-access", async (req, res): Promise<void> => {
  const parsed = VerifyParticipantAccessBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const now = new Date();
  const accessToken = randomBytes(32).toString("base64url");
  const [participant] = await db
    .update(participantsTable)
    .set({
      verifiedAt: now,
      accessTokenHash: hashParticipantToken(accessToken),
      verificationTokenHash: null,
      verificationExpiresAt: null,
      verificationRequestedAt: null,
    })
    .where(
      and(
        eq(
          participantsTable.verificationTokenHash,
          hashParticipantToken(parsed.data.token),
        ),
        gt(participantsTable.verificationExpiresAt, now),
        eq(participantsTable.approvalStatus, "approved"),
      ),
    )
    .returning();
  if (!participant) {
    res.status(400).json({ error: "This verification link is invalid or has expired." });
    return;
  }
  void queueUpcomingParticipantReminderDeliveries(participant.id, now).catch(
    (error: unknown) => {
      console.error(
        "Could not queue participant reminders after approval.",
        errorMessage(error),
      );
    },
  );
  res.json(
    VerifyParticipantAccessResponse.parse({
      accessToken,
      participant,
    }),
  );
});

router.post("/sessions/:id/viewing", async (req, res): Promise<void> => {
  const params = RecordViewingTimeParams.safeParse(req.params);
  const parsed = RecordViewingTimeBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [participant] = await db
    .select({
      id: participantsTable.id,
      email: participantsTable.email,
      governorate: participantsTable.governorate,
    })
    .from(participantsTable)
    .where(
      and(
        eq(
          participantsTable.accessTokenHash,
          hashParticipantToken(parsed.data.accessToken),
        ),
        eq(participantsTable.approvalStatus, "approved"),
        isNotNull(participantsTable.verifiedAt),
      ),
    );
  if (!participant) {
    res.status(401).json({ error: "Verify your email to record viewing activity." });
    return;
  }
    const [session] = await db
    .select({
      id: sessionsTable.id,
      cityEn: sessionsTable.cityEn,
      cityAr: sessionsTable.cityAr,
      allGovernorates: sessionsTable.allGovernorates,
      targetGovernorates: sessionsTable.targetGovernorates,
        accessEmailGroupIds: sessionsTable.accessEmailGroupIds,
    })
    .from(sessionsTable)
    .where(eq(sessionsTable.id, params.data.id));
  const isPortalAdmin = await hasPortalAdminAccess(participant.email);
    if (
      !session ||
      (!isPortalAdmin &&
        (!canAccessTraining(participant.governorate, session) ||
          !(await participantCanAccessSessionGroups(participant, session))))
    ) {
    res.status(404).json({ error: "Session not found." });
    return;
  }

  const [result] = await db
    .insert(viewingTable)
    .values({
      sessionId: session.id,
      participantId: participant.id,
      watchedSeconds: parsed.data.seconds,
      lastWatchedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [viewingTable.sessionId, viewingTable.participantId],
      set: {
        watchedSeconds: sql`${viewingTable.watchedSeconds} + ${parsed.data.seconds}`,
        lastWatchedAt: new Date(),
      },
    })
    .returning({ totalSeconds: viewingTable.watchedSeconds });
  res.json(RecordViewingTimeResponse.parse(result));
});

router.get("/admin/overview", requireAdmin, async (_req, res): Promise<void> => {
  const now = new Date();
  const today = formatDateInTimeZone(now);
  const [
    [participantCount],
    [sessionCount],
    [recordingCount],
    [upcomingCount],
    upcomingSessions,
  ] = await Promise.all([
    db
      .select({ value: count() })
      .from(participantsTable)
      .where(
        and(
          eq(participantsTable.approvalStatus, "approved"),
          isNotNull(participantsTable.verifiedAt),
        ),
      ),
    db.select({ value: count() }).from(sessionsTable),
    db
      .select({ value: count() })
      .from(sessionsTable)
      .where(isNotNull(sessionsTable.recordingUrl)),
    db
      .select({ value: count() })
      .from(sessionsTable)
      .where(gte(scheduledDateExpression, today)),
    db
      .select()
      .from(sessionsTable)
      .where(gte(scheduledDateExpression, today))
      .orderBy(asc(scheduledDateExpression), asc(sessionsTable.startTime))
      .limit(5),
  ]);
  res.json(
    GetAdminOverviewResponse.parse({
      participantCount: participantCount.value,
      sessionCount: sessionCount.value,
      recordingCount: recordingCount.value,
      upcomingCount: upcomingCount.value,
      upcomingSessions: upcomingSessions.map(normalizeSession),
    }),
  );
});

router.get(
  "/admin/participants",
  requireAdmin,
  async (_req, res): Promise<void> => {
    const participants = await db
      .select()
      .from(participantsTable)
      .orderBy(asc(participantsTable.name));
    res.json(ListParticipantsResponse.parse(participants));
  },
);

router.delete("/admin/team/members/:email", requireAdmin, async (req, res): Promise<void> => {
  const params = RemovePortalStaffParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Enter a valid staff email address." });
    return;
  }
  const email = normalizeEmail(params.data.email);
  if (email === process.env.PORTAL_ADMIN_EMAIL?.trim().toLowerCase()) {
    res.status(403).json({ error: "The primary administrator cannot be removed." });
    return;
  }
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: "Sign in is required." });
    return;
  }
  const user = await clerkClient.users.getUser(userId);
  if (user.primaryEmailAddress &&
      normalizeEmail(user.primaryEmailAddress.emailAddress) === email) {
    res.status(403).json({ error: "You cannot remove your own administrator access." });
    return;
  }
  const [removed] = await db
    .delete(portalAdminAccessTable)
    .where(eq(portalAdminAccessTable.email, email))
    .returning();
  if (!removed) {
    res.status(404).json({ error: "Staff member not found." });
    return;
  }
  // The database grant is checked on every admin request. Revocation failure
  // must not restore access or undo the removal of that grant.
  try {
    const status = await getPortalInvitationStatus(removed.clerkInvitationId);
    if (status === "valid") {
      await clerkClient.invitations.revokeInvitation(removed.clerkInvitationId);
    }
  } catch {
    req.log.warn("Removed staff access, but could not revoke its Clerk invitation.");
  }
  res.sendStatus(204);
});

router.delete("/admin/participants/:id", requireAdmin, async (req, res): Promise<void> => {
  const params = RemovePortalParticipantParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Enter a valid participant ID." });
    return;
  }
  // Foreign-key cascades remove viewing, reminders and group memberships.
  // Historical email delivery receipts remain intact for the administrator.
  const [removed] = await db
    .delete(participantsTable)
    .where(eq(participantsTable.id, params.data.id))
    .returning({ id: participantsTable.id });
  if (!removed) {
    res.status(404).json({ error: "Participant not found." });
    return;
  }
  res.sendStatus(204);
});

router.patch(
  "/admin/participants/:id/governorate",
  requireAdmin,
  async (req, res): Promise<void> => {
    const params = UpdateParticipantGovernorateParams.safeParse(req.params);
    const parsed = UpdateParticipantGovernorateBody.safeParse(req.body);
    if (!params.success || !parsed.success || !parsed.data.governorate.trim()) {
      res.status(400).json({ error: "Choose a governorate." });
      return;
    }
    const [participant] = await db
      .update(participantsTable)
      .set({ governorate: parsed.data.governorate.trim() })
      .where(eq(participantsTable.id, params.data.id))
      .returning();
    if (!participant) {
      res.status(404).json({ error: "Participant not found." });
      return;
    }
    res.json(UpdateParticipantGovernorateResponse.parse(participant));
  },
);

router.post(
  "/admin/participants/governorates/import",
  requireAdmin,
  async (req, res): Promise<void> => {
    const parsed = ImportParticipantGovernoratesBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const assignments = parsed.data.assignments.map((row) => ({
      email: normalizeEmail(row.email),
      governorate: row.governorate.trim(),
    }));
    const emails = assignments.map((row) => row.email);
    if (new Set(emails).size !== emails.length) {
      res.status(400).json({ error: "Each participant email can appear only once." });
      return;
    }

    const outcome = await db.transaction(async (tx) => {
      const people = await tx.select({ id: participantsTable.id, email: participantsTable.email })
        .from(participantsTable);
      const sessionsForLocations = await tx.select({
        cityEn: sessionsTable.cityEn,
        cityAr: sessionsTable.cityAr,
        allGovernorates: sessionsTable.allGovernorates,
      }).from(sessionsTable);
      const resolved = resolveParticipantGovernorateAssignments(
        assignments,
        people,
        sessionsForLocations,
      );
      if (!resolved.ok) return { ...resolved, updated: 0 };
      for (const row of resolved.assignments) {
        await tx.update(participantsTable)
          .set({ governorate: row.governorate })
          .where(eq(participantsTable.id, row.participantId));
      }
      return { ok: true as const, updated: resolved.assignments.length };
    });
    if (!outcome.ok) {
      res.status(400).json({
        error: "No assignments were saved. Review the participant emails and governorates.",
        unknownEmails: outcome.unknownEmails,
        invalidGovernorates: outcome.invalidGovernorates,
      });
      return;
    }
    res.json(ImportParticipantGovernoratesResponse.parse({ updated: outcome.updated }));
  },
);

router.post(
  "/admin/participants/:id/approve",
  requireAdmin,
  async (req, res): Promise<void> => {
    const params = ApproveAdminParticipantParams.safeParse(req.params);
    const parsed = ApproveAdminParticipantBody.safeParse(req.body ?? {});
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

    const [participant] = await db
      .select()
      .from(participantsTable)
      .where(eq(participantsTable.id, params.data.id))
      .limit(1);
    if (!participant) {
      res.status(404).json({ error: "Participant not found." });
      return;
    }
    if (!participant.governorate?.trim()) {
      res.status(400).json({ error: "Assign a governorate before approving this participant." });
      return;
    }
    if (participant.approvalStatus === "approved" && participant.verifiedAt) {
      res.status(409).json({ error: "This participant already has access." });
      return;
    }

    const now = new Date();
    if (
      participant.approvalStatus === "approved" &&
      participant.verificationRequestedAt &&
      now.getTime() - participant.verificationRequestedAt.getTime() <
        PARTICIPANT_VERIFICATION_RESEND_MS
    ) {
      res.status(409).json({
        error: "An access link was sent recently. Please wait before sending another.",
      });
      return;
    }

    let emailCredentials: PortalEmailCredentials;
    try {
      emailCredentials = await getPortalEmailCredentials();
    } catch (error) {
      res.status(error instanceof GmailSetupError ? 503 : 502).json({
        error: errorMessage(error),
      });
      return;
    }

    const verificationToken = randomBytes(32).toString("base64url");
    const verificationHash = hashParticipantToken(verificationToken);
    const [claimed] = await db
      .update(participantsTable)
      .set({
        approvalStatus: "approved",
        verificationTokenHash: verificationHash,
        verificationExpiresAt: new Date(
          now.getTime() + PARTICIPANT_VERIFICATION_LIFETIME_MS,
        ),
        verificationRequestedAt: now,
      })
      .where(
        and(
          eq(participantsTable.id, participant.id),
          isNull(participantsTable.verifiedAt),
          or(
            eq(participantsTable.approvalStatus, "pending"),
            isNull(participantsTable.verificationRequestedAt),
            lt(
              participantsTable.verificationRequestedAt,
              new Date(now.getTime() - PARTICIPANT_VERIFICATION_RESEND_MS),
            ),
          ),
        ),
      )
      .returning();
    if (!claimed) {
      res.status(409).json({
        error: "An access link was sent recently or this participant is already active.",
      });
      return;
    }

    const accessUrl = new URL(
      `/?verify=${encodeURIComponent(verificationToken)}`,
      getPublicOrigin(req),
    ).toString();
    const subject = "Your access request was approved / تمت الموافقة على طلب الوصول";
    const name = escapeHtml(participant.name);
    const safeUrl = escapeHtml(accessUrl);
    const html = `<p>Hello ${name},</p><p>Your request to join the Skills to work Sessions Hub has been approved.</p><p>Open the link below to verify your email and access sessions and recordings:</p><p><a href="${safeUrl}">Open the session portal</a></p><p>This one-time link expires in 30 minutes.</p>
      <hr style="border:0;border-top:1px solid #E7E4E1;margin:22px 0;">
      <div dir="rtl" style="text-align:center;"><p>مرحباً ${name}،</p><p>تمت الموافقة على طلبك للانضمام إلى بوابة مهارات للعمل.</p><p>افتح الرابط أدناه لتأكيد بريدك الإلكتروني والوصول إلى الجلسات والتسجيلات:</p><p><a href="${safeUrl}">افتح بوابة الجلسات</a></p><p>ينتهي هذا الرابط لمرة واحدة خلال 30 دقيقة.</p></div>`;

    try {
      await sendEmail(
        emailCredentials.accessToken,
        participant.email,
        subject,
        html,
        emailCredentials.senderEmail,
        "both",
        cc,
      );
    } catch (error) {
      await db
        .update(participantsTable)
        .set({
          verificationTokenHash: null,
          verificationExpiresAt: null,
          verificationRequestedAt: null,
        })
        .where(
          and(
            eq(participantsTable.id, participant.id),
            eq(participantsTable.verificationTokenHash, verificationHash),
          ),
        );
      res.status(502).json({ error: errorMessage(error) });
      return;
    }

    res.json(ApproveAdminParticipantResponse.parse(claimed));
  },
);

router.get(
  "/admin/sessions/:id/analytics",
  requireAdmin,
  async (req, res): Promise<void> => {
    const params = GetSessionAnalyticsParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const analytics = await db
      .select({
        participantId: participantsTable.id,
        name: participantsTable.name,
        email: participantsTable.email,
        governorate: participantsTable.governorate,
        watchedSeconds: sql<number>`coalesce(${viewingTable.watchedSeconds}, 0)`.mapWith(
          Number,
        ),
        lastWatchedAt: viewingTable.lastWatchedAt,
      })
      .from(participantsTable)
      .leftJoin(
        viewingTable,
        and(
          eq(viewingTable.participantId, participantsTable.id),
          eq(viewingTable.sessionId, params.data.id),
        ),
      )
      .where(
        and(
          eq(participantsTable.approvalStatus, "approved"),
          isNotNull(participantsTable.verifiedAt),
        ),
      )
      .orderBy(desc(sql`coalesce(${viewingTable.watchedSeconds}, 0)`));
    res.json(GetSessionAnalyticsResponse.parse(analytics));
  },
);

type AnnouncementRecipient = {
  email: string;
  name: string | null;
  participantId: number | null;
};

async function getAnnouncementRecipients(
  session: PortalSession,
  emailGroupIds: number[] = [],
): Promise<AnnouncementRecipient[] | null> {
  const approvedParticipants = await db
    .select({
      id: participantsTable.id,
      name: participantsTable.name,
      email: participantsTable.email,
      governorate: participantsTable.governorate,
    })
    .from(participantsTable)
    .innerJoin(sessionsTable, eq(sessionsTable.id, session.id))
    .where(
      and(
        eq(participantsTable.approvalStatus, "approved"),
        isNotNull(participantsTable.verifiedAt),
        sessionAudienceMatchSql(),
      ),
    );

  const recipients = new Map<string, AnnouncementRecipient>();
  for (const participant of approvedParticipants) {
    if (!canAccessTraining(participant.governorate, session)) continue;
    recipients.set(normalizeEmail(participant.email), {
      email: participant.email,
      name: participant.name,
      participantId: participant.id,
    });
  }

  const selectedGroupIds = [...new Set(emailGroupIds)];
  if (selectedGroupIds.length) {
    if (!(await allEmailGroupsExist(selectedGroupIds))) return null;

    const groupMembers = await db
      .select({
        participantId: emailGroupMembersTable.participantId,
        participantName: participantsTable.name,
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
      .where(inArray(emailGroupMembersTable.groupId, selectedGroupIds));

    for (const member of groupMembers) {
      const email = member.participantEmail ?? member.contactEmail;
      if (!email) continue;
      const key = normalizeEmail(email);
      const existing = recipients.get(key);
      if (!existing || (!existing.name && member.participantName)) {
        recipients.set(key, {
          email,
          name: member.participantName,
          participantId: member.participantId,
        });
      }
    }
  }

  return [...recipients.values()];
}

router.get(
  "/admin/announcement-recipient-count",
  requireAdmin,
  async (req, res): Promise<void> => {
    const params = GetAdminSessionAnnouncementRecipientCountQueryParams.safeParse(req.query);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const [session] = await db
      .select()
      .from(sessionsTable)
      .where(eq(sessionsTable.id, params.data.sessionId));
    if (!session) {
      res.status(404).json({ error: "Session not found." });
      return;
    }
    const emailGroupIds = params.data.emailGroupIds?.length
      ? params.data.emailGroupIds
      : params.data.emailGroupId == null
        ? []
        : [params.data.emailGroupId];
    const recipients = await getAnnouncementRecipients(session, emailGroupIds);
    if (!recipients) {
      res.status(404).json({ error: "Email group not found." });
      return;
    }
    res.json(
      GetAdminSessionAnnouncementRecipientCountResponse.parse({
        recipientCount: recipients.length,
      }),
    );
  },
);

async function getSessionReminderStatus(session: PortalSession) {
  const rows =
    session.reminderEnabled && session.reminderScheduleKey
      ? await db
          .select({
            participantId: reminderDeliveriesTable.participantId,
            name: participantsTable.name,
            email: sql<string>`coalesce(${reminderDeliveriesTable.recipientEmail}, ${participantsTable.email})`,
            status: reminderDeliveriesTable.status,
            sentAt: reminderDeliveriesTable.sentAt,
            errorMessage: reminderDeliveriesTable.errorMessage,
          })
          .from(reminderDeliveriesTable)
          .leftJoin(
            participantsTable,
            eq(reminderDeliveriesTable.participantId, participantsTable.id),
          )
          .innerJoin(
            sessionsTable,
            eq(reminderDeliveriesTable.sessionId, sessionsTable.id),
          )
          .where(
            and(
              eq(reminderDeliveriesTable.sessionId, session.id),
              or(
                eq(reminderDeliveriesTable.recipientIsGroup, true),
                and(
                  eq(participantsTable.approvalStatus, "approved"),
                  isNotNull(participantsTable.verifiedAt),
                  sessionAudienceMatchSql(),
                ),
              ),
              eq(
                reminderDeliveriesTable.scheduleKey,
                session.reminderScheduleKey,
              ),
            ),
          )
          .orderBy(asc(participantsTable.name), asc(reminderDeliveriesTable.recipientEmail))
      : [];
  const deliveries = rows.map((row) => ({
    participantId: row.participantId,
    name: row.name,
    email: row.email,
    status:
      row.status === "sent" || row.status === "failed"
        ? row.status
        : ("pending" as const),
    sentAt: row.sentAt,
    failureReason:
      row.status === "failed"
        ? getSafeReminderFailureReason(row.errorMessage)
        : null,
  }));
  const scheduledFor =
    session.reminderEnabled && session.startsAt
      ? getReminderScheduledFor(
          session.startsAt,
          session.reminderLeadMinutes,
        )
      : null;
  return GetAdminSessionReminderStatusResponse.parse({
    enabled: session.reminderEnabled,
    leadMinutes: session.reminderLeadMinutes,
    scheduledFor,
    pendingCount: deliveries.filter((item) => item.status === "pending")
      .length,
    sentCount: deliveries.filter((item) => item.status === "sent").length,
    failedCount: deliveries.filter((item) => item.status === "failed").length,
    deliveries,
  });
}

router.get(
  "/admin/reminder-failures",
  requireAdmin,
  async (_req, res): Promise<void> => {
    const failures = await getUpcomingReminderFailures();
    res.json(ListAdminReminderFailuresResponse.parse(failures));
  },
);

router.get(
  "/admin/sessions/:id/reminders",
  requireAdmin,
  async (req, res): Promise<void> => {
    const params = GetAdminSessionReminderStatusParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const [session] = await db
      .select()
      .from(sessionsTable)
      .where(eq(sessionsTable.id, params.data.id));
    if (!session) {
      res.status(404).json({ error: "Session not found." });
      return;
    }
    res.json(await getSessionReminderStatus(session));
  },
);

router.post(
  "/admin/sessions/:id/reminders/retry",
  requireAdmin,
  async (req, res): Promise<void> => {
    const params = RetryAdminSessionRemindersParams.safeParse(req.params);
    const parsed = RetryAdminSessionRemindersBody.safeParse(req.body ?? {});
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
    const [session] = await db
      .select()
      .from(sessionsTable)
      .where(eq(sessionsTable.id, params.data.id));
    if (!session) {
      res.status(404).json({ error: "Session not found." });
      return;
    }
    await retryFailedSessionReminderDeliveries(session, cc);
    res.json(await getSessionReminderStatus(session));
  },
);

function getAnnouncementDeliveryStatus(status: string) {
  return status === "sent" || status === "failed" ? status : "pending";
}

router.get(
  "/admin/sessions/:id/announcements",
  requireAdmin,
  async (req, res): Promise<void> => {
    const params = GetAdminSessionAnnouncementStatusParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const [session] = await db
      .select({ id: sessionsTable.id })
      .from(sessionsTable)
      .where(eq(sessionsTable.id, params.data.id));
    if (!session) {
      res.status(404).json({ error: "Session not found." });
      return;
    }

    const sends = await db
      .select()
      .from(announcementSendsTable)
      .where(eq(announcementSendsTable.sessionId, session.id))
      .orderBy(
        desc(announcementSendsTable.createdAt),
        desc(announcementSendsTable.id),
      );
    if (sends.length === 0) {
      res.json(GetAdminSessionAnnouncementStatusResponse.parse([]));
      return;
    }

    const deliveryRows = await db
      .select()
      .from(announcementDeliveriesTable)
      .where(inArray(
        announcementDeliveriesTable.sendId,
        sends.map((send) => send.id),
      ))
      .orderBy(asc(announcementDeliveriesTable.id));
    const deliveriesBySend = new Map<number, typeof deliveryRows>();
    for (const row of deliveryRows) {
      const rows = deliveriesBySend.get(row.sendId) ?? [];
      rows.push(row);
      deliveriesBySend.set(row.sendId, rows);
    }

    const results = sends.map((send) => {
      const deliveries = (deliveriesBySend.get(send.id) ?? []).map((row) => ({
        participantId: row.participantId,
        name: row.name,
        email: row.email,
        status: getAnnouncementDeliveryStatus(row.status),
        failureReason:
          row.status === "failed"
            ? row.errorMessage ?? "Gmail could not send this announcement."
            : null,
      }));
      return {
        sendId: send.id,
        kind: send.kind,
        sentAt: send.createdAt,
        sent: deliveries.filter((delivery) => delivery.status === "sent").length,
        failed: deliveries.filter((delivery) => delivery.status === "failed").length,
        pending: deliveries.filter((delivery) => delivery.status === "pending").length,
        deliveries,
      };
    });
    res.json(GetAdminSessionAnnouncementStatusResponse.parse(results));
  },
);

router.get(
  "/admin/sessions/:id/announcements/:sendId/failed-recipients",
  requireAdmin,
  async (req, res): Promise<void> => {
    const params = GetAdminAnnouncementFailedRecipientsParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }

    const [send] = await db
      .select()
      .from(announcementSendsTable)
      .where(and(
        eq(announcementSendsTable.id, params.data.sendId),
        eq(announcementSendsTable.sessionId, params.data.id),
      ));
    if (!send) {
      res.status(404).json({ error: "Announcement send not found." });
      return;
    }

    const failedDeliveries = await db
      .select({
        name: announcementDeliveriesTable.name,
        email: announcementDeliveriesTable.email,
      })
      .from(announcementDeliveriesTable)
      .where(and(
        eq(announcementDeliveriesTable.sendId, send.id),
        eq(announcementDeliveriesTable.status, "failed"),
      ))
      .orderBy(asc(announcementDeliveriesTable.id));

    res.json(GetAdminAnnouncementFailedRecipientsResponse.parse(
      failedDeliveries.map((delivery) => ({
        ...delivery,
        kind: send.kind,
        status: "failed",
      })),
    ));
  },
);

router.post(
  "/admin/announcements",
  requireAdmin,
  async (req, res): Promise<void> => {
    const parsed = SendAnnouncementBody.safeParse(req.body);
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
    const [session] = await db
      .select()
      .from(sessionsTable)
      .where(eq(sessionsTable.id, parsed.data.sessionId));
    if (!session) {
      res.status(404).json({ error: "Session not found." });
      return;
    }
    if (parsed.data.kind === "recording" && !session.recordingUrl) {
      res.status(400).json({ error: "Add a recording link before announcing it." });
      return;
    }
    const emailGroupIds = parsed.data.emailGroupIds?.length
      ? parsed.data.emailGroupIds
      : parsed.data.emailGroupId == null
        ? []
        : [parsed.data.emailGroupId];
    const recipients = await getAnnouncementRecipients(session, emailGroupIds);
    if (!recipients) {
      res.status(404).json({ error: "Email group not found." });
      return;
    }

    const [gmailConnection] = await db
      .select()
      .from(gmailConnectionsTable)
      .limit(1);
    if (!gmailConnection) {
      res.status(409).json({
        error: "Connect a Gmail mailbox in email settings before sending announcements.",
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
      const status = error instanceof GmailSetupError ? 503 : 502;
      res.status(status).json({ error: errorMessage(error) });
      return;
    }

    const portalOrigin = getPublicOrigin(req);
    const portalUrl = new URL(`/sessions/${session.id}`, portalOrigin).toString();
    const [send] = await db
      .insert(announcementSendsTable)
      .values({
        sessionId: session.id,
        kind: parsed.data.kind,
      })
      .returning();
    if (!send) {
      res.status(500).json({ error: "Could not record the announcement send." });
      return;
    }

    const pendingDeliveries = recipients.length > 0
      ? await db
          .insert(announcementDeliveriesTable)
          .values(recipients.map((recipient) => ({
            sendId: send.id,
            participantId: recipient.participantId,
            name: recipient.name,
            email: recipient.email,
            status: "pending",
          })))
          .returning()
      : [];
    if (pendingDeliveries.length !== recipients.length) {
      res.status(500).json({ error: "Could not record announcement recipients." });
      return;
    }
    const openedForEmail = recipients.length > 0 && !session.publicLinkEnabled;
    if (openedForEmail) {
      await db
        .update(sessionsTable)
        .set({ publicLinkEnabled: true })
        .where(eq(sessionsTable.id, session.id));
    }

    let sent = 0;
    let failed = 0;
    const deliveries = [];
    for (const [index, recipient] of recipients.entries()) {
      const delivery = pendingDeliveries[index];
      const greetingEn = recipient.name
        ? `Hello ${escapeHtml(recipient.name)},`
        : "Hello,";
      const greetingAr = recipient.name
        ? `مرحباً ${escapeHtml(recipient.name)}،`
        : "مرحباً،";
      const titleEn = escapeHtml(session.titleEn);
      const titleAr = escapeHtml(session.titleAr);
      const safePortalUrl = escapeHtml(portalUrl);
      const buttonStyle = "display:inline-block;border-radius:7px;background:#C0212E;padding:13px 22px;color:#FFFFFF;font-weight:700;text-decoration:none;";
      const subject = parsed.data.kind === "reminder"
        ? `Session reminder / تذكير بالجلسة: ${session.titleEn} | ${session.titleAr}`
        : `Recording available / التسجيل متاح: ${session.titleEn} | ${session.titleAr}`;
      const body = parsed.data.kind === "reminder"
        ? `<p style="margin:0 0 14px;text-align:center;">${greetingEn}</p><p style="margin:0 0 14px;text-align:center;">This is a reminder for our upcoming session: <strong>${titleEn}</strong>.</p><p style="margin:0 0 14px;text-align:center;">Session time: ${escapeHtml(formatSessionSchedule(session, "en"))}</p><p style="margin:22px 0;text-align:center;"><a href="${safePortalUrl}" style="${buttonStyle}">Open the session portal</a></p>
          <hr style="border:0;border-top:1px solid #E7E4E1;margin:22px 0;">
          <div dir="rtl" style="text-align:center;"><p style="margin:0 0 14px;">${greetingAr}</p><p style="margin:0 0 14px;">هذا تذكير بجلستنا القادمة: <strong>${titleAr}</strong>.</p><p style="margin:0 0 14px;">موعد الجلسة: ${escapeHtml(formatSessionSchedule(session, "ar"))}</p><p style="margin:22px 0;text-align:center;"><a href="${safePortalUrl}" style="${buttonStyle}">افتح بوابة الجلسات</a></p></div>`
        : `<p style="margin:0 0 14px;text-align:center;">${greetingEn}</p><p style="margin:0 0 14px;text-align:center;">The recording for <strong>${titleEn}</strong> is now available on the portal.</p><p style="margin:22px 0;text-align:center;"><a href="${safePortalUrl}" style="${buttonStyle}">Watch the recording</a></p>
          <hr style="border:0;border-top:1px solid #E7E4E1;margin:22px 0;">
          <div dir="rtl" style="text-align:center;"><p style="margin:0 0 14px;">${greetingAr}</p><p style="margin:0 0 14px;">أصبح تسجيل جلسة <strong>${titleAr}</strong> متاحاً الآن على البوابة.</p><p style="margin:22px 0;text-align:center;"><a href="${safePortalUrl}" style="${buttonStyle}">شاهد التسجيل</a></p></div>`;
      let deliveryStatus: "sent" | "failed";
      let failureReason: string | null = null;
      try {
        await sendEmail(
          accessToken,
          recipient.email,
          subject,
          body,
          gmailConnection.mailboxEmail,
          "both",
          cc,
        );
        deliveryStatus = "sent";
        sent += 1;
      } catch (error) {
        deliveryStatus = "failed";
        failureReason = "Gmail could not send this announcement. Check the connected mailbox and retry.";
        failed += 1;
        req.log?.warn(
          {
            error: error instanceof Error ? error.message : "Unknown Gmail error",
            participantId: recipient.participantId,
            emailGroupIds,
          },
          "Could not send session announcement",
        );
      }
      await db
        .update(announcementDeliveriesTable)
        .set({
          status: deliveryStatus,
          errorMessage: failureReason,
        })
        .where(eq(announcementDeliveriesTable.id, delivery.id));
      deliveries.push({
        participantId: recipient.participantId,
        name: recipient.name,
        email: recipient.email,
        status: deliveryStatus,
        failureReason,
      });
    }
    if (openedForEmail && sent === 0) {
      await db
        .update(sessionsTable)
        .set({ publicLinkEnabled: false })
        .where(eq(sessionsTable.id, session.id));
    }

    const result = SendAnnouncementResponse.parse({
      sendId: send.id,
      kind: parsed.data.kind,
      sentAt: send.createdAt,
      sent,
      failed,
      pending: 0,
      deliveries,
    });
    res.json(result);
  },
);

export default router;
