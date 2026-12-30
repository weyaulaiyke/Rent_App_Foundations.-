# REMOTE

REMOTE is a rent management app for landlords and property managers in Uganda. It tracks properties, units, renters, leases, payments, credits, arrears and maintenance requests, generates PDF rent receipts, and is being extended to handle online payments and automatic payouts to property owners. All amounts are in Ugandan shillings (UGX).

**Live demo:** https://remote-property-management.onrender.com

## What it does

A landlord or property manager can record properties and units, add renters and put them on leases, and track monthly rent bills, credits and payments. REMOTE allocates payments to the months they cover, shows who is overdue and by how much, and generates PDF rent receipts (with a background worker that can email confirmed receipts via Gmail).

## Where the app lives

This repository started as a week-by-week learning project. The earlier folders (`week-1-javascript`, `week-2-react`, `week-3-node`) are kept for history, while the active full-stack app lives in `week-4-fullstack-ts`:

- **Front end:** `week-4-fullstack-ts/day-21-ts-react/client`
- **Back end:** `week-4-fullstack-ts/day-22-ts-node/server`

## What has been built

- **Properties and units.** Manage properties and their units, with leases and maintenance requests attached to units. Units and properties with lease history are blocked from deletion (`409`).
- **Renters and leases.** Link renters to units through leases with a monthly rent, billing dates and lifecycle status (`ACTIVE` / `ENDED`). Renters can be archived instead of deleted to preserve payment history.
- **Monthly billing, credits and arrears.** Track rent periods, allocate payments to the months they cover, apply lease credits and view overdue accounts on the Arrears page. A `generateRentBills` helper generates bills for active leases and non-archived renters using `Africa/Kampala` dates (not yet scheduled in `server.ts`).
- **Payment-link API and PDF receipts.** Token-based public endpoints (`/public/payment-links/:token`, `/preview`, `/receipts/:id.pdf`) expose payment previews and confirmed PDF receipts, and authenticated users can download receipts at `/payments/:id/receipt.pdf`. The background receipt email worker starts with the server. The renter-facing `/pay/:token` page currently shows an *"online payments coming soon"* placeholder.
- **Dashboard and maintenance.** View rent collected this month, outstanding rent, open maintenance requests, overdue accounts and payments that still need to be assigned to a month, with a dedicated company workspace dashboard.
- **Workspaces, teams and permissions.** Support personal and company workspaces with `OWNER`, `PROPERTY_MANAGER` and `STAFF` roles, workspace switching, organization invitations (create, list, delete, preview, accept and decline), and per-module staff permissions (`PROPERTIES`, `RENTERS`, `LEASES`, `PAYMENTS`, `ARREARS` with `RECORDER` / `VERIFIER` levels). Team management routes are restricted to company workspaces.
- **Accounts and security.** Sign-up with email verification, password policy checks, password reset flow (10-minute expiry, 5-attempt cap), revocable database-backed sessions with HTTP cookie JWT auth, rate limiting on auth and reset routes, trusted-origin checks, custom security headers and `X-Powered-By` disabled.
- **Themes and legal pages.** System/light/dark theme switcher plus Privacy Policy (`/privacy`) and Terms of Service (`/terms`) pages (last updated December 14, 2026).
- **Payout records (schema + helper ready).** Database tables for automatic payouts are in place (gross amount, fee, deductions, and payout status `PENDING`, `DELIVERED` or `FAILED`). A `recordConfirmedRentPayment` helper writes the payout and receipt together in a transaction, though it is not yet wired to an API route or payment provider.

## Built to protect the numbers

The money and lease tables are guarded by PostgreSQL constraints, not only application code:

- Every `RentCollection` uses composite `ON DELETE RESTRICT` / `ON UPDATE RESTRICT` foreign keys to link a matching lease, unit, renter, property and organization, and records with payment or billing history cannot be deleted.
- Check constraints reject negative gross/fee/deduction/net amounts and any collection where fee plus deductions exceed the gross amount.
- A payment can have only one `RentPayout` (`paymentId` unique), and each `(provider, transactionId)` pair can be recorded only once, so a repeated callback cannot pay a landlord twice.
- A partial unique index prevents more than one `ACTIVE` lease on the same unit at the same time.

## What is coming next

- Wiring up `generateRentBills` on a schedule and connecting `recordConfirmedRentPayment` to a live API route and payment provider (mobile money and bank transfers).
- Connecting the `/pay/:token` renter page to the existing payment-link API endpoints.
- Final legal review of the Privacy Policy and Terms of Service before handling real money.
- More reporting for property owners, such as statements showing gross rent, fees and net payout.
- Automated tests and CI checks.

## Tech stack

| Area | Tools |
| --- | --- |
| Front end | React 18, TypeScript, Vite, React Router, Lucide |
| Back end | Node.js, Express 5, TypeScript, Zod |
| Auth & security | bcrypt, JSON Web Tokens, database-backed sessions, express-rate-limit |
| Receipts & email | PDFKit, Nodemailer (`streamTransport`) + Gmail REST API (OAuth2) |
| Database | PostgreSQL with Prisma |
| Hosting | Render |

## Author

Built by **Weyaula Iyke**, a junior software developer from Uganda.
GitHub: [@weyaulaiyke](https://github.com/weyaulaiyke)
