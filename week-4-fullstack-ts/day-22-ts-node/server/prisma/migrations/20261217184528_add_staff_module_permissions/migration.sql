-- CreateEnum
CREATE TYPE "StaffModule" AS ENUM ('PROPERTIES', 'RENTERS', 'LEASES', 'PAYMENTS', 'ARREARS');

-- CreateEnum
CREATE TYPE "StaffPermissionLevel" AS ENUM ('RECORDER', 'VERIFIER');

-- CreateTable
CREATE TABLE "StaffModulePermission" (
    "id" SERIAL NOT NULL,
    "membershipId" INTEGER NOT NULL,
    "module" "StaffModule" NOT NULL,
    "level" "StaffPermissionLevel" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StaffModulePermission_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StaffModulePermission_module_level_idx" ON "StaffModulePermission"("module", "level");

-- CreateIndex
CREATE UNIQUE INDEX "StaffModulePermission_membershipId_module_key" ON "StaffModulePermission"("membershipId", "module");

-- AddForeignKey
ALTER TABLE "StaffModulePermission" ADD CONSTRAINT "StaffModulePermission_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "OrganizationMembership"("id") ON DELETE CASCADE ON UPDATE CASCADE;
