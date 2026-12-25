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
