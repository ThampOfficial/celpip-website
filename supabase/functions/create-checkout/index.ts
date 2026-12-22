import { createCheckoutHandler } from '../_shared/core.ts';

const handler = createCheckoutHandler(Deno.env.toObject());
Deno.serve(handler);
