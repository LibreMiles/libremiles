# Local Feed publish UI smoke

This optional Expo web smoke drives the actual App, settings, editor and reader at a phone viewport. It uses fresh browser profiles and an in-memory PostgreSQL engine running the exact migration. A Playwright transport intercepts only the loopback test Supabase endpoint, substitutes synthetic GoTrue sessions for the existing local-dev login, and dispatches the supported Feed RPCs to that database. All nonlocal browser requests are blocked, except the synthetic profile avatar which is fulfilled locally without contacting its URL. No hosted project, environment file, secrets, real wallet, or airline credentials are used.

From apps/mobile, install the app's locked dependencies. For this optional test install Playwright 1.61.1 and @electric-sql/pglite 0.6.3 separately in a temporary tools directory; neither belongs in the app. The default browser is the installed Google Chrome, or set FEED_TEST_CHROME_CHANNEL to another installed Playwright Chromium channel.

    EXPO_NO_DOTENV=1 EXPO_NO_TELEMETRY=1 EXPO_PUBLIC_ENABLE_LOCAL_DEV_AUTH=true EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:55721 EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_local_fixture_only ./node_modules/.bin/expo export --platform web --output-dir /tmp/libremiles-feed-test-web
    node scripts/test-feed-publish-web.mjs /tmp/libremiles-feed-test-web /path/to/playwright/index.mjs /path/to/@electric-sql/pglite/dist/index.js

The test checks the private editorial lifecycle, public catalog parity, wallet matching, local filters, and the guest-demo/public boundary. It also checks the signed-in Profile tab avatar loads, guests display no user photo, and the Feed header avoids overlapping actions at 390px and 320px. Screenshots go to a fresh temporary directory printed by the runner. This is not a native simulator test, or a test of GoTrue, PostgREST, production keys, or API gateway configuration. Run those checks separately before enabling the feature outside of a pilot.
