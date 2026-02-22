import { Webhook } from 'svix';
import { PrismaClient } from '@prisma/client';
import { Request, Response } from 'express';

const prisma = new PrismaClient();

export const handleClerkWebhook = async (req: Request, res: Response) => {
    const WEBHOOK_SECRET = process.env.CLERK_WEBHOOK_SECRET;

    if (!WEBHOOK_SECRET) {
        throw new Error('Please add CLERK_WEBHOOK_SECRET from Clerk Dashboard to .env');
    }

    // Get the headers
    const svix_id = req.headers['svix-id'] as string;
    const svix_timestamp = req.headers['svix-timestamp'] as string;
    const svix_signature = req.headers['svix-signature'] as string;

    // If there are no headers, error out
    if (!svix_id || !svix_timestamp || !svix_signature) {
        return res.status(400).json({ error: 'Error occurred -- no svix headers' });
    }

    // Get the body
    const payload = req.body;
    const body = JSON.stringify(payload);

    // Create a new Svix instance with your secret.
    const wh = new Webhook(WEBHOOK_SECRET);

    let evt: any;

    // Verify the payload with the headers
    try {
        evt = wh.verify(body, {
            'svix-id': svix_id,
            'svix-timestamp': svix_timestamp,
            'svix-signature': svix_signature,
        });
    } catch (err) {
        console.error('Error verifying webhook:', err);
        return res.status(400).json({ error: 'Error occurred' });
    }

    const { id } = evt.data;
    const eventType = evt.type;

    console.log(`Webhook with an ID of ${id} and type of ${eventType}`);

    if (eventType === 'user.created' || eventType === 'user.updated') {
        const { id, email_addresses, first_name, last_name, profile_image_url } = evt.data;
        const email = email_addresses[0]?.email_address;

        if (email) {
            await prisma.merchant.upsert({
                where: { id: id },
                update: {
                    email,
                    companyName: `${first_name} ${last_name}`.trim() || 'New Merchant'
                },
                create: {
                    id: id,
                    email,
                    companyName: `${first_name} ${last_name}`.trim() || 'New Merchant',
                },
            });
            console.log(`Merchant ${id} synced`);
        }
    }

    if (eventType === 'organization.created' || eventType === 'organization.updated') {
        const { id, name, slug } = evt.data;
        // Organizations can be mapped to Merchants or treated as entities
        console.log(`Organization ${name} (${id}) updated`);
    }

    return res.status(200).json({ response: 'Success' });
};
