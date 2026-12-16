# TAPOUT

A fashion-first cashierless shopping platform where customers discover clothing boutiques, browse apparel, manage one store-specific basket, and keep orders and digital invoices together.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string
- Optional business-admin bootstrap: `TAPOUT_BUSINESS_ADMIN_USER_IDS` — comma-separated Clerk user IDs allowed to assign store memberships

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- `artifacts/tapout/` — responsive customer web app, Clerk sign-in, and local brand assets
- `artifacts/api-server/src/routes/` — store catalog, customer shopping, orders, and business management endpoints
- `lib/api-spec/openapi.yaml` — API contract and generated client/schema source
- `lib/db/src/schema/` — PostgreSQL catalog, cart, favorite, order, membership, and shopping-session tables
- `artifacts/tapout/src/index.css` — TAPOUT color themes and shared visual tokens

## Architecture decisions

- Supabase is TAPOUT's only approved application database and persistent memory backend. Do not introduce another database or memory provider; retain the current PostgreSQL data only until the approved Supabase migration is complete.
- Clerk owns customer authentication; customer-owned records use Clerk's user ID.
- Checkout creates a pending-payment order and invoice; no payment gateway is active.
- A cart is scoped to one store. The API validates that boundary and serializes add-to-cart updates.
- Store business access is server-side membership-based (`owner` or `staff`); only configured platform admins can assign or remove membership.
- Each active store basket has a persisted shopping session; checkout links that session to its order.
- Stores and products live in PostgreSQL; business owners add and maintain products through the dashboard. A store can have an empty catalog until products are added.
- Only fashion/apparel and sneaker stores belong in the public customer catalog; preserve existing order history when hiding stores.

## Product

- Fashion and sneaker store discovery, search, and category filters
- Store-specific catalogs, product details, and favorites
- QR store check-in with manual store selection as an alternative
- Authenticated store-specific shopping bags, in-app order submission, purchase history, and digital invoices
- Customer account details, shopping activity, and order/payment status checks
- Role-protected store catalog and order management, per-item verification, and admin-assigned business membership
- Light/dark theme, responsive navigation, and a store partner inquiry link

## User preferences

- Do not claim that card, wallet, or other online payments are active; checkout must stay clearly pending payment until a gateway is added.
- Exit verification records a simulated check of TAPOUT order, payment, and product-verification status; do not claim that physical store exit, POS, payment, or security checks are active.

## Gotchas

_Populate as you build — sharp edges, "always run X before Y" rules._

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
