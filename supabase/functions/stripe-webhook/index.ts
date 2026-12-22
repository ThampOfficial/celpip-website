import { stripeWebhookHandler } from '../_shared/core.ts';

const handler = stripeWebhookHandler(Deno.env.toObject());
Deno.serve(handler);
