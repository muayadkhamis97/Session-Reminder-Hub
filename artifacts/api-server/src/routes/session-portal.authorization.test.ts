import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { Server } from "node:http";

const mocks = vi.hoisted(() => {
  const state = {
    users: new Map<string, unknown>(),
    accessRecords: [] as Array<Record<string, unknown>>,
    gmailConnections: [
      {
        encryptedRefreshToken: "encrypted-refresh-token",
        mailboxEmail: "admin@example.com",
      },
    ] as Array<Record<string, unknown>>,
    teamRecords: [] as Array<Record<string, unknown>>,
    insertedParticipantValues: null as Record<string, unknown> | null,
    deletedRecords: [] as Array<Record<string, unknown>>,
  };

  return {
    state,
    delete: vi.fn(() => ({
      where: vi.fn(() => ({
        returning: vi.fn(async () => {
          const removed = [...state.deletedRecords];
          state.accessRecords = state.accessRecords.filter(
            (record) => !removed.some((item) => item.email === record.email),
          );
          return removed;
        }),
      })),
    })),
    insert: vi.fn(() => {
      const query = {
        values: vi.fn((values: Record<string, unknown>) => {
          mocks.state.insertedParticipantValues = values;
          return query;
        }),
        onConflictDoNothing: vi.fn(() => query),
        returning: vi.fn(async () => [
          {
            id: 321,
            ...mocks.state.insertedParticipantValues,
            approvalStatus: "pending",
            verifiedAt: null,
            verificationRequestedAt: null,
            createdAt: new Date("2026-01-01T00:00:00.000Z"),
          },
        ]),
      };
      return query;
    }),
    listTeamRecords: vi.fn(async () => state.teamRecords),
    select: vi.fn(() => {
      let hasWhereClause = false;
      const query = {
        from: vi.fn(() => query),
        where: vi.fn(() => {
          hasWhereClause = true;
          return query;
        }),
        limit: vi.fn(async () =>
          hasWhereClause ? state.accessRecords : state.gmailConnections,
        ),
        orderBy: vi.fn(() => mocks.listTeamRecords()),
      };
      return query;
    }),
    sendGmailMessage: vi.fn(
      async (_accessToken: string, _rawMessage: string) => undefined,
    ),
    getGmailOAuthConfig: vi.fn(() => ({ encryptionKey: "test-key" })),
    decryptRefreshToken: vi.fn(() => "refresh-token"),
    refreshGmailAccessToken: vi.fn(async () => "access-token"),
    getUser: vi.fn(async (userId: string) => state.users.get(userId)),
    getUserList: vi.fn(async () => ({ data: [] })),
    getInvitationList: vi.fn(async () => ({ data: [] })),
    createInvitation: vi.fn(async () => ({
      id: "new-invitation",
      url: "https://clerk.example/invitation/accept/test-token",
    })),
    revokeInvitation: vi.fn(async () => ({})),
  };
});

vi.mock("@clerk/express", () => ({
  clerkClient: {
    users: {
      getUser: mocks.getUser,
      getUserList: mocks.getUserList,
    },
    invitations: {
      getInvitationList: mocks.getInvitationList,
      createInvitation: mocks.createInvitation,
      revokeInvitation: mocks.revokeInvitation,
    },
  },
  getAuth: (req: {
    headers: Record<string, string | string[] | undefined>;
  }) => {
    const header = req.headers["x-test-user-id"];
    return { userId: Array.isArray(header) ? header[0] : header };
  },
}));

vi.mock("@workspace/db", async () => {
  const schema = await import("@workspace/db/schema");
  return { ...schema, db: { select: mocks.select, insert: mocks.insert, delete: mocks.delete } };
});

vi.mock("../lib/gmail", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/gmail")>();
  return {
    ...actual,
    decryptRefreshToken: mocks.decryptRefreshToken,
    getGmailOAuthConfig: mocks.getGmailOAuthConfig,
    refreshGmailAccessToken: mocks.refreshGmailAccessToken,
    sendGmailMessage: mocks.sendGmailMessage,
  };
});

import sessionPortalRouter from "./session-portal";

const bootstrapEmail = "owner@example.com";
const invitedEmail = "invited@example.com";

function makeUser(
  primaryEmail: string,
  addresses: Array<{ emailAddress: string; verification?: { status: string } }>,
) {
  return {
    primaryEmailAddress: { emailAddress: primaryEmail },
    emailAddresses: addresses,
  };
}

function makeVerifiedUser(email: string) {
  return makeUser(email, [
    { emailAddress: email, verification: { status: "verified" } },
  ]);
}

function makeAccessRecord(email: string) {
  return {
    email,
    clerkInvitationId: "saved-invitation",
    invitedByUserId: "bootstrap-user",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
  };
}

async function request(
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  userId?: string,
  body?: unknown,
) {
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
      headers: {
        ...(userId ? { "x-test-user-id": userId } : {}),
        ...(body ? { "content-type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

describe("portal administrator access", () => {
  beforeEach(() => {
    process.env.PORTAL_ADMIN_EMAIL = bootstrapEmail;
    mocks.state.users.clear();
    mocks.state.accessRecords = [];
    mocks.state.gmailConnections = [
      {
        encryptedRefreshToken: "encrypted-refresh-token",
        mailboxEmail: "admin@example.com",
      },
    ];
    mocks.state.teamRecords = [];
    mocks.state.insertedParticipantValues = null;
    mocks.state.deletedRecords = [];
    mocks.delete.mockClear();
    mocks.revokeInvitation.mockClear();
    mocks.insert.mockClear();
    mocks.select.mockClear();
    mocks.listTeamRecords.mockClear();
    mocks.getUser.mockClear();
    mocks.getUserList.mockReset().mockResolvedValue({ data: [] });
    mocks.getInvitationList.mockReset().mockResolvedValue({ data: [] });
    mocks.sendGmailMessage.mockReset().mockResolvedValue(undefined);
    mocks.getGmailOAuthConfig.mockReset().mockReturnValue({
      encryptionKey: "test-key",
    });
    mocks.decryptRefreshToken.mockReset().mockReturnValue("refresh-token");
    mocks.refreshGmailAccessToken.mockReset().mockResolvedValue("access-token");
    mocks.createInvitation
      .mockReset()
      .mockResolvedValue({
        id: "new-invitation",
        url: "https://clerk.example/invitation/accept/test-token",
      });
  });

  afterEach(() => {
    delete process.env.PORTAL_ADMIN_EMAIL;
  });

  it("hides session lists and details from visitors without approved access", async () => {
    const listResponse = await request("GET", "/sessions");
    const detailResponse = await request("GET", "/sessions/1");

    expect(listResponse.status).toBe(401);
    expect(detailResponse.status).toBe(401);
  });

  it("stores new registrations as pending without requiring Gmail", async () => {
    const response = await request("POST", "/participants", undefined, {
      name: "New Participant",
      email: "new-participant@example.com",
      language: "en",
    });

    expect(response.status).toBe(200);
    expect(mocks.state.insertedParticipantValues).toMatchObject({
      name: "New Participant",
      email: "new-participant@example.com",
      language: "en",
      approvalStatus: "pending",
    });
    await expect(response.json()).resolves.toMatchObject({
      message: expect.stringContaining("If approved"),
    });
  });

  it("denies a regular signed-in user", async () => {
    mocks.state.users.set(
      "regular-user",
      makeVerifiedUser("regular@example.com"),
    );

    const response = await request("GET", "/admin/team", "regular-user");

    expect(response.status).toBe(403);
  });

  it("does not grant access when the saved invitation matches only a secondary email", async () => {
    mocks.state.users.set(
      "secondary-email-user",
      makeUser("primary@example.com", [
        {
          emailAddress: "primary@example.com",
          verification: { status: "verified" },
        },
        { emailAddress: invitedEmail, verification: { status: "verified" } },
      ]),
    );
    // The database lookup is for the primary address, not this saved secondary address.
    mocks.state.accessRecords = [];

    const response = await request(
      "GET",
      "/admin/team",
      "secondary-email-user",
    );

    expect(response.status).toBe(403);
  });

  it("does not grant access when the matching primary email is unverified", async () => {
    mocks.state.users.set(
      "unverified-user",
      makeUser(invitedEmail, [
        { emailAddress: invitedEmail, verification: { status: "unverified" } },
      ]),
    );
    mocks.state.accessRecords = [makeAccessRecord(invitedEmail)];

    const response = await request("GET", "/admin/team", "unverified-user");

    expect(response.status).toBe(403);
  });

  it("allows the verified bootstrap owner", async () => {
    mocks.state.users.set("bootstrap-user", makeVerifiedUser(bootstrapEmail));

    const response = await request("GET", "/admin/team", "bootstrap-user");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      admins: [{ email: bootstrapEmail, bootstrapOwner: true }],
    });
  });

  it("allows the verified invited primary email", async () => {
    const invitedRecord = makeAccessRecord(invitedEmail);
    mocks.state.users.set("invited-user", makeVerifiedUser(invitedEmail));
    mocks.state.accessRecords = [invitedRecord];
    mocks.state.teamRecords = [invitedRecord];

    const response = await request("GET", "/admin/team", "invited-user");

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      admins: Array<{ email: string; bootstrapOwner: boolean }>;
    };
    expect(body.admins).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ email: invitedEmail, bootstrapOwner: false }),
      ]),
    );
  });

  it("sends a branded Gmail invitation instead of Clerk's default email", async () => {
    mocks.state.users.set("bootstrap-user", makeVerifiedUser(bootstrapEmail));

    const response = await request(
      "POST",
      "/admin/team/invitations",
      "bootstrap-user",
      {
        email: invitedEmail,
        cc: " Lead@Example.org; partner@example.org\nlead@example.org ",
      },
    );

    expect(response.status).toBe(201);
    expect(mocks.createInvitation).toHaveBeenCalledWith(
      expect.objectContaining({
        emailAddress: invitedEmail,
        notify: false,
        expiresInDays: 30,
      }),
    );
    expect(mocks.sendGmailMessage).toHaveBeenCalledTimes(1);
    expect(mocks.sendGmailMessage).toHaveBeenCalledWith(
      "access-token",
      expect.any(String),
    );

    const rawMessage = Buffer.from(
      mocks.sendGmailMessage.mock.calls[0][1],
      "base64url",
    ).toString("utf8");
    expect(rawMessage).toContain("Cc: lead@example.org, partner@example.org\r\n");
    expect(rawMessage).toContain("Content-Type: multipart/alternative");
    expect(rawMessage).toContain(
      `From: =?UTF-8?B?${Buffer.from("Skills to work Sessions Hub | مهارات للعمل").toString("base64")}?= <admin@example.com>`,
    );
    const encodedHtml = rawMessage.match(
      /Content-Type: text\/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([\s\S]*?)\r\n--portal_[^\r\n]+--/,
    )?.[1];
    expect(encodedHtml).toBeTruthy();
    const html = Buffer.from(
      encodedHtml!.replace(/\s/g, ""),
      "base64",
    ).toString("utf8");
    expect(html).toContain("Skills to work");
    expect(html).toContain("مهارات للعمل");
    expect(html).toContain("#C0212E");
    expect(html).toContain("Accept invitation · قبول الدعوة");
    expect(html).toContain("https://clerk.example/invitation/accept/test-token");
  });

  it("does not create a Clerk invitation before Gmail is connected", async () => {
    mocks.state.users.set("bootstrap-user", makeVerifiedUser(bootstrapEmail));
    mocks.state.gmailConnections = [];

    const response = await request(
      "POST",
      "/admin/team/invitations",
      "bootstrap-user",
      { email: invitedEmail },
    );

    expect(response.status).toBe(503);
    expect(mocks.createInvitation).not.toHaveBeenCalled();
    expect(mocks.sendGmailMessage).not.toHaveBeenCalled();
  });

  it("blocks non-admin requests from every administrator-only endpoint", async () => {
    mocks.state.users.set(
      "non-admin",
      makeVerifiedUser("non-admin@example.com"),
    );

    const protectedRequests: Array<{
      method: "GET" | "POST" | "PATCH" | "DELETE";
      path: string;
      body?: unknown;
    }> = [
      { method: "GET", path: "/admin/team" },
      {
        method: "POST",
        path: "/admin/team/invitations/retry",
        body: {},
      },
      {
        method: "POST",
        path: "/admin/team/invitations",
        body: {},
      },
      { method: "GET", path: "/admin/gmail/status" },
      { method: "GET", path: "/admin/gmail/connect" },
      {
        method: "GET",
        path: "/admin/gmail/callback?state=test&code=test",
      },
      { method: "DELETE", path: "/admin/gmail/disconnect" },
      {
        method: "POST",
        path: "/admin/sessions/import-zoom-links",
        body: {},
      },
      { method: "POST", path: "/sessions", body: {} },
      { method: "PATCH", path: "/sessions/not-a-number", body: {} },
      { method: "DELETE", path: "/sessions/not-a-number" },
      { method: "GET", path: "/admin/overview" },
      { method: "GET", path: "/admin/participants" },
      {
        method: "DELETE",
        path: "/admin/team/members/not-an-email",
      },
      { method: "DELETE", path: "/admin/participants/not-a-number" },
      {
        method: "PATCH",
        path: "/admin/participants/not-a-number/governorate",
        body: {},
      },
      {
        method: "POST",
        path: "/admin/participants/governorates/import",
        body: {},
      },
      {
        method: "POST",
        path: "/admin/participants/not-a-number/approve",
        body: {},
      },
      {
        method: "GET",
        path: "/admin/sessions/not-a-number/analytics",
      },
      {
        method: "GET",
        path: "/admin/announcement-recipient-count?sessionId=12",
      },
      {
        method: "GET",
        path: "/admin/sessions/not-a-number/reminders",
      },
      {
        method: "GET",
        path: "/admin/sessions/12/announcements/99/failed-recipients",
      },
      {
        method: "POST",
        path: "/admin/sessions/not-a-number/reminders/retry",
      },
      { method: "POST", path: "/admin/announcements", body: {} },
    ];
    mocks.select.mockClear();

    const responses = await Promise.all(
      protectedRequests.map(({ method, path, body }) =>
        request(method, path, "non-admin", body),
      ),
    );

    expect(responses.map((response) => response.status)).toEqual(
      protectedRequests.map(() => 403),
    );
    // Each request performs only the administrator lookup in the middleware;
    // no endpoint handler proceeds to its own database queries.
    expect(mocks.select).toHaveBeenCalledTimes(protectedRequests.length);
    expect(mocks.listTeamRecords).not.toHaveBeenCalled();
    expect(mocks.createInvitation).not.toHaveBeenCalled();
    expect(mocks.delete).not.toHaveBeenCalled();
    expect(mocks.sendGmailMessage).not.toHaveBeenCalled();
    expect(mocks.getGmailOAuthConfig).not.toHaveBeenCalled();
    expect(mocks.getUserList).not.toHaveBeenCalled();
  });

  it("protects the primary administrator from removal", async () => {
    mocks.state.users.set("bootstrap-user", makeVerifiedUser(bootstrapEmail));
    const response = await request("DELETE", `/admin/team/members/${bootstrapEmail}`, "bootstrap-user");
    expect(response.status).toBe(403);
    expect(mocks.delete).not.toHaveBeenCalled();
  });

  it("prevents administrators from removing themselves", async () => {
    mocks.state.users.set("invited-user", makeVerifiedUser(invitedEmail));
    mocks.state.accessRecords = [makeAccessRecord(invitedEmail)];
    const response = await request("DELETE", `/admin/team/members/${invitedEmail}`, "invited-user");
    expect(response.status).toBe(403);
    expect(mocks.delete).not.toHaveBeenCalled();
  });

  it("blocks an already signed-in staff member after their access is removed", async () => {
    mocks.state.users.set("bootstrap-user", makeVerifiedUser(bootstrapEmail));
    mocks.state.users.set("invited-user", makeVerifiedUser(invitedEmail));
    const record = makeAccessRecord(invitedEmail);
    mocks.state.accessRecords = [record];
    mocks.state.deletedRecords = [record];

    const allowed = await request("GET", "/admin/team", "invited-user");
    expect(allowed.status).toBe(200);

    const response = await request("DELETE", `/admin/team/members/${invitedEmail}`, "bootstrap-user");
    expect(response.status).toBe(204);

    const denied = await request("GET", "/admin/team", "invited-user");
    expect(denied.status).toBe(403);
  });

  it("revokes a pending staff invitation after removing the access grant", async () => {
    mocks.state.users.set("bootstrap-user", makeVerifiedUser(bootstrapEmail));
    mocks.state.deletedRecords = [makeAccessRecord(invitedEmail)];
    mocks.getInvitationList.mockResolvedValueOnce({
      data: [{ id: "saved-invitation", status: "pending" }],
    } as never);
    const response = await request("DELETE", `/admin/team/members/${invitedEmail}`, "bootstrap-user");
    expect(response.status).toBe(204);
    expect(mocks.revokeInvitation).toHaveBeenCalledWith("saved-invitation");
  });

  it("allows an admin to remove a participant and returns 404 for missing records", async () => {
    mocks.state.users.set("bootstrap-user", makeVerifiedUser(bootstrapEmail));
    mocks.state.deletedRecords = [{ id: 41 }];
    expect((await request("DELETE", "/admin/participants/41", "bootstrap-user")).status).toBe(204);
    mocks.state.deletedRecords = [];
    expect((await request("DELETE", "/admin/participants/41", "bootstrap-user")).status).toBe(404);
    expect((await request("DELETE", `/admin/team/members/${invitedEmail}`, "bootstrap-user")).status).toBe(404);
  });

  it("does not let non-admin callers remove staff or participants", async () => {
    mocks.state.users.set("regular-user", makeVerifiedUser("regular@example.com"));
    const staff = await request("DELETE", `/admin/team/members/${invitedEmail}`, "regular-user");
    const participant = await request("DELETE", "/admin/participants/41", "regular-user");
    expect(staff.status).toBe(403);
    expect(participant.status).toBe(403);
    expect(mocks.delete).not.toHaveBeenCalled();
  });

  it("does not let a non-admin upload participant governorate assignments", async () => {
    mocks.state.users.set("regular-user", makeVerifiedUser("regular@example.com"));
    const response = await request(
      "POST",
      "/admin/participants/governorates/import",
      "regular-user",
      { assignments: [{ email: "participant@example.com", governorate: "Aleppo" }] },
    );
    expect(response.status).toBe(403);
  });
});
