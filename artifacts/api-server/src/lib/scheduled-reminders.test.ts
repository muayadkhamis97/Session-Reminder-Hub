import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const state = {
    sessions: [] as Array<Record<string, unknown>>,
    participants: [] as Array<Record<string, unknown>>,
    deliveries: [] as Array<Record<string, unknown>>,
    emailGroupMembers: [] as Array<Record<string, unknown>>,
    gmailConnections: [] as Array<Record<string, unknown>>,
    reminderFailureRows: [] as Array<Record<string, unknown>>,
    deliveryReadBarrier: false,
    deliveryReadCount: 0,
    deliveryReadStatus: "pending",
    claimExpectedStatus: "pending",
    releaseDeliveryReads: (() => {}) as () => void,
    deliveryReadsReleased: null as Promise<void> | null,
    sendStarted: (() => {}) as () => void,
    sendGate: null as Promise<void> | null,
  };

  return {
    state,
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    sendGmailMessage: vi.fn(),
    getGmailOAuthConfig: vi.fn(() => ({ encryptionKey: "test-key" })),
    decryptRefreshToken: vi.fn(() => "refresh-token"),
    refreshGmailAccessToken: vi.fn(async () => "access-token"),
  };
});

vi.mock("@workspace/db", async () => {
  const schema = await import("@workspace/db/schema");
  return {
    ...schema,
    db: {
      select: mocks.select,
      insert: mocks.insert,
      update: mocks.update,
      delete: mocks.delete,
    },
  };
});

vi.mock("./gmail", () => ({
  decryptRefreshToken: mocks.decryptRefreshToken,
  getGmailOAuthConfig: mocks.getGmailOAuthConfig,
  refreshGmailAccessToken: mocks.refreshGmailAccessToken,
  sendGmailMessage: mocks.sendGmailMessage,
}));

vi.mock("./logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn() },
}));

import {
  participantsTable,
  emailGroupMembersTable,
  reminderDeliveriesTable,
  sessionsTable,
  gmailConnectionsTable,
} from "@workspace/db";
import {
  deliverDueReminders,
  buildReminderMessage,
  mergeReminderRecipients,
  getSafeReminderFailureReason,
  getUpcomingReminderFailures,
  getReminderScheduleKey,
  getReminderScheduledFor,
  queueUpcomingParticipantReminderDeliveries,
  queueSessionReminderDeliveries,
  recoverStaleReminderDeliveries,
  retryFailedSessionReminderDeliveries,
} from "./scheduled-reminders";

const now = new Date("2026-11-17T12:00:00.000Z");
const participant = {
  id: 41,
  name: "Test Participant",
  email: "participant@example.com",
  language: "en",
};

function getReminderHtml(message: string): string {
  const raw = Buffer.from(message, "base64url").toString("utf8");
  const htmlPart = raw.match(
    /Content-Type: text\/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([\s\S]*?)\r\n--portal_[^\r\n]+/,
  );
  expect(htmlPart?.[1]).toBeTruthy();
  return Buffer.from(htmlPart![1].replace(/\s/g, ""), "base64").toString("utf8");
}

function getCcHeader(message: string): string | undefined {
  const raw = Buffer.from(message, "base64url").toString("utf8");
  return raw.match(/^Cc: (.+)$/m)?.[1];
}

describe("bilingual scheduled reminder content", () => {
  it.each(["en", "ar"])("includes both languages for a %s-preference participant", (language) => {
    const html = getReminderHtml(buildReminderMessage(
      { ...participant, language },
      {
        id: 7,
        titleEn: "Career session",
        titleAr: "جلسة مهنية",
        startsAt: new Date("2026-11-17T22:00:00.000Z"),
      },
      "admin@example.com",
    ));
    expect(html).toContain("This is a reminder");
    expect(html).toContain("هذا تذكير");
    expect(html).toContain("Career session");
    expect(html).toContain("جلسة مهنية");
    expect(html).toContain(
      "Session time: Wednesday, November 18, 2026 at 1:00 AM",
    );
    expect(html).toContain(
      "موعد الجلسة: الأربعاء، 18 نوفمبر 2026 في 1:00 ص",
    );
  });

  it("escapes HTML-sensitive participant names and session titles", () => {
    const html = getReminderHtml(buildReminderMessage(
      { ...participant, name: `A&B <Name> "O'Neil"` },
      {
        id: 7,
        titleEn: `Career <Leadership & Growth> "Series"`,
        titleAr: `جلسة <قيادة & مهارات> 'مهنية'`,
        startsAt: new Date("2026-11-17T22:00:00.000Z"),
      },
      "admin@example.com",
    ));

    expect(html).toContain(`Hello A&amp;B &lt;Name&gt; &quot;O&#39;Neil&quot;,`);
    expect(html).toContain(
      `Career &lt;Leadership &amp; Growth&gt; &quot;Series&quot;`,
    );
    expect(html).toContain(
      `جلسة &lt;قيادة &amp; مهارات&gt; &#39;مهنية&#39;`,
    );
    expect(html).not.toContain("<Name>");
    expect(html).not.toContain("<Leadership");
    expect(html).not.toContain("<قيادة");
  });

  it("uses a neutral greeting for email-group contacts without names", () => {
    const html = getReminderHtml(buildReminderMessage(
      { name: null, email: "contact@example.com", language: "en" },
      {
        id: 7,
        titleEn: "Career session",
        titleAr: "جلسة مهنية",
        startsAt: new Date("2026-11-17T22:00:00.000Z"),
      },
      "admin@example.com",
    ));

    expect(html).toContain("<p>Hello,</p>");
    expect(html).toContain("<p>مرحباً،</p>");
    expect(html).not.toContain("Hello ,");
  });
});

describe("scheduled reminder recipient selection", () => {
  it("combines the email group with eligible participants and deduplicates addresses", () => {
    const recipients = mergeReminderRecipients(
      [
        {
          participantId: 41,
          name: "Eligible participant",
          email: "same@example.com",
          language: "en",
        },
        {
          participantId: 42,
          name: "Other participant",
          email: "other@example.com",
          language: "ar",
        },
      ],
      [
        {
          participantId: null,
          name: null,
          email: "SAME@example.com",
          language: "en",
        },
        {
          participantId: null,
          name: null,
          email: "contact@example.com",
          language: "en",
        },
        {
          participantId: null,
          name: null,
          email: "second-contact@example.com",
          language: "en",
        },
      ],
    );

    expect(recipients).toHaveLength(4);
    expect(recipients.find((item) => item.email === "same@example.com")).toMatchObject({
      participantId: 41,
      recipientIsGroup: true,
    });
    expect(recipients.find((item) => item.email === "other@example.com")?.recipientIsGroup).toBe(false);
    expect(recipients.find((item) => item.email === "contact@example.com")).toMatchObject({
      participantId: null,
      recipientIsGroup: true,
    });
    expect(recipients.find((item) => item.email === "second-contact@example.com")).toMatchObject({
      participantId: null,
      recipientIsGroup: true,
    });
  });

  it("queues selected group contacts alongside eligible participants once each", async () => {
    const currentSession = {
      ...schedule(new Date(now.getTime() + 3 * 60 * 60_000)),
      reminderEmailGroupId: 3,
      reminderEmailGroupIds: [3, 4],
    };
    mocks.state.sessions = [currentSession];
    mocks.state.emailGroupMembers = [
      {
        participantId: participant.id,
        participantName: participant.name,
        participantEmail: participant.email,
        participantLanguage: "en",
        contactEmail: null,
      },
      {
        participantId: null,
        participantName: null,
        participantEmail: null,
        participantLanguage: null,
        contactEmail: "external@example.com",
      },
      {
        participantId: null,
        participantName: null,
        participantEmail: null,
        participantLanguage: null,
        contactEmail: "second-external@example.com",
      },
    ];

    await queueSessionReminderDeliveries(
      currentSession.id,
      currentSession.reminderScheduleKey,
      getReminderScheduledFor(
        currentSession.startsAt,
        currentSession.reminderLeadMinutes,
      ),
    );

    expect(mocks.state.deliveries).toHaveLength(3);
    expect(mocks.state.deliveries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          participantId: participant.id,
          recipientEmail: participant.email,
          recipientIsGroup: true,
        }),
        expect.objectContaining({
          participantId: null,
          recipientEmail: "external@example.com",
          recipientIsGroup: true,
        }),
        expect.objectContaining({
          participantId: null,
          recipientEmail: "second-external@example.com",
          recipientIsGroup: true,
        }),
      ]),
    );
  });
});

describe("safe scheduled reminder failure reasons", () => {
  it("maps mailbox access errors to a readable reason without exposing details", () => {
    const reason = getSafeReminderFailureReason(
      new Error("Google could not refresh mailbox access. token=private-token"),
    );

    expect(reason).toBe(
      "Gmail access may have expired. Reconnect the mailbox and retry.",
    );
    expect(reason).not.toContain("private-token");
  });

  it("uses a generic safe reason for unrecognized provider errors", () => {
    const reason = getSafeReminderFailureReason(
      "https://provider.example/?secret=private-value",
    );

    expect(reason).toBe(
      "Gmail could not send this reminder. Check the Gmail connection and retry.",
    );
    expect(reason).not.toContain("provider.example");
    expect(reason).not.toContain("private-value");
  });
});

function schedule(startsAt: Date, leadMinutes = 60) {
  const scheduleKey = getReminderScheduleKey(startsAt, leadMinutes);
  if (!scheduleKey) throw new Error("Expected a schedule key.");
  return {
    id: 7,
    titleEn: "Career session",
    titleAr: "جلسة مهنية",
    reminderEnabled: true,
    reminderLeadMinutes: leadMinutes,
    reminderScheduleKey: scheduleKey,
    publicLinkEnabled: false,
    startsAt,
    reminderCc: null,
  };
}

function makeDelivery(
  sessionId: number,
  scheduleKey: string,
  scheduledFor: Date,
  participantId = participant.id,
) {
  return {
    id: 91,
    sessionId,
    participantId,
    scheduleKey,
    scheduledFor,
    status: "pending",
    sentAt: null,
    errorMessage: null,
    name: participant.name,
    email: participant.email,
    language: participant.language,
  };
}

function rowsFor(table: unknown): Array<Record<string, unknown>> {
  if (table === sessionsTable) {
    return mocks.state.sessions
      .filter(
        (item) =>
          item.reminderEnabled &&
          item.startsAt instanceof Date &&
          item.startsAt > new Date() &&
          item.reminderScheduleKey,
      )
      .map((item) => ({
        ...item,
        sessionId: item.id,
        scheduleKey: item.reminderScheduleKey,
        leadMinutes: item.reminderLeadMinutes,
      }));
  }
  if (table === gmailConnectionsTable) return mocks.state.gmailConnections;
  if (table === participantsTable) {
    return mocks.state.participants.map((participant) => ({
      ...participant,
      participantId: participant.id,
    }));
  }
  if (table === emailGroupMembersTable) return mocks.state.emailGroupMembers;
  if (table === reminderDeliveriesTable) {
    return mocks.state.deliveries
      .filter(
        (item) =>
          item.status === mocks.state.deliveryReadStatus &&
          (mocks.state.deliveryReadStatus !== "pending" ||
            (item.scheduledFor instanceof Date &&
              item.scheduledFor <= new Date())),
      )
      .map((item) => ({ ...item }));
  }
  return [];
}

function createSelectBuilder() {
  let table: unknown;
  let hasGrouping = false;
  const builder: Record<string, (...args: any[]) => any> = {
    from(value: unknown) {
      table = value;
      return builder;
    },
    where() {
      return builder;
    },
    innerJoin() {
      return builder;
    },
    leftJoin() {
      return builder;
    },
    orderBy() {
      return builder;
    },
    groupBy() {
      hasGrouping = true;
      return builder;
    },
    limit() {
      return Promise.resolve(rowsFor(table));
    },
    then(
      resolve: (value: unknown) => unknown,
      reject: (error: unknown) => unknown,
    ) {
      const result = hasGrouping
        ? mocks.state.reminderFailureRows
        : rowsFor(table);
      if (
        table !== reminderDeliveriesTable ||
        !mocks.state.deliveryReadBarrier
      ) {
        return Promise.resolve(result).then(resolve, reject);
      }
      mocks.state.deliveryReadCount += 1;
      if (mocks.state.deliveryReadCount === 2) {
        mocks.state.releaseDeliveryReads();
      }
      return mocks.state
        .deliveryReadsReleased!.then(() => result)
        .then(resolve, reject);
    },
  };
  return builder;
}

function createUpdateBuilder(table?: unknown) {
  let values: Record<string, unknown> = {};
  let applied = false;
  const apply = () => {
    if (applied) return [];
    applied = true;

    if (table === sessionsTable) {
      for (const session of mocks.state.sessions) {
        Object.assign(session, values);
      }
      return [];
    }

    if (values.status === "sending") {
      const pendingDelivery = mocks.state.deliveries.find(
        (item) => item.status === mocks.state.claimExpectedStatus,
      );
      if (!pendingDelivery) return [];
      Object.assign(pendingDelivery, values);
      return [{ id: pendingDelivery.id }];
    }

    for (const delivery of mocks.state.deliveries) {
      Object.assign(delivery, values);
    }
    return [];
  };
  const builder: Record<string, (...args: any[]) => any> = {
    set(nextValues: Record<string, unknown>) {
      values = nextValues;
      return builder;
    },
    where(_condition?: unknown) {
      return builder;
    },
    returning() {
      return Promise.resolve(apply());
    },
    then(
      resolve: (value: unknown) => unknown,
      reject: (error: unknown) => unknown,
    ) {
      return Promise.resolve(apply()).then(resolve, reject);
    },
  };
  return builder;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  mocks.state.sessions = [];
  mocks.state.participants = [{ ...participant }];
  mocks.state.deliveries = [];
  mocks.state.reminderFailureRows = [];
  mocks.state.gmailConnections = [
    {
      id: 1,
      mailboxEmail: "admin@example.com",
      encryptedRefreshToken: "encrypted-refresh-token",
    },
  ];
  mocks.state.deliveryReadBarrier = false;
  mocks.state.deliveryReadCount = 0;
  mocks.state.deliveryReadStatus = "pending";
  mocks.state.claimExpectedStatus = "pending";
  mocks.state.deliveryReadsReleased = new Promise<void>((resolve) => {
    mocks.state.releaseDeliveryReads = resolve;
  });
  mocks.state.sendGate = null;
  mocks.state.sendStarted = () => {};
  mocks.select.mockImplementation(() => createSelectBuilder());
  mocks.insert.mockImplementation(() => {
    let values: Array<Record<string, unknown>> = [];
    const saveValues = (updateOnConflict = false) => {
      for (const value of values) {
        const exists = mocks.state.deliveries.find(
          (delivery) =>
            delivery.sessionId === value.sessionId &&
            ((value.participantId != null &&
              delivery.participantId === value.participantId) ||
              (value.recipientEmail != null &&
                delivery.recipientEmail === value.recipientEmail)) &&
            delivery.scheduleKey === value.scheduleKey,
        );
        if (exists) {
          if (updateOnConflict) {
            exists.recipientEmail = value.recipientEmail ?? exists.recipientEmail;
            exists.recipientIsGroup = value.recipientIsGroup ?? false;
          }
          continue;
        }
        mocks.state.deliveries.push({
          id: mocks.state.deliveries.length + 1,
          status: "pending",
          sentAt: null,
          errorMessage: null,
          ...value,
        });
      }
    };
    return {
      values(nextValues: Array<Record<string, unknown>>) {
        values = nextValues;
        return {
          onConflictDoNothing: async () => {
            saveValues();
          },
          onConflictDoUpdate: async () => saveValues(true),
        };
      },
    };
  });
  mocks.update.mockImplementation((table: unknown) => createUpdateBuilder(table));
  mocks.delete.mockImplementation(() => ({
    where: async () => [],
  }));
  mocks.sendGmailMessage.mockImplementation(async () => {
    mocks.state.sendStarted();
    await mocks.state.sendGate;
  });
});

describe("upcoming reminder failure summary", () => {
  it("returns active session failures with numeric counts", async () => {
    const startsAt = new Date("2026-11-20T12:00:00.000Z");
    mocks.state.reminderFailureRows = [{
      sessionId: 7,
      titleEn: "Career session",
      titleAr: "جلسة مهنية",
      startsAt,
      failedCount: "2",
    }];

    const failures = await getUpcomingReminderFailures(now);

    expect(failures).toEqual([{
      sessionId: 7,
      titleEn: "Career session",
      titleAr: "جلسة مهنية",
      startsAt,
      failedCount: 2,
    }]);
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("scheduled session reminders", () => {
  it("sends saved CC recipients on automatically scheduled reminders", async () => {
    const currentSession = {
      ...schedule(new Date(now.getTime() + 30 * 60_000)),
      reminderCc: "lead@example.org, partner@example.org",
    };
    mocks.state.sessions = [currentSession];
    mocks.state.deliveries = [
      makeDelivery(
        currentSession.id,
        currentSession.reminderScheduleKey as string,
        getReminderScheduledFor(
          currentSession.startsAt as Date,
          currentSession.reminderLeadMinutes as number,
        ),
      ),
    ];

    await deliverDueReminders();

    expect(mocks.sendGmailMessage).toHaveBeenCalled();
    expect(getCcHeader(mocks.sendGmailMessage.mock.calls.at(-1)![1])).toBe(
      "lead@example.org, partner@example.org",
    );
    expect(currentSession.publicLinkEnabled).toBe(true);
  });

  it("keeps a session link closed when every scheduled reminder fails", async () => {
    const currentSession = schedule(new Date(now.getTime() + 30 * 60_000));
    mocks.state.sessions = [currentSession];
    mocks.state.deliveries = [
      makeDelivery(
        currentSession.id,
        currentSession.reminderScheduleKey as string,
        getReminderScheduledFor(
          currentSession.startsAt as Date,
          currentSession.reminderLeadMinutes as number,
        ),
      ),
    ];
    mocks.sendGmailMessage.mockRejectedValueOnce(new Error("mailbox unavailable"));

    await deliverDueReminders();

    expect(currentSession.publicLinkEnabled).toBe(false);
    expect(mocks.state.deliveries[0].status).toBe("failed");
  });

  it("combines saved and one-time CC recipients without duplicates on retry", async () => {
    const currentSession = {
      ...schedule(new Date(now.getTime() + 30 * 60_000)),
      reminderCc: "Saved@Example.org, shared@example.org",
    };
    mocks.state.sessions = [currentSession];
    mocks.state.deliveryReadStatus = "failed";
    mocks.state.claimExpectedStatus = "failed";
    mocks.state.deliveries = [
      {
        ...makeDelivery(
          currentSession.id,
          currentSession.reminderScheduleKey as string,
          getReminderScheduledFor(
            currentSession.startsAt as Date,
            currentSession.reminderLeadMinutes as number,
          ),
        ),
        status: "failed",
      },
    ];

    await retryFailedSessionReminderDeliveries(currentSession, [
      "shared@example.org",
      "once@example.org",
    ]);

    expect(mocks.sendGmailMessage).toHaveBeenCalledOnce();
    expect(getCcHeader(mocks.sendGmailMessage.mock.calls[0][1])).toBe(
      "saved@example.org, shared@example.org, once@example.org",
    );
    expect(currentSession.publicLinkEnabled).toBe(true);
  });

  it("recovers stale sends and retries a delivery only once", async () => {
    const currentSession = schedule(new Date(now.getTime() + 30 * 60_000));
    const recoveredDelivery = {
      ...makeDelivery(
        currentSession.id,
        currentSession.reminderScheduleKey as string,
        getReminderScheduledFor(
          currentSession.startsAt as Date,
          currentSession.reminderLeadMinutes as number,
        ),
      ),
      status: "sending",
      updatedAt: new Date(now.getTime() - 11 * 60_000),
    };
    mocks.state.deliveries = [recoveredDelivery];

    await recoverStaleReminderDeliveries(now);

    expect(recoveredDelivery).toMatchObject({
      status: "failed",
      errorMessage:
        "Delivery was interrupted by a server restart. You can retry it.",
    });

    mocks.state.deliveryReadStatus = "failed";
    mocks.state.claimExpectedStatus = "failed";
    mocks.state.deliveryReadBarrier = true;

    let releaseSend!: () => void;
    let markSendStarted!: () => void;
    mocks.state.sendGate = new Promise<void>((resolve) => {
      releaseSend = resolve;
    });
    const sendStarted = new Promise<void>((resolve) => {
      markSendStarted = resolve;
    });
    mocks.state.sendStarted = markSendStarted;

    const firstRetry = retryFailedSessionReminderDeliveries(currentSession);
    const secondRetry = retryFailedSessionReminderDeliveries(currentSession);
    await sendStarted;
    await secondRetry;

    expect(mocks.sendGmailMessage).toHaveBeenCalledTimes(1);
    expect(recoveredDelivery).toMatchObject({ status: "sending" });

    releaseSend();
    await firstRetry;

    expect(mocks.sendGmailMessage).toHaveBeenCalledTimes(1);
    expect(recoveredDelivery).toMatchObject({
      status: "sent",
      sentAt: expect.any(Date),
      errorMessage: null,
    });
  });

  it("sends only once when two workers read the same pending delivery", async () => {
    const currentSession = schedule(new Date(now.getTime() + 30 * 60_000));
    mocks.state.sessions = [currentSession];
    mocks.state.deliveries = [
      makeDelivery(
        currentSession.id,
        currentSession.reminderScheduleKey as string,
        getReminderScheduledFor(
          currentSession.startsAt as Date,
          currentSession.reminderLeadMinutes as number,
        ),
      ),
    ];
    mocks.state.deliveryReadBarrier = true;

    let releaseSend!: () => void;
    let markSendStarted!: () => void;
    const sendGate = new Promise<void>((resolve) => {
      releaseSend = resolve;
    });
    const sendStarted = new Promise<void>((resolve) => {
      markSendStarted = resolve;
    });
    mocks.state.sendGate = sendGate;
    mocks.state.sendStarted = markSendStarted;

    const firstWorker = deliverDueReminders();
    const secondWorker = deliverDueReminders();
    await sendStarted;
    await secondWorker;

    expect(mocks.sendGmailMessage).toHaveBeenCalledTimes(1);
    expect(mocks.state.deliveries[0]).toMatchObject({ status: "sending" });

    releaseSend();
    await firstWorker;
    expect(mocks.state.deliveries[0]).toMatchObject({ status: "sent" });
  });

  it("does not send an old reminder after the schedule is changed", async () => {
    const originalSession = schedule(new Date(now.getTime() + 30 * 60_000));
    const changedSession = schedule(new Date(now.getTime() + 2 * 60 * 60_000));
    mocks.state.sessions = [{ ...originalSession, ...changedSession }];
    mocks.state.deliveries = [
      makeDelivery(
        originalSession.id,
        originalSession.reminderScheduleKey as string,
        getReminderScheduledFor(
          originalSession.startsAt as Date,
          originalSession.reminderLeadMinutes as number,
        ),
      ),
    ];

    await deliverDueReminders();

    expect(mocks.sendGmailMessage).not.toHaveBeenCalled();
    expect(mocks.state.deliveries[0]).toMatchObject({ status: "pending" });
  });

  it("does not send a reminder after the schedule is disabled", async () => {
    const configuredSession = schedule(new Date(now.getTime() + 30 * 60_000));
    mocks.state.sessions = [
      {
        ...configuredSession,
        reminderEnabled: false,
        reminderScheduleKey: null,
      },
    ];
    mocks.state.deliveries = [
      makeDelivery(
        configuredSession.id,
        configuredSession.reminderScheduleKey as string,
        getReminderScheduledFor(
          configuredSession.startsAt as Date,
          configuredSession.reminderLeadMinutes as number,
        ),
      ),
    ];

    await deliverDueReminders();

    expect(mocks.sendGmailMessage).not.toHaveBeenCalled();
    expect(mocks.state.deliveries[0]).toMatchObject({ status: "pending" });
  });

  it("queues an existing reminder schedule for a participant who registers later", async () => {
    const configuredSession = schedule(
      new Date(now.getTime() + 3 * 60 * 60_000),
    );
    const lateParticipantId = 42;
    mocks.state.sessions = [configuredSession];

    await queueUpcomingParticipantReminderDeliveries(lateParticipantId, now);

    expect(mocks.state.deliveries).toContainEqual(
      expect.objectContaining({
        participantId: lateParticipantId,
        sessionId: configuredSession.id,
        scheduleKey: configuredSession.reminderScheduleKey,
        scheduledFor: getReminderScheduledFor(
          configuredSession.startsAt as Date,
          configuredSession.reminderLeadMinutes as number,
        ),
        status: "pending",
      }),
    );
  });
});
