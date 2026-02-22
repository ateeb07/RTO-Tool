-- CreateTable
CREATE TABLE "RiskConfig" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "carrierMatch" BOOLEAN NOT NULL DEFAULT true,
    "carrierRep" BOOLEAN NOT NULL DEFAULT true,
    "minAddressLen" BOOLEAN NOT NULL DEFAULT true,
    "keywordDetect" BOOLEAN NOT NULL DEFAULT true,
    "moatActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "RiskConfig_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RiskConfig_merchantId_key" ON "RiskConfig"("merchantId");

-- AddForeignKey
ALTER TABLE "RiskConfig" ADD CONSTRAINT "RiskConfig_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
