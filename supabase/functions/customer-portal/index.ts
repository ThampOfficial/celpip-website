import { customerPortalHandler } from '../_shared/core.ts';

const handler = customerPortalHandler(Deno.env.toObject());
Deno.serve(handler);
