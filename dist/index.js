"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const helmet_1 = __importDefault(require("helmet"));
const dotenv_1 = __importDefault(require("dotenv"));
const client_1 = require("@prisma/client");
dotenv_1.default.config();
const app = (0, express_1.default)();
const port = process.env.PORT || 4000;
const prisma = new client_1.PrismaClient();
// Middleware
app.use((0, helmet_1.default)());
app.use((0, cors_1.default)());
// Webhooks from Shopify need raw body for HMAC signature verification
app.use('/api/webhooks', express_1.default.raw({ type: 'application/json' }));
// All other routes can parse JSON automatically
app.use(express_1.default.json());
// --- Health Check ---
app.get('/api/health', (req, res) => {
    res.status(200).json({ status: 'ok', service: 'CODShield API MVP' });
});
// --- Shopify Webhook Ingestion Endpoint ---
// In the full version, this pushes to Redis immediately without DB processing to ensure 200 OK fast
app.post('/api/webhooks/shopify/orders/create', async (req, res) => {
    try {
        // 1. Verify Shopify HMAC Signature (Omitted for MVP brevity)
        // const hmac = req.header('X-Shopify-Hmac-Sha256');
        // Parse the raw body back to JSON for processing
        const orderData = JSON.parse(req.body.toString());
        // 2. Acknowledge Receipt Immediately to prevent Shopify timeout
        res.status(200).send('Webhook Received');
        // 3. Process Asynchronously (Normally via BullMQ, simulating here)
        console.log(`[Webhook] Ingesting Order ${orderData.id}`);
        // --> This is where the Risk Engine and WhatsApp Dispatcher will fire.
    }
    catch (error) {
        console.error('Webhook Error:', error);
        // Don't send 500 if we actually received it but failed to process, 
        // unless we want Shopify to retry (we usually do).
        if (!res.headersSent) {
            res.status(500).send('Internal Server Error');
        }
    }
});
// Start Server
app.listen(port, () => {
    console.log(`[Server] CODShield Backend running on http://localhost:${port}`);
});
