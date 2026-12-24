# Local Feed publish UI smoke

See the handbook: [Feed publishing and verification](../../../docs/feed-publish-backend.md).

This optional Expo web smoke drives the App at a phone viewport with synthetic Auth and an in-memory Feed database. From `apps/mobile`, after installing locked dependencies and the temporary Playwright / PGlite tools:

```
EXPO_NO_DOTENV=1 EXPO_NO_TELEMETRY=1 EXPO_PUBLIC_ENABLE_LOCAL_DEV_AUTH=true EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:55721 EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_local_fixture_only ./node_modules/.bin/expo export --platform web --output-dir /tmp/libremiles-feed-test-web
node scripts/test-feed-publish-web.mjs /tmp/libremiles-feed-test-web /path/to/playwright/index.mjs /path/to/@electric-sql/pglite/dist/index.js
```

This is not a native simulator test, or a test of GoTrue, PostgREST, or production keys.
