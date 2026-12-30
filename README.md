# REMOTE

REMOTE is a rent management app for landlords and property managers in Uganda. It tracks properties, units, renters, leases, monthly rent bills, payments and maintenance requests, calculates arrears and credits, issues PDF rent receipts, and is being extended to send rent on to property owners automatically. All amounts are in Ugandan shillings (UGX).

**Live demo:** https://remote-property-management.onrender.com

## What it does

A landlord or property manager can record properties and units, add renters and put them on leases, and track monthly rent bills, credits and payments. REMOTE allocates payments to the months they cover, shows who is overdue and by how much, generates PDF rent receipts (and can email them to renters), and gives each lease a shareable payment-link page for checking balances, previewing payments and downloading receipts.

## Where the app lives

This repository started as a week-by-week learning project. The earlier folders (`week-1-javascript`, `week-2-react`, `week-3-node`) are kept for history, while the active full-stack app lives in `week-4-fullstack-ts`:

- **Front end:** `week-4-fullstack-ts/day-21-ts-react/client`
- **Back end:** `week-4-fullstack-ts/day-22-ts-node/server`

## What has been built

- **Properties and units.** Manage properties and their units, with leases and maintenance requests attached to units. Units and properties with lease history are blocked from deletion.
- **Renters and leases.** Link renters to units through leases with a monthly rent, billing dates and lifecycle status (ended leases stop being billed). Renters can be archived instead of deleted to preserve payment history.
- **Monthly billing, credits and arrears.** Generate monthly rent bills, allocate confirmed payments to the months they cover, apply lease credits and track overdue accounts on the Arrears page.
- **Payment links and PDF receipts.** Public, token-based payment-link endpoints (`/public/payment-links/:token`) let renters preview payments and download confirmed PDF receipts. A receipt email worker can deliver confirmed receipts by email.
- **Dashboard and maintenance.** View rent collected this month, outstanding rent, open maintenance requests, overdue accounts and payments that still need to be assigned to a month, with a dedicated company workspace dashboard.
- **Workspaces, teams and permissions.** Support personal and company workspaces with Owner, Property Manager and Staff roles, workspace switching, organization invitations (create, preview, accept and decline), and per-module staff permissions with assignment and revocation endpoints. Team management routes are restricted to company workspaces.
- **Accounts and security.** Sign-up with email verification, password policy checks, password reset flow with code attempt limits, revocable sign-in sessions, cookie-based auth, auth rate limiting, trusted-origin checks, custom security headers and `X-Powered-By` disabled.
- **UI and legal pages.** Theme switching plus dedicated Privacy Policy (`/privacy`) and Terms of Service (`/terms`) pages (last updated December 14, 2026).
- **Payout records (schema ready).** Database tables for automatic payouts are in place. Each rent collection stores its gross amount, fee and deductions, and each payout tracks its status as pending, delivered or failed.

## Built to protect the numbers

The money and lease tables are guarded by PostgreSQL constraints and application checks, not only front-end validation:

- Every collection must link to a real lease, renter, property and organization, and records with payment or lease history cannot be deleted.
- Negative amounts are rejected, and any collection where the fee plus deductions exceed the gross amount is rejected.
- A payment can have only one payout, and a provider transaction ID can be recorded only once, so a repeated callback cannot pay a landlord twice.
- A partial unique index prevents more than one active lease on the same unit at the same time.

## What is coming next

- The payout service that creates a collection and its payout together, so the two always agree.
- Connection to a payment provider for mobile money and bank payments.
- Final legal review of the Privacy Policy and Terms of Service before handling real money.
- More reporting for property owners, such as statements showing gross rent, fees and net payout.
- Automated tests and CI checks.

## Tech stack

| Area | Tools |
| --- | --- |
| Front end | React 18, TypeScript, Vite, React Router, Lucide |
| Back end | Node.js, Express 5, TypeScript, Zod |
| Auth & security | bcrypt, JSON Web Tokens, database-backed sessions, express-rate-limit |
| Receipts & email | PDFKit, Nodemailer (Gmail OAuth2) |
| Database | PostgreSQL with Prisma |
| Hosting | Render |

## Author

Built by **Weyaula Iyke**, a junior software developer from Uganda.
GitHub: [@weyaulaiyke](https://github.com/weyaulaiyke)
