---
version: 1
slug: 'administrative-workspace'
primary_target: 'frontend/src/components/AdminNavigation.tsx'
related_targets: ['frontend/src/styles.css', 'frontend/src/pages']
---

# Espacio de trabajo administrativo

## Scope and mode

Shared shell for workshop staff across every administrative module. Operate.

## Audience and task

Claros Auto staff need to move between appointments, work orders, inventory, sales, cash, and configuration while completing operational tasks.

## Constraints

Preserve role-based visibility, all routes, current page workflows, financial and inventory behavior, and the Claros Auto identity. Keep the navigation usable on tablets and phones.

## Direction contract

THESIS: One stable module rail makes the system feel like a coherent workshop tool instead of a collection of unrelated pages.

OWN-WORLD: Charcoal text, restrained red for active navigation and primary actions, white work surfaces, and neutral gray page ground. Use the existing sans-serif family and consistent control treatment.

STORY: Staff orient themselves in the module rail, scan the current task, and use the content area to complete it.

FIRST VIEWPORT: A fixed desktop rail identifies the current module and keeps navigation and account actions available; content occupies the remaining workspace. At tablet widths the rail returns above the page content; on phones the menu stacks beneath the page identity.

FORM: Fixed left navigation with a responsive top navigation fallback. Chosen to support the full set of operational pages and their current routes; seed: seed:893229b4b87c5b5f.

FINISH: Preserve real tables, forms, permission boundaries, money formatting, error states, and records. Use one restrained control and surface vocabulary throughout the modules.
