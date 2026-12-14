# TAPOUT

A cashierless shopping platform where customers discover stores, browse products, manage one store-specific basket, and keep orders and digital invoices together.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- `artifacts/tapout/` — responsive customer web app, Clerk sign-in, and local brand assets
- `artifacts/api-server/src/routes/` — store catalog, customer shopping, and order endpoints
- `lib/api-spec/openapi.yaml` — API contract and generated client/schema source
- `lib/db/src/schema/` — PostgreSQL catalog, cart, favorite, and order tables
- `artifacts/tapout/src/index.css` — TAPOUT color themes and shared visual tokens

## Architecture decisions

- Clerk owns customer authentication; customer-owned records use Clerk's user ID.
- Checkout creates a pending-payment order and invoice; no payment gateway is active.
- A cart is scoped to one store. The API validates that boundary and serializes add-to-cart updates.
- Stores and products live in PostgreSQL; sample catalog data is seeded into the development database.

## Product

- Public store discovery, search, and category filters
- Store-specific catalogs, product details, and favorites
- Authenticated carts, in-app order submission, purchase history, and digital invoices
- Light/dark theme, responsive navigation, and a store partner inquiry link

## User preferences

- Do not claim that card, wallet, or other online payments are active; checkout must stay clearly pending payment until a gateway is added.

## Gotchas

_Populate as you build — sharp edges, "always run X before Y" rules._

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
