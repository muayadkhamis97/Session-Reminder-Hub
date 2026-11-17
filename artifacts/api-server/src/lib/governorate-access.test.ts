import { describe, expect, it } from "vitest";
import { canAccessTraining } from "./governorate-access";

describe("governorate training access", () => {
  it("matches English and Arabic locations ignoring case and surrounding whitespace", () => {
    expect(canAccessTraining(" aleppo ", { cityEn: "Aleppo", cityAr: "حلب" })).toBe(true);
    expect(canAccessTraining("حلب", { cityEn: "Aleppo", cityAr: "حلب" })).toBe(true);
  });
  it("fails closed for missing assignments, missing locations and other governorates", () => {
    expect(canAccessTraining(null, { cityEn: "Aleppo" })).toBe(false);
    expect(canAccessTraining("", { cityEn: "" })).toBe(false);
    expect(canAccessTraining("Aleppo", {})).toBe(false);
    expect(canAccessTraining("Homs", { cityEn: "Aleppo" })).toBe(false);
  });
});
