# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- Vehicle owners in Puerto Cortés who need to request service from Claros Auto.
- Workshop staff who review and manage appointment requests.

## Product Purpose

Claros Auto's website lets vehicle owners review services and request an appointment. Its private administration tools help workshop staff coordinate those requests and related shop operations.

## Positioning

No exclusive market position or comparative claim has been confirmed. Do not invent one.

## Operating Context

Appointment requests include customer contact details, vehicle information, requested service, date, time, and optional notes. The request remains pending until workshop staff confirms or cancels it. Scheduling uses Honduras time.

## Capabilities and Constraints

- The public site lists workshop services and accepts appointment requests.
- Staff can review appointment requests, change their status, check availability, and reprogram appointments when authorized.
- Appointment fields, validation, availability checks, request status, authentication, and role-based permissions are product behavior and must remain intact during interface changes.
- The administration area includes appointments, work orders, inventory, sales, receivables, cash, and staff settings.
- The current interface refresh covers the public homepage and appointment flow plus the shared navigation and visual language across all administrative modules.

## Brand Commitments

- Product name: Claros Auto.
- Existing logo: `frontend/public/images/claros-auto-logo.jpg`.
- Customer-facing language: Spanish.
- Business location: El Centro, Puerto Cortés, Honduras.
- Preserve recognizable Claros Auto identity while allowing the appointment and reception screens to adopt clearer layouts.

## Evidence on Hand

- Public appointment flow: `frontend/src/pages/AppointmentsPage.tsx` and `frontend/src/components/AppointmentForm.tsx`.
- Staff appointment workflow: `frontend/src/pages/AdminPage.tsx` and `frontend/src/components/AdminAvailability.tsx`.
- Product and operating context: `README.md` and `frontend/src`.
- No customer testimonials, comparative claims, or service performance statistics are confirmed.

## Product Principles

- Keep the next useful action obvious for customers and staff.
- Make scheduling states and requested appointment details easy to scan.
- Keep customer information and staff actions within their current permission and privacy boundaries.
- Use accurate service and business information; do not fabricate proof or capabilities.
