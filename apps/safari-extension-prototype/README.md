# LibreMiles Safari Web Extension Prototype (Isolated iOS Beta)

An isolated iPhone Safari Web Extension + native SwiftUI prototype wallet (`org.libremiles.prototype.safari-wallet`) for verifying automatic Maharaja Points delivery after sign-in—with zero screenshots and zero manual balance typing.

> **Production isolation:** This prototype lives entirely under `apps/safari-extension-prototype/` and uses its own bundle ID (`org.libremiles.prototype.safari-wallet`) and App Group (`group.org.libremiles.prototype.safari-wallet`). `apps/mobile/` (`org.libremiles.app`) is untouched.

## Scope & Security Boundaries

1. **Verified Local Synthetic Fixture (`http://localhost:4173/maharaja-club-fixture`, `http://127.0.0.1:4173/maharaja-club-fixture`)**
   - Displays a clearly labeled synthetic fixture page with a **Simulate Sign-In** control (no passwords, OTPs, cookies, or tokens).
   - After sign-in, reveals **Fixture Maharaja Points** (`42,850`) beside a distinct **Fixture Tier Points** (`6,400`) card, plus simulation buttons for award credits/redemptions.
2. **Experimental Official Host (`https://www.airindia.com/*` — Unverified on Live Device)**
   - Read-only visible DOM detection strictly gated to an Account Summary / Maharaja Club balance view without visible password/OTP inputs.
   - User must sign in manually in Safari on official Air India UI.
   - **Never** captures credentials, passwords, OTPs, cookies, tokens, or page storage; **never** performs hidden fetches, browser prefill, CAPTCHA/OTP automation, or forced navigation.
   - Only detects uniquely and explicitly labeled **Maharaja Points** (never **Tier Points**), fails closed on missing/ambiguous/out-of-range values, and shares only the validated integer balance to the prototype wallet.
   - Marked **Experimental · Air India (Unverified Live)** in both the extension popup and Prototype Wallet UI until verified on a physical iPhone by the user.

## Project Layout

- `fixture/server.mjs` & `fixture/maharaja-club-fixture.html` — Zero-dependency localhost mock server and HTML fixture.
- `extension/manifest.json` — MV3 Safari Web Extension manifest (`background.scripts`: `integrations/air-india/parser.js` then `background.js`, `all_frames: false`, limited strictly to local mock + `https://www.airindia.com/*`).
- `extension/integrations/air-india/parser.js` — Isomorphic read-only visible-DOM extractor & validator.
- `extension/content.js` — Top-frame passive `MutationObserver` scanner (retries on reload/mutation after negative native ack without looping).
- `extension/background.js` — Top-level frame & origin gate + `browser.runtime.sendNativeMessage` bridge.
- `extension/popup.html|css|js` — Extension popup showing last captured Maharaja Points and source status.
- `ios/LibreMilesPrototype.xcodeproj` — Self-contained Xcode 27.3 project packaging `LibreMilesPrototypeApp` and `LibreMilesPrototypeExtension`.
- `ios/Shared/SyntheticWalletKit.swift` — Strict native payload validator & App Group storage + Darwin notification broadcaster.

## Local Verification Commands

```bash
# Run JS parser, manifest, security, negative-ack retry, and fixture handler tests
npm --prefix apps/safari-extension-prototype test

# Run native Swift validator and store tests
npm --prefix apps/safari-extension-prototype run test:swift

# Start the localhost fixture server on http://127.0.0.1:4173/maharaja-club-fixture
npm --prefix apps/safari-extension-prototype run fixture
```

## Xcode Build, Real-Device Signing, and iPhone Safari Extension Enablement

1. **Open in Xcode:**
   Open `apps/safari-extension-prototype/ios/LibreMilesPrototype.xcodeproj`.
2. **Code Signing & App Group:**
   - Select your Apple Development team on **both** `LibreMilesPrototypeApp` (`org.libremiles.prototype.safari-wallet`) and `LibreMilesPrototypeExtension` (`org.libremiles.prototype.safari-wallet.Extension`).
   - If using a paid Apple Developer account, ensure the App Group `group.org.libremiles.prototype.safari-wallet` is registered/enabled for both targets (or adjust the bundle ID prefix + App Group ID identically in `project.xcproj`, both `.entitlements` files, `extension/background.js`, and `ios/Shared/SyntheticWalletKit.swift` if your team requires a unique reverse-DNS prefix).
   - Note: With a free Personal Team, Xcode may not provision custom App Groups; if `App Group Missing` appears in the app UI, configure a team-registered App Group or test in iOS Simulator.
3. **Trust & Developer Mode on Physical iPhone:**
   - Enable **Developer Mode** under `Settings → Privacy & Security → Developer Mode`.
   - If prompted on launch, trust your developer certificate under `Settings → General → VPN & Device Management`.
4. **Enable the Safari Web Extension on iPhone:**
   - Open `Settings → Apps → Safari → Extensions` (or `Settings → Safari → Extensions` on earlier iOS versions).
   - Turn ON **LibreMiles Prototype Sync**.
   - Grant website access for `www.airindia.com` or, when testing the fixture in Simulator, `localhost`.
5. **Testing `localhost` on a Physical iPhone:**
   - On iOS Simulator, `http://localhost:4173/maharaja-club-fixture` connects directly to your Mac's `fixture/server.mjs`.
   - On a physical iPhone, open `https://www.airindia.com/` in Safari and sign in to test the experimental flow after provisioning both targets with the shared App Group.
