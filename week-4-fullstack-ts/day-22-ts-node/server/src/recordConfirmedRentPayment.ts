import prisma from "./prisma";
import { allocateLeasePayment } from "./leaseCredits";
import { issueRentReceipt, methodLabel } from "./rentReceipt";
import {
    assertPaymentMatchesCollection,
    type ConfirmRentPayment
} from "./rentPaymentConfirmation";

export async function recordConfirmedRentPayment(
    payment: ConfirmRentPayment,
    paidAt: Date
) {
    if (!Object.hasOwn(methodLabel, payment.paidVia)) {
        throw new Error("A verified electronic payment method is required.");
    }

    try {
        return await prisma.$transaction(async tx => {
            const collection = await tx.rentCollection.findUniqueOrThrow({
                where: { reference: payment.collectionReference }
            });

            assertPaymentMatchesCollection(collection, payment);

            const rentPayment = await tx.payment.create({
                data: {
                    renterId: collection.renterId,
                    amount: collection.grossUgx,
                    paymentDate: paidAt
                }
            });

            const payout = await tx.rentPayout.create({
                data: {
                    collectionRef: collection.reference,
                    provider: collection.provider,
                    transactionId: payment.transactionId,
                    paymentId: rentPayment.id,
                    netUgx:
                        collection.grossUgx -
                        collection.feeUgx -
                        collection.deductionUgx,
                    status: "PENDING"
                }
            });

            await allocateLeasePayment(
                tx,
                collection.leaseId,
                collection.organizationId,
                rentPayment
            );

            await issueRentReceipt(tx, rentPayment.id, payment.paidVia);

            return payout;
        });
    } catch (error) {
        // A repeated provider confirmation can hit a unique constraint.
        if (!(error instanceof Error) || !("code" in error) || error.code !== "P2002") {
            throw error;
        }

        const existing = await prisma.rentPayout.findUnique({
            where: { collectionRef: payment.collectionReference },
            include: {
                payment: {
                    select: {
                        receipt: { select: { paidVia: true } }
                    }
                }
            }
        });

        if (
            !existing ||
            existing.provider !== payment.provider ||
            existing.transactionId !== payment.transactionId
        ) {
            throw error;
        }

        const receipt = existing.payment.receipt;
        if (receipt && receipt.paidVia !== payment.paidVia) {
            throw new Error("Payment method does not match the existing receipt.");
        }

        const { payment: _payment, ...payout } = existing;
        return payout;
    }
}