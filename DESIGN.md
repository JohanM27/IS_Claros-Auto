---
name: Claros Auto
description: A clear, practical visual system for a local automotive workshop and its operating tools.
colors:
  brand-red: "#d52b38"
  red-active: "#a51f2c"
  red-public-active: "#b21f2d"
  ink: "#17191c"
  muted: "#62666d"
  paper: "#f6f6f4"
  white: "#ffffff"
  line: "#e2e3e1"
  admin-ground: "#f3f4f1"
  status-pending: "#74500d"
  status-confirmed: "#245d37"
  status-cancelled: "#8c2029"
typography:
  display:
    fontFamily: "ui-sans-serif, system-ui, 'Segoe UI', sans-serif"
    fontSize: "clamp(3rem, 6.2vw, 5rem)"
    fontWeight: 770
    lineHeight: 1
    letterSpacing: "-0.04em"
  headline:
    fontFamily: "ui-sans-serif, system-ui, 'Segoe UI', sans-serif"
    fontSize: "clamp(2rem, 4vw, 3.3rem)"
    fontWeight: 790
    lineHeight: 1.05
    letterSpacing: "-0.04em"
  title:
    fontFamily: "ui-sans-serif, system-ui, 'Segoe UI', sans-serif"
    fontSize: "20px"
    fontWeight: 780
    lineHeight: 1.2
  body:
    fontFamily: "ui-sans-serif, system-ui, 'Segoe UI', sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.65
  label:
    fontFamily: "ui-sans-serif, system-ui, 'Segoe UI', sans-serif"
    fontSize: "12px"
    fontWeight: 650
    lineHeight: 1.4
rounded:
  xs: "3px"
  sm: "5px"
  md: "7px"
  lg: "8px"
  panel: "12px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.brand-red}"
    textColor: "{colors.white}"
    rounded: "{rounded.md}"
    height: "44px"
    padding: "0 18px"
  public-navigation-link:
    backgroundColor: "{colors.white}"
    textColor: "{colors.muted}"
    rounded: "{rounded.md}"
    height: "42px"
    padding: "0 12px"
  admin-navigation-link-active:
    backgroundColor: "#f7e8e9"
    textColor: "{colors.red-active}"
    rounded: "{rounded.sm}"
    height: "38px"
    padding: "0 10px"
  form-field:
    backgroundColor: "{colors.white}"
    textColor: "#222427"
    rounded: "{rounded.sm}"
    height: "40px"
  appointment-panel:
    backgroundColor: "{colors.white}"
    rounded: "{rounded.lg}"
    padding: "0"
---

# Design System: Claros Auto

## Overview

**Creative North Star: "The Working Service Sheet"**

Claros Auto's visual language is a practical workshop identity: charcoal text and surfaces, a decisive red accent, white work surfaces, and quiet neutral grounds. The existing system sans-serif keeps customer details, operational labels, and actions direct and legible. The homepage uses the factual headline “Atención automotriz en Puerto Cortés.” and introduces services and location through content; staff pages keep dense records and controls aligned for quick scanning.

The public appointment flow uses a broad, grouped form sheet. Administrative pages use a consistent navigation shell and compact operational controls. Red marks primary actions and selected states, while status colors communicate appointment state. Borders and tonal changes organize most surfaces; shadows are limited to the login panel and floating navigation menus.

**Key Characteristics:**
- Charcoal, red, white, and neutral gray palette.
- Direct sans-serif hierarchy with compact operational labels.
- Clearly grouped forms, lists, and navigation.
- Restrained status and selection color.

## Colors

The palette pairs a bright workshop red with near-black ink and soft neutral page grounds; white panels keep forms and records distinct.

### Primary
- **Workshop Red** (`{colors.brand-red}`): Primary public calls to action and selected emphasis.
- **Active Red** (`{colors.red-active}`): Administrative active links and focus borders; public navigation also uses `{colors.red-public-active}`.

### Neutral
- **Charcoal Ink** (`{colors.ink}`): Main text and dark public sections.
- **Muted Gray** (`{colors.muted}`): Supporting copy and secondary information.
- **Workshop Paper** (`{colors.paper}`): Global page background.
- **White Work Surface** (`{colors.white}`): Navigation, forms, and content panels.
- **Quiet Divider** (`{colors.line}`): Borders and separators.
- **Admin Ground** (`{colors.admin-ground}`): Administrative page ground.
- **Pending Amber** (`{colors.status-pending}`), **Confirmed Green** (`{colors.status-confirmed}`), **Cancelled Red** (`{colors.status-cancelled}`): Appointment status colors; reserve these semantic colors for status indicators.

### Named Rules
**The Accent Has a Job Rule.** Use red for primary actions, active navigation, focus, or selected emphasis; use status colors to communicate status.

## Typography

**Display Font:** `ui-sans-serif, system-ui, 'Segoe UI', sans-serif`
**Body Font:** `ui-sans-serif, system-ui, 'Segoe UI', sans-serif`
**Label/Mono Font:** Same system sans; no separate mono family is established.

**Character:** A single sans-serif family carries both the public introduction and staff operations. Tight, heavy headings distinguish page hierarchy; supporting copy and labels remain compact and neutral.

### Hierarchy
- **Display** (weight 770, responsive 3–5rem, line-height 1): Public home headline.
- **Headline** (weight 790, responsive 2–3.3rem, line-height 1.05): Public section titles.
- **Title** (weight 780, 20px, line-height 1.2): Form panel and grouped content headings.
- **Body** (weight 400, 16px, line-height 1.65): Explanatory copy and form context.
- **Label** (weight 650, 12px, line-height 1.4): Compact navigation and supporting labels.

### Named Rules
**The One Sans Rule.** Keep the existing system sans stack across headings, body copy, and controls; establish hierarchy with size and weight.

## Layout

The public home page uses a dark text-and-location opening, followed by a service list and location content. The appointment page places a two-column introduction above one wide form panel; contact and vehicle fields group in two columns, with schedule fields arranged in three columns where space permits. The administrative shell fixes a 252px navigation panel 16px from the desktop viewport edges and offsets the workspace to its right. Admin tables, filters, and forms use tighter spacing and aligned columns.

The stylesheet switches navigation and form arrangements at 767px, 640px, and 420px, with a 768px desktop rail breakpoint. At tablet widths, admin navigation moves above the content; on small screens it becomes a menu below the page identity and appointment rows use a narrower responsive layout. Preserve content order and keep the full task available at each width. Common spacing steps in the implementation are 4, 8, 16, 24, and 32px, with larger section spacing where needed.

### Named Rules
**The Stable Module Rail Rule.** Keep the active module and staff navigation in one shared shell; let the shell move above the workspace when the desktop rail no longer fits.

## Elevation & Depth

Most work surfaces are flat, separated by neutral borders and subtle background shifts. Shadows appear selectively on the login panel and floating navigation menus; admin tables and shared work panels are explicitly flattened.

### Shadow Vocabulary
- **Login panel:** `0 22px 55px rgb(0 0 0 / 28%)` for separation over the dark login shell.
- **Floating navigation menu:** `0 12px 26px rgb(22 24 27 / 12%)` for the open menu above the workspace.

### Named Rules
**The Flat Work Surface Rule.** Keep operational panels and tables flat; use borders and background tone to group routine content.

## Shapes

Controls and panels use small, consistent corner radii, with 5–8px on most navigation and form surfaces. Inputs have a white fill, neutral border, and a red focus border with a subtle outline. Appointment status pills are compact and use a 3px radius; the logo mark retains its own framed shape.

## Components

### Buttons
- **Shape:** Gently rounded (7px); compact controls are at least 44px tall.
- **Primary:** Workshop red background and white text; 44px minimum height with 18px horizontal padding.
- **Hover / Focus:** Darker red hover; visible focus uses a 3px outline with offset. Pressed buttons scale slightly.
- **Menu:** White fill, neutral border, and charcoal text.

### Cards / Containers
- **Corner Style:** Small rounded corners (7–8px).
- **Background:** White on neutral public and administrative grounds; dark charcoal variants appear in public location content.
- **Shadow Strategy:** Flat by default; see Elevation & Depth for exceptions.
- **Border:** Thin neutral border or divider.
- **Internal Padding:** Common panel padding is 21–28px; compact admin surfaces use less.

### Inputs / Fields
- **Style:** White fill, neutral gray stroke, 5px radius, and 40px minimum height in admin forms.
- **Focus:** Active red border with a 2px translucent red outline.
- **Error / Disabled:** Invalid fields use red borders; disabled controls use pale gray fill and muted text.

### Chips
- **Style:** Appointment states use compact, lightly tinted pills with dark semantic text.
- **State:** Pending, confirmed, cancelled, and completed states use their own status colors.

### Navigation
- **Style:** Public links are 42px tall with 7px corners; admin links are compact and use 5px corners.
- **Default / Hover / Active:** Neutral text, a soft gray hover fill, and a pale red selected fill with dark red text.
- **Mobile:** The shared admin navigation becomes a toggleable menu beneath its identity block.

### Appointment List
The staff inbox aligns customer and vehicle, service, requested date, status, and actions in one repeated row. Filters carry counts and the search field covers customer, vehicle, phone, and service; the compact status pill keeps state visible without dominating the row.

## Do's and Don'ts

### Do:
- **Do** keep the existing system sans stack and charcoal/red/neutral palette.
- **Do** use neutral borders and tonal shifts to group work surfaces.
- **Do** maintain the shared module rail and its responsive top-navigation form.
- **Do** keep status colors attached to their status meaning.
- **Do** preserve visible keyboard focus and compact but legible controls.

### Don't:
- **Don't** use red as a general page background or as decoration without an action or state role.
- **Don't** add heavy shadows to routine operational panels.
- **Don't** compress status, customer details, or actions into indistinguishable text.
