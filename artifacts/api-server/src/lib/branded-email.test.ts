import { describe, expect, it } from "vitest";
import {
  buildBrandedEmailHtml,
  buildBrandedEmailMessage,
  buildPlainTextEmailHtml,
} from "./branded-email";

describe("branded portal email", () => {
  it("wraps message content in the bilingual Jusoor theme", () => {
    const html = buildBrandedEmailHtml(
      '<p>جلسة الغد</p><p><a href="https://portal.example/verify">تأكيد البريد</a></p>',
      "ar",
    );

    expect(html).toContain('lang="ar" dir="rtl"');
    expect(html).toContain('src="cid:jusoor-mark"');
    expect(html).toContain("Skills to work");
    expect(html).toContain("Sessions Hub");
    expect(html).toContain("مهارات للعمل");
    expect(html).toContain("Jusoor Career Development Program");
    expect(html).toContain("برنامج جسور للتطوير المهني");
    expect(html).toContain("#C0212E");
    expect(html).toContain('<img src="cid:jusoor-mark"');
    expect(html).toContain('alt="Jusoor"');
    expect(html).toContain("<p>جلسة الغد</p>");
    expect(html).toContain("display:inline-block");
    expect(html).toContain("background:#C0212E");
  });

  it("builds a multipart Gmail message with branded text and HTML alternatives", () => {
    const raw = Buffer.from(
      buildBrandedEmailMessage(
        "participant@example.com",
        "Session reminder",
        "<p>Your session starts soon.</p>",
        "admin@example.com",
      ),
      "base64url",
    ).toString("utf8");

    expect(raw).toContain("To: participant@example.com");
    expect(raw).toContain(
      `From: =?UTF-8?B?${Buffer.from("Skills to work Sessions Hub | مهارات للعمل").toString("base64")}?= <admin@example.com>`,
    );
    expect(raw).toContain("Content-Type: multipart/related;");
    expect(raw).toContain("Content-Type: multipart/alternative;");
    expect(raw).toContain("Content-Type: text/plain; charset=UTF-8");
    expect(raw).toContain("Content-Type: text/html; charset=UTF-8");
    expect(raw).toContain("Content-Type: image/png; name=\"jusoor-mark.png\"");
    expect(raw).toContain("Content-ID: <jusoor-mark>");

    const logoMatch = raw.match(
      /Content-ID: <jusoor-mark>\r\nContent-Disposition: inline; filename="jusoor-mark\.png"\r\n\r\n([\s\S]*?)\r\n--portal_[^\r\n]+/,
    );
    expect(logoMatch?.[1]).toBeTruthy();
    const logoBytes = Buffer.from(logoMatch![1].replace(/\s/g, ""), "base64");
    expect(logoBytes.subarray(0, 8)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );

    const plainTextMatch = raw.match(
      /Content-Type: text\/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([\s\S]*?)\r\n--portal_[^\r\n]+/,
    );
    expect(plainTextMatch?.[1]).toBeTruthy();
    const plainText = Buffer.from(
      plainTextMatch![1].replace(/\s/g, ""),
      "base64",
    ).toString("utf8");
    expect(plainText).toContain("Skills to work Sessions Hub");
    expect(plainText).toContain("Your session starts soon.");
    expect(plainText).toContain("مهارات للعمل");

    const htmlMatch = raw.match(
      /Content-Type: text\/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([\s\S]*?)\r\n--portal_[^\r\n]+/,
    );
    expect(htmlMatch?.[1]).toBeTruthy();
    const html = Buffer.from(
      htmlMatch![1].replace(/\s/g, ""),
      "base64",
    ).toString("utf8");
    expect(html).toContain('src="cid:jusoor-mark"');
  });

  it("turns URLs in custom group emails into branded buttons", () => {
    const html = buildPlainTextEmailHtml(
      "Open the registration page:\nhttps://portal.example/register?source=email.",
    );

    expect(html).toContain(
      'href="https://portal.example/register?source=email" style="display:inline-block',
    );
    expect(html).toContain("background:#C0212E");
    expect(html).toContain("</a>.");
    expect(html).not.toContain("<script>");
  });

  it("adds validated CC recipients without allowing injected MIME headers", () => {
    const raw = Buffer.from(
      buildBrandedEmailMessage(
        "participant@example.com",
        "Session reminder",
        "<p>Join soon.</p>",
        "admin@example.com",
        "en",
        ["lead@example.org", "coordinator@example.org"],
      ),
      "base64url",
    ).toString("utf8");

    expect(raw).toContain("Cc: lead@example.org, coordinator@example.org");
    expect(() => buildBrandedEmailMessage(
      "participant@example.com",
      "Session reminder",
      "<p>Join soon.</p>",
      "admin@example.com",
      "en",
      ["lead@example.org\r\nBcc: attacker@example.com"],
    )).toThrow();
  });
});
