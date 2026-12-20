# Mobile implementation handoff

## Run the app locally

From the repository root, run `make mobile-install` once. Use `make mobile-ios`
with Xcode and an installed simulator runtime, or `make mobile-android` with
Android Studio and a configured emulator. Both launch LibreMiles in Expo Go.
Use `make mobile-web` for the browser preview. Run `make mobile-typecheck` and
`make mobile-test-unit` for the local checks, or `make help` to see all commands.

Metro listens on localhost port 8091 by default. To launch both simulators
from the same Metro session, press `i` or `a` in the running Expo terminal.
Set `MOBILE_PORT` when starting a separate session.

To update a physical iPhone, connect it by USB, unlock it, and run
`make mobile-ios-install`. This builds the current checkout, installs it over
the existing app, and opens LibreMiles. The app includes its JS bundle and can
run without Metro. Xcode, CocoaPods, Developer Mode, and an Apple Development
signing identity are required. Set `IOS_DEVICE` to the phone's name or UDID if
multiple devices are connected, or `IOS_TEAM` to the Xcode team ID if needed.
Native project files and build products are cached under `apps/mobile/.expo/ios-device/`.

## Product decisions

Build LibreMiles for iOS and Android with Expo and React Native. Start with the phone wallet. A desktop app, browser extension and separate web dashboard are outside the current phase. The HTML files under `design/` are reference prototypes.

Use **Wallet, Accounts, Feed, Expiries, Profile** as the five tabs, with **Settings** (Appearance, Notifications, Privacy) opened from **Profile**. Sync belongs under Accounts. A notification opens the relevant account, expiry batch or saved offer. A Google session is required for the personal wallet. **Explore as guest** opens a read-only sample portfolio.

## Proposed first milestone

Put the Expo TypeScript app in `apps/mobile/` when coding begins. Keep the tooling in `design/` separate from the app dependencies. The first milestone should demonstrate a useful wallet on a phone without requiring a provider API.

1. Implement the themed shell, tab navigation and welcome screen. Distinguish an empty wallet from the example portfolio. Start with [first run](../design/stitch/light-mobile-first-run.html).
2. Follow [manual entry](../design/stitch/dark-mobile-manual.html). Capture program, balance, unit and optional expiry. Save locally, show the account in Wallet and Accounts, then let the user edit it. Reopening the app must preserve the change without creating a second account.
3. Show the account's expiry in [Expiries](../design/stitch/light-mobile-expiries.html). A date entered for an entire manual balance belongs to that balance. Provider data may instead contain multiple batches. Keep dates as calendar dates. An unknown date is distinct from a confirmed expiry.
4. Verify empty state, invalid input, edit, relaunch and expiry navigation on both platforms, in both themes. Compare against the 390 × 844 reference and a smaller viewport. Include large text and screen reader checks.

Keep quantities in their own units. Do not add miles and points across unrelated programs. The portfolio valuation and in-app dates are illustrative. Show an estimate only when there is a defined conversion method. Keep the last confirmed balance visible when a refresh fails.

## Integration work after the first milestone

- **Wallet identity**. In the current version, personal wallet balances are saved on the device separately for each signed-in profile, identified for each Google account by its Supabase user ID. The old unowned wallet is preserved on the device and is excluded from signed-in profiles. Guest mode uses sample data only.
- **Loyalty integrations**. Use the [partner integration guide](../apps/mobile/src/loyalty-accounts/README.md) for adapter locations, supported connection paths, and the implementation and testing checklist. Keep manual entry available for every program. The Safari extension prototype is separate from the mobile app.
- **Feed and reminders**. Use fixtures for previewing articles, saved offers and alert destinations. Establish content sources, permission handling and date rules before sending real alerts.

## References

| Flow | Gallery keys |
| --- | --- |
| Wallet and identity | welcome, signin, first-run, portfolio, accounts, details, settings |
| Add and manage | add, manual, install, providers, consent, login, provider-settings |
| Sync | sync, enabled, progress, success, reconnect, mismatch, failure, unsupported |
| Expiry | expiries, notification-expiry |
| Feed | feed-latest, feed-for-you, feed-article, feed-search, feed-saved, feed-notifications |
| Other alerts | notification-reconnect, notification-saved-offer |

Use `design/stitch/{light|dark}-mobile-{key}.html` for the visual reference and `design/screenshots/` for the equivalent PNG. The expiry batch and related card are overlays inside the expiry and article frames. The [wallet flow prototype](../design/wallet-flows.html) demonstrates their transitions.
