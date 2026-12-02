import PDFDocument = require("pdfkit");
import type { Prisma, RentPaymentMethod } from "@prisma/client";

export const methodLabel: Record<RentPaymentMethod, string> = {
    MTN_MOBILE_MONEY: "MTN Mobile Money",
    AIRTEL_MONEY: "Airtel Money",
    BANK_TRANSFER: "Bank transfer"
};

function formatUgx(amount: number): string {
    return "UGX " + amount.toLocaleString("en-UG");
}

export async function issueRentReceipt(
    tx: Prisma.TransactionClient,
    paymentId: number,
    paidVia: RentPaymentMethod
) {
    const payout = await tx.rentPayout.findUniqueOrThrow({
        where: { paymentId },
        include: {
            collection: {
                include: {
                    organization: true,
                    property: true,
                    unit: true
                }
            },
            payment: {
                include: {
                    renter: true,
                    allocations: {
                        include: {
                            rentPeriod: {
                                include: {
                                    allocations: {
                                        select: { amountUgx: true }
                                    }
                                }
                            }
                        },
                        orderBy: { rentPeriod: { billingMonth: "asc" } }
                    }
                }
            }
        }
    });

    const { collection, payment } = payout;
    const doc = new PDFDocument({ size: "A4", margin: 50 });

    const pdfBytes = new Promise<Buffer>((resolve, reject) => {
        const chunks: Buffer[] = [];
        doc.on("data", (chunk: Buffer) => chunks.push(chunk));
        doc.once("error", reject);
        doc.once("end", () => resolve(Buffer.concat(chunks)));
    });

    const paidOn = payment.paymentDate.toLocaleString("en-GB", {
        timeZone: "Africa/Kampala"
    });

    doc.font("Helvetica-Bold").fontSize(22).text("Rent payment receipt");
    doc.moveDown().font("Helvetica").fontSize(12);
    doc.text(`Receipt: R-${paymentId}`);
    doc.text(`Issued by: ${collection.organization.name}`);
    doc.text(`Received from: ${payment.renter.name}`);
    doc.text(`Property: ${collection.property.name}   Unit: ${collection.unit.number}`);
    doc.text(`Paid on: ${paidOn} EAT`);
    doc.text(`Paid via: ${methodLabel[paidVia]}`);
    doc.text(`Transaction reference: ${payout.transactionId}`);

    doc.moveDown().font("Helvetica-Bold")
        .text(`Amount received: ${formatUgx(payment.amount)}`);
    doc.moveDown().font("Helvetica").text("Rent credited by month");

    for (const { amountUgx, rentPeriod } of payment.allocations) {
        const month = rentPeriod.billingMonth.toISOString().slice(0, 7);
        const totalCredited = rentPeriod.allocations.reduce(
            (sum, allocation) => sum + allocation.amountUgx,
            0
        );
        const balance = rentPeriod.agreedRentUgx - totalCredited;

        doc.text(
            `${month}   Paid: ${formatUgx(amountUgx)}   ` +
            `Month balance after payment: ${formatUgx(balance)}`
        );
    }

    doc.end();

    await tx.rentReceipt.create({
        data: {
            paymentId,
            paidVia,
            pdf: await pdfBytes,
            emailDelivery: {
                create: {
                    recipient: payment.renter.email
                }
            }
        }
    });
}