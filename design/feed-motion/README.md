# Reproduce the Feed motion comparison

Export Expo web from the original commit (`586a8a6`) and the local polish in separate output directories. Install each checkout’s locked dependencies, then run this from each checkout’s `apps/mobile` directory with a different absolute export path:

```sh
CI=1 EXPO_NO_DOTENV=1 ./node_modules/.bin/expo export --platform web --output-dir /absolute/export/path
```

With Google Chrome installed and `npm --prefix design ci` complete, run from the polished checkout’s root:

```sh
node design/feed-motion/capture.mjs /absolute/before /absolute/after /absolute/captures
```

The runner starts two loopback-only static servers in turn, uses a disposable Chrome profile, blocks non-loopback requests, and uses the running app’s bundled guest content. It captures the same 402 × 874 viewport in light and dark, plus a matched Reduce Motion frame. It samples the rendered sheet position at 16 ms intervals on Playwright’s controlled clock, writes the raw samples as `positions.json`, and creates `normal-motion.svg` from them. The clock makes the interaction comparable; it does not measure real-world frame rate or replace native touch validation. See the comparison in `docs/lip4-design-improvements.md`.

## Follow-up comparisons

For the Wallet foreground-refresh test, export either the pre-follow-up revision (`7e5864f`) or the candidate with only the loopback test settings:

```sh
cd apps/mobile
CI=1 EXPO_NO_DOTENV=1 EXPO_NO_TELEMETRY=1 EXPO_PUBLIC_ENABLE_LOCAL_DEV_AUTH=true \
  EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:55721 \
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_local_fixture_only \
  ./node_modules/.bin/expo export --platform web --output-dir /absolute/export/path
```

From the repo root, run `node design/feed-motion/wallet-refresh.mjs before /absolute/export/path /absolute/captures`; switch `before` to `after` for the candidate. The test intercepts the Auth and restore calls in a disposable Chrome profile. A held request, a failure, and a confirmed zero are synthetic responses, not production account data.

The native pairs were captured from Release simulator builds with dotenv, telemetry, and Sentry upload disabled. Use a disposable iPhone 17 with iOS 26.5 (never the personal or active simulator). For keyboard capture, open the app as guest at normal Dynamic Type, tap Feed and press the lowered search field directly. Enter `a` and then press the iOS Search key. For the large-text checks, first enter guest mode at the normal setting, then set `xcrun simctl ui "$QA_UDID" content_size accessibility-extra-extra-extra-large` on the disposable simulator. Capture Wallet, raise the Expiries sheet to its list, then raise the Feed sheet and open Filter. Repeat both workflows on the before and after builds. The committed native PNGs are unmodified UI renders scaled from 3× to 2× for the handbook.

To drive the native guest flow with Maestro, pass the disposable simulator's explicit ID. Run `native-search.yml` at normal text size, then (without relaunching, so the app stays in guest mode) set the larger text size and run `large-text-live.yml` and `expiry-row.yml`. Pass `-e STAGE=before` for the baseline and `-e STAGE=after` for the candidate; the candidate search flow also asserts that the keyboard raises the sheet.
