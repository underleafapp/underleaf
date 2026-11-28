# Report brief: "Platform Reliability Report, Q3 2026"

Prepared by the Site Reliability team at Northwind Logistics. Author: Priya Natarajan. Date: 2 October 2026.

Write a complete, good-looking business report with exactly this content. Wording of prose is up to you (2–4 sentences per paragraph is fine), but every element below must appear, tables and figures must be numbered and captioned, and every cross-reference must resolve.

## Cover page
Title "Platform Reliability Report", subtitle "Q3 2026", the organisation, the author and the date. The body starts on the next page, after a table of contents.

## 1 Executive summary
- One paragraph: availability across the platform was 99.95% against a 99.9% target; there were 7 incidents, 2 of them customer-facing (Sev 1); mean time to recover fell from 48 to 31 minutes.
- A highlighted callout box titled "Key takeaway": "Most downtime came from two database failovers; the new failover runbook cut recovery time by a third."

## 2 Service availability
- Table 1, caption "Availability by service, Q3 2026.", columns Service | Target (%) | Actual (%) | Downtime (min):
  - Checkout API | 99.95 | 99.97 | 39
  - Tracking | 99.9 | 99.93 | 92
  - Driver app | 99.9 | 99.86 | 184
  - Billing | 99.95 | 99.99 | 13
  - Notifications | 99.5 | 99.71 | 381
- Figure 1: bar chart of Actual availability (%) per service (the five services above). Caption "Actual availability by service."
- Figure 2: line chart of p95 latency (ms) by month (Jul, Aug, Sep), two series:
  - Checkout API: 210, 188, 164
  - Tracking: 340, 355, 298
  Caption "p95 latency by month."
- Text in this section must reference Table 1 and Figures 1–2 by cross-reference, and say that only the Driver app missed its target.

## 3 Incidents
- Figure 3: pie chart of incident causes: Database 3, Deploys 2, Third-party 1, Network 1. Caption "Incidents by cause."
- Figure 4, a diagram (drawn, not an image file) of the incident response flow: boxes "Alert" -> "Triage" -> "Mitigate" -> "Postmortem"; Triage also points to "Escalate", which points to "Mitigate". Caption "Incident response flow."
- A paragraph that references Figure 3 and Figure 4 by cross-reference.

## 4 Recommendations
A numbered list:
1. Automate database failover for Tracking and the Driver app.
2. Add canary deploys to every service by the end of Q4.
3. Move Notifications to a second provider to remove its single third-party dependency.

## 5 Appendix: on-call load
- Table 2, caption "Pages per on-call rotation.", columns Rotation | Pages | After hours:
  - Core | 41 | 12
  - Mobile | 27 | 9
  - Data | 18 | 3
- One sentence referencing Table 2 by cross-reference.
