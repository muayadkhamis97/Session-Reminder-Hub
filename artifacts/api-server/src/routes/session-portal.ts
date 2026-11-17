import { ReplitConnectors } from "@replit/connectors-sdk";
import {
  clerkClient,
  getAuth,
} from "@clerk/express";
import {
  CreateSessionBody,
  CreateSessionResponse,
  DeleteSessionParams,
  GetAdminOverviewResponse,
  GetSessionAnalyticsParams,
  GetSessionAnalyticsResponse,
  GetSessionParams,
  GetSessionResponse,
  ListParticipantsResponse,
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
} from "@workspace/api-zod";
import {
  db,
  participantsTable,
  sessionsTable,
  viewingTable,
} from "@workspace/db";
import { and, asc, count, desc, eq, gte, isNotNull, sql } from "drizzle-orm";
import {
  Router,
  type IRouter,
  type RequestHandler,
} from "express";

const router: IRouter = Router();
const connectors = new ReplitConnectors();

const requireAdmin: RequestHandler = async (req, res, next) => {
  const { userId } = getAuth(req);
  const configuredEmail = process.env.PORTAL_ADMIN_EMAIL?.trim().toLowerCase();

  if (!userId) {
    res.status(401).json({ error: "Sign in is required." });
    return;
  }
  if (!configuredEmail) {
    res.status(503).json({ error: "Administrator access is not configured." });
    return;
  }

  const user = await clerkClient.users.getUser(userId);
  const email = user.primaryEmailAddress?.emailAddress?.toLowerCase();
  if (email !== configuredEmail) {
    res.status(403).json({ error: "Administrator access is required." });
    return;
  }

  next();
};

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

function buildEmail(
  recipient: string,
  subject: string,
  html: string,
): string {
  const encodedSubject = Buffer.from(subject, "utf8").toString("base64");
  const message = [
    `To: ${recipient}`,
    `Subject: =?UTF-8?B?${encodedSubject}?=`,
    "MIME-Version: 1.0",
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(html, "utf8").toString("base64"),
  ].join("\r\n");
  return Buffer.from(message, "utf8").toString("base64url");
}

async function sendEmail(
  recipient: string,
  subject: string,
  html: string,
): Promise<void> {
  const response = await connectors.proxy(
    "google-mail",
    "/gmail/v1/users/me/messages/send",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ raw: buildEmail(recipient, subject, html) }),
    },
  );
  if (!response.ok) {
    throw new Error(`Gmail returned status ${response.status}.`);
  }
}

router.get("/sessions", async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(sessionsTable)
    .orderBy(asc(sessionsTable.startsAt));
  res.json(ListSessionsResponse.parse(rows));
});

router.get("/sessions/:id", async (req, res): Promise<void> => {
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
  res.json(GetSessionResponse.parse(session));
});

router.post("/sessions", requireAdmin, async (req, res): Promise<void> => {
  const parsed = CreateSessionBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  let recordingUrl: string | null;
  try {
    recordingUrl = getDriveEmbedUrl(parsed.data.recordingUrl);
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
      startsAt: new Date(parsed.data.startsAt),
      recordingUrl,
      recordingPublishedAt: recordingUrl ? new Date() : null,
    })
    .returning();
  res.status(201).json(CreateSessionResponse.parse(session));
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

    const update: Partial<typeof sessionsTable.$inferInsert> = {
      ...parsed.data,
    };
    if (parsed.data.startsAt) {
      update.startsAt = new Date(parsed.data.startsAt);
    }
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
    res.json(UpdateSessionResponse.parse(session));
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
  try {
    const [participant] = await db
      .insert(participantsTable)
      .values({
        name: parsed.data.name.trim(),
        email: parsed.data.email.trim().toLowerCase(),
        language: parsed.data.language,
      })
      .returning();
    res.status(201).json(RegisterParticipantResponse.parse(participant));
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "23505"
    ) {
      res.status(409).json({ error: "This email is already registered." });
      return;
    }
    throw error;
  }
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
    .select({ id: participantsTable.id })
    .from(participantsTable)
    .where(eq(participantsTable.id, parsed.data.participantId));
  if (!participant) {
    res.status(404).json({ error: "Participant registration not found." });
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
  const [
    [participantCount],
    [sessionCount],
    [recordingCount],
    [upcomingCount],
    upcomingSessions,
  ] = await Promise.all([
    db.select({ value: count() }).from(participantsTable),
    db.select({ value: count() }).from(sessionsTable),
    db
      .select({ value: count() })
      .from(sessionsTable)
      .where(isNotNull(sessionsTable.recordingUrl)),
    db
      .select({ value: count() })
      .from(sessionsTable)
      .where(gte(sessionsTable.startsAt, now)),
    db
      .select()
      .from(sessionsTable)
      .where(gte(sessionsTable.startsAt, now))
      .orderBy(asc(sessionsTable.startsAt))
      .limit(5),
  ]);
  res.json(
    GetAdminOverviewResponse.parse({
      participantCount: participantCount.value,
      sessionCount: sessionCount.value,
      recordingCount: recordingCount.value,
      upcomingCount: upcomingCount.value,
      upcomingSessions,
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
      .orderBy(desc(sql`coalesce(${viewingTable.watchedSeconds}, 0)`));
    res.json(GetSessionAnalyticsResponse.parse(analytics));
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

    const participants = await db.select().from(participantsTable);
    const origin = req.get("origin");
    const portalUrl = origin
      ? `${origin.replace(/\/$/, "")}/sessions/${session.id}`
      : `/sessions/${session.id}`;
    let sent = 0;
    let failed = 0;
    for (const participant of participants) {
      const isArabic = participant.language === "ar";
      const title = isArabic ? session.titleAr : session.titleEn;
      const subject =
        parsed.data.kind === "reminder"
          ? isArabic
            ? `تذكير بالجلسة القادمة: ${title}`
            : `Reminder: ${title}`
          : isArabic
            ? `تسجيل الجلسة أصبح متاحاً: ${title}`
            : `Recording available: ${title}`;
      const body =
        parsed.data.kind === "reminder"
          ? isArabic
            ? `<p>مرحباً ${escapeHtml(participant.name)}،</p><p>تذكير بجلستنا القادمة: <strong>${escapeHtml(title)}</strong>.</p><p>موعد الجلسة: ${new Intl.DateTimeFormat("ar", { dateStyle: "full", timeStyle: "short", timeZone: "Asia/Amman" }).format(session.startsAt)}</p><p><a href="${escapeHtml(portalUrl)}">افتح بوابة الجلسات</a></p>`
            : `<p>Hello ${escapeHtml(participant.name)},</p><p>This is a reminder for our upcoming session: <strong>${escapeHtml(title)}</strong>.</p><p>Session time: ${new Intl.DateTimeFormat("en", { dateStyle: "full", timeStyle: "short", timeZone: "Asia/Amman" }).format(session.startsAt)}</p><p><a href="${escapeHtml(portalUrl)}">Open the session portal</a></p>`
          : isArabic
            ? `<p>مرحباً ${escapeHtml(participant.name)}،</p><p>أصبح تسجيل جلسة <strong>${escapeHtml(title)}</strong> متاحاً الآن على البوابة.</p><p><a href="${escapeHtml(portalUrl)}">شاهد التسجيل</a></p>`
            : `<p>Hello ${escapeHtml(participant.name)},</p><p>The recording for <strong>${escapeHtml(title)}</strong> is now available in the portal.</p><p><a href="${escapeHtml(portalUrl)}">Watch the recording</a></p>`;
      try {
        await sendEmail(participant.email, subject, body);
        sent += 1;
      } catch (error) {
        failed += 1;
        req.log.warn(
          { error, participantId: participant.id },
          "Could not send participant announcement",
        );
      }
    }

    res.json(SendAnnouncementResponse.parse({ sent, failed }));
  },
);

export default router;
