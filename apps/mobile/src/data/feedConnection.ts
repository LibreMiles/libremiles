import { getSupabaseClient } from '../auth/supabase';
import { validateSupabasePublicConfig } from '../auth/config';
import { anonymousFeedRpc, editorialFeedRpc } from './feedTransport';
import { feedService } from './curatedFeed';

export function liveConnection(owner?: string) {
  const c = validateSupabasePublicConfig();
  if (!c.ok) throw new Error('Feed is not configured in this build.');
  if (owner === undefined) return feedService(anonymousFeedRpc(c.config));
  const { client } = getSupabaseClient();
  if (!client) throw new Error('Feed is not configured in this build.');
  return feedService(
    editorialFeedRpc(c.config, owner, async () => {
      const { data, error } = await client.auth.getSession();
      return error ? null : data.session;
    }),
  );
}
