import {bearerMatches, createEmailTestHandler} from './handler.ts';

// Internal diagnostic only. Logged-in app users do not have permission to invoke it.
Deno.serve(createEmailTestHandler({
  env: name => Deno.env.get(name),
  authenticate: request => bearerMatches(request, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')),
  transport: fetch,
}));
