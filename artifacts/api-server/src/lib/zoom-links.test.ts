import { describe, expect, it } from "vitest";
import { normalizeZoomUrl } from "./zoom-links";
import { findWorkshopZoomLink } from "./workshop-zoom-links";

describe("Zoom meeting links", () => {
  it("keeps meeting IDs, passcode parameters and webinar links intact", () => {
    const url = "https://us02web.zoom.us/j/123456789?pwd=test-code&jst=2";
    expect(normalizeZoomUrl(` ${url} `)).toBe(url);
    expect(normalizeZoomUrl("https://zoom.us/my/example")).toBe("https://zoom.us/my/example");
    expect(normalizeZoomUrl("https://events.zoom.com/webinar/register/example"))
      .toBe("https://events.zoom.com/webinar/register/example");
  });
  it("allows clearing a saved link", () => {
    expect(normalizeZoomUrl(null)).toBeNull();
    expect(normalizeZoomUrl("  ")).toBeNull();
  });
  it.each([
    "javascript:alert(1)",
    "http://zoom.us/j/123",
    "https://zoom.us.evil.example/j/123",
    "https://evilzoom.us/j/123",
    "https://user:password@zoom.us/j/123",
    "https://zoom.us:444/j/123",
    "https://example.com/j/123",
    "https://zoom.us/redirect?url=https://example.com",
  ])("rejects unsafe or non-meeting URL %s", (url) => {
    expect(() => normalizeZoomUrl(url)).toThrow();
  });
  it("matches by governorate and workshop even when dates differ", () => {
    const session = { cityEn: "Aleppo", titleEn: "CV and LinkedIn Development", sessionDate: "2026-11-15" };
    const aleppo = findWorkshopZoomLink(session);
    const damascus = findWorkshopZoomLink({ ...session, cityEn: "Damascus" });
    expect(aleppo).toContain("/j/85122228326?");
    expect(damascus).toContain("/j/83716756364?");
    expect(findWorkshopZoomLink({ ...session, sessionDate: "2027-11-15" })).toBe(aleppo);
    expect(findWorkshopZoomLink({ ...session, cityEn: null })).toBeNull();
    expect(findWorkshopZoomLink({ ...session, titleEn: "Unrelated workshop" })).toBeNull();
  });
  it("leaves sessions without a supplied link unchanged", () => {
    expect(findWorkshopZoomLink({
      cityEn: "Aleppo", titleEn: "Mentorship Support", sessionDate: "2026-12-10",
    })).toBeNull();
  });
});
