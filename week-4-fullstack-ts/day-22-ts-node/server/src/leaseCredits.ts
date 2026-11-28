import type { Payment, Prisma } from "@prisma/client";
import { Prisma as Sql } from "@prisma/client";
import { getLeaseBillingDates } from "./leaseBillingDates";
import { loadLeaseRentPeriods } from "./loadLeaseRentPeriods";

export class BillingConflict extends Error {}

export async function rentersWithUnassignedPayments(
    tx: Prisma.TransactionClient,
    organizationId: number,
    renterId?: number,
    exceptPaymentId?: number
) {
    const rows = await tx.$queryRaw<{ renterId: number }[]>`
        SELECT DISTINCT p."renterId"
        FROM "Payment" p
        JOIN "Renter" r ON r.id = p."renterId"
        WHERE r."organizationId" = ${organizationId}
          ${renterId === undefined ? Sql.empty : Sql.sql`AND r.id = ${renterId}`}
          ${exceptPaymentId === undefined ? Sql.empty : Sql.sql`AND p.id <> ${exceptPaymentId}`}
          AND p.amount <> (
              SELECT COALESCE(SUM(a."amountUgx"), 0)
              FROM "RentPaymentAllocation" a
              WHERE a."paymentId" = p.id
          )
    `;

    return new Set(rows.map(row => row.renterId));
}

// Call inside the same transaction that creates or corrects the payment.
export async function allocateLeasePayment(
    tx: Prisma.TransactionClient,
    leaseId: number,
    organizationId: number,
    payment: Payment
) {
    // Two simultaneous payments must take turns reading this lease's balance.
    await tx.$queryRaw`
        SELECT id FROM "Lease"
        WHERE id = ${leaseId}
        FOR NO KEY UPDATE
    `;

    const lease = await tx.lease.findFirstOrThrow({
        where: {
            id: leaseId,
            renterId: payment.renterId,
            renter: { organizationId },
            unit: { property: { organizationId } }
        }
    });

    if (!lease.firstRentDueOn || lease.monthlyRent <= 0) {
        throw new BillingConflict(
            "Set the lease's first rent due date and positive monthly rent before recording a payment."
        );
    }

    const unresolved = await rentersWithUnassignedPayments(
        tx, organizationId, payment.renterId, payment.id
    );
    if (unresolved.size > 0) {
        throw new BillingConflict("An earlier payment needs its billing months assigned first.");
    }

    const saved = await loadLeaseRentPeriods(tx, leaseId);
    const byMonth = new Map(saved.map(period => [period.month, period]));
    let remaining = payment.amount;

    for (let offset = 0; remaining > 0; offset++) {
        const dates = getLeaseBillingDates(lease.firstRentDueOn, offset);
        const month = dates.billingMonth.toISOString().slice(0, 7);
        const period = byMonth.get(month);
        const due = (period?.agreedRentUgx ?? lease.monthlyRent)
            - (period?.creditedUgx ?? 0);

        if (due < 0) {
            throw new BillingConflict("This billing period has more credits than agreed rent.");
        }
        if (due === 0) continue;

        const rentPeriodId = period?.rentPeriodId ?? (
            await tx.leaseRentPeriod.create({
                data: { leaseId, ...dates, agreedRentUgx: lease.monthlyRent },
                select: { id: true }
            })
        ).id;

        const amountUgx = Math.min(remaining, due);
        await tx.rentPaymentAllocation.create({
            data: { paymentId: payment.id, rentPeriodId, amountUgx }
        });
        remaining -= amountUgx;
    }
}