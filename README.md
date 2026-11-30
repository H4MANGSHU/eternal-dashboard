# EternalHouse — dashboard (admin)

Admin control room: Reports (revenue chart, KPIs, top sellers, low stock), Products (inline price/stock/active edits), Orders
(status changes; cancelling a paid order refunds + restocks), Users (roles), Emails (outbox). Server-rendered (Express + EJS),
CSP-strict, `noindex`. All data and every write goes through the backend's `/api/admin/*` (admins only — enforced there, not here).

```
src/server.js   /login, / (tabs via ?tab=reports|products|orders|users|emails) + proxy for /api and /auth
src/proxy.js  src/backend.js  views/  public/js/dashboard.js  public/css/app.css
```

## Run
```
cp .env.example .env     # BACKEND_URL, DASHBOARD_ORIGIN, STORE_URL
npm install
npm start                # http://localhost:3001   (backend must be running)
npm test                 # 17 checks against a stub backend (no DB)
```
| `.env` | meaning |
|---|---|
| `BACKEND_URL` | where the API runs (server-to-server) |
| `DASHBOARD_ORIGIN` | this site's public origin — **must equal `DASHBOARD_ORIGIN` in the backend `.env`** |
| `STORE_URL` | storefront URL for the "View store" link |

Sign-in is separate from the storefront (its own cookie on its own domain): Google (`/auth/google?app=dashboard`) or, in development,
the dev login. Register `<DASHBOARD_ORIGIN>/auth/google/callback` on the Google OAuth client. Signed-in users who are not admins are told so
and cannot load any data. Make someone an admin with `ADMIN_EMAILS` in the backend `.env`.
