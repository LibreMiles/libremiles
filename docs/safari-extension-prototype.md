# Safari extension prototype

**Experimental.** This isolated iPhone Safari Web Extension and native SwiftUI prototype wallet checks automatic Maharaja Points delivery after sign-in, with no screenshots and no manual balance typing. The local fixture path is covered by automated tests. The official Air India host is **unverified on a live device**.

This is not the production mobile app. The prototype lives entirely under [`apps/safari-extension-prototype/`](../apps/safari-extension-prototype/) and uses bundle ID `org.libremiles.prototype.safari-wallet` and App Group `group.org.libremiles.prototype.safari-wallet`. [`apps/mobile/`](../apps/mobile/) (`org.libremiles.app`) is untouched. Mobile partner sync uses the adapters in [Partner integrations](partner-integrations.md).

```mermaid
flowchart TD
    Fixture["Local synthetic fixture"] --> Scan["Top-frame visible DOM scan"]
    Official["www.airindia.com experimental"] --> Scan
    Scan --> Gate{"Origin, frame, and Maharaja Points valid?"}
    Gate -->|No| Keep["Keep the last prototype balance"]
    Gate -->|Yes| Native["Native payload validator"]
    Native --> Wallet["Prototype App Group wallet"]
    classDef hold stroke-width:1.5px
    classDef warn stroke-width:1.5px
    classDef bad stroke-width:1.5px
    classDef private stroke-width:1.5px
    class Fixture hold
    class Official warn
    class Keep bad
    class Native,Wallet private
```

The official host stays experimental until a physical iPhone check confirms it.

## Scope and security boundaries

1. **Verified local synthetic fixture** (`http://localhost:4173/maharaja-club-fixture`, `http://127.0.0.1:4173/maharaja-club-fixture`)
   - Displays a clearly labeled synthetic fixture page with a **Simulate Sign-In** control. No passwords, OTPs, cookies, or tokens.
   - After sign-in, reveals **Fixture Maharaja Points** (`42,850`) beside a distinct **Fixture Tier Points** (`6,400`) card, plus simulation buttons for award credits and redemptions.
2. **Experimental official host** (`https://www.airindia.com/*`, unverified on a live device)
   - Read-only visible DOM detection, gated to an Account Summary or Maharaja Club balance view without visible password or OTP inputs.
   - The member signs in manually in Safari on the official Air India UI.
   - Never captures credentials, passwords, OTPs, cookies, tokens, or page storage. Never performs hidden fetches, browser prefill, CAPTCHA or OTP automation, or forced navigation.
   - Detects only uniquely and explicitly labeled **Maharaja Points**, never **Tier Points**. Fails closed on missing, ambiguous, or out-of-range values, and shares only the validated integer balance with the prototype wallet.
   - Marked **Experimental · Air India (Unverified Live)** in both the extension popup and Prototype Wallet UI until verified on a physical iPhone.

## Project layout

| Path | Role |
| --- | --- |
| [`fixture/server.mjs`](../apps/safari-extension-prototype/fixture/server.mjs) and [`fixture/maharaja-club-fixture.html`](../apps/safari-extension-prototype/fixture/maharaja-club-fixture.html) | Zero-dependency localhost mock server and HTML fixture. |
| [`extension/manifest.json`](../apps/safari-extension-prototype/extension/manifest.json) | MV3 Safari Web Extension manifest. Background scripts load the parser, then `background.js`. Content scripts run in the top frame only, limited to the local mock and `https://www.airindia.com/*`. |
| [`extension/integrations/air-india/parser.js`](../apps/safari-extension-prototype/extension/integrations/air-india/parser.js) | Read-only visible-DOM extractor and validator. |
| [`extension/content.js`](../apps/safari-extension-prototype/extension/content.js) | Top-frame passive `MutationObserver` scanner. Retries on reload or mutation after a negative native acknowledgement, without looping. |
| [`extension/background.js`](../apps/safari-extension-prototype/extension/background.js) | Top-level frame and origin gate, then `browser.runtime.sendNativeMessage`. |
| [`extension/popup.html`](../apps/safari-extension-prototype/extension/popup.html), [`popup.css`](../apps/safari-extension-prototype/extension/popup.css), and [`popup.js`](../apps/safari-extension-prototype/extension/popup.js) | Popup showing the last captured Maharaja Points and source status. |
| [`ios/LibreMilesPrototype.xcodeproj`](../apps/safari-extension-prototype/ios/LibreMilesPrototype.xcodeproj) | Self-contained Xcode project packaging the prototype app and extension. |
| [`ios/Shared/SyntheticWalletKit.swift`](../apps/safari-extension-prototype/ios/Shared/SyntheticWalletKit.swift) | Native payload validator, App Group storage, and Darwin notification broadcaster. |

## Local verification

```sh
npm --prefix apps/safari-extension-prototype test
npm --prefix apps/safari-extension-prototype run test:swift
npm --prefix apps/safari-extension-prototype run fixture
```

`test` runs the JS parser, manifest, security, negative-ack retry, and fixture handler checks. `test:swift` runs the native validator and store tests. `fixture` serves `http://127.0.0.1:4173/maharaja-club-fixture`.

## Xcode, signing, and iPhone Safari

1. Open `apps/safari-extension-prototype/ios/LibreMilesPrototype.xcodeproj`.
2. Select your Apple Development team on both `LibreMilesPrototypeApp` (`org.libremiles.prototype.safari-wallet`) and `LibreMilesPrototypeExtension` (`org.libremiles.prototype.safari-wallet.Extension`).
3. With a paid Apple Developer account, register App Group `group.org.libremiles.prototype.safari-wallet` for both targets. If your team needs a unique reverse-DNS prefix, change the bundle ID prefix and App Group ID together in the Xcode project, both `.entitlements` files, `extension/background.js`, and `ios/Shared/SyntheticWalletKit.swift`.
4. A free Personal Team may not provision custom App Groups. If the app shows **App Group Missing**, configure a team-registered App Group or test in the iOS Simulator.
5. On a physical iPhone, enable **Developer Mode** under **Settings → Privacy & Security → Developer Mode**. Trust the developer certificate under **Settings → General → VPN & Device Management** if prompted.
6. Enable the extension in **Settings → Apps → Safari → Extensions**, or **Settings → Safari → Extensions** on earlier iOS. Turn on **LibreMiles Prototype Sync** and grant website access for `www.airindia.com`, or `localhost` when testing the fixture in Simulator.
7. On iOS Simulator, `http://localhost:4173/maharaja-club-fixture` reaches the Mac fixture server. On a physical iPhone, open `https://www.airindia.com/` in Safari and sign in to exercise the experimental flow after both targets share the App Group.
