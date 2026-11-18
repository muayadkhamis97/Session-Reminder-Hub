import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { Server } from "node:http";

const mocks = vi.hoisted(() => ({
  sendGmailMessage: vi.fn(async (_accessToken: string, _rawMessage: string) => undefined),
  state: {
    updates: [] as Array<Record<string, unknown>>,
    createdSend: null as Record<string, unknown> | null,
  },
  select: vi.fn(),
  transaction: vi.fn(),
  update: vi.fn(),
}));

vi.mock("@workspace/db", async () => {
  const schema = await import("@workspace/db/schema");
  return { ...schema, db: mocks };
});

vi.mock("../middlewares/requirePortalAdmin", () => ({
  requirePortalAdmin: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

vi.mock("../lib/gmail", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/gmail")>();
  return {
    ...actual,
    decryptRefreshToken: vi.fn(() => "refresh-token"),
    getGmailOAuthConfig: vi.fn(() => ({ encryptionKey: "test-key" })),
    refreshGmailAccessToken: vi.fn(async () => "access-token"),
    sendGmailMessage: mocks.sendGmailMessage,
  };
});

import {
  emailGroupMembersTable,
  emailGroupSendsTable,
  emailGroupSendRecipientsTable,
  emailGroupsTable,
  gmailConnectionsTable,
} from "@workspace/db/schema";
import emailGroupsRouter from "./email-groups";

async function request(path: string, body: unknown) {
  const app = express();
  app.use(express.json());
  app.use(emailGroupsRouter);
  const server = await new Promise<Server>((resolve) => {
    const listener = app.listen(0, () => resolve(listener));
  });

  try {
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Test server did not receive a TCP address.");
    }
    return await fetch(`http://127.0.0.1:${address.port}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

describe("email group CC delivery", () => {
  beforeEach(() => {
    mocks.state.updates = [];
    mocks.state.createdSend = null;
    mocks.sendGmailMessage.mockClear();
    mocks.select.mockImplementation(() => {
      let table: unknown;
      const builder = {
        from(selectedTable: unknown) {
          table = selectedTable;
          return builder;
        },
        leftJoin() {
          return builder;
        },
        where() {
          return builder;
        },
        limit: async () => {
          if (table === emailGroupsTable) return [{ id: 8, name: "Career mentors" }];
          if (table === gmailConnectionsTable) {
            return [{
              encryptedRefreshToken: "encrypted-refresh-token",
              mailboxEmail: "admin@example.com",
            }];
          }
          return [];
        },
        then(resolve: (value: unknown[]) => unknown, reject?: (reason: unknown) => unknown) {
          const rows = table === emailGroupMembersTable
            ? [
                { id: 21, participantEmail: "first@example.com", contactEmail: null },
                { id: 22, participantEmail: null, contactEmail: "second@example.com" },
              ]
            : [];
          return Promise.resolve(rows).then(resolve, reject);
        },
      };
      return builder;
    });
    mocks.transaction.mockImplementation(async (callback: (tx: unknown) => unknown) =>
      callback({
        insert(table: unknown) {
          let values: unknown;
          const builder = {
            values(nextValues: unknown) {
              values = nextValues;
              if (table === emailGroupSendsTable) {
                mocks.state.createdSend = nextValues as Record<string, unknown>;
              }
              return builder;
            },
            returning: async () => table === emailGroupSendsTable
              ? [{ id: 99 }]
              : (values as Array<{ email: string }>).map((item, index) => ({
                  id: index + 1,
                  email: item.email,
                })),
          };
          return builder;
        },
      }),
    );
    mocks.update.mockImplementation(() => {
      const builder = {
        set(values: Record<string, unknown>) {
          mocks.state.updates.push(values);
          return builder;
        },
        where: async () => undefined,
      };
      return builder;
    });
  });

  it("includes normalized CC recipients on every group message sent through Gmail", async () => {
    const response = await request("/admin/email-groups/8/send", {
      subject: "Workshop update",
      body: "The session starts soon.",
      cc: " Lead@Example.org; partner@example.org\nlead@example.org ",
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      total: 2,
      sent: 2,
      failed: 0,
    });
    expect(mocks.sendGmailMessage).toHaveBeenCalledTimes(2);
    expect(mocks.state.createdSend).toMatchObject({
      subject: "Workshop update",
      body: "The session starts soon.",
      cc: "lead@example.org, partner@example.org",
    });
    for (const [, rawMessage] of mocks.sendGmailMessage.mock.calls) {
      const raw = Buffer.from(rawMessage, "base64url").toString("utf8");
      expect(raw).toContain(
        "Cc: lead@example.org, partner@example.org\r\n",
      );
    }
  });
});
