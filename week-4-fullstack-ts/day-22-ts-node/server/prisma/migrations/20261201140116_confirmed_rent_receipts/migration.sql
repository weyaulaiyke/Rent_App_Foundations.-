-- CreateEnum
CREATE TYPE "RentPaymentMethod" AS ENUM ('MTN_MOBILE_MONEY', 'AIRTEL_MONEY', 'BANK_TRANSFER');

-- CreateTable
CREATE TABLE "RentReceipt" (
    "paymentId" INTEGER NOT NULL,
    "paidVia" "RentPaymentMethod" NOT NULL,
    "pdf" BYTEA NOT NULL,

    CONSTRAINT "RentReceipt_pkey" PRIMARY KEY ("paymentId")
);

-- AddForeignKey
ALTER TABLE "RentReceipt" ADD CONSTRAINT "RentReceipt_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
