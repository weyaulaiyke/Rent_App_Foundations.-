CREATE UNIQUE INDEX "Lease_one_active_per_unit"
ON "Lease" ("unitId")
WHERE status = 'ACTIVE';