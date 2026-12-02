import { createHash } from "node:crypto";
import prisma from "./prisma";

const uncertain = "Delivery unconfirmed; check Brevo if retry window expires";
const review = "Review delivery in Brevo before retrying";

type Claim = {
    paymentId: number;
    recipient: string;
    attempts: number;
    recovery: boolean;
};

async function claimDelivery() {
    const rows = await prisma.$queryRaw<Claim[]>`
        WITH candidate AS (
            SELECT
                e."paymentId",
                COALESCE(e.recipient, r.email) AS address,
                COALESCE(e."lastError" = ${uncertain}, false) AS recovery
            FROM "RentReceiptEmail" e
            JOIN "Payment" p ON p.id = e."paymentId"
            JOIN "Renter" r ON r.id = p."renterId"
            WHERE e."sentAt" IS NULL
              AND (
                  e.attempts = 0
                  OR e."nextAttemptAt" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
              )
              AND COALESCE(e.recipient, r.email, '') <> ''
              AND (
                  e."lastError" IS NULL
                  OR e."lastError" LIKE 'Retry:%'
                  OR (
                      e."lastError" = ${uncertain}
                      AND e."nextAttemptAt" >
                          (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - INTERVAL '8 minutes'
                  )
              )
            ORDER BY e."nextAttemptAt", e."paymentId"
            LIMIT 1
            FOR UPDATE OF e SKIP LOCKED
        )
        UPDATE "RentReceiptEmail" e
        SET recipient = c.address,
            attempts = e.attempts + 1,
            "nextAttemptAt" =
                (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') + INTERVAL '2 minutes',
            "lastError" = CASE WHEN c.recovery THEN ${review} ELSE ${uncertain} END
        FROM candidate c
        WHERE e."paymentId" = c."paymentId"
        RETURNING e."paymentId", e.recipient, e.attempts, c.recovery
    `;

    return rows[0];
}

// Every attempt for the same stored PDF uses the same delivery key.
function receiptKey(pdf: Buffer) {
    const key = createHash("sha256").update(pdf).digest().subarray(0, 16);
    key[6] = (key[6]! & 0x0f) | 0x80;
    key[8] = (key[8]! & 0x3f) | 0x80;

    const hex = key.toString("hex");
    return [
        hex.slice(0, 8),
        hex.slice(8, 12),
        hex.slice(12, 16),
        hex.slice(16, 20),
        hex.slice(20)
    ].join("-");
}

async function deliver(
    claim: Claim,
    apiKey: string,
    sender: { email: string; name: string }
) {
    const { paymentId, recipient, attempts } = claim;

    const receipt = await prisma.rentReceipt.findUniqueOrThrow({
        where: { paymentId },
        select: { pdf: true }
    });

    // Only the worker that claimed this attempt can record its result.
    const where = { paymentId, attempts, sentAt: null };

    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        signal: AbortSignal.timeout(15000),
        headers: {
            accept: "application/json",
            "api-key": apiKey,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            sender,
            to: [{ email: recipient }],
            headers: { idempotencyKey: receiptKey(receipt.pdf) },
            subject: `Rent payment receipt R-${paymentId}`,
            textContent:
                `Your rent payment has been recorded. Your receipt R-${paymentId} is attached.`,
            attachment: [{
                name: `rent-receipt-R-${paymentId}.pdf`,
                content: receipt.pdf.toString("base64")
            }]
        })
    });

    if (response.ok) {
        const result = await response.json() as { messageId?: string };
        if (!result.messageId) {
            throw new Error("Brevo returned no message ID.");
        }

        await prisma.rentReceiptEmail.updateMany({
            where,
            data: { sentAt: new Date(), lastError: null }
        });
        return;
    }

    if (response.status === 429 && !claim.recovery) {
        const retryHeader = response.headers.get("retry-after");
        const retryMs = retryHeader && !/^\d+$/.test(retryHeader)
            ? Date.parse(retryHeader) - Date.now()
            : Number(retryHeader) * 1000;

        const backoff = 60000 * 2 ** Math.min(attempts - 1, 6);
        const delay = Math.max(backoff, Number.isFinite(retryMs) ? retryMs : 0);

        await prisma.rentReceiptEmail.updateMany({
            where,
            data: {
                nextAttemptAt: new Date(Date.now() + delay),
                lastError: "Retry: Brevo rate limit"
            }
        });
        return;
    }

    if (response.status >= 500 || response.status === 408) {
        // Brevo might have received the message. Keep the reservation for recovery.
        throw new Error(`Unconfirmed Brevo response (HTTP ${response.status}).`);
    }

    await prisma.rentReceiptEmail.updateMany({
        where,
        data: { lastError: `${review} (HTTP ${response.status})` }
    });
    console.error(`Receipt R-${paymentId} needs review (HTTP ${response.status}).`);
}

export async function processReceiptEmails() {
    const apiKey = process.env.BREVO_API_KEY;
    const email = process.env.BREVO_SENDER_EMAIL;

    if (!apiKey || !email) {
        throw new Error("Receipt sender needs Brevo API key and verified sender email.");
    }

    const sender = { email, name: process.env.BREVO_SENDER_NAME || "REMOTE" };

    for (let count = 0; count < 25; count++) {
        const claim = await claimDelivery();
        if (!claim) break;

        try {
            await deliver(claim, apiKey, sender);
        } catch {
            console.error(
                `Delivery of receipt R-${claim.paymentId} unconfirmed. Check queue and Brevo logs.`
            );
        }
    }
}

export function startReceiptEmailWorker() {
    if (process.env.RECEIPT_EMAIL_WORKER_ENABLED !== "true") return;

    async function poll() {
        try {
            await processReceiptEmails();
        } catch {
            console.error(
                "Receipt worker could not process the queue. Check database and Brevo configuration."
            );
        } finally {
            setTimeout(poll, 30000).unref();
        }
    }

    void poll();
}