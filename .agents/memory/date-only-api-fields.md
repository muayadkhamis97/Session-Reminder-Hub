---
name: Date-only API fields
description: Preserve calendar-only session dates across OpenAPI, generated TypeScript, PostgreSQL, and the UI.
---

Keep calendar-only values as `YYYY-MM-DD` strings through the API and database. In this workspace, OpenAPI `format: date` makes Orval generate JavaScript `Date` coercion, which can shift a calendar day when time zones differ. Use string-pattern validation without `format: date`, and Drizzle `date(..., { mode: "string" })`.

**Why:** A date such as a workshop day is not an instant; timezone conversion must not move it to the previous or next day.

**How to apply:** Use this for schedule dates, birthdays, and other calendar-day fields. Use `date-time` and PostgreSQL timestamps only when the value represents an actual instant.
