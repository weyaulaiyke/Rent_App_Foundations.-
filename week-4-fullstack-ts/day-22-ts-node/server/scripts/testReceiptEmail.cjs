const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const { PrismaClient } = require("@prisma/client");

async function main() {
    const args = process.argv.slice(2);
    const realInbox = args[0] === "--send-test" ? args[1] : undefined;

    if (args.length > 0) {
        assert.ok(
            args.length === 2 &&
            realInbox &&
            /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(realInbox),
            "Use --send-test followed by one email address you control."
        );
        assert.ok(
            process.env.BREVO_API_KEY && process.env.BREVO_SENDER_EMAIL,
            "Brevo settings are missing."
        );
    }

    const url = new URL(process.env.DATABASE_URL);
    assert.ok(
        ["localhost", "127.0.0.1"].includes(url.hostname),
        "The test needs a local PostgreSQL URL. Check DATABASE_URL."
    );
    url.pathname = "/rent_api_billing_test";
    url.searchParams.set("schema", "public");

    const admin = new PrismaClient({ datasourceUrl: url.href });
    const schema = "test_receipt_" + randomUUID().replaceAll("-", "");
    const originalFetch = global.fetch;
    let created = false;
    let db;

    try {
        const [database] = await admin.$queryRaw `
            SELECT current_database() AS name
        `;
        assert.equal(database.name, "rent_api_billing_test");

        await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
        created = true;
        url.searchParams.set("schema", schema);
        process.env.DATABASE_URL = url.href;

        execFileSync(
            process.execPath, [require.resolve("prisma"), "migrate", "deploy"], { cwd: path.join(__dirname, ".."), stdio: "inherit" }
        );

        db = require("../dist/prisma").default;
        const [target] = await db.$queryRaw `SELECT current_schema() AS name`;
        assert.equal(target.name, schema);

        const { recordConfirmedRentPayment } =
        require("../dist/recordConfirmedRentPayment");
        const { processReceiptEmails } = require("../dist/receiptEmailWorker");

        const recipient = realInbox || "renter@example.invalid";
        const organization = await db.organization.create({
            data: { name: "REMOTE TEST - simulated payment" }
        });
        const owner = await db.user.create({
            data: { email: "owner@example.invalid", passwordHash: "unused" }
        });
        const scope = { userId: owner.id, organizationId: organization.id };
        const renter = await db.renter.create({
            data: {...scope, name: "Test renter", email: recipient }
        });
        const property = await db.property.create({
            data: {...scope, name: "Test building" }
        });
        const unit = await db.unit.create({
            data: { propertyId: property.id, number: "TEST" }
        });
        const lease = await db.lease.create({
            data: {
                renterId: renter.id,
                unitId: unit.id,
                monthlyRent: 300000,
                firstRentDueOn: new Date("2026-12-10")
            }
        });

        async function confirmTestPayment() {
            const collection = await db.rentCollection.create({
                data: {
                    renterId: renter.id,
                    leaseId: lease.id,
                    unitId: unit.id,
                    propertyId: property.id,
                    organizationId: organization.id,
                    provider: "TEST",
                    beneficiaryRef: "TEST",
                    grossUgx: 700000,
                    feeUgx: 0,
                    deductionUgx: 0
                }
            });
            const event = {
                paidVia: "MTN_MOBILE_MONEY",
                provider: "TEST",
                transactionId: randomUUID(),
                collectionReference: collection.reference,
                currency: "UGX",
                amountUgx: 700000
            };
            const first = await recordConfirmedRentPayment(event, new Date());
            const repeat = await recordConfirmedRentPayment(event, new Date());
            assert.equal(first.paymentId, repeat.paymentId);
            return first.paymentId;
        }

        const paymentId = await confirmTestPayment();
        const where = { paymentId };
        const queue = db.rentReceiptEmail;
        assert.equal(await queue.count(), 1);
        const queued = await queue.findUniqueOrThrow({ where });
        assert.equal(queued.recipient, recipient);

        if (realInbox) {
            await processReceiptEmails();
            const delivery = await queue.findUniqueOrThrow({ where });
            assert.ok(delivery.sentAt, delivery.lastError || "No acceptance recorded.");
            console.log("Brevo accepted the test email. Check your inbox for the PDF.");
            return;
        }

        // Simulate Brevo for the default test run.
        process.env.BREVO_API_KEY = "local-test-only";
        process.env.BREVO_SENDER_EMAIL = "owner@example.invalid";
        const inbox = [];
        const keys = [];
        let status = 429;

        global.fetch = async(endpoint, options) => {
            assert.equal(endpoint, "https://api.brevo.com/v3/smtp/email");
            const message = JSON.parse(options.body);
            keys.push(message.headers.idempotencyKey);
            if (status === 201) inbox.push(message);
            const body = status === 201 ? { messageId: "test-message" } : {};
            return new Response(JSON.stringify(body), { status });
        };

        await processReceiptEmails();
        const waiting = await queue.findUniqueOrThrow({ where });
        assert.equal(waiting.sentAt, null);
        assert.equal(waiting.attempts, 1);
        assert.ok(waiting.nextAttemptAt > new Date());
        await processReceiptEmails();
        assert.equal(keys.length, 1);

        await queue.update({ where, data: { nextAttemptAt: new Date(0) } });
        status = 201;
        await Promise.all([processReceiptEmails(), processReceiptEmails()]);
        await processReceiptEmails();

        assert.equal(inbox.length, 1);
        assert.equal(keys.length, 2);
        assert.ok(keys[0]);
        assert.equal(keys[0], keys[1]);
        assert.ok((await queue.findUniqueOrThrow({ where })).sentAt);
        assert.deepEqual(inbox[0].to, [{ email: recipient }]);

        const receipt = await db.rentReceipt.findUniqueOrThrow({ where });
        const attachment = inbox[0].attachment[0];
        assert.equal(receipt.paidVia, "MTN_MOBILE_MONEY");
        assert.equal(attachment.name, `rent-receipt-R-${paymentId}.pdf`);
        assert.deepEqual(Buffer.from(attachment.content, "base64"), receipt.pdf);
        assert.equal(receipt.pdf.subarray(0, 5).toString(), "%PDF-");
        console.log("PASS: one email with the correct PDF after a rate-limit retry.");

        await db.renter.update({
            where: { id: renter.id },
            data: { email: null }
        });
        const missingId = await confirmTestPayment();
        await processReceiptEmails();
        const missing = await queue.findUniqueOrThrow({
            where: { paymentId: missingId }
        });
        assert.equal(missing.attempts, 0);

        await db.renter.update({
            where: { id: renter.id },
            data: { email: "later@example.invalid" }
        });
        await processReceiptEmails();
        assert.deepEqual(inbox[1].to, [{ email: "later@example.invalid" }]);
        console.log("PASS: receipt waited until the renter had an email address.");

        const retryId = await confirmTestPayment();
        const retryWhere = { paymentId: retryId };
        status = 503;
        await processReceiptEmails();
        await queue.update({
            where: retryWhere,
            data: { nextAttemptAt: new Date(Date.now() - 1000) }
        });
        status = 201;
        await processReceiptEmails();

        const recovered = await queue.findUniqueOrThrow({ where: retryWhere });
        assert.ok(recovered.sentAt);
        assert.equal(keys.at(-1), keys.at(-2));
        console.log("PASS: temporary provider failure recovered with the same delivery key.");
    } finally {
        global.fetch = originalFetch;
        try {
            if (db) await db.$disconnect();
            if (created) {
                await admin.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
                console.log("CLEANUP: removed this run's temporary test schema.");
            }
        } finally {
            await admin.$disconnect();
        }
    }
}

main().catch(error => {
    console.error("FAIL:", error);
    process.exitCode = 1;
});