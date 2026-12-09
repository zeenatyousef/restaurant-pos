# Khan Dera Restaurant POS — Documentation Index

## Operational Guides & Checklists
- [DEPLOYMENT.md](DEPLOYMENT.md) — Step-by-step Windows PC installation, Bixolon printer setup, NSSM auto-start, Chrome kiosk/app shortcut, firewall, and Google Drive backups.
- [GO_LIVE_CHECKLIST.md](GO_LIVE_CHECKLIST.md) — Restaurant handover tick-box checklist for go-live day.
- [BUSINESS_RULES.md](BUSINESS_RULES.md) — Enforced backend & POS business rules verified against code.
- [RESTORE.md](RESTORE.md) — Scratch-DB backup verification and `pg_restore` recovery guide.
- [QA_SUMMARY.md](QA_SUMMARY.md) — QA Rounds 1–5 and current test status summary.

## Database Schema & Seed Files
- [schema.sql](schema.sql) — Base PostgreSQL schema and default `settings` rows. Run first.
- [seed_menu.sql](seed_menu.sql) — Restaurant menu seed (categories, menu items, variants, deals). Run second after `schema.sql`.
- [menu_seed.csv](menu_seed.csv) — Spreadsheet source of the menu for review.
- `migrations/` — Sorted incremental migrations `001`–`013`, applied automatically by `npm run migrate` inside `backend/` (see [../backend/README.md](../backend/README.md)).
