import { aiScoreHandler } from '../_shared/core.ts';

const handler = aiScoreHandler(Deno.env.toObject());
Deno.serve(handler);
