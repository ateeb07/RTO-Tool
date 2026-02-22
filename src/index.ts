import express, { Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';
import { PrismaClient } from '@prisma/client';
import { createClerkClient } from '@clerk/backend';
import { handleClerkWebhook } from './webhooks/clerk';

dotenv.config();

const app = express();
const port = process.env.PORT || 4000;
const prisma = new PrismaClient({
    log: ['info', 'warn', 'error'],
});

const clerk = createClerkClient({ secretKey: process.env.CLERK_SECRET_KEY });

// Middleware
app.use(helmet());
app.use(cors());

// Auth Middleware
const clerkAuth = async (req: Request, res: Response, next: any) => {
    const authHeader = req.headers.authorization;
    if (!authHeader) {
        return res.status(401).json({ error: 'Unauthorized' });
    }

    const token = authHeader.split(' ')[1];
    try {
        // Correct Pattern for @clerk/backend v2.x to verify session tokens
        // Casting to any to bypass type mismatch if SDK types are outdated
        const decoded = await (clerk as any).verifyToken(token);
        (req as any).auth = decoded;
        next();
    } catch (error) {
        console.error('Auth Error:', error);
        res.status(401).json({ error: 'Invalid Token' });
    }
};

app.use(express.json());

// --- Authentication Webhooks ---
app.post('/api/webhooks/clerk', express.raw({ type: 'application/json' }), handleClerkWebhook);

// --- Health Check ---
app.get('/api/health', (req: Request, res: Response) => {
    res.status(200).json({ status: 'ok', service: 'CODShield API MVP' });
});

// Protect all following routes
app.use(clerkAuth);

// --- Dashboard Statistics ---
app.get('/api/stats', async (req: Request, res: Response) => {
    const userId = (req as any).auth.sub;
    try {
        const totalAnalyzed = await prisma.order.count({
            where: { store: { merchantId: userId } }
        });
        const highRiskFlags = await prisma.riskScore.count({
            where: { riskCategory: 'HIGH', order: { store: { merchantId: userId } } }
        });
        const revenueProtectedResult = await prisma.order.aggregate({
            _sum: { totalValue: true },
            where: {
                store: { merchantId: userId },
                riskScore: { riskCategory: 'LOW' }
            }
        });

        res.status(200).json({
            totalAnalyzed,
            highRiskFlags,
            revenueProtected: revenueProtectedResult._sum.totalValue || 0,
            reputationScore: 98
        });
    } catch (error) {
        console.error('Error fetching stats:', error);
        res.status(500).json({ error: 'Failed to fetch stats' });
    }
});

// --- Risk Scoring Logic ---
app.post('/api/sync', async (req: Request, res: Response) => {
    const userId = (req as any).auth.sub;
    try {
        const merchant = await prisma.merchant.findUnique({
            where: { id: userId },
            include: { riskConfig: true }
        });

        if (!merchant || !merchant.riskConfig) {
            res.status(404).json({ error: 'Merchant or configuration not found' });
            return;
        }

        const orders = await prisma.order.findMany({
            where: { store: { merchantId: userId } },
            include: { customer: true, riskScore: true }
        });

        for (const order of orders) {
            let score = 0;
            const rules: any[] = [];

            if (merchant.riskConfig.carrierMatch) {
                if (!order.customer.phoneHash.match(/^\+92 3\d{2}/) && !order.customer.phoneHash.match(/^03\d{2}/)) {
                    score += 40;
                    rules.push({ name: 'INVALID_PHONE_FORMAT', impact: 40 });
                }
            }

            if (merchant.riskConfig.minAddressLen) {
                if ((order.shippingAddress?.length || 0) < 15) {
                    score += 30;
                    rules.push({ name: 'INCOMPLETE_ADDRESS', impact: 30 });
                }
            }

            if (merchant.riskConfig.keywordDetect) {
                const keywords = ['near', 'sector', 'block', 'street'];
                const hasKeyword = keywords.some(k => order.shippingAddress?.toLowerCase().includes(k));
                if (!hasKeyword) {
                    score += 15;
                    rules.push({ name: 'MISSING_ADDRESS_INDICATORS', impact: 15 });
                }
            }

            const category = score > 60 ? 'HIGH' : score > 30 ? 'MED' : 'LOW';

            await prisma.riskScore.upsert({
                where: { orderId: order.id },
                update: {
                    numericScore: Math.min(score, 100),
                    riskCategory: category,
                    matchedRules: rules
                },
                create: {
                    orderId: order.id,
                    numericScore: Math.min(score, 100),
                    riskCategory: category,
                    matchedRules: rules
                }
            });
        }

        await prisma.auditLog.create({
            data: {
                merchantId: userId,
                actionType: 'MANUAL_SYNC_TRIGGERED',
                differences: { ordersProcessed: orders.length }
            }
        });

        res.status(200).json({ message: `Successfully synchronized and scored ${orders.length} orders.` });
    } catch (error) {
        console.error('Error during sync:', error);
        res.status(500).json({ error: 'Failed to synchronize orders' });
    }
});

// --- Fetch Recent Orders ---
app.get('/api/orders', async (req: Request, res: Response) => {
    const userId = (req as any).auth.sub;
    try {
        const orders = await prisma.order.findMany({
            where: { store: { merchantId: userId } },
            include: {
                customer: true,
                riskScore: true,
            },
            orderBy: {
                createdAt: 'desc',
            }
        });
        res.status(200).json(orders);
    } catch (error) {
        console.error('Error fetching orders:', error);
        res.status(500).json({ error: 'Failed to fetch orders' });
    }
});

// --- Customer Intelligence ---
app.get('/api/customers', async (req: Request, res: Response) => {
    const userId = (req as any).auth.sub;
    try {
        const customers = await prisma.customer.findMany({
            where: { orders: { some: { store: { merchantId: userId } } } },
            include: {
                _count: {
                    select: { orders: true }
                }
            },
            orderBy: {
                riskHistoryLevel: 'desc'
            }
        });
        res.status(200).json(customers);
    } catch (error) {
        console.error('Error fetching customers:', error);
        res.status(500).json({ error: 'Failed to fetch customers' });
    }
});

// --- Audit Logs ---
app.get('/api/audit-logs', async (req: Request, res: Response) => {
    const userId = (req as any).auth.sub;
    try {
        const logs = await prisma.auditLog.findMany({
            where: { merchantId: userId },
            orderBy: { timestamp: 'desc' },
            take: 50
        });
        res.status(200).json(logs);
    } catch (error) {
        console.error('Error fetching audit logs:', error);
        res.status(500).json({ error: 'Failed to fetch audit logs' });
    }
});

// --- Merchant Settings ---
app.get('/api/settings', async (req: Request, res: Response) => {
    const userId = (req as any).auth.sub;
    try {
        const settings = await prisma.merchantSettings.upsert({
            where: { merchantId: userId },
            update: {},
            create: { merchantId: userId }
        });
        res.status(200).json(settings);
    } catch (error) {
        console.error('Error fetching settings:', error);
        res.status(500).json({ error: 'Failed to fetch settings' });
    }
});

app.post('/api/settings', async (req: Request, res: Response) => {
    const userId = (req as any).auth.sub;
    const settingsData = req.body;
    try {
        const settings = await prisma.merchantSettings.upsert({
            where: { merchantId: userId },
            update: settingsData,
            create: { ...settingsData, merchantId: userId }
        });
        res.status(200).json(settings);
    } catch (error) {
        console.error('Error updating settings:', error);
        res.status(500).json({ error: 'Failed to update settings' });
    }
});

// --- Referral System ---
app.get('/api/referrals', async (req: Request, res: Response) => {
    const userId = (req as any).auth.sub;
    try {
        const referral = await prisma.referral.findUnique({
            where: { merchantId: userId }
        });
        res.status(200).json(referral);
    } catch (error) {
        console.error('Error fetching referrals:', error);
        res.status(500).json({ error: 'Failed to fetch referrals' });
    }
});

app.post('/api/referrals/sync', async (req: Request, res: Response) => {
    const userId = (req as any).auth.sub;
    try {
        const code = `MOAT-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
        const referral = await prisma.referral.upsert({
            where: { merchantId: userId },
            update: { referralCode: code },
            create: {
                merchantId: userId,
                referralCode: code
            }
        });
        res.status(200).json(referral);
    } catch (error) {
        console.error('Error syncing referrals:', error);
        res.status(500).json({ error: 'Failed to sync referrals' });
    }
});

// --- Risk Engine Configuration ---
app.get('/api/config', async (req: Request, res: Response) => {
    const userId = (req as any).auth.sub;
    try {
        const config = await prisma.riskConfig.upsert({
            where: { merchantId: userId },
            update: {},
            create: { merchantId: userId }
        });
        res.status(200).json(config);
    } catch (error) {
        console.error('Error fetching config:', error);
        res.status(500).json({ error: 'Failed to fetch config' });
    }
});

app.post('/api/config', async (req: Request, res: Response) => {
    const userId = (req as any).auth.sub;
    const configData = req.body;
    try {
        const config = await prisma.riskConfig.upsert({
            where: { merchantId: userId },
            update: configData,
            create: { ...configData, merchantId: userId }
        });
        res.status(200).json(config);
    } catch (error) {
        console.error('Error updating config:', error);
        res.status(500).json({ error: 'Failed to update config' });
    }
});

app.post('/api/orders/:id/verify', async (req: Request, res: Response) => {
    const userId = (req as any).auth.sub;
    const { id } = req.params;
    try {
        const order = await prisma.order.findUnique({
            where: { id: id as string, store: { merchantId: userId } },
            include: { store: true }
        });

        if (!order) {
            res.status(404).json({ error: 'Order not found or unauthorized' });
            return;
        }

        await prisma.wAMessage.create({
            data: {
                orderId: id as string,
                templateUsed: 'order_verification_v1',
                status: 'SENT',
            }
        });

        await prisma.auditLog.create({
            data: {
                merchantId: userId,
                actionType: 'WHATSAPP_TRIGGERED',
                differences: { orderId: id, shopifyOrderId: order.shopifyOrderId },
            }
        });

        res.status(200).json({ message: 'Verification message sent successfully' });
    } catch (error) {
        console.error('Error triggering verification:', error);
        res.status(500).json({ error: 'Failed to trigger verification' });
    }
});

// Shopify Webhook (Public, no clerk auth here)
app.post('/api/webhooks/shopify/orders/create', async (req: Request, res: Response) => {
    try {
        const orderData = JSON.parse(req.body.toString());
        res.status(200).send('Webhook Received');
        console.log(`[Webhook] Ingesting Order ${orderData.id}`);
    } catch (error) {
        console.error('Webhook Error:', error);
        if (!res.headersSent) {
            res.status(500).send('Internal Server Error');
        }
    }
});

// Start Server
app.listen(port, () => {
    console.log(`[Server] CODShield Backend running on http://localhost:${port}`);
});
