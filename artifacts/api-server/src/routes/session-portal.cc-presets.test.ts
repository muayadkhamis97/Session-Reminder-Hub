import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { Server } from "node:http";

const mocks = vi.hoisted(() => ({
  state: {
    presets: [] as Array<{
      id: number;
      name: string;
      cc: string;
      createdAt: Date;
      updatedAt: Date;
    }>,
    legacyCc: "",
    tableRefs: {} as Record<string, unknown>,
    pending: {} as Record<string, unknown>,
    nextId: 1,
  },
  select: vi.fn(() => {
    const query = {
      table: undefined as unknown,
      from(table: unknown) {
        query.table = table;
        return query;
      },
      async orderBy() {
        return query.table === mocks.state.tableRefs.presets
          ? mocks.state.presets.slice()
          : [];
      },
      async limit() {
        return query.table === mocks.state.tableRefs.settings && mocks.state.legacyCc
          ? [{ id: 1, cc: mocks.state.legacyCc }]
          : [];
      },
    };
    return query;
  }),
  insert: vi.fn((table: unknown) => {
    const query = {
      table,
      values(values: Record<string, unknown>) {
        mocks.state.pending = values;
        return query;
      },
      onConflictDoNothing() {
        if (query.table === mocks.state.tableRefs.presets) {
          const values = mocks.state.pending as { name: string; cc: string };
          if (!mocks.state.presets.some((preset) => preset.name.toLowerCase() === values.name.toLowerCase())) {
            const now = new Date("2026-11-19T12:00:00.000Z");
            mocks.state.presets.push({
              id: mocks.state.nextId++,
              name: values.name,
              cc: values.cc,
              createdAt: now,
              updatedAt: now,
            });
          }
        }
        return query;
      },
      async returning() {
        const values = mocks.state.pending as { name: string; cc: string };
        const now = new Date("2026-11-19T12:00:00.000Z");
        const preset = {
          id: mocks.state.nextId++,
          name: values.name,
          cc: values.cc,
          createdAt: now,
          updatedAt: now,
        };
        mocks.state.presets.push(preset);
        return [preset];
      },
    };
    return query;
  }),
  update: vi.fn((table: unknown) => {
    const query = {
      table,
      values: {} as Record<string, unknown>,
      set(values: Record<string, unknown>) {
        query.values = values;
        return query;
      },
      where() {
        if (query.table === mocks.state.tableRefs.settings) {
          mocks.state.legacyCc = String(query.values.sharedCc ?? "");
        } else if (query.table === mocks.state.tableRefs.presets) {
          const preset = mocks.state.presets[0];
          if (preset) Object.assign(preset, query.values);
        }
        return query;
      },
      async returning() {
        return query.table === mocks.state.tableRefs.presets
          ? [mocks.state.presets[0]].filter(Boolean)
          : [];
      },
    };
    return query;
  }),
  delete: vi.fn((table: unknown) => {
    const query = {
      table,
      where() {
        return query;
      },
      async returning() {
        return query.table === mocks.state.tableRefs.presets
          ? mocks.state.presets.splice(0, 1).map(({ id }) => ({ id }))
          : [];
      },
    };
    return query;
  }),
}));

vi.mock("@workspace/db", async () => {
  const schema = await import("@workspace/db/schema");
  return { ...schema, db: mocks };
});

vi.mock("../middlewares/requirePortalAdmin", () => ({
  requirePortalAdmin: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

import {
  portalAdminCcPresetsTable,
  portalAdminEmailSettingsTable,
} from "@workspace/db";
import sessionPortalRouter from "./session-portal";

async function request(
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path = "/admin/cc-presets",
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

describe("administrator CC presets", () => {
  beforeEach(() => {
    mocks.state.presets = [];
    mocks.state.legacyCc = "";
    mocks.state.tableRefs = {
      presets: portalAdminCcPresetsTable,
      settings: portalAdminEmailSettingsTable,
    };
    mocks.state.pending = {};
    mocks.state.nextId = 1;
    vi.clearAllMocks();
  });

  it("imports the former shared CC list as a named preset", async () => {
    mocks.state.legacyCc = "Lead@Example.org; partner@example.org";

    const response = await request("GET");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([expect.objectContaining({
      id: 1,
      name: "Shared CC",
      cc: "lead@example.org, partner@example.org",
    })]);
    expect(mocks.state.legacyCc).toBe("");
  });

  it("creates named presets and normalizes recipient addresses", async () => {
    const first = await request("POST", "/admin/cc-presets", {
      name: "  Participant   updates ",
      cc: " Lead@Example.org; partner@example.org ",
    });
    const second = await request("POST", "/admin/cc-presets", {
      name: "Announcements",
      cc: "announcements@example.org",
    });

    expect(first.status).toBe(201);
    expect(await first.json()).toEqual(expect.objectContaining({
      name: "Participant updates",
      cc: "lead@example.org, partner@example.org",
    }));
    expect(second.status).toBe(201);
    expect(mocks.state.presets).toHaveLength(2);
  });

  it("rejects invalid recipients without saving a preset", async () => {
    const response = await request("POST", "/admin/cc-presets", {
      name: "Invalid",
      cc: "not-an-address",
    });

    expect(response.status).toBe(400);
    expect(mocks.state.presets).toHaveLength(0);
  });

  it("updates and deletes a saved preset", async () => {
    await request("POST", "/admin/cc-presets", {
      name: "Participants",
      cc: "participants@example.org",
    });

    const updated = await request("PATCH", "/admin/cc-presets/1", {
      name: "Program team",
      cc: "team@example.org",
    });
    const removed = await request("DELETE", "/admin/cc-presets/1");

    expect(updated.status).toBe(200);
    expect(await updated.json()).toEqual(expect.objectContaining({
      name: "Program team",
      cc: "team@example.org",
    }));
    expect(removed.status).toBe(204);
    expect(mocks.state.presets).toHaveLength(0);
  });
});
