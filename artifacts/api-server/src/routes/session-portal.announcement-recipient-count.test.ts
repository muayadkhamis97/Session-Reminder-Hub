import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { Server } from "node:http";

const mocks = vi.hoisted(() => ({
  sendBrandedEmail: vi.fn(async (
    _accessToken: string,
    _recipient: string,
    _subject: string,
    _html: string,
    _senderEmail: string,
    _language: string,
    _cc: string[],
  ) => undefined),
  state: {
    selectResults: [] as Array<unknown[]>,
    insertResults: [] as Array<unknown[]>,
    insertValues: [] as unknown[],
    updateValues: [] as unknown[],
  },
  reminderFailures: vi.fn(async () => [] as Array<Record<string, unknown>>),
  retryFailedSessionReminderDeliveries: vi.fn(async (..._args: unknown[]) => {}),
  select: vi.fn(() => {
    const result = mocks.state.selectResults.shift() ?? [];
    const query = {
      from: vi.fn(() => query),
      leftJoin: vi.fn(() => query),
      innerJoin: vi.fn(() => query),
      where: vi.fn(() => query),
      limit: vi.fn(() => query),
      orderBy: vi.fn(() => query),
      then: (resolve: (value: unknown[]) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve(result).then(resolve, reject),
    };
    return query;
  }),
  insert: vi.fn(() => {
    let inserted: unknown;
    const query: {
      values: (value: unknown) => typeof query;
      returning: () => Promise<unknown[]>;
    } = {
      values: vi.fn((value: unknown) => {
        inserted = value;
        mocks.state.insertValues.push(value);
        return query;
      }),
      returning: vi.fn(async () => {
        void inserted;
        return mocks.state.insertResults.shift() ?? [];
      }),
    };
    return query;
  }),
  update: vi.fn(() => {
    const query: {
      set: (value: unknown) => typeof query;
      where: () => Promise<unknown[]>;
    } = {
      set: vi.fn((value: unknown) => {
        mocks.state.updateValues.push(value);
        return query;
      }),
      where: vi.fn(async () => []),
    };
    return query;
  }),
}));

vi.mock("@workspace/db", async () => {
  const schema = await import("@workspace/db/schema");
  return { ...schema, db: { select: mocks.select, insert: mocks.insert, update: mocks.update } };
});

vi.mock("../lib/scheduled-reminders", () => ({
  getReminderScheduleKey: vi.fn(),
  getReminderScheduledFor: vi.fn(),
  getUpcomingReminderFailures: mocks.reminderFailures,
  getSafeReminderFailureReason: vi.fn(),
  queueSessionReminderDeliveries: vi.fn(),
  queueUpcomingParticipantReminderDeliveries: vi.fn(),
  retryFailedSessionReminderDeliveries: mocks.retryFailedSessionReminderDeliveries,
}));

vi.mock("../middlewares/requirePortalAdmin", () => ({
  requirePortalAdmin: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

vi.mock("../lib/gmail", () => ({
  getGmailOAuthConfig: () => ({ encryptionKey: "test-key" }),
  decryptRefreshToken: () => "test-refresh-token",
  refreshGmailAccessToken: async () => "test-access-token",
}));

vi.mock("../lib/branded-email", () => ({
  sendBrandedEmail: mocks.sendBrandedEmail,
}));

import sessionPortalRouter from "./session-portal";

async function request(path: string, init?: RequestInit) {
  const app = express();
  app.use(express.json());
  app.use(sessionPortalRouter);
  const server = await new Promise<Server>((resolve) => {
    const listener = app.listen(0, () => resolve(listener));
  });

  try {
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Test server did not receive a TCP address.");
    }
    return await fetch(`http://127.0.0.1:${address.port}${path}`, init);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

describe("session announcement recipient count", () => {
  const session = {
    id: 12,
    cityEn: "Aleppo",
    cityAr: "حلب",
  };
  const eligibleParticipant = {
    id: 1,
    name: "Eligible participant",
    email: "eligible@example.com",
    governorate: "Aleppo",
  };
  const otherGovernorateParticipant = {
    id: 2,
    name: "Other governorate",
    email: "other@example.com",
    governorate: "Homs",
  };

  beforeEach(() => {
    mocks.state.selectResults = [];
    mocks.state.insertResults = [];
    mocks.state.insertValues = [];
    mocks.state.updateValues = [];
    mocks.select.mockClear();
    mocks.insert.mockClear();
    mocks.update.mockClear();
    mocks.sendBrandedEmail.mockClear();
    mocks.reminderFailures.mockReset();
    mocks.reminderFailures.mockResolvedValue([]);
    mocks.retryFailedSessionReminderDeliveries.mockClear();
  });

  it("returns the eligible participant count for an existing session", async () => {
    mocks.state.selectResults = [[session], [eligibleParticipant, otherGovernorateParticipant]];

    const response = await request("/admin/announcement-recipient-count?sessionId=12");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ recipientCount: 1 });
    expect(mocks.select).toHaveBeenCalledTimes(2);
  });

  it("adds selected group recipients and counts duplicate addresses once", async () => {
    mocks.state.selectResults = [
      [session],
      [eligibleParticipant, otherGovernorateParticipant],
      [{ id: 8 }],
      [
        { participantId: null, participantName: null, participantEmail: null, contactEmail: "ELIGIBLE@example.com" },
        { participantId: null, participantName: null, participantEmail: null, contactEmail: "manual@example.com" },
      ],
    ];

    const response = await request("/admin/announcement-recipient-count?sessionId=12&emailGroupId=8");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ recipientCount: 2 });
  });

  it("adds contacts from every selected group and deduplicates addresses", async () => {
    mocks.state.selectResults = [
      [session],
      [eligibleParticipant, otherGovernorateParticipant],
      [{ id: 8 }, { id: 9 }],
      [
        { participantId: null, participantName: null, participantEmail: null, contactEmail: "ELIGIBLE@example.com" },
        { participantId: null, participantName: null, participantEmail: null, contactEmail: "manual@example.com" },
        { participantId: null, participantName: null, participantEmail: null, contactEmail: "MANUAL@example.com" },
        { participantId: null, participantName: null, participantEmail: null, contactEmail: "second@example.com" },
      ],
    ];

    const response = await request(
      "/admin/announcement-recipient-count?sessionId=12&emailGroupIds=8&emailGroupIds=9",
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ recipientCount: 3 });
  });

  it("returns zero when there are no eligible participants or group recipients", async () => {
    mocks.state.selectResults = [[session], []];

    const response = await request("/admin/announcement-recipient-count?sessionId=12");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ recipientCount: 0 });
  });

  it("returns not found when the session does not exist", async () => {
    mocks.state.selectResults = [[]];

    const response = await request("/admin/announcement-recipient-count?sessionId=404");

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({ error: "Session not found." });
    expect(mocks.select).toHaveBeenCalledTimes(1);
  });

  it("forwards one-time CC recipients when an admin retries reminders", async () => {
    const session = {
      id: 12,
      reminderEnabled: false,
      reminderLeadMinutes: 1440,
      reminderScheduleKey: null,
      startsAt: null,
    };
    mocks.state.selectResults = [[session]];

    const response = await request("/admin/sessions/12/reminders/retry", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        cc: " Lead@Example.org; partner@example.org\nlead@example.org ",
      }),
    });

    expect(response.status).toBe(200);
    expect(mocks.retryFailedSessionReminderDeliveries).toHaveBeenCalledWith(
      session,
      ["lead@example.org", "partner@example.org"],
    );
  });

  it("saves recipient outcomes for recording announcements to eligible participants and the selected group", async () => {
    mocks.sendBrandedEmail.mockRejectedValueOnce(new Error("private provider details"));
    mocks.state.selectResults = [
      [{
        ...session,
        titleEn: "Workshop",
        titleAr: "ورشة",
        recordingUrl: "https://drive.google.com/file/d/example/preview",
        sessionDate: "2026-11-20",
        startTime: null,
        endTime: null,
        startsAt: null,
      }],
      [eligibleParticipant, otherGovernorateParticipant],
      [{ id: 8 }, { id: 9 }],
      [
        { participantId: 1, participantName: "Eligible participant", participantEmail: "eligible@example.com", contactEmail: null },
        { participantId: null, participantName: null, participantEmail: null, contactEmail: "manual@example.com" },
        { participantId: 2, participantName: "Other governorate", participantEmail: "other@example.com", contactEmail: null },
        { participantId: null, participantName: null, participantEmail: null, contactEmail: "second@example.com" },
      ],
      [{
        encryptedRefreshToken: "encrypted-test-token",
        mailboxEmail: "team@example.com",
      }],
    ];
    mocks.state.insertResults = [
      [{ id: 51, createdAt: new Date("2026-11-18T10:00:00.000Z") }],
      [{ id: 61 }, { id: 62 }, { id: 63 }, { id: 64 }],
    ];

    const response = await request("/admin/announcements", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        sessionId: 12,
        kind: "recording",
        emailGroupIds: [8, 9],
        cc: " Lead@Example.org; partner@example.org\nlead@example.org ",
      }),
    });

    const responseText = await response.text();
    expect(response.status, responseText).toBe(200);
    const responseBody = JSON.parse(responseText);
    expect(responseBody).toEqual({
      sendId: 51,
      kind: "recording",
      sentAt: "2026-11-18T10:00:00.000Z",
      sent: 3,
      failed: 1,
      pending: 0,
      deliveries: [
        {
          participantId: 1,
          name: "Eligible participant",
          email: "eligible@example.com",
          status: "failed",
          failureReason: "Gmail could not send this announcement. Check the connected mailbox and retry.",
        },
        {
          participantId: null,
          name: null,
          email: "manual@example.com",
          status: "sent",
          failureReason: null,
        },
        {
          participantId: 2,
          name: "Other governorate",
          email: "other@example.com",
          status: "sent",
          failureReason: null,
        },
        {
          participantId: null,
          name: null,
          email: "second@example.com",
          status: "sent",
          failureReason: null,
        },
      ],
    });
    expect(mocks.sendBrandedEmail).toHaveBeenCalledTimes(4);
    expect(mocks.sendBrandedEmail.mock.calls.map((call) => call[1]).sort()).toEqual([
      "eligible@example.com",
      "manual@example.com",
      "other@example.com",
      "second@example.com",
    ]);
    for (const call of mocks.sendBrandedEmail.mock.calls) {
      expect(call[6]).toEqual(["lead@example.org", "partner@example.org"]);
    }
    const emailHtml = mocks.sendBrandedEmail.mock.calls[0][3];
    expect(emailHtml).toContain('text-align:center');
    expect(emailHtml).toContain("Watch the recording");
    expect(emailHtml).toContain("background:#C0212E");
    expect(emailHtml).not.toContain("drive.google.com");
    expect(mocks.state.insertValues).toHaveLength(2);
    expect(mocks.state.insertValues[1]).toEqual([
      { sendId: 51, participantId: 1, name: "Eligible participant", email: "eligible@example.com", status: "pending" },
      { sendId: 51, participantId: null, name: null, email: "manual@example.com", status: "pending" },
      { sendId: 51, participantId: 2, name: "Other governorate", email: "other@example.com", status: "pending" },
      { sendId: 51, participantId: null, name: null, email: "second@example.com", status: "pending" },
    ]);
    expect(mocks.state.updateValues).toEqual([
      { publicLinkEnabled: true },
      { status: "failed", errorMessage: "Gmail could not send this announcement. Check the connected mailbox and retry." },
      { status: "sent", errorMessage: null },
      { status: "sent", errorMessage: null },
      { status: "sent", errorMessage: null },
    ]);
  });

  it("returns saved results for all announcement sends newest first", async () => {
    mocks.state.selectResults = [
      [{ id: 12 }],
      [
        { id: 9, sessionId: 12, kind: "recording", createdAt: new Date("2026-11-18T12:00:00.000Z") },
        { id: 8, sessionId: 12, kind: "recording", createdAt: new Date("2026-11-18T10:00:00.000Z") },
        { id: 7, sessionId: 12, kind: "reminder", createdAt: new Date("2026-11-17T10:00:00.000Z") },
      ],
      [
        { sendId: 9, participantId: 2, name: "Another participant", email: "another@example.com", status: "failed", errorMessage: "Mailbox rejected the message." },
        { sendId: 8, participantId: null, name: null, email: "manual@example.com", status: "sent", errorMessage: null },
        { sendId: 7, participantId: 1, name: "Eligible participant", email: "eligible@example.com", status: "failed", errorMessage: "Gmail could not send this announcement." },
      ],
    ];

    const response = await request("/admin/sessions/12/announcements");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual([
      {
        sendId: 9,
        kind: "recording",
        sentAt: "2026-11-18T12:00:00.000Z",
        sent: 0,
        failed: 1,
        pending: 0,
        deliveries: [{
          participantId: 2,
          name: "Another participant",
          email: "another@example.com",
          status: "failed",
          failureReason: "Mailbox rejected the message.",
        }],
      },
      {
        sendId: 8,
        kind: "recording",
        sentAt: "2026-11-18T10:00:00.000Z",
        sent: 1,
        failed: 0,
        pending: 0,
        deliveries: [{
          participantId: null,
          name: null,
          email: "manual@example.com",
          status: "sent",
          failureReason: null,
        }],
      },
      {
        sendId: 7,
        kind: "reminder",
        sentAt: "2026-11-17T10:00:00.000Z",
        sent: 0,
        failed: 1,
        pending: 0,
        deliveries: [{
          participantId: 1,
          name: "Eligible participant",
          email: "eligible@example.com",
          status: "failed",
          failureReason: "Gmail could not send this announcement.",
        }],
      },
    ]);
  });

  it("exports only failed recipients from the selected announcement send", async () => {
    mocks.state.selectResults = [
      [{ id: 9, sessionId: 12, kind: "recording" }],
      [
        { name: "Failed participant", email: "failed@example.com" },
        { name: null, email: "external@example.com" },
      ],
    ];

    const response = await request(
      "/admin/sessions/12/announcements/9/failed-recipients",
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual([
      {
        name: "Failed participant",
        email: "failed@example.com",
        kind: "recording",
        status: "failed",
      },
      {
        name: null,
        email: "external@example.com",
        kind: "recording",
        status: "failed",
      },
    ]);
  });

  it("does not export a send from another session", async () => {
    mocks.state.selectResults = [[]];

    const response = await request(
      "/admin/sessions/12/announcements/99/failed-recipients",
    );

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({
      error: "Announcement send not found.",
    });
    expect(mocks.select).toHaveBeenCalledTimes(1);
  });
});

describe("upcoming scheduled reminder failures", () => {
  beforeEach(() => {
    mocks.reminderFailures.mockReset();
    mocks.reminderFailures.mockResolvedValue([]);
  });

  it("lists upcoming sessions with active reminder failures", async () => {
    const failures = [{
      sessionId: 12,
      titleEn: "Career planning",
      titleAr: "التخطيط المهني",
      startsAt: "2026-11-20T12:00:00.000Z",
      failedCount: 2,
    }];
    mocks.reminderFailures.mockResolvedValue(failures);

    const response = await request("/admin/reminder-failures");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(failures);
    expect(mocks.reminderFailures).toHaveBeenCalledOnce();
  });

  it("returns no active warnings when all deliveries have recovered", async () => {
    const response = await request("/admin/reminder-failures");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual([]);
  });
});
