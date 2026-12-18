import Foundation

@main
struct SyntheticWalletKitTestRunner {
    static func main() {
        var passed = 0
        var failed = 0

        func check(_ name: String, _ condition: @autoclosure () -> Bool) {
            if condition() {
                passed += 1
                print("PASS: \(name)")
            } else {
                failed += 1
                fputs("FAIL: \(name)\n", stderr)
            }
        }

        // 1. Valid synthetic fixture payload
        let validFixture: [String: Any] = [
            "action": "syncMaharajaBalance",
            "payload": [
                "providerId": "air-india",
                "programName": "Air India Maharaja Club",
                "balance": 42850,
                "unit": "points",
                "sourceMode": "synthetic-fixture",
                "sourceHost": "localhost",
                "experimental": false,
                "capturedAt": "2026-12-18T05:30:00Z",
            ],
        ]
        if case .success(let payload) = BalanceValidator.validate(rawMessage: validFixture) {
            check("valid synthetic fixture payload succeeds", payload.balance == 42850 && !payload.experimental)
        } else {
            check("valid synthetic fixture payload succeeds", false)
        }

        // 2. Valid experimental Air India payload
        let validOfficial: [String: Any] = [
            "action": "syncMaharajaBalance",
            "payload": [
                "providerId": "air-india",
                "programName": "Air India Maharaja Club",
                "balance": 18450,
                "unit": "points",
                "sourceMode": "official-airindia-experimental",
                "sourceHost": "www.airindia.com",
                "experimental": true,
            ],
        ]
        if case .success(let officialPayload) = BalanceValidator.validate(rawMessage: validOfficial) {
            check("valid official experimental payload succeeds", officialPayload.balance == 18450 && officialPayload.experimental)
        } else {
            check("valid official experimental payload succeeds", false)
        }

        // 3. Rejects unsupported host, non-integer/boolean balance, negative, and out-of-range
        let badHost: [String: Any] = [
            "action": "syncMaharajaBalance",
            "payload": [
                "providerId": "air-india",
                "programName": "Air India Maharaja Club",
                "balance": 1000,
                "unit": "points",
                "sourceMode": "official-airindia-experimental",
                "sourceHost": "evil.example.com",
                "experimental": true,
            ],
        ]
        check("rejects unsupported host", BalanceValidator.validate(rawMessage: badHost) == .failure(.invalidSourceHost))

        let boolBalance: [String: Any] = [
            "action": "syncMaharajaBalance",
            "payload": [
                "providerId": "air-india",
                "programName": "Air India Maharaja Club",
                "balance": true,
                "unit": "points",
                "sourceMode": "synthetic-fixture",
                "sourceHost": "127.0.0.1",
                "experimental": false,
            ],
        ]
        check("rejects boolean bridged as balance", BalanceValidator.validate(rawMessage: boolBalance) == .failure(.invalidBalance))

        let floatBalance: [String: Any] = [
            "action": "syncMaharajaBalance",
            "payload": [
                "providerId": "air-india",
                "programName": "Air India Maharaja Club",
                "balance": 42850.5,
                "unit": "points",
                "sourceMode": "synthetic-fixture",
                "sourceHost": "127.0.0.1",
                "experimental": false,
            ],
        ]
        check("rejects fractional balance", BalanceValidator.validate(rawMessage: floatBalance) == .failure(.invalidBalance))

        let tooLarge: [String: Any] = [
            "action": "syncMaharajaBalance",
            "payload": [
                "providerId": "air-india",
                "programName": "Air India Maharaja Club",
                "balance": 50_000_001,
                "unit": "points",
                "sourceMode": "synthetic-fixture",
                "sourceHost": "localhost",
                "experimental": false,
            ],
        ]
        check("clamps/rejects balance above maxPoints", BalanceValidator.validate(rawMessage: tooLarge) == .failure(.invalidBalance))

        // 4. Persistence round-trip into isolated UserDefaults suite
        let suiteName = "org.libremiles.prototype.test.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suiteName)!
        defer { defaults.removePersistentDomain(forName: suiteName) }
        let store = PrototypeWalletStore(userDefaults: defaults, postDarwinNotification: false)

        if case .success(let validated) = BalanceValidator.validate(rawMessage: validFixture) {
            let saveResult = store.recordValidatedBalance(validated)
            if case .success(let snap) = saveResult {
                let loaded = store.loadSnapshot()
                check("store persists and loads validated balance", loaded.currentBalance == 42850 && loaded.events.count == 1 && snap.currentBalance == 42850)
            } else {
                check("store persists and loads validated balance", false)
            }
        }

        print("Swift tests complete: \(passed) passed, \(failed) failed")
        if failed > 0 {
            exit(1)
        }
    }
}
