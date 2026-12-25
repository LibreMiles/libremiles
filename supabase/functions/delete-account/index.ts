import { handleDeleteAccount } from './handler.ts';

// Explicitly verifies end-user bearer tokens with Auth in the handler.
// This also supports projects using the newer asymmetric JWT signing keys.
Deno.serve((request) => handleDeleteAccount(request, {
  env: {
    SUPABASE_URL: Deno.env.get('SUPABASE_URL'),
    SUPABASE_SERVICE_ROLE_KEY: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  },
}));
