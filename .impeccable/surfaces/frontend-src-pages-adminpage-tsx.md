---
version: 1
slug: "frontend-src-pages-adminpage-tsx"
primary_target: "frontend/src/pages/AdminPage.tsx"
related_targets: ["frontend/src/components/AdminAvailability.tsx"]
---

# Administración de citas

## Scope and mode

Staff appointment administration screen. Operate.

## Audience and task

Reception and authorized administrators review workshop appointment requests, find a customer or vehicle, respond to pending requests, and open availability tools when scheduling changes are needed.

## Constraints

Keep existing authentication, roles, permissions, status operations, live updates, refresh, receivables access for administrators, availability and reprogramming tools, appointment data, and responsive access.

## Direction contract

THESIS: One working appointment inbox keeps attention on the next customer response; it refuses a stack of detached appointment cards.

OWN-WORLD: Retain Claros Auto's charcoal, red, white, and neutral palette with the existing sans-serif voice. State colour belongs only to appointment status and service health.

STORY: Staff see upcoming requests, narrow the list by status or search, read customer and vehicle details, then confirm or cancel within their permissions.

FIRST VIEWPORT: The existing staff navigation leads to a clear Solicitudes heading and update state. Counted status filters and a customer, vehicle, phone, or service search scope a single aligned list with date, service, status, and actions. Availability and reprogramming remain available from the list heading.

FORM: A dense, responsive appointment table with actionable status filters; this follows the user's direction to keep the panel centered on appointments and improve their organization. seed: seed:c1ae472552fdc4e2.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
