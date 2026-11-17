import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { Server } from "node:http";

const mocks = vi.hoisted(() => ({
  state: {
    selectResults: [] as Array<unknown[]>,
  },
  select: vi.fn(() => {
    const result = mocks.state.selectResults.shift() ?? [];
    const query = {
      from: vi.fn(() => query),
      leftJoin: vi.fn(() => query),
      where: vi.fn(() => query),
      limit: vi.fn(() => query),
      then: (resolve: (value: unknown[]) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve(result).then(resolve, reject),
    };
    return query;
  }),
}));

vi.mock("@workspace/db", async () => {
  const schema = await import("@workspace/db/schema");
  return { ...schema, db: { select: mocks.select } };
});

vi.mock("../middlewares/requirePortalAdmin", () => ({
  requirePortalAdmin: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

import sessionPortalRouter from "./session-portal";

async function request(path: string) {
  const app = express();
  app.use(sessionPortalRouter);
  const server = await new Promise<Server>((resolve) => {
    const listener = app.listen(0, () => resolve(listener));
  });

  try {
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Test server did not receive a TCP address.");
    }
    return await fetch(`http://127.0.0.1:${address.port}${path}`);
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
    mocks.select.mockClear();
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
});
