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

## Product decisions

Build LibreMiles for iOS and Android with Expo and React Native. Start with the phone wallet. A desktop app, browser extension and separate web dashboard are outside the current phase. The HTML files under `design/` are reference prototypes.

Use **Wallet, Accounts, Feed, Expiries, Settings** as the five tabs. Sync belongs under Accounts. A notification opens the relevant account, expiry batch or saved offer. A guest should be able to try the wallet without giving LibreMiles a provider login.

## Proposed first milestone

Put the Expo TypeScript app in `apps/mobile/` when coding begins. Keep the tooling in `design/` separate from the app dependencies. The first milestone should demonstrate a useful wallet on a phone without requiring a provider API.

1. Implement the themed shell, tab navigation, welcome and guest entry. Distinguish an empty wallet from the example portfolio. Start with [first run](../design/stitch/light-mobile-first-run.html).
2. Follow [manual entry](../design/stitch/dark-mobile-manual.html). Capture program, balance, unit and optional expiry. Save locally, show the account in Wallet and Accounts, then let the user edit it. Reopening the app must preserve the change without creating a second account.
3. Show the account's expiry in [Expiries](../design/stitch/light-mobile-expiries.html). A date entered for an entire manual balance belongs to that balance. Provider data may instead contain multiple batches. Keep dates as calendar dates. An unknown date is distinct from a confirmed expiry.
4. Verify empty state, invalid input, edit, relaunch and expiry navigation on both platforms, in both themes. Compare against the 390 × 844 reference and a smaller viewport. Include large text and screen reader checks.

Keep quantities in their own units. Do not add miles and points across unrelated programs. The portfolio valuation and in-app dates are illustrative. Show an estimate only when there is a defined conversion method. Keep the last confirmed balance visible when a refresh fails.

## Integration work after the first milestone

- **Wallet identity**. Google sign-in establishes a LibreMiles session. It is separate from a loyalty provider connection. The demo buttons do not authenticate users.
- **Provider access**. Test an approved provider flow on both iOS and Android before promising sync. An in-app browser can present sign-in but does not itself grant access to rewards. Establish supported authorization, return to the app and a permitted source for balances and expiry dates. Keep manual entry available. The sample Air India screens are design examples.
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
