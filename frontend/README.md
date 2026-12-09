# Frontend (Rabia: cashier screen, Zeenat: admin panel)

React + Vite + Tailwind CSS. One app, two areas:
- `/pos`: cashier screen, code in `src/pages/pos` (Rabia)
- `/admin`: admin panel, code in `src/pages/admin` (Zeenat)
- Shared pieces (buttons, tables, layout, `BrandFooter`) go in `src/components`. Tell each other before changing a shared file.

## Setup
```powershell
cd frontend
cp .env.example .env
npm install
npm run dev
```
Open http://localhost:5173/pos and http://localhost:5173/admin.
To open it on a phone: connect the phone to the same WiFi and use the Network address Vite prints.

## Mock data
- By default, `src/api/index.js` connects to the real backend (`/api/...`); mock mode (`src/mock/*.json`) is enabled only when `VITE_USE_MOCK=true`.
- Always call the API through `src/api/index.js`.
- Set `VITE_USE_MOCK=false` (in `.env` or environment before `npm run build` / `npm run dev`) to connect to the live backend (`/api/...`).

## Scripts
| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Vite dev server (proxies `/api` to `localhost:4000`) |
| `npm run build` | Production build + PWA assets into `dist/` |
| `npm test` | Run Vitest unit/component tests (`vitest run`) |
| `npm run test:e2e` | Run Playwright browser tests (runs against mock mode) |
