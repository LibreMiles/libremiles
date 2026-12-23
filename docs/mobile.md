# Mobile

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

Use **Wallet, Accounts, Feed, Expiries, Profile** as the five tabs. Appearance, Notifications, and Privacy live on **Profile**. Editors open **Feed editor** from Profile. Sync belongs under Accounts. A notification opens the relevant account, expiry batch or saved offer. A Google session is required for the personal wallet. **Explore as guest** opens a read-only sample portfolio.

## Integration notes

- **Wallet identity**. In the current version, personal wallet balances are saved on the device separately for each signed-in profile, identified for each Google account by its Supabase user ID. The old unowned wallet is preserved on the device and is excluded from signed-in profiles. Guest mode uses sample data only.
- **Loyalty integrations**. See the [partner integration guide](../apps/mobile/src/loyalty-accounts/README.md) for the supported connection paths and implementation checklist. Sync adapters live under `apps/mobile/src/loyalty-accounts/<partner-id>/` (Air India, IndiGo, Accor, Marriott, KrisFlyer, Qatar Airways, Virgin Atlantic), each with unit tests in `apps/mobile/src/__tests__/`. Catalog metadata (`POPULAR_PROVIDERS`, `UNIT_OPTIONS`) lives in `apps/mobile/src/data/providers.ts`. The user always logs in to the program themselves; only balance/tier/expiry sync (see [architecture](architecture.md)). Keep manual entry available for every provider. The Safari extension prototype is separate from the mobile app.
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
