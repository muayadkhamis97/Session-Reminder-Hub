import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { Server } from "node:http";

const mocks = vi.hoisted(() => {
  const state = {
    users: new Map<string, unknown>(),
    accessRecords: [] as Array<Record<string, unknown>>,
    teamRecords: [] as Array<Record<string, unknown>>,
    insertedParticipantValues: null as Record<string, unknown> | null,
  };

  return {
    state,
    insert: vi.fn(() => {
      const query = {
        values: vi.fn((values: Record<string, unknown>) => {
          mocks.state.insertedParticipantValues = values;
          return query;
        }),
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
      const query = {
        from: vi.fn(() => query),
        where: vi.fn(() => query),
        limit: vi.fn(async () => state.accessRecords),
        orderBy: vi.fn(() => mocks.listTeamRecords()),
      };
      return query;
    }),
    getUser: vi.fn(async (userId: string) => state.users.get(userId)),
    getUserList: vi.fn(async () => ({ data: [] })),
    getInvitationList: vi.fn(async () => ({ data: [] })),
    createInvitation: vi.fn(async () => ({ id: "new-invitation" })),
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
  return { ...schema, db: { select: mocks.select, insert: mocks.insert } };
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
  method: "GET" | "POST",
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
    mocks.state.teamRecords = [];
    mocks.state.insertedParticipantValues = null;
    mocks.insert.mockClear();
    mocks.select.mockClear();
    mocks.listTeamRecords.mockClear();
    mocks.getUser.mockClear();
    mocks.getUserList.mockReset().mockResolvedValue({ data: [] });
    mocks.getInvitationList.mockReset().mockResolvedValue({ data: [] });
    mocks.createInvitation
      .mockReset()
      .mockResolvedValue({ id: "new-invitation" });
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

  it("blocks non-admin requests from listing the team or sending invitations", async () => {
    mocks.state.users.set(
      "non-admin",
      makeVerifiedUser("non-admin@example.com"),
    );

    const listResponse = await request("GET", "/admin/team", "non-admin");
    const inviteResponse = await request(
      "POST",
      "/admin/team/invitations",
      "non-admin",
      { email: "new-admin@example.com" },
    );
    const reminderRetryResponse = await request(
      "POST",
      "/admin/sessions/1/reminders/retry",
      "non-admin",
    );

    expect(listResponse.status).toBe(403);
    expect(inviteResponse.status).toBe(403);
    expect(reminderRetryResponse.status).toBe(403);
    expect(mocks.listTeamRecords).not.toHaveBeenCalled();
    expect(mocks.createInvitation).not.toHaveBeenCalled();
  });
});
