import { clerkClient, getAuth } from "@clerk/express";
import { db, portalAdminAccessTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import type { RequestHandler } from "express";

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function isVerifiedEmail(
  user: Awaited<ReturnType<typeof clerkClient.users.getUser>>,
  email: string,
): boolean {
  return user.emailAddresses.some(
    (address) =>
      normalizeEmail(address.emailAddress) === email &&
      address.verification?.status === "verified",
  );
}

export const requirePortalAdmin: RequestHandler = async (req, res, next) => {
  const { userId } = getAuth(req);
  const configuredEmail = process.env.PORTAL_ADMIN_EMAIL?.trim().toLowerCase();

  if (!userId) {
    res.status(401).json({ error: "Sign in is required." });
    return;
  }

  const user = await clerkClient.users.getUser(userId);
  const email = user.primaryEmailAddress
    ? normalizeEmail(user.primaryEmailAddress.emailAddress)
    : null;
  if (
    email &&
    isVerifiedEmail(user, email) &&
    configuredEmail &&
    email === configuredEmail
  ) {
    next();
    return;
  }

  const [access] = email && isVerifiedEmail(user, email)
    ? await db
        .select({ email: portalAdminAccessTable.email })
        .from(portalAdminAccessTable)
        .where(eq(portalAdminAccessTable.email, email))
        .limit(1)
    : [];
  if (!access) {
    res.status(403).json({ error: "Administrator access is required." });
    return;
  }

  next();
};
