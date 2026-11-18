import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { sendGmailMessage } from "./gmail";
import { parseCcRecipients } from "./cc-recipients";

export type PortalEmailLanguage = "en" | "ar" | "both";

const BRAND_RED = "#C0212E";
const INK = "#262626";
const MUTED = "#686868";
const PORTAL_BRAND_NAME_EN = "Skills to work Sessions Hub";
const PORTAL_BRAND_NAME_AR = "مهارات للعمل";
const PORTAL_SENDER_NAME = `${PORTAL_BRAND_NAME_EN} | ${PORTAL_BRAND_NAME_AR}`;
const PORTAL_LOGO = readFileSync(new URL("./jusoor-mark.png", import.meta.url));
const LOGO_CONTENT_ID = "jusoor-mark";
const EMAIL_BUTTON_STYLE =
  "display:inline-block;margin:10px 0;border-radius:7px;background:#C0212E;padding:13px 22px;color:#FFFFFF!important;font-weight:700;text-decoration:none;";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[char];
  });
}

function styleUnstyledLinks(html: string): string {
  return html.replace(/<a\b([^>]*)>/gi, (openingTag, attributes: string) => {
    if (/\bstyle\s*=/i.test(attributes)) return openingTag;
    return `<a${attributes} style="${EMAIL_BUTTON_STYLE}">`;
  });
}

export function buildPlainTextEmailHtml(body: string): string {
  const formattedBody = escapeHtml(body).replace(
    /https?:\/\/[^\s<]+/gi,
    (matchedUrl) => {
      const punctuation = matchedUrl.match(/[.,!?;:)]+$/)?.[0] ?? "";
      const url = punctuation
        ? matchedUrl.slice(0, -punctuation.length)
        : matchedUrl;
      return `<a href="${url}" style="${EMAIL_BUTTON_STYLE}">${url}</a>${punctuation}`;
    },
  );
  return `<div style="font-family:Arial,sans-serif;white-space:pre-wrap;text-align:center;">${formattedBody}</div>`;
}

function textFromHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p\s*>/gi, "\n\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function encodeBase64Lines(value: string | Buffer): string {
  return (Buffer.isBuffer(value) ? value : Buffer.from(value, "utf8"))
    .toString("base64")
    .replace(/.{1,76}/g, "$&\r\n")
    .trimEnd();
}

export function buildBrandedEmailHtml(
  contentHtml: string,
  language: PortalEmailLanguage = "en",
): string {
  const direction = language === "ar" ? "rtl" : "ltr";
  const safeContent = styleUnstyledLinks(contentHtml);

  return `<!doctype html>
<html lang="${language === "ar" ? "ar" : "en"}" dir="${direction}">
  <head><meta charset="utf-8"></head>
  <body style="margin:0;padding:0;background:#F3F2EF;color:${INK};font-family:Arial,Helvetica,sans-serif;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${PORTAL_BRAND_NAME_EN} · ${PORTAL_BRAND_NAME_AR}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F3F2EF;border-collapse:collapse;">
      <tr>
        <td align="center" style="padding:28px 14px;">
          <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;border-collapse:separate;border-spacing:0;background:#FFFFFF;border:1px solid #E7E4E1;border-radius:14px;overflow:hidden;">
            <tr>
              <td align="center" style="background:${BRAND_RED};padding:24px 30px 22px;text-align:center;">
                <img src="cid:${LOGO_CONTENT_ID}" width="34" height="58" alt="Jusoor" style="display:block;width:34px;height:58px;margin:0 auto 12px;border:0;object-fit:contain;">
                <div style="color:#FFFFFF;font-size:20px;font-weight:700;line-height:1.35;">${PORTAL_BRAND_NAME_EN}</div>
                <div dir="rtl" style="margin-top:5px;color:#FFFFFF;font-size:15px;line-height:1.6;">${PORTAL_BRAND_NAME_AR}</div>
              </td>
            </tr>
            <tr>
              <td dir="${direction}" style="padding:30px;color:${INK};font-size:15px;line-height:1.75;text-align:center;">
                ${safeContent}
              </td>
            </tr>
            <tr>
              <td style="border-top:1px solid #E7E4E1;padding:18px 30px;color:${MUTED};font-size:12px;line-height:1.6;">
                <div>Jusoor Career Development Program</div>
                <div dir="rtl" style="margin-top:3px;">برنامج جسور للتطوير المهني</div>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function buildBrandedEmailMessage(
  recipient: string,
  subject: string,
  contentHtml: string,
  senderEmail: string,
  language: PortalEmailLanguage = "en",
  cc: string[] = [],
): string {
  const boundary = `portal_${randomBytes(12).toString("hex")}`;
  const alternativeBoundary = `${boundary}_alternative`;
  const safeRecipient = recipient.replace(/[\r\n]/g, "");
  const safeSenderEmail = senderEmail.replace(/[\r\n<>]/g, "").trim();
  const safeCcRecipients = parseCcRecipients(cc.join(","));
  if (!safeSenderEmail) {
    throw new Error("A connected Gmail sender address is required.");
  }
  const encodedSubject = Buffer.from(subject.replace(/[\r\n]/g, " "), "utf8").toString(
    "base64",
  );
  const encodedSenderName = Buffer.from(PORTAL_SENDER_NAME, "utf8").toString(
    "base64",
  );
  const brandedHtml = buildBrandedEmailHtml(contentHtml, language);
  const plainText = [
    PORTAL_BRAND_NAME_EN,
    PORTAL_BRAND_NAME_AR,
    "",
    textFromHtml(contentHtml),
    "",
    "Jusoor Career Development Program",
    "برنامج جسور للتطوير المهني",
  ].join("\n");
  const rawMessage = [
    `To: ${safeRecipient}`,
    ...(safeCcRecipients.length ? [`Cc: ${safeCcRecipients.join(", ")}`] : []),
    `From: =?UTF-8?B?${encodedSenderName}?= <${safeSenderEmail}>`,
    `Subject: =?UTF-8?B?${encodedSubject}?=`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/related; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    `Content-Type: multipart/alternative; boundary="${alternativeBoundary}"`,
    "",
    `--${alternativeBoundary}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    encodeBase64Lines(plainText),
    `--${alternativeBoundary}`,
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    encodeBase64Lines(brandedHtml),
    `--${alternativeBoundary}--`,
    `--${boundary}`,
    "Content-Type: image/png; name=\"jusoor-mark.png\"",
    "Content-Transfer-Encoding: base64",
    `Content-ID: <${LOGO_CONTENT_ID}>`,
    "Content-Disposition: inline; filename=\"jusoor-mark.png\"",
    "",
    encodeBase64Lines(PORTAL_LOGO),
    `--${boundary}--`,
  ].join("\r\n");

  return Buffer.from(rawMessage, "utf8").toString("base64url");
}

export async function sendBrandedEmail(
  accessToken: string,
  recipient: string,
  subject: string,
  contentHtml: string,
  senderEmail: string,
  language: PortalEmailLanguage = "en",
  cc: string[] = [],
): Promise<void> {
  await sendGmailMessage(
    accessToken,
    buildBrandedEmailMessage(
      recipient,
      subject,
      contentHtml,
      senderEmail,
      language,
      cc,
    ),
  );
}
