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
      innerJoin: vi.fn(() => query),
      where: vi.fn(async () => result),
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
  beforeEach(() => {
    mocks.state.selectResults = [];
    mocks.select.mockClear();
  });

  it("returns the eligible participant count for an existing session", async () => {
    mocks.state.selectResults = [[{ id: 12 }], [{ eligibleCount: 3 }]];

    const response = await request("/admin/sessions/12/announcement-recipient-count");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ eligibleCount: 3 });
    expect(mocks.select).toHaveBeenCalledTimes(2);
  });

  it("returns zero when the session has no eligible participants", async () => {
    mocks.state.selectResults = [[{ id: 12 }], [{ eligibleCount: 0 }]];

    const response = await request("/admin/sessions/12/announcement-recipient-count");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ eligibleCount: 0 });
  });

  it("returns not found when the session does not exist", async () => {
    mocks.state.selectResults = [[]];

    const response = await request("/admin/sessions/404/announcement-recipient-count");

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({ error: "Session not found." });
    expect(mocks.select).toHaveBeenCalledTimes(1);
  });
});
