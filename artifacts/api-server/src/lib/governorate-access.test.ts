import { describe, expect, it } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { canAccessTraining } from "./governorate-access";
import { governorateMatchSql } from "./governorate-access";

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
  it("makes an all-governorates session accessible without changing restricted sessions", () => {
    const session = { cityEn: "Aleppo", allGovernorates: true };
    for (const governorate of ["Aleppo", "Damascus", "Rural Damascus", "Homs"]) {
      expect(canAccessTraining(governorate, session)).toBe(true);
    }
    expect(canAccessTraining(null, session)).toBe(false);
    expect(canAccessTraining("Homs", { cityEn: "Aleppo", allGovernorates: false })).toBe(false);
  });
  it("keeps the SQL audience rule aligned with the in-memory access check", () => {
    const query = new PgDialect().sqlToQuery(governorateMatchSql());
    expect(query.sql).toContain("all_governorates");
    expect(query.sql).toContain("participants");
    expect(query.sql).toContain("city_en");
    expect(query.sql).toContain("city_ar");
  });
});
