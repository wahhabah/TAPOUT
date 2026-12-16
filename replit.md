# TAPOUT

A local-shopping platform where customers discover fashion, mug, book, and grocery stores, manage one store-specific basket, and keep orders and digital invoices together.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- Required API env: `SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SECRET_KEY`
- New checkout uses an internal demo page and does not require Stripe secrets. The Stripe webhook remains for legacy test sessions only; never use live keys.
- `DATABASE_URL` is used only by the one-time source catalog migration script; it is not used by the running application
- Optional business-admin bootstrap: `TAPOUT_BUSINESS_ADMIN_USER_IDS` — comma-separated Supabase Auth user UUIDs allowed to assign store memberships

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB and authentication: Supabase (PostgreSQL + Supabase Auth, accessed with `@supabase/supabase-js`)
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- `artifacts/tapout/` — responsive customer web app, Supabase Auth, and local brand assets
- `artifacts/api-server/src/routes/` — store catalog, customer shopping, orders, and business management endpoints
- `lib/api-spec/openapi.yaml` — API contract and generated client/schema source
- `lib/db/src/schema/` — legacy source schema retained for the safe migration reference; application runtime reads and writes Supabase
- `artifacts/tapout/src/index.css` — TAPOUT color themes and shared visual tokens

## Architecture decisions

- Run TAPOUT on Replit, keep Supabase as its only application database and authentication provider, and use an internal simulated checkout for the university demo. Do not configure Vercel.
- Supabase is TAPOUT's only application database and authentication provider. Do not introduce another database or memory provider.
- Customer-owned records use Supabase Auth UUIDs and row-level security. Never store passwords in TAPOUT tables.
- Signed-in chatbot conversations and account preferences persist in owner-only Supabase rows; guest chat is not retained.
- New checkout links open an internal demo page. It never processes a payment or marks an order paid; do not enable real payments without the user's explicit request.
- A cart is scoped to one store. The API validates that boundary and serializes add-to-cart updates.
- Store business access is server-side membership-based (`owner` or `staff`); only configured platform admins can assign or remove membership.
- Each active store basket has a persisted shopping session; checkout links that session to its order.
- Stores and products live in Supabase; business owners add and maintain products through the dashboard. A store can have an empty catalog until products are added.
- The public customer catalog supports fashion/apparel, sneakers, mugs, books, and grocery stores; preserve existing order history when hiding stores.

## Product

- Fashion, sneaker, mug, book, and grocery store discovery, search, and category filters
- Store-specific catalogs, product details, and favorites
- QR store check-in with manual store selection as an alternative
- Authenticated and guest store-specific shopping bags, simulated checkout, purchase history, and digital invoices
- Customer account details, shopping activity, and order/payment status checks
- Role-protected store catalog and order management, per-item verification, and admin-assigned business membership
- Light/dark theme, responsive navigation, and a store partner inquiry link

## User preferences

- Clearly label in-app checkout as simulated with no real payments; demo payment links are emailed via the connected Resend integration and also shown on the receipt.
- Exit verification records a simulated check of TAPOUT order, payment, and product-verification status; do not claim that physical store exit, POS, payment, or security checks are active.

## Gotchas

_Populate as you build — sharp edges, "always run X before Y" rules._

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
