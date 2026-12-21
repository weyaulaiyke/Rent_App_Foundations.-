import prisma from "./prisma";
import { getLeaseBillingDates } from "./leaseBillingDates";

export async function generateRentBills(now = new Date()) {
    const localDate = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Africa/Kampala",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).format(now);

    const today = new Date(localDate + "T00:00:00Z");
    let afterId = 0;
    let created = 0;

    while (true) {
        const leases = await prisma.lease.findMany({
            where: {
                id: { gt: afterId },
                status: "ACTIVE",
                firstRentDueOn: { lte: today },
                monthlyRent: { gt: 0 },
                renter: { isArchived: false }
            },
            select: { id: true },
            orderBy: { id: "asc" },
            take: 100
        });

        if (leases.length === 0) return created;

        for (const { id } of leases) {
            created += await prisma.$transaction(async tx => {
                // Payment allocation also locks this lease before creating periods.
                await tx.$queryRaw`
                    SELECT id FROM "Lease"
                    WHERE id = ${id}
                    FOR NO KEY UPDATE
                `;

                const lease = await tx.lease.findUnique({
                    where: { id },
                    select: {
                        status: true,
                        firstRentDueOn: true,
                        monthlyRent: true,
                        renter: {
                            select: { isArchived: true, organizationId: true }
                        },
                        unit: {
                            select: {
                                property: { select: { organizationId: true } }
                            }
                        },
                        billingPeriods: { select: { billingMonth: true } }
                    }
                });

                if (
                    !lease?.firstRentDueOn ||
                    lease.status !== "ACTIVE" ||
                    lease.monthlyRent <= 0 ||
                    lease.renter.isArchived ||
                    lease.renter.organizationId === null ||
                    lease.renter.organizationId !== lease.unit.property.organizationId
                ) {
                    return 0;
                }

                const saved = new Set(
                    lease.billingPeriods.map(period => period.billingMonth.getTime())
                );
                const missing = [];

                for (let offset = 0; ; offset++) {
                    const dates = getLeaseBillingDates(lease.firstRentDueOn, offset);
                    if (dates.dueOn > today) break;

                    if (!saved.has(dates.billingMonth.getTime())) {
                        missing.push({
                            leaseId: id,
                            ...dates,
                            agreedRentUgx: lease.monthlyRent
                        });
                    }
                }

                if (missing.length === 0) return 0;

                const result = await tx.leaseRentPeriod.createMany({
                    data: missing,
                    skipDuplicates: true
                });
                return result.count;
            });

            afterId = id;
        }
    }
}

if (require.main === module) {
    generateRentBills()
        .then(count => console.log(`Monthly billing complete. Created ${count} rent periods.`))
        .catch(error => {
            console.error("Monthly billing failed.", error);
            process.exitCode = 1;
        })
        .finally(() => prisma.$disconnect());
}