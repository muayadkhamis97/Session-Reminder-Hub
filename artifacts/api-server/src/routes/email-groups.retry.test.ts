import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { Server } from "node:http";

const mocks = vi.hoisted(() => ({
  sendGmailMessage: vi.fn(async (_accessToken: string, _rawMessage: string) => undefined),
  state: {
    sendBody: "The workshop starts at 10." as string | null,
    recipients: [
      { id: 1, email: "already-sent@example.com", status: "sent" },
      { id: 2, email: "retry@example.com", status: "failed" },
    ] as Array<{ id: number; email: string; status: string }>,
  },
  select: vi.fn(),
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
  emailGroupSendRecipientsTable,
  emailGroupSendsTable,
  gmailConnectionsTable,
} from "@workspace/db/schema";
import emailGroupsRouter from "./email-groups";

async function request(path: string) {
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
      body: "{}",
    });
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

describe("retry failed group email recipients", () => {
  beforeEach(() => {
    mocks.state.sendBody = "The workshop starts at 10.";
    mocks.state.recipients = [
      { id: 1, email: "already-sent@example.com", status: "sent" },
      { id: 2, email: "retry@example.com", status: "failed" },
    ];
    mocks.sendGmailMessage.mockClear();
    mocks.select.mockImplementation(() => {
      let table: unknown;
      const builder = {
        from(selectedTable: unknown) {
          table = selectedTable;
          return builder;
        },
        where() {
          return builder;
        },
        orderBy() {
          return builder;
        },
        limit: async () => {
          if (table === emailGroupSendsTable) {
            return [{
              id: 41,
              subject: "Workshop update",
              body: mocks.state.sendBody,
              cc: "partner@example.org",
              total: 2,
            }];
          }
          if (table === gmailConnectionsTable) {
            return [{
              encryptedRefreshToken: "encrypted-refresh-token",
              mailboxEmail: "admin@example.com",
            }];
          }
          return [];
        },
        then(
          resolve: (value: unknown[]) => unknown,
          reject?: (reason: unknown) => unknown,
        ) {
          return Promise.resolve(mocks.state.recipients.map((recipient) => ({
            email: recipient.email,
            status: recipient.status,
          }))).then(resolve, reject);
        },
      };
      return builder;
    });
    let updateNumber = 0;
    mocks.update.mockImplementation(() => {
      updateNumber += 1;
      const currentUpdate = updateNumber;
      let values: Record<string, unknown> = {};
      const builder = {
        set(nextValues: Record<string, unknown>) {
          values = nextValues;
          return builder;
        },
        where() {
          return builder;
        },
        returning: async () => {
          const failedRecipients = mocks.state.recipients.filter(
            (recipient) => recipient.status === "failed",
          );
          failedRecipients.forEach((recipient) => { recipient.status = "pending"; });
          return failedRecipients.map(({ id, email }) => ({ id, email }));
        },
        then(
          resolve: (value: undefined) => unknown,
          reject?: (reason: unknown) => unknown,
        ) {
          if (currentUpdate > 1) {
            const claimed = mocks.state.recipients.find(
              (recipient) => recipient.status === "pending",
            );
            if (claimed) claimed.status = String(values.status);
          }
          return Promise.resolve(undefined).then(resolve, reject);
        },
      };
      return builder;
    });
  });

  it("sends only the failed recipient and updates the original history", async () => {
    const response = await request("/admin/email-group-sends/41/retry");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      sendId: 41,
      total: 2,
      sent: 2,
      failed: 0,
      recipients: [
        { email: "already-sent@example.com", status: "sent" },
        { email: "retry@example.com", status: "sent" },
      ],
    });
    expect(mocks.sendGmailMessage).toHaveBeenCalledTimes(1);
    const rawMessage = Buffer.from(
      mocks.sendGmailMessage.mock.calls[0][1],
      "base64url",
    ).toString("utf8");
    expect(rawMessage).toContain("To: retry@example.com\r\n");
    expect(rawMessage).toContain(
      `Subject: =?UTF-8?B?${Buffer.from("Workshop update").toString("base64")}?=`,
    );
    expect(rawMessage).toContain("Cc: partner@example.org\r\n");
    const plainTextPart = rawMessage.match(
      /Content-Type: text\/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([\s\S]*?)\r\n--portal_[^\r\n]+_alternative/,
    )?.[1];
    expect(plainTextPart).toBeDefined();
    expect(Buffer.from(plainTextPart!.replace(/\s/g, ""), "base64").toString("utf8"))
      .toContain("The workshop starts at 10.");
    expect(rawMessage).not.toContain("To: already-sent@example.com\r\n");
  });

  it("does not send legacy records without saved message content", async () => {
    mocks.state.sendBody = null;

    const response = await request("/admin/email-group-sends/41/retry");

    expect(response.status).toBe(409);
    expect(mocks.sendGmailMessage).not.toHaveBeenCalled();
  });
});
