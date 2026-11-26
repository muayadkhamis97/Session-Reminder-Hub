import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { Server } from "node:http";
import { createHash } from "node:crypto";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

const mocks = vi.hoisted(() => {
  const state = {
    participants: [] as Array<Record<string, unknown>>,
    sessions: [] as Array<Record<string, unknown>>,
    emailGroupMembers: [] as Array<Record<string, unknown>>,
    portalAdmins: [] as Array<Record<string, unknown>>,
    gmailConnections: [] as Array<Record<string, unknown>>,
    viewingRows: [] as Array<Record<string, unknown>>,
    insertedViewingValues: [] as Array<Record<string, unknown>>,
  };

  return {
    state,
    select: vi.fn(),
    update: vi.fn(),
    insert: vi.fn(),
    queueUpcomingParticipantReminderDeliveries: vi.fn(async () => {}),
    sendBrandedEmail: vi.fn(async (
      _accessToken: string,
      _recipient: string,
      _subject: string,
      _html: string,
      _senderEmail: string,
      _language: string,
      _cc: string[],
    ) => {}),
  };
});

vi.mock("@workspace/db", async () => {
  const schema = await import("@workspace/db/schema");
  return {
    ...schema,
    db: {
      select: mocks.select,
      update: mocks.update,
      insert: mocks.insert,
    },
  };
});

vi.mock("../lib/scheduled-reminders", () => ({
  queueUpcomingParticipantReminderDeliveries:
    mocks.queueUpcomingParticipantReminderDeliveries,
  getReminderScheduleKey: vi.fn(),
  getReminderScheduledFor: vi.fn(),
  queueSessionReminderDeliveries: vi.fn(),
  retryFailedSessionReminderDeliveries: vi.fn(),
}));

vi.mock("../lib/gmail", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/gmail")>();
  return {
    ...actual,
    getGmailOAuthConfig: vi.fn(() => ({ encryptionKey: "test-key" })),
    decryptRefreshToken: vi.fn(() => "refresh-token"),
    refreshGmailAccessToken: vi.fn(async () => "access-token"),
  };
});

vi.mock("../lib/branded-email", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/branded-email")>();
  return { ...actual, sendBrandedEmail: mocks.sendBrandedEmail };
});

vi.mock("../middlewares/requirePortalAdmin", () => ({
  requirePortalAdmin: (req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.get("x-test-admin") === "true") next();
    else res.status(403).json({ error: "Administrator access required." });
  },
}));

import {
  emailGroupMembersTable,
  gmailConnectionsTable,
  participantsTable,
  sessionsTable,
  viewingTable,
  portalAdminAccessTable,
} from "@workspace/db/schema";
import sessionPortalRouter from "./session-portal";

const dialect = new PgDialect();

function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function makeToken(prefix: string): string {
  return prefix.padEnd(43, "x");
}

function compileWhere(condition: unknown) {
  return dialect.sqlToQuery(condition as SQL);
}

function matchesWhere(
  row: Record<string, unknown>,
  table: unknown,
  condition: unknown,
): boolean {
  if (!condition) return true;
  const query = compileWhere(condition);
  const sql = query.sql;
  const params = query.params;

  if (table === participantsTable) {
    if (
      sql.includes("verification_token_hash") &&
      row.verificationTokenHash !== params[0]
    ) {
      return false;
    }
    if (
      sql.includes("verification_expires_at") &&
      (!(row.verificationExpiresAt instanceof Date) ||
        row.verificationExpiresAt <= new Date(String(params[1])))
    ) {
      return false;
    }
    if (
      sql.includes("access_token_hash") &&
      row.accessTokenHash !== params[0]
    ) {
      return false;
    }
    if (
      sql.includes("approval_status") &&
      !params.includes(row.approvalStatus)
    ) {
      return false;
    }
    if (sql.includes('"verified_at" is not null') && row.verifiedAt == null) {
      return false;
    }
  }

  if (
    table === portalAdminAccessTable &&
    sql.includes("email") &&
    row.email !== params[0]
  ) {
    return false;
  }

  if (table === sessionsTable && sql.includes("id") && row.id !== params[0]) {
    return false;
  }

  return true;
}

function makeParticipant(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: 41,
    name: "Test Participant",
    email: "participant@example.com",
    language: "en",
    governorate: "Aleppo",
    approvalStatus: "approved",
    verificationTokenHash: null,
    verificationExpiresAt: null,
    verificationRequestedAt: null,
    verifiedAt: new Date("2026-11-17T11:00:00.000Z"),
    accessTokenHash: null,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    ...overrides,
  };
}

async function request(
  method: "POST" | "GET" | "PATCH",
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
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
    return await fetch(`http://127.0.0.1:${address.port}${path}`, {
      method,
      headers: { "content-type": "application/json", ...headers },
      ...(method !== "GET" ? { body: JSON.stringify(body) } : {}),
    });
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

describe("participant verification and viewing access", () => {
  beforeEach(() => {
    mocks.state.participants = [];
    mocks.state.emailGroupMembers = [];
    mocks.state.portalAdmins = [];
    mocks.state.sessions = [{
      id: 7, titleEn: "Aleppo training", titleAr: "تدريب حلب",
      descriptionEn: "", descriptionAr: "", sessionDate: "2026-12-01",
      startTime: null, endTime: null, cityEn: "Aleppo", cityAr: "حلب",
      allGovernorates: false,
      targetGovernorates: [],
      publicLinkEnabled: false,
      accessEmailGroupIds: [],
      deliveryType: "online", venueEn: null, venueAr: null, startsAt: null,
      recordingUrl: null, zoomUrl: "https://us02web.zoom.us/j/example",
      recordingPublishedAt: null, reminderEnabled: false,
      reminderLeadMinutes: 1440, createdAt: new Date("2026-01-01"),
    }];
    mocks.state.gmailConnections = [{
      encryptedRefreshToken: "encrypted-refresh-token",
      mailboxEmail: "admin@example.com",
    }];
    mocks.state.viewingRows = [];
    mocks.state.insertedViewingValues = [];
    mocks.queueUpcomingParticipantReminderDeliveries.mockClear();
    mocks.sendBrandedEmail.mockClear();

    mocks.select.mockImplementation(() => {
      let table: unknown;
      let condition: unknown;
      const rows = () => {
        const source =
          table === participantsTable
            ? mocks.state.participants
            : table === emailGroupMembersTable
              ? mocks.state.emailGroupMembers
            : table === portalAdminAccessTable
              ? mocks.state.portalAdmins
            : table === sessionsTable
              ? mocks.state.sessions
              : table === gmailConnectionsTable
                ? mocks.state.gmailConnections
              : [];
        return source.filter((row) => matchesWhere(row, table, condition));
      };
      const query: {
        from: (selectedTable: unknown) => typeof query;
        leftJoin: (...args: unknown[]) => typeof query;
        where: (whereCondition: unknown) => typeof query;
        orderBy: (...columns: unknown[]) => typeof query;
        limit: (count: number) => Promise<Array<Record<string, unknown>>>;
        then: (
          resolve: (value: Array<Record<string, unknown>>) => unknown,
          reject?: (reason: unknown) => unknown,
        ) => Promise<unknown>;
      } = {
        from(selectedTable) {
          table = selectedTable;
          return query;
        },
        leftJoin() {
          return query;
        },
        where(whereCondition) {
          condition = whereCondition;
          return query;
        },
        orderBy() {
          return query;
        },
        limit(count) {
          return Promise.resolve(rows().slice(0, count));
        },
        then(resolve, reject) {
          return Promise.resolve(rows()).then(resolve, reject);
        },
      };
      return query;
    });

    mocks.update.mockImplementation(() => {
      let values: Record<string, unknown> = {};
      let condition: unknown;
      const query = {
        set(nextValues: Record<string, unknown>) {
          values = nextValues;
          return query;
        },
        where(whereCondition: unknown) {
          condition = whereCondition;
          return query;
        },
        async returning() {
          const updated = mocks.state.participants.filter((participant) =>
            matchesWhere(participant, participantsTable, condition),
          );
          for (const participant of updated) {
            Object.assign(participant, values);
          }
          return updated.map((participant) => ({ ...participant }));
        },
      };
      return query;
    });

    mocks.insert.mockImplementation(() => {
      let values: Record<string, unknown> = {};
      const query = {
        values(nextValues: Record<string, unknown>) {
          values = nextValues;
          mocks.state.insertedViewingValues.push({ ...values });
          return query;
        },
        onConflictDoUpdate() {
          return query;
        },
        async returning() {
          const existing = mocks.state.viewingRows.find(
            (row) =>
              row.sessionId === values.sessionId &&
              row.participantId === values.participantId,
          );
          const totalSeconds =
            Number(existing?.watchedSeconds ?? 0) +
            Number(values.watchedSeconds ?? 0);
          const result = { ...values, watchedSeconds: totalSeconds };
          if (existing) Object.assign(existing, result);
          else mocks.state.viewingRows.push(result);
          return [{ totalSeconds }];
        },
      };
      return query;
    });
  });

  afterEach(() => {
    mocks.select.mockReset();
    mocks.update.mockReset();
    mocks.insert.mockReset();
  });

  it("rejects an invalid verification token", async () => {
    const validToken = makeToken("valid-verification-token");
    mocks.state.participants = [
      makeParticipant({
        verificationTokenHash: tokenHash(validToken),
        verificationExpiresAt: new Date(Date.now() + 60_000),
      }),
    ];

    const response = await request("POST", "/participants/verify-access", {
      token: makeToken("invalid-verification-token"),
    });

    expect(response.status).toBe(400);
    expect(mocks.state.participants[0].verifiedAt).toBeInstanceOf(Date);
    expect(mocks.state.participants[0].accessTokenHash).toBeNull();
  });

  it("rejects an expired verification token", async () => {
    const token = makeToken("expired-verification-token");
    mocks.state.participants = [
      makeParticipant({
        verifiedAt: null,
        verificationTokenHash: tokenHash(token),
        verificationExpiresAt: new Date(Date.now() - 1),
      }),
    ];

    const response = await request("POST", "/participants/verify-access", {
      token,
    });

    expect(response.status).toBe(400);
    expect(mocks.state.participants[0].verifiedAt).toBeNull();
    expect(mocks.state.participants[0].verificationTokenHash).toBe(
      tokenHash(token),
    );
  });

  it("consumes a valid verification link so it cannot be reused", async () => {
    const token = makeToken("single-use-verification-token");
    mocks.state.participants = [
      makeParticipant({
        verifiedAt: null,
        verificationTokenHash: tokenHash(token),
        verificationExpiresAt: new Date(Date.now() + 60_000),
      }),
    ];

    const firstResponse = await request("POST", "/participants/verify-access", {
      token,
    });
    const firstBody = (await firstResponse.json()) as {
      accessToken: string;
      participant: { id: number };
    };
    const secondResponse = await request(
      "POST",
      "/participants/verify-access",
      { token },
    );

    expect(firstResponse.status).toBe(200);
    expect(firstBody.participant.id).toBe(41);
    expect(firstBody.accessToken).toHaveLength(43);
    expect(secondResponse.status).toBe(400);
    expect(mocks.state.participants[0].verificationTokenHash).toBeNull();
  });

  it("rejects viewing activity from an unverified participant token", async () => {
    const accessToken = makeToken("unverified-access-token");
    mocks.state.participants = [
      makeParticipant({
        verifiedAt: null,
        accessTokenHash: tokenHash(accessToken),
      }),
    ];

    const response = await request("POST", "/sessions/7/viewing", {
      accessToken,
      seconds: 10,
    });

    expect(response.status).toBe(401);
    expect(mocks.state.insertedViewingValues).toEqual([]);
  });

  it("rejects a token that does not belong to an approved participant", async () => {
    const knownToken = makeToken("another-participants-token");
    mocks.state.participants = [
      makeParticipant({
        accessTokenHash: tokenHash(knownToken),
      }),
    ];

    const response = await request("POST", "/sessions/7/viewing", {
      accessToken: makeToken("mismatched-access-token"),
      seconds: 10,
    });

    expect(response.status).toBe(401);
    expect(mocks.state.insertedViewingValues).toEqual([]);
  });

  it("records viewing time only for the participant bound to the token", async () => {
    const accessToken = makeToken("bound-participant-access-token");
    mocks.state.participants = [
      makeParticipant({
        id: 41,
        accessTokenHash: tokenHash(accessToken),
      }),
      makeParticipant({
        id: 99,
        email: "other@example.com",
        accessTokenHash: tokenHash(makeToken("other-participant-token")),
      }),
    ];

    const response = await request("POST", "/sessions/7/viewing", {
      accessToken,
      seconds: 12,
      participantId: 99,
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ totalSeconds: 12 });
    expect(mocks.state.insertedViewingValues).toEqual([
      {
        sessionId: 7,
        participantId: 41,
        watchedSeconds: 12,
        lastWatchedAt: expect.any(Date),
      },
    ]);
    expect(mocks.state.viewingRows).toHaveLength(1);
    expect(mocks.state.viewingRows[0]).toMatchObject({
      sessionId: 7,
      participantId: 41,
      watchedSeconds: 12,
    });
    expect(mocks.state.viewingRows[0]).not.toMatchObject({ participantId: 99 });
  });

  it("accumulates repeated viewing time without changing participant ownership", async () => {
    const accessToken = makeToken("repeated-viewing-access-token");
    mocks.state.participants = [
      makeParticipant({
        id: 41,
        accessTokenHash: tokenHash(accessToken),
      }),
      makeParticipant({
        id: 99,
        email: "other@example.com",
        accessTokenHash: tokenHash(makeToken("other-participant-token")),
      }),
    ];

    const firstResponse = await request("POST", "/sessions/7/viewing", {
      accessToken,
      seconds: 12,
      participantId: 99,
    });
    const secondResponse = await request("POST", "/sessions/7/viewing", {
      accessToken,
      seconds: 8,
      participantId: 99,
    });

    expect(firstResponse.status).toBe(200);
    await expect(firstResponse.json()).resolves.toEqual({ totalSeconds: 12 });
    expect(secondResponse.status).toBe(200);
    await expect(secondResponse.json()).resolves.toEqual({ totalSeconds: 20 });
    expect(mocks.state.insertedViewingValues).toHaveLength(2);
    expect(mocks.state.insertedViewingValues).toEqual([
      expect.objectContaining({
        sessionId: 7,
        participantId: 41,
        watchedSeconds: 12,
      }),
      expect.objectContaining({
        sessionId: 7,
        participantId: 41,
        watchedSeconds: 8,
      }),
    ]);
    expect(mocks.state.viewingRows).toHaveLength(1);
    expect(mocks.state.viewingRows[0]).toMatchObject({
      sessionId: 7,
      participantId: 41,
      watchedSeconds: 20,
    });
    expect(mocks.state.viewingRows.map((row) => row.participantId)).toEqual([41]);
  });

  it("lists only trainings in the authenticated participant's governorate", async () => {
    const accessToken = makeToken("governorate-access");
    mocks.state.participants = [makeParticipant({ accessTokenHash: tokenHash(accessToken) })];
    mocks.state.sessions.push({ ...mocks.state.sessions[0], id: 8, cityEn: "Homs", cityAr: "حمص" });
    const response = await request("GET", "/sessions", undefined, { authorization: `Bearer ${accessToken}` });
    expect(response.status).toBe(200);
    expect(((await response.json()) as Array<{ id: number }>).map((item) => item.id)).toEqual([7]);
  });

  it("allows anyone with an enabled session link to open only that session", async () => {
    mocks.state.sessions[0].publicLinkEnabled = true;

    const detailResponse = await request("GET", "/sessions/7");
    const listResponse = await request("GET", "/sessions");
    const session = (await detailResponse.json()) as {
      id: number;
      publicLinkEnabled: boolean;
      zoomUrl: string | null;
    };

    expect(detailResponse.status).toBe(200);
    expect(session).toMatchObject({
      id: 7,
      publicLinkEnabled: true,
      zoomUrl: null,
    });
    expect(listResponse.status).toBe(403);
  });

  it("lets a participant open a public session outside their governorate without listing it", async () => {
    const accessToken = makeToken("public-link-out-of-governorate");
    mocks.state.sessions[0].publicLinkEnabled = true;
    mocks.state.participants = [
      makeParticipant({ governorate: "Homs", accessTokenHash: tokenHash(accessToken) }),
    ];

    const detailResponse = await request(
      "GET",
      "/sessions/7",
      undefined,
      { authorization: `Bearer ${accessToken}` },
    );
    const listResponse = await request(
      "GET",
      "/sessions",
      undefined,
      { authorization: `Bearer ${accessToken}` },
    );

    expect(detailResponse.status).toBe(200);
    expect(await listResponse.json()).toEqual([]);
  });

  it("allows a participant from either selected governorate and hides other governorates", async () => {
    const accessToken = makeToken("two-governorate-training-access");
    mocks.state.participants = [makeParticipant({
      governorate: "Homs",
      accessTokenHash: tokenHash(accessToken),
    })];
    mocks.state.sessions.push(
      {
        ...mocks.state.sessions[0],
        id: 8,
        targetGovernorates: ["Aleppo", "Homs"],
      },
      {
        ...mocks.state.sessions[0],
        id: 9,
        targetGovernorates: ["Aleppo", "Damascus"],
      },
    );

    const listResponse = await request(
      "GET",
      "/sessions",
      undefined,
      { authorization: `Bearer ${accessToken}` },
    );
    const hiddenSessionResponse = await request(
      "GET",
      "/sessions/9",
      undefined,
      { authorization: `Bearer ${accessToken}` },
    );

    expect(((await listResponse.json()) as Array<{ id: number }>).map((item) => item.id)).toEqual([8]);
    expect(hiddenSessionResponse.status).toBe(404);
  });

  it("lets assigned participants from every governorate view an all-governorates session", async () => {
    const accessToken = makeToken("all-governorates-training-access");
    mocks.state.participants = [makeParticipant({
      governorate: "Homs",
      accessTokenHash: tokenHash(accessToken),
    })];
    mocks.state.sessions.push({
      ...mocks.state.sessions[0],
      id: 8,
      cityEn: "Aleppo",
      cityAr: "حلب",
      allGovernorates: true,
    });

    const listResponse = await request(
      "GET",
      "/sessions",
      undefined,
      { authorization: `Bearer ${accessToken}` },
    );
    const detailResponse = await request(
      "GET",
      "/sessions/8",
      undefined,
      { authorization: `Bearer ${accessToken}` },
    );
    const viewingResponse = await request(
      "POST",
      "/sessions/8/viewing",
      { accessToken, seconds: 12 },
    );

    expect(((await listResponse.json()) as Array<{ id: number }>).map((item) => item.id)).toContain(8);
    expect(detailResponse.status).toBe(200);
    expect(viewingResponse.status).toBe(200);
    expect(mocks.state.insertedViewingValues).toContainEqual(expect.objectContaining({
      sessionId: 8,
      participantId: 41,
      watchedSeconds: 12,
    }));
  });

  it("requires membership in a selected session access group", async () => {
    const accessToken = makeToken("session-access-group");
    mocks.state.participants = [makeParticipant({ accessTokenHash: tokenHash(accessToken) })];
    mocks.state.sessions[0].accessEmailGroupIds = [76, 77];
    mocks.state.emailGroupMembers = [{
      groupId: 77,
      participantId: 41,
      contactId: null,
      contactEmail: null,
    }];

    const listResponse = await request(
      "GET",
      "/sessions",
      undefined,
      { authorization: `Bearer ${accessToken}` },
    );
    const detailResponse = await request(
      "GET",
      "/sessions/7",
      undefined,
      { authorization: `Bearer ${accessToken}` },
    );
    const viewingResponse = await request(
      "POST",
      "/sessions/7/viewing",
      { accessToken, seconds: 12 },
    );

    expect(((await listResponse.json()) as Array<{ id: number }>).map((item) => item.id)).toEqual([7]);
    expect(detailResponse.status).toBe(200);
    expect(viewingResponse.status).toBe(200);
  });

  it("blocks nonmembers while keeping the governorate restriction", async () => {
    const accessToken = makeToken("session-access-group-deny");
    mocks.state.participants = [
      makeParticipant({ governorate: "Homs", accessTokenHash: tokenHash(accessToken) }),
    ];
    mocks.state.sessions[0].accessEmailGroupIds = [77];
    mocks.state.emailGroupMembers = [{
      groupId: 77,
      participantId: 41,
      contactId: null,
      contactEmail: null,
    }];

    const listResponse = await request(
      "GET",
      "/sessions",
      undefined,
      { authorization: `Bearer ${accessToken}` },
    );
    const detailResponse = await request(
      "GET",
      "/sessions/7",
      undefined,
      { authorization: `Bearer ${accessToken}` },
    );
    const viewingResponse = await request(
      "POST",
      "/sessions/7/viewing",
      { accessToken, seconds: 12 },
    );

    expect(await listResponse.json()).toEqual([]);
    expect(detailResponse.status).toBe(404);
    expect(viewingResponse.status).toBe(404);
  });

  it("matches a group email contact to a registered participant by email", async () => {
    const accessToken = makeToken("session-access-group-contact");
    mocks.state.participants = [makeParticipant({ accessTokenHash: tokenHash(accessToken) })];
    mocks.state.sessions[0].accessEmailGroupIds = [77];
    mocks.state.emailGroupMembers = [{
      groupId: 77,
      participantId: null,
      contactId: 5,
      contactEmail: "PARTICIPANT@example.com",
    }];

    const detailResponse = await request(
      "GET",
      "/sessions/7",
      undefined,
      { authorization: `Bearer ${accessToken}` },
    );

    expect(detailResponse.status).toBe(200);
  });

  it("lets an admin who is also a participant access sessions across governorates", async () => {
    const accessToken = makeToken("admin-participant-all-governorates");
    const adminEmail = "participant@example.com";
    mocks.state.participants = [
      makeParticipant({ email: adminEmail, accessTokenHash: tokenHash(accessToken) }),
    ];
    mocks.state.portalAdmins = [{ email: adminEmail }];
    mocks.state.sessions.push({
      ...mocks.state.sessions[0],
      id: 8,
      cityEn: "Homs",
      cityAr: "حمص",
    });

    const listResponse = await request(
      "GET",
      "/sessions",
      undefined,
      { authorization: `Bearer ${accessToken}` },
    );
    const detailResponse = await request(
      "GET",
      "/sessions/8",
      undefined,
      { authorization: `Bearer ${accessToken}` },
    );

    expect(listResponse.status).toBe(200);
    expect(((await listResponse.json()) as Array<{ id: number }>).map((item) => item.id)).toEqual([7, 8]);
    expect(detailResponse.status).toBe(200);
    expect(((await detailResponse.json()) as { id: number }).id).toBe(8);
  });

  it("hides Zoom links from participants when the session has no end time", async () => {
    const accessToken = makeToken("zoom-window-access");
    mocks.state.participants = [
      makeParticipant({ accessTokenHash: tokenHash(accessToken) }),
    ];

    const listResponse = await request(
      "GET",
      "/sessions",
      undefined,
      { authorization: `Bearer ${accessToken}` },
    );
    const detailResponse = await request(
      "GET",
      "/sessions/7",
      undefined,
      { authorization: `Bearer ${accessToken}` },
    );

    expect(((await listResponse.json()) as Array<{ zoomUrl: string | null }>)[0].zoomUrl).toBeNull();
    expect(((await detailResponse.json()) as { zoomUrl: string | null }).zoomUrl).toBeNull();
  });

  it("does not expose trainings to participants without a governorate", async () => {
    const accessToken = makeToken("unassigned-access");
    mocks.state.participants = [makeParticipant({ governorate: null, accessTokenHash: tokenHash(accessToken) })];
    const response = await request("GET", "/sessions", undefined, { authorization: `Bearer ${accessToken}` });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);
  });

  it("blocks a direct recording page from a different governorate", async () => {
    const accessToken = makeToken("different-governorate");
    mocks.state.participants = [makeParticipant({ governorate: "Homs", accessTokenHash: tokenHash(accessToken) })];
    const response = await request("GET", "/sessions/7", undefined, { authorization: `Bearer ${accessToken}` });
    expect(response.status).toBe(404);
  });

  it("does not record viewing activity for a different governorate", async () => {
    const accessToken = makeToken("wrong-governorate-view");
    mocks.state.participants = [makeParticipant({ governorate: "Homs", accessTokenHash: tokenHash(accessToken) })];
    const response = await request("POST", "/sessions/7/viewing", { accessToken, seconds: 12 });
    expect(response.status).toBe(404);
    expect(mocks.state.insertedViewingValues).toEqual([]);
  });

  it("saves an admin-assigned governorate and keeps all trainings visible to admins", async () => {
    mocks.state.participants = [makeParticipant({ governorate: null })];
    const response = await request("PATCH", "/admin/participants/41/governorate",
      { governorate: "Homs" }, { "x-test-admin": "true" });
    expect(response.status).toBe(200);
    expect(((await response.json()) as { governorate: string }).governorate).toBe("Homs");
    const adminList = await request("GET", "/sessions", undefined, { "x-test-admin": "true" });
    expect(adminList.status).toBe(200);
    const adminSessions = (await adminList.json()) as Array<{ zoomUrl: string }>;
    expect(adminSessions).toHaveLength(1);
    expect(adminSessions[0].zoomUrl).toBe(
      "https://us02web.zoom.us/j/example",
    );
  });

  it("prevents approval until the administrator assigns a governorate", async () => {
    mocks.state.participants = [makeParticipant({ governorate: null, approvalStatus: "pending", verifiedAt: null })];
    const response = await request("POST", "/admin/participants/41/approve", {}, { "x-test-admin": "true" });
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: string }).error).toContain("Assign a governorate");
  });

  it("passes parsed CC recipients to Gmail when approving a participant", async () => {
    mocks.state.participants = [
      makeParticipant({
        approvalStatus: "pending",
        verifiedAt: null,
      }),
    ];

    const response = await request(
      "POST",
      "/admin/participants/41/approve",
      {
        cc: " Lead@Example.org; partner@example.org\nlead@example.org ",
      },
      { "x-test-admin": "true" },
    );

    expect(response.status).toBe(200);
    expect(mocks.sendBrandedEmail).toHaveBeenCalledTimes(1);
    expect(mocks.sendBrandedEmail.mock.calls[0][6]).toEqual([
      "lead@example.org",
      "partner@example.org",
    ]);
  });

  it("prevents participants from assigning their own governorate", async () => {
    mocks.state.participants = [makeParticipant()];
    const response = await request("PATCH", "/admin/participants/41/governorate", { governorate: "Homs" });
    expect(response.status).toBe(403);
    expect(mocks.state.participants[0].governorate).toBe("Aleppo");
  });
});
