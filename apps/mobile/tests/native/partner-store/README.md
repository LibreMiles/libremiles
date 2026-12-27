# Native iOS partner-store regression

On an Apple Silicon Mac with Xcode and an installed iOS simulator runtime:

```sh
bash run-ios-partner-store-regression.sh /path/to/libremiles
```

Defaults to the iPhone 17 / iOS 26.5 runtime. Set `IOS_DEVICE_TYPE` and `IOS_RUNTIME_ID` to installed compatible CoreSimulator identifiers to test another runtime (17.0 or later). No login, Pods, Metro, external service or provider network is required. The script builds a separate 17.0-minimum app using the repository’s actual native registry and cleanup sources; it creates and deletes only its own simulator. Three JSON result files, source hashes, deployment target and logs stay in the displayed temporary directory.

The native fixture navigates real WKWebViews on loopback, and checks that cookies and localStorage stay separate per synthetic owner and provider, including after process termination, re-opening and private retry. It tests that explicit legacy cleanup leaves named stores and unrelated cookies untouched, unlink erases one provider, confirmed-owner deletion erases two physical stores without touching other owners, and restart drains revoked stores without requiring a mounted WebView. The deterministic crash fixture seeds the disposable app’s persisted ledger to represent interruption *after logical revocation and before physical removal*; no production files or external sessions are involved. This is not a test of the React Native UI/Auth, live third-party login, a physical device or an iOS 17 runtime unless explicitly selected.
