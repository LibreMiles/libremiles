import type { SupabasePublicConfig } from '../auth/config';
import type { FeedRpc } from './curatedFeed';

async function post(
  config: SupabasePublicConfig,
  name: string,
  args: Record<string, unknown>,
  request: typeof fetch,
  accessToken?: string,
) {
  const cancel = new AbortController();
  const timer = setTimeout(() => cancel.abort(), 12000);
  try {
    const response = await request(`${config.url}/rest/v1/rpc/${name}`, {
      method: 'POST',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: cancel.signal,
      headers: {
        apikey: config.publishableKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify(args),
    });
    if (!response.ok) {
      const failure = await response.json().catch(() => null);
      return {
        data: null,
        error: {
          code:
            typeof failure?.code === 'string'
              ? failure.code
              : String(response.status),
        },
      };
    }
    return { data: await response.json(), error: null };
  } finally {
    clearTimeout(timer);
  }
}
/** A stateless public read, even inside a signed-in session. */
export function anonymousFeedRpc(
  config: SupabasePublicConfig,
  request: typeof fetch = fetch,
): FeedRpc {
  return async (name) => {
    if (name !== 'feed_list_published_v1')
      throw new Error('Only published stories are available here.');
    return post(config, name, { p_locale: 'en-IN', p_limit: 50 }, request);
  };
}
type SessionRef = { user: { id: string }; access_token: string } | null;
const EDITOR_CALLS = new Set([
  'feed_is_editor_v1',
  'feed_list_drafts_v1',
  'feed_create_draft_v1',
  'feed_approve_draft_v1',
  'feed_revise_draft_v1',
  'feed_reject_draft_v1',
  'feed_list_editor_published_v1',
  'feed_correct_published_v1',
]);
/** Pin the request to the exact session whose owner was checked, never the next account. */
export function editorialFeedRpc(
  config: SupabasePublicConfig,
  owner: string,
  session: () => Promise<SessionRef>,
  request: typeof fetch = fetch,
): FeedRpc {
  return async (name, args) => {
    if (!EDITOR_CALLS.has(name)) throw new Error('Unknown editor operation.');
    const current = await session();
    if (!current || !current.access_token || current.user.id !== owner)
      throw new Error('Your session changed. Return to Profile.');
    return post(config, name, args ?? {}, request, current.access_token);
  };
}
