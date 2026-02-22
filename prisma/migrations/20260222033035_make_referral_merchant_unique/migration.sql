/*
  Warnings:

  - A unique constraint covering the columns `[merchantId]` on the table `Referral` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateIndex
CREATE UNIQUE INDEX "Referral_merchantId_key" ON "Referral"("merchantId");
