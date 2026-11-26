---
name: Governorate training access
description: Participant governorates are assigned by administrators and restrict training access.
---

Administrators assign participants' governorates before approval. A session can target any one or more of Aleppo, Damascus, Rural Damascus, and Homs, or all four; this audience is stored separately from the session's display location. Existing sessions without an explicit target list retain their single-location access rule. Admins may additionally restrict a session to selected email groups; group membership and governorate access are both required, with membership in any selected group sufficient. Missing participant assignments never grant access unless the specific session's public-link setting is enabled.

**Why:** The user requested governorate-based training visibility, chose “Admin assigns before approval,” confirmed that session audience should be selected per session, selected “Group plus governorate” for group-based session access, and later needed exactly two of the four governorates on one session. They chose “Anyone with the link” so emailed recipients can open a session without portal approval.

**How to apply:** Enforce every selected governorate and email-group audience server-side, including direct recording access, viewing tracking, reminders, and session-specific announcements. When public-link access is on, allow the direct session detail page only; do not add the session to public listings or count anonymous views. Emails successfully sent for a session turn this setting on automatically. Keep Zoom's separate visibility window in force. A contact-only email-group member must register and be approved before accessing other restricted sessions. Do not infer existing participants' governorates or let participants choose their own.
