---
version: 1
slug: "frontend-src-pages-appointmentspage-tsx"
primary_target: "frontend/src/pages/AppointmentsPage.tsx"
related_targets: ["frontend/src/components/AppointmentForm.tsx"]
---

# Solicitud de citas

## Scope and mode

Public appointment request page. Operate.

## Audience and task

Vehicle owners in Puerto Cortés provide contact details, vehicle information, a service, preferred date and time, and optional notes. The workshop reviews the request and confirms the appointment.

## Constraints

Keep current fields, validation, service preselection, availability lookup, Honduras time display, privacy token, pending confirmation, accessibility, and Claros Auto identity.

## Direction contract

THESIS: One service sheet connects the customer's car, requested work, and preferred time; it avoids a story-led hero beside a separate form card.

OWN-WORLD: Retain Claros Auto's charcoal, red, white, and restrained neutral palette. Use the existing system sans, direct labels, and flat workshop-document surfaces.

STORY: Customers describe who they are and what they drive, choose a service and open time, then send a request that remains pending for confirmation.

FIRST VIEWPORT: A single wide page title and brief next-step explanation sit above the complete form. Contact and vehicle fields share the first row; service and schedule span the width below; notes and the submit action close the sheet.

FORM: The assigned Ficha de servicio structure, adapted to the existing identity and fields. Chosen after the user delegated the layout decision. seed: seed:87adf5a24949e7a2.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
