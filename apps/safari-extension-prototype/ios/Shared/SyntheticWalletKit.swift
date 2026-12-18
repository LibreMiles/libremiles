import Foundation

public enum PrototypeWalletConfig {
    public static let appBundleIdentifier = "org.libremiles.prototype.safari-wallet"
    public static let extensionBundleIdentifier = "org.libremiles.prototype.safari-wallet.Extension"
    public static let appGroupIdentifier = "group.org.libremiles.prototype.safari-wallet"
    public static let darwinNotificationName = "org.libremiles.prototype.safari-wallet.balanceUpdated"
    public static let snapshotStorageKey = "libremiles.prototype.safariWallet.snapshot.v1"
    public static let minPoints = 0
    public static let maxPoints = 50_000_000
    public static let maxEventHistory = 10
}

public enum BalanceSourceMode: String, Codable, Sendable, Equatable {
    case syntheticFixture = "synthetic-fixture"
    case officialAirIndiaExperimental = "official-airindia-experimental"

    public var displayBadge: String {
        switch self {
        case .syntheticFixture:
            return "Verified Local Fixture"
        case .officialAirIndiaExperimental:
            return "Experimental · Air India (Unverified Live)"
        }
    }

    public var isExperimental: Bool {
        switch self {
        case .syntheticFixture:
            return false
        case .officialAirIndiaExperimental:
            return true
        }
    }
}

public struct ValidatedBalancePayload: Codable, Sendable, Equatable {
    public let providerId: String
    public let programName: String
    public let balance: Int
    public let unit: String
    public let sourceMode: BalanceSourceMode
    public let sourceHost: String
    public let experimental: Bool
    public let adapterStatus: String
    public let capturedAt: String

    public init(
        providerId: String,
        programName: String,
        balance: Int,
        unit: String,
        sourceMode: BalanceSourceMode,
        sourceHost: String,
        experimental: Bool,
        adapterStatus: String,
        capturedAt: String
    ) {
        self.providerId = providerId
        self.programName = programName
        self.balance = balance
        self.unit = unit
        self.sourceMode = sourceMode
        self.sourceHost = sourceHost
        self.experimental = experimental
        self.adapterStatus = adapterStatus
        self.capturedAt = capturedAt
    }
}

public struct PrototypeSyncEvent: Codable, Sendable, Equatable, Identifiable {
    public let id: String
    public let balance: Int
    public let unit: String
    public let sourceMode: BalanceSourceMode
    public let sourceHost: String
    public let experimental: Bool
    public let deliveredAt: String

    public init(
        id: String,
        balance: Int,
        unit: String,
        sourceMode: BalanceSourceMode,
        sourceHost: String,
        experimental: Bool,
        deliveredAt: String
    ) {
        self.id = id
        self.balance = balance
        self.unit = unit
        self.sourceMode = sourceMode
        self.sourceHost = sourceHost
        self.experimental = experimental
        self.deliveredAt = deliveredAt
    }
}

public struct PrototypeWalletSnapshot: Codable, Sendable, Equatable {
    public var currentBalance: Int?
    public var unit: String
    public var programName: String
    public var sourceMode: BalanceSourceMode?
    public var sourceHost: String?
    public var experimental: Bool
    public var adapterStatus: String?
    public var updatedAt: String?
    public var events: [PrototypeSyncEvent]

    public init(
        currentBalance: Int? = nil,
        unit: String = "points",
        programName: String = "Air India Maharaja Club",
        sourceMode: BalanceSourceMode? = nil,
        sourceHost: String? = nil,
        experimental: Bool = false,
        adapterStatus: String? = nil,
        updatedAt: String? = nil,
        events: [PrototypeSyncEvent] = []
    ) {
        self.currentBalance = currentBalance
        self.unit = unit
        self.programName = programName
        self.sourceMode = sourceMode
        self.sourceHost = sourceHost
        self.experimental = experimental
        self.adapterStatus = adapterStatus
        self.updatedAt = updatedAt
        self.events = events
    }
}

public enum ValidationError: Error, Equatable, LocalizedError {
    case invalidAction
    case missingPayload
    case invalidProvider
    case invalidProgramName
    case invalidUnit
    case invalidBalance
    case invalidSourceMode
    case invalidSourceHost
    case mismatchedExperimentalFlag

    public var errorDescription: String? {
        switch self {
        case .invalidAction:
            return "Unsupported extension action."
        case .missingPayload:
            return "Missing balance payload."
        case .invalidProvider:
            return "Unsupported provider identifier."
        case .invalidProgramName:
            return "Unexpected loyalty program name."
        case .invalidUnit:
            return "Unexpected points unit."
        case .invalidBalance:
            return "Balance must be a non-negative integer within valid bounds."
        case .invalidSourceMode:
            return "Unsupported capture source mode."
        case .invalidSourceHost:
            return "Source host is outside the prototype allowlist."
        case .mismatchedExperimentalFlag:
            return "Experimental flag does not match source mode."
        }
    }
}

public enum BalanceValidator {
    private static let allowedLocalHosts: Set<String> = ["localhost", "127.0.0.1"]
    private static let officialAirIndiaHost = "www.airindia.com"

    public static func validate(rawMessage: Any?) -> Result<ValidatedBalancePayload, ValidationError> {
        guard let root = rawMessage as? [String: Any] else {
            return .failure(.invalidAction)
        }
        guard (root["action"] as? String) == "syncMaharajaBalance" else {
            return .failure(.invalidAction)
        }
        guard let rawPayload = root["payload"] as? [String: Any] else {
            return .failure(.missingPayload)
        }
        guard (rawPayload["providerId"] as? String) == "air-india" else {
            return .failure(.invalidProvider)
        }
        guard (rawPayload["programName"] as? String) == "Air India Maharaja Club" else {
            return .failure(.invalidProgramName)
        }
        guard (rawPayload["unit"] as? String) == "points" else {
            return .failure(.invalidUnit)
        }
        guard let balance = parseStrictInteger(rawPayload["balance"]),
              balance >= PrototypeWalletConfig.minPoints,
              balance <= PrototypeWalletConfig.maxPoints else {
            return .failure(.invalidBalance)
        }
        guard let modeString = rawPayload["sourceMode"] as? String,
              let sourceMode = BalanceSourceMode(rawValue: modeString) else {
            return .failure(.invalidSourceMode)
        }
        guard let sourceHost = (rawPayload["sourceHost"] as? String)?.lowercased(),
              !sourceHost.isEmpty else {
            return .failure(.invalidSourceHost)
        }
        guard let experimental = rawPayload["experimental"] as? Bool else {
            return .failure(.mismatchedExperimentalFlag)
        }

        switch sourceMode {
        case .syntheticFixture:
            guard allowedLocalHosts.contains(sourceHost) else {
                return .failure(.invalidSourceHost)
            }
            guard experimental == false else {
                return .failure(.mismatchedExperimentalFlag)
            }
        case .officialAirIndiaExperimental:
            guard sourceHost == officialAirIndiaHost else {
                return .failure(.invalidSourceHost)
            }
            guard experimental == true else {
                return .failure(.mismatchedExperimentalFlag)
            }
        }

        let adapterStatus = sourceMode.isExperimental
            ? "experimental-unverified-live"
            : "verified-local-fixture"

        let capturedAt = (rawPayload["capturedAt"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
        let effectiveCapturedAt = (capturedAt?.isEmpty == false)
            ? capturedAt!
            : ISO8601DateFormatter().string(from: Date())

        return .success(
            ValidatedBalancePayload(
                providerId: "air-india",
                programName: "Air India Maharaja Club",
                balance: balance,
                unit: "points",
                sourceMode: sourceMode,
                sourceHost: sourceHost,
                experimental: experimental,
                adapterStatus: adapterStatus,
                capturedAt: effectiveCapturedAt
            )
        )
    }

    private static func parseStrictInteger(_ raw: Any?) -> Int? {
        guard let raw else { return nil }
        if let number = raw as? NSNumber {
            // Reject booleans bridged as NSNumber (0/1).
            if CFGetTypeID(number) == CFBooleanGetTypeID() {
                return nil
            }
            let doubleValue = number.doubleValue
            guard doubleValue.isFinite else { return nil }
            if doubleValue < Double(PrototypeWalletConfig.minPoints) || doubleValue > Double(PrototypeWalletConfig.maxPoints) {
                return nil
            }
            if floor(doubleValue) != doubleValue {
                return nil
            }
            return number.intValue
        }
        return nil
    }
}

public final class PrototypeWalletStore: @unchecked Sendable {
    public static let shared = PrototypeWalletStore()

    private let userDefaults: UserDefaults?
    private let postDarwinNotification: Bool

    public var isSharedContainerAvailable: Bool {
        userDefaults != nil
    }

    public init(
        suiteName: String = PrototypeWalletConfig.appGroupIdentifier,
        postDarwinNotification: Bool = true
    ) {
        self.userDefaults = UserDefaults(suiteName: suiteName)
        self.postDarwinNotification = postDarwinNotification
    }

    public init(userDefaults: UserDefaults, postDarwinNotification: Bool = false) {
        self.userDefaults = userDefaults
        self.postDarwinNotification = postDarwinNotification
    }

    public func loadSnapshot() -> PrototypeWalletSnapshot {
        guard let userDefaults,
              let data = userDefaults.data(forKey: PrototypeWalletConfig.snapshotStorageKey),
              let decoded = try? JSONDecoder().decode(PrototypeWalletSnapshot.self, from: data) else {
            return PrototypeWalletSnapshot()
        }
        return decoded
    }

    @discardableResult
    public func recordValidatedBalance(
        _ payload: ValidatedBalancePayload,
        deliveredAt: Date = Date()
    ) -> Result<PrototypeWalletSnapshot, Error> {
        guard let userDefaults else {
            return .failure(NSError(
                domain: "LibreMilesPrototypeStore",
                code: 1,
                userInfo: [NSLocalizedDescriptionKey: "App Group container unavailable (\(PrototypeWalletConfig.appGroupIdentifier))."]
            ))
        }

        let deliveredAtIso = ISO8601DateFormatter().string(from: deliveredAt)
        var snapshot = loadSnapshot()
        snapshot.currentBalance = payload.balance
        snapshot.unit = payload.unit
        snapshot.programName = payload.programName
        snapshot.sourceMode = payload.sourceMode
        snapshot.sourceHost = payload.sourceHost
        snapshot.experimental = payload.experimental
        snapshot.adapterStatus = payload.adapterStatus
        snapshot.updatedAt = deliveredAtIso

        let event = PrototypeSyncEvent(
            id: UUID().uuidString,
            balance: payload.balance,
            unit: payload.unit,
            sourceMode: payload.sourceMode,
            sourceHost: payload.sourceHost,
            experimental: payload.experimental,
            deliveredAt: deliveredAtIso
        )
        snapshot.events = Array(([event] + snapshot.events).prefix(PrototypeWalletConfig.maxEventHistory))

        do {
            let encoded = try JSONEncoder().encode(snapshot)
            userDefaults.set(encoded, forKey: PrototypeWalletConfig.snapshotStorageKey)
            if postDarwinNotification {
                CFNotificationCenterPostNotification(
                    CFNotificationCenterGetDarwinNotifyCenter(),
                    CFNotificationName(PrototypeWalletConfig.darwinNotificationName as CFString),
                    nil,
                    nil,
                    true
                )
            }
            return .success(snapshot)
        } catch {
            return .failure(error)
        }
    }

    public func clear() {
        guard let userDefaults else { return }
        userDefaults.removeObject(forKey: PrototypeWalletConfig.snapshotStorageKey)
        if postDarwinNotification {
            CFNotificationCenterPostNotification(
                CFNotificationCenterGetDarwinNotifyCenter(),
                CFNotificationName(PrototypeWalletConfig.darwinNotificationName as CFString),
                nil,
                nil,
                true
            )
        }
    }
}
