# Khan Dera Restaurant POS — Documentation Index

## Operational Guides & Checklists
- [DEPLOYMENT.md](DEPLOYMENT.md) — Step-by-step Windows PC installation, Bixolon printer setup, NSSM auto-start, Chrome kiosk/app shortcut, firewall, backups, updates, and rollback.
- [GO_LIVE_CHECKLIST.md](GO_LIVE_CHECKLIST.md) — Restaurant handover tick-box checklist for go-live day.
- [BUSINESS_RULES.md](BUSINESS_RULES.md) — Enforced backend & POS business rules verified against code.
- [ROLES_AND_ACCOUNTS.md](ROLES_AND_ACCOUNTS.md) — Admin vs cashier RBAC permissions, user creation/deactivation, password resets, and physical-PC admin recovery.
- [RESTORE.md](RESTORE.md) — Scratch-DB backup verification and `pg_restore` recovery guide.
- [TROUBLESHOOTING.md](TROUBLESHOOTING.md) — Symptom -> cause -> fix guide for printing, auth/429 lockouts, manual drawer, backups, and logs.
- [QA_SUMMARY.md](QA_SUMMARY.md) — QA Rounds 1–5 and Pre-Go-Live hardening test summary.

## Database Schema & Seed Files
- [schema.sql](schema.sql) — Base PostgreSQL schema and default `settings` rows. Run first.
- [seed_menu.sql](seed_menu.sql) — Restaurant menu seed (categories, menu items, variants, deals). Run second after `schema.sql`.
- [menu_seed.csv](menu_seed.csv) — Spreadsheet source of the menu for review.
- `migrations/` — Sorted incremental migrations in `docs/migrations/`, applied automatically by `npm run migrate` inside `backend/` (see [../backend/README.md](../backend/README.md)).
