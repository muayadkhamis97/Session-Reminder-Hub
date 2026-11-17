import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_IDENTITY_URL = "https://openidconnect.googleapis.com/v1/userinfo";
const GOOGLE_SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";
const GMAIL_SCOPES = ["openid", "email", "https://www.googleapis.com/auth/gmail.send"];

type OAuthConfig = {
  clientId: string;
  clientSecret: string;
  encryptionKey: Buffer;
};

type GoogleTokenResponse = {
  access_token?: string;
  refresh_token?: string;
  error?: string;
};

export class GmailSetupError extends Error {}

export class GmailConnectionError extends Error {}

function getEncryptionKey(): Buffer {
  const encoded = process.env.GMAIL_TOKEN_ENCRYPTION_KEY;
  if (!encoded) {
    throw new GmailSetupError(
      "Gmail email is not configured. Ask the project owner to add the Google OAuth and encryption secrets.",
    );
  }
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32) {
    throw new GmailSetupError(
      "Gmail email is not configured correctly. The token-encryption key must be a 32-byte base64 value.",
    );
  }
  return key;
}

export function getGmailOAuthConfig(): OAuthConfig {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new GmailSetupError(
      "Gmail email is not configured. Ask the project owner to add the Google OAuth and encryption secrets.",
    );
  }
  return { clientId, clientSecret, encryptionKey: getEncryptionKey() };
}

export function hashOAuthState(state: string): string {
  return createHash("sha256").update(state).digest("hex");
}

export function createOAuthState(): string {
  return randomBytes(32).toString("base64url");
}

export function createGoogleAuthorizationUrl(
  config: OAuthConfig,
  redirectUri: string,
  state: string,
): string {
  const url = new URL(GOOGLE_AUTH_URL);
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GMAIL_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    state,
  }).toString();
  return url.toString();
}

export function encryptRefreshToken(token: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return [
    "v1",
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    encrypted.toString("base64url"),
  ].join(".");
}

export function decryptRefreshToken(value: string, key: Buffer): string {
  const [version, encodedIv, encodedTag, encodedCiphertext] = value.split(".");
  if (
    version !== "v1" ||
    !encodedIv ||
    !encodedTag ||
    !encodedCiphertext ||
    value.split(".").length !== 4
  ) {
    throw new GmailConnectionError("The saved Gmail connection cannot be read.");
  }
  try {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      key,
      Buffer.from(encodedIv, "base64url"),
    );
    decipher.setAuthTag(Buffer.from(encodedTag, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(encodedCiphertext, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new GmailConnectionError(
      "The saved Gmail connection cannot be decrypted. Reconnect the mailbox.",
    );
  }
}

async function postTokenRequest(
  values: Record<string, string>,
): Promise<GoogleTokenResponse> {
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(values),
  });
  const payload = (await response.json().catch(() => ({}))) as GoogleTokenResponse;
  if (!response.ok) {
    throw new GmailConnectionError(
      "Google could not authorize the mailbox. Reconnect it and try again.",
    );
  }
  return payload;
}

export async function exchangeAuthorizationCode(
  config: OAuthConfig,
  code: string,
  redirectUri: string,
): Promise<{ accessToken: string; refreshToken: string }> {
  const tokens = await postTokenRequest({
    code,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });
  if (!tokens.access_token || !tokens.refresh_token) {
    throw new GmailConnectionError(
      "Google did not return the required mailbox access. Reconnect and approve access.",
    );
  }
  return { accessToken: tokens.access_token, refreshToken: tokens.refresh_token };
}

export async function getAuthorizedMailbox(accessToken: string): Promise<string> {
  const response = await fetch(GOOGLE_IDENTITY_URL, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) {
    throw new GmailConnectionError(
      "Google could not confirm the authorized mailbox. Try connecting again.",
    );
  }
  const payload = (await response.json()) as {
    email?: string;
    email_verified?: boolean;
  };
  if (!payload.email || payload.email_verified !== true) {
    throw new GmailConnectionError(
      "Google did not confirm the mailbox email address. Try connecting again.",
    );
  }
  return payload.email.toLowerCase();
}

export async function refreshGmailAccessToken(
  config: OAuthConfig,
  refreshToken: string,
): Promise<string> {
  const tokens = await postTokenRequest({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });
  if (!tokens.access_token) {
    throw new GmailConnectionError(
      "Google could not refresh mailbox access. Reconnect the mailbox.",
    );
  }
  return tokens.access_token;
}

export async function sendGmailMessage(
  accessToken: string,
  raw: string,
): Promise<void> {
  const response = await fetch(GOOGLE_SEND_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ raw }),
  });
  if (!response.ok) {
    throw new GmailConnectionError(
      "Gmail could not send this message. Check the connected mailbox and try again.",
    );
  }
}
