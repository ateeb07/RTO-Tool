import { PrismaClient } from "@prisma/client";
import dotenv from "dotenv";

dotenv.config();

const prisma = new PrismaClient();

async function main() {
    console.log("Seeding dummy data...");

    // 1. Create a Test Merchant
    const merchant = await prisma.merchant.create({
        data: {
            email: "alex.merchant@example.com",
            companyName: "Modern Bloom",
            subscription: {
                create: {
                    planTier: "STARTER",
                    monthlyQuota: 1000,
                    isTrial: false,
                    renewalDate: new Date(new Date().setMonth(new Date().getMonth() + 1)),
                },
            },
        },
    });

    // 2. Create a Store
    const store = await prisma.store.create({
        data: {
            merchantId: merchant.id,
            shopifyDomain: "modernbloom.myshopify.com",
            accessToken: "shpat_dummy_token",
        },
    });

    // 3. Create Customers & Orders
    const testCases = [
        {
            name: "Alex Rivera",
            email: "alex.r@example.com",
            phoneHash: "hash_001",
            riskLevel: "SAFE",
            trustScore: 98,
            status: "CONFIRMED",
        },
        {
            name: "Jordan Smith",
            email: "j.smith@provider.net",
            phoneHash: "hash_002",
            riskLevel: "HIGH RISK",
            trustScore: 12,
            status: "REVIEW",
        },
        {
            name: "Taylor Wong",
            email: "twong_shop@gmail.com",
            phoneHash: "hash_003",
            riskLevel: "MEDIUM RISK",
            trustScore: 45,
            status: "REVIEW",
        },
        {
            name: "Morgan Knight",
            email: "m.knight@corp.com",
            phoneHash: "hash_004",
            riskLevel: "SAFE",
            trustScore: 92,
            status: "CONFIRMED",
        },
    ];

    for (let i = 0; i < testCases.length; i++) {
        const tc = testCases[i];

        const customer = await prisma.customer.create({
            data: {
                phoneHash: tc.phoneHash,
                emailHash: tc.email, // using email as hash for simplicity in dummy data
            },
        });

        const order = await prisma.order.create({
            data: {
                storeId: store.id,
                customerId: customer.id,
                shopifyOrderId: `SHOPIFY_100${5 - i}`, // 1005, 1004, etc.
                totalValue: Math.floor(Math.random() * 5000) + 1000,
                status: tc.status,
            },
        });

        await prisma.riskScore.create({
            data: {
                orderId: order.id,
                numericScore: tc.trustScore,
                riskCategory: tc.riskLevel,
                matchedRules: tc.riskLevel === "HIGH RISK" ? ["Disposable Email", "Repeated Network Offender"] : [],
            },
        });
    }

    // 4. Update the DB auto-generated timestamps to look like the mockups (e.g. 2 mins ago, 45 mins ago)
    const orders = await prisma.order.findMany();
    await prisma.order.update({
        where: { id: orders[0].id }, // Alex Rivera (Safe)
        data: { createdAt: new Date(Date.now() - 2 * 60 * 1000) }, // 2 mins ago
    });
    await prisma.order.update({
        where: { id: orders[1].id }, // Jordan Smith (High Risk)
        data: { createdAt: new Date(Date.now() - 12 * 60 * 1000) }, // 12 mins ago
    });
    await prisma.order.update({
        where: { id: orders[2].id }, // Taylor Wong (Med Risk)
        data: { createdAt: new Date(Date.now() - 45 * 60 * 1000) }, // 45 mins ago
    });
    await prisma.order.update({
        where: { id: orders[3].id }, // Morgan Knight (Safe)
        data: { createdAt: new Date(Date.now() - 60 * 60 * 1000) }, // 1 hr ago
    });


    console.log("Database seeded completely!");
}

main()
    .catch((e) => {
        console.error(e);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
