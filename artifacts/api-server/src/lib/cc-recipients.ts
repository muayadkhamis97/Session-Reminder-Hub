const EMAIL_PATTERN = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

export function parseCcRecipients(input: string | null | undefined): string[] {
  if (!input?.trim()) return [];
  const values = input.split(/[,;\r\n]+/).map((value) => value.trim()).filter(Boolean);
  const unique = [...new Set(values.map((value) => value.toLowerCase()))];
  if (unique.length > 20 || unique.some((value) => !EMAIL_PATTERN.test(value))) {
    throw new Error("Enter up to 20 valid CC email addresses, separated by commas.");
  }
  return unique;
}

export function formatCcRecipients(input: string | null | undefined): string | null {
  const recipients = parseCcRecipients(input);
  return recipients.length ? recipients.join(", ") : null;
}
