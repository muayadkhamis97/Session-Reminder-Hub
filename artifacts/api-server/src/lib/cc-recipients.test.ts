import { describe, expect, it } from "vitest";
import { formatCcRecipients, parseCcRecipients } from "./cc-recipients";

describe("optional CC recipients", () => {
  it("accepts comma, semicolon and newline separators and removes duplicates", () => {
    expect(parseCcRecipients("  Lead@Example.org; other@example.org\nlead@example.org "))
      .toEqual(["lead@example.org", "other@example.org"]);
    expect(formatCcRecipients("LEAD@example.org; other@example.org"))
      .toBe("lead@example.org, other@example.org");
  });
  it("allows no CC recipients", () => {
    expect(parseCcRecipients("  ")).toEqual([]);
    expect(formatCcRecipients(null)).toBeNull();
  });
  it("rejects invalid addresses and more than twenty CC recipients", () => {
    expect(() => parseCcRecipients("not-an-email")).toThrow();
    expect(() => parseCcRecipients(
      Array.from({ length: 21 }, (_, index) => `person${index}@example.org`).join(","),
    )).toThrow();
  });
});
