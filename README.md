# REMOTE

REMOTE is a rent management app for landlords and property managers in Uganda. It tracks properties, units, renters, leases and payments, shows who is behind on rent, and is being extended with automatic payouts to property owners. All amounts are in Ugandan shillings (UGX).

**Live demo**

- Frontend: https://remote-property-management.onrender.com
- Backend API: https://rent-app-foundations.onrender.com

## Features

- **Properties and units.** Each property has units, and each unit can have leases and maintenance requests.
- **Renters and leases.** Renters are linked to units through leases with a monthly rent. Renters can be archived instead of deleted, so payment history is kept.
- **Payments.** Payments are recorded against a renter and allocated to the month they cover.
- **Dashboard.** Shows rent collected this month, outstanding rent in UGX, open maintenance requests and overdue accounts, and flags payments that still need to be assigned.
- **Maintenance requests.** Each unit can have requests with a title, description and status.
- **Workspaces and roles.** Personal and company workspaces, with Owner, Property Manager and Staff roles.
- **Accounts.** Sign-up with email verification, and sign-in sessions that can be revoked.
- **Automatic rent payouts (in progress).** The database layer is complete. Each rent collection stores its gross amount, fee and deductions, and each payout tracks its status as pending, delivered or failed. The payout service that creates these records is the next piece of work.

## Tech stack

| Area | Tools |
| --- | --- |
| Front end | React, TypeScript, Vite |
| Back end | Node.js, TypeScript |
| Database | PostgreSQL with Prisma (migrations and client) |
| Hosting | Render |

## Data integrity

The money-related tables are protected by the database itself, not only by application code:

- Foreign keys link every collection to its lease, renter, property and organization. Records with payment history can't be deleted.
- Check constraints reject negative amounts and any collection where the fee plus deductions exceed the gross amount.
- Unique constraints allow only one payout per payment and one per provider transaction ID, so a repeated provider callback can't create a second payout.

## Project structure

```
week-1-javascript/        JavaScript fundamentals
week-2-react/             React fundamentals
week-3-node/              Node fundamentals
week-4-fullstack-ts/
  day-21-ts-react/
    client/               React + TypeScript front end
  day-22-ts-node/
    server/               Node + TypeScript API and Prisma schema
```

The earlier weeks are the practice projects that led up to the app. The app itself lives in `week-4-fullstack-ts`.

## Running it locally

You need Node.js and a running PostgreSQL database.

**1. Back end**

```bash
cd week-4-fullstack-ts/day-22-ts-node/server
npm install
```

Create a `.env` file in the server folder with your database connection:

```
DATABASE_URL="postgresql://USER:PASSWORD@localhost:5432/rent_api?schema=public"
```

Then apply the migrations and start the server:

```bash
npx prisma migrate dev
npx prisma generate
npm run dev
```

**2. Front end**

```bash
cd week-4-fullstack-ts/day-21-ts-react/client
npm install
npm run dev
```

Check each folder's `package.json` for the exact script names if a command above doesn't match.

## Roadmap

- [x] Properties, units, renters, leases and payments
- [x] Dashboard with outstanding rent and overdue accounts
- [x] Organizations, roles, email verification and sessions
- [x] Payout tables with foreign keys and amount checks
- [ ] Payout service that creates collections and payouts in one transaction
- [ ] Payment provider integration
- [ ] Terms and conditions and a privacy policy

## Author

Built by **Weyaula Iyke**, a junior software developer from Uganda.
GitHub: [@weyaulaiyke](https://github.com/weyaulaiyke)
