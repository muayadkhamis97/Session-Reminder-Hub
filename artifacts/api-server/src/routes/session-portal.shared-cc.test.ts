import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { Server } from "node:http";

const mocks = vi.hoisted(() => {
  const state = {
    savedCc: "",
    pendingCc: "",
  };
  return {
    state,
    select: vi.fn(() => {
      const query = {
        from: vi.fn(() => query),
        limit: vi.fn(async () => state.savedCc ? [{ cc: state.savedCc }] : []),
      };
      return query;
    }),
    insert: vi.fn(() => {
      const query = {
        values: vi.fn((values: { sharedCc: string }) => {
          state.pendingCc = values.sharedCc;
          return query;
        }),
        onConflictDoUpdate: vi.fn(() => query),
        returning: vi.fn(async () => [{ cc: state.pendingCc }]),
      };
      return query;
    }),
  };
});

vi.mock("@workspace/db", async () => {
  const schema = await import("@workspace/db/schema");
  return { ...schema, db: { select: mocks.select, insert: mocks.insert } };
});

vi.mock("../middlewares/requirePortalAdmin", () => ({
  requirePortalAdmin: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

import sessionPortalRouter from "./session-portal";

async function request(method: "GET" | "PUT", body?: unknown) {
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
    return await fetch(`http://127.0.0.1:${address.port}/admin/shared-cc`, {
      method,
      ...(body === undefined ? {} : {
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    });
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

describe("administrator shared CC list", () => {
  beforeEach(() => {
    mocks.state.savedCc = "";
    mocks.state.pendingCc = "";
    mocks.select.mockClear();
    mocks.insert.mockClear();
  });

  it("returns an empty list before any recipients are saved", async () => {
    const response = await request("GET");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ cc: "" });
  });

  it("returns the saved list", async () => {
    mocks.state.savedCc = "lead@example.com, partner@example.com";

    const response = await request("GET");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      cc: "lead@example.com, partner@example.com",
    });
  });

  it("normalizes and saves recipient addresses", async () => {
    const response = await request("PUT", {
      cc: " Lead@Example.org; partner@example.org\nlead@example.org ",
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      cc: "lead@example.org, partner@example.org",
    });
    expect(mocks.insert).toHaveBeenCalledTimes(1);
  });

  it("rejects invalid addresses without saving them", async () => {
    const response = await request("PUT", { cc: "not-an-address" });

    expect(response.status).toBe(400);
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("allows administrators to clear the saved list", async () => {
    const response = await request("PUT", { cc: "" });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ cc: "" });
  });
});
