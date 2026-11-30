# REMOTE

REMOTE is a rent management app for landlords and property managers in Uganda. It keeps track of properties, renters, leases and payments, shows who is behind on rent, and is being extended to send rent on to property owners automatically. All amounts are in Ugandan shillings (UGX).

**Live demo:** https://remote-property-management.onrender.com

## What it does

A landlord or property manager can record the properties they manage and the units in them, add renters and put them on leases, and log the rent each renter pays. REMOTE works out which month each payment covers and reports who is overdue and by how much, so nobody has to keep that in a notebook or a spreadsheet.

## What has been built

- **Properties and units.** Each property has units, and each unit can have leases and maintenance requests.
- **Renters and leases.** Renters are linked to units through leases with a monthly rent and a first rent due date. Renters can be archived instead of deleted, so their payment history is kept.
- **Payments by month.** Each payment is recorded against a renter and allocated to the month it covers.
- **Dashboard.** Shows rent collected this month, outstanding rent, open maintenance requests and overdue accounts, and flags payments that still need to be assigned to a month.
- **Maintenance requests.** Each unit can have requests with a title, description and status.
- **Workspaces and roles.** Personal and company workspaces, with Owner, Property Manager and Staff roles.
- **Accounts.** Sign-up with email verification, and sign-in sessions that can be revoked.
- **Payout records.** The database tables for automatic payouts are in place. Each rent collection stores its gross amount, fee and deductions, and each payout tracks its status as pending, delivered or failed.

## Built to protect the numbers

The money-related tables are guarded by the database itself, not only by the application code:

- Every collection must link to a real lease, renter, property and organization, and records with payment history can't be deleted.
- Negative amounts are rejected, and so is any collection where the fee plus deductions exceed the gross amount.
- A payment can have only one payout, and a provider transaction ID can be recorded only once, so a repeated callback can't pay a landlord twice.

## What is coming next

- The payout service that creates a collection and its payout together, so the two always agree.
- Connection to a payment provider for mobile money and bank payments.
- Terms and conditions and a privacy policy before real users and real money are involved.
- More reporting for property owners, such as statements showing gross rent, fees and net payout.

## Tech stack

| Area | Tools |
| --- | --- |
| Front end | React, TypeScript, Vite |
| Back end | Node.js, TypeScript |
| Database | PostgreSQL with Prisma |
| Hosting | Render |

## Author

Built by **Weyaula Iyke**, a junior software developer from Uganda.
GitHub: [@weyaulaiyke](https://github.com/weyaulaiyke)
