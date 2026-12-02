-- AlterTable
ALTER TABLE "Renter" ADD COLUMN     "email" TEXT;

-- CreateTable
CREATE TABLE "RentReceiptEmail" (
    "paymentId" INTEGER NOT NULL,
    "recipient" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    "lastError" TEXT,

    CONSTRAINT "RentReceiptEmail_pkey" PRIMARY KEY ("paymentId")
);

-- CreateIndex
CREATE INDEX "RentReceiptEmail_sentAt_nextAttemptAt_idx" ON "RentReceiptEmail"("sentAt", "nextAttemptAt");

-- AddForeignKey
ALTER TABLE "RentReceiptEmail" ADD CONSTRAINT "RentReceiptEmail_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "RentReceipt"("paymentId") ON DELETE RESTRICT ON UPDATE CASCADE;
