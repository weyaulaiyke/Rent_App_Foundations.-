import prisma from "./prisma";
import { brandedEmail, gmailSender, RetryableMailError } from "./gmail";
import { methodLabel } from "./rentReceipt";

const review = "Check Gmail delivery before resending";
type Claim = { paymentId: number; recipient: string; attempts: number };

async function claimDelivery() {
    const rows = await prisma.$queryRaw<Claim[]>`
        WITH candidate AS (
            SELECT e."paymentId", COALESCE(e.recipient, r.email) AS address
            FROM "RentReceiptEmail" e
            JOIN "Payment" p ON p.id = e."paymentId"
            JOIN "Renter" r ON r.id = p."renterId"
            WHERE e."sentAt" IS NULL
              AND (e.attempts = 0 OR e."nextAttemptAt" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'))
              AND COALESCE(e.recipient, r.email, '') <> ''
              AND (e."lastError" IS NULL OR e."lastError" LIKE 'Retry:%')
            ORDER BY e."nextAttemptAt", e."paymentId"
            LIMIT 1 FOR UPDATE OF e SKIP LOCKED
        )
        UPDATE "RentReceiptEmail" e
        SET recipient = c.address, attempts = e.attempts + 1,
            "nextAttemptAt" = (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') + INTERVAL '2 minutes',
            "lastError" = ${review}
        FROM candidate c WHERE e."paymentId" = c."paymentId"
        RETURNING e."paymentId", e.recipient, e.attempts
    `;
    return rows[0];
}

// Record the review state before contacting Gmail. A crash or a lost final reply
// can leave an accepted email with no local confirmation.
async function deliver(claim: Claim, send: ReturnType<typeof gmailSender>) {
    const { paymentId, recipient, attempts } = claim;
    const where = { paymentId, attempts, sentAt: null };
    const receipt = await prisma.rentReceipt.findUniqueOrThrow({
        where: { paymentId }, select: { pdf: true, paidVia: true, payment: { select: { amount: true } } }
    });
    const amount = "UGX " + receipt.payment.amount.toLocaleString("en-UG");
    const summary = `We received ${amount} via ${methodLabel[receipt.paidVia]}.`;
    try {
        await send(recipient, {
            subject: `Your rent receipt R-${paymentId}`,
            text: `${summary} Your rent receipt R-${paymentId} is attached.`,
            html: brandedEmail("Rent payment received", `<p>${summary}</p><p>Your receipt R-${paymentId} is attached.</p>`),
            attachments: [{ filename: `rent-receipt-R-${paymentId}.pdf`, content: receipt.pdf, contentType: "application/pdf" }]
        });
    } catch (error) {
        if (error instanceof RetryableMailError) {
            const delay = Math.max(error.retryAfterMs, 60000 * 2 ** Math.min(attempts - 1, 6));
            await prisma.rentReceiptEmail.updateMany({ where, data: {
                nextAttemptAt: new Date(Date.now() + delay), lastError: `Retry: ${error.message}`
            } });
            return;
        }
        throw error;
    }

    await prisma.rentReceiptEmail.updateMany({ where, data: { sentAt: new Date(), lastError: null } });
}

export async function processReceiptEmails() {
    const send = gmailSender();
    for (let count = 0; count < 25; count++) {
        const claim = await claimDelivery();
        if (!claim) break;
        try {
            await deliver(claim, send);
        } catch {
            console.error(`Delivery of receipt R-${claim.paymentId} unconfirmed. Check the queue and Gmail before resending.`);
        }
    }
}

export function startReceiptEmailWorker() {
    if (process.env.RECEIPT_EMAIL_WORKER_ENABLED !== "true") return;
    async function poll() {
        try {
            await processReceiptEmails();
        } catch {
            console.error("Receipt worker could not process the queue. Check database and Gmail settings.");
        } finally {
            setTimeout(poll, 30000).unref();
        }
    }
    void poll();
}
