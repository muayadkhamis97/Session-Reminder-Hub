---
name: Governorate training access
description: Participant governorates are assigned by administrators and restrict training access.
---

Administrators assign participants' governorates before approval. Sessions are limited to participants assigned to the matching governorate by default; admins can explicitly mark a session available across Aleppo, Damascus, Rural Damascus, and Homs. Missing participant assignments never grant access.

**Why:** The user requested governorate-based training visibility, chose “Admin assigns before approval,” and confirmed that session audience should be selected per session.

**How to apply:** Enforce each session's selected audience server-side, including direct recording access, viewing tracking, and session-specific notifications. Do not infer existing participants' governorates or let participants choose their own.
