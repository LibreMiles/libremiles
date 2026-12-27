import ExpoModulesCore
import WebKit

public final class PartnerSessionModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PartnerSession")

    AsyncFunction("preparePartnerStore") { (owner: String, provider: String) async throws -> String in
      try await PartnerStoreRegistry.shared.prepare(owner: owner, provider: provider)
    }
    AsyncFunction("clearOwnerPartnerStore") { (owner: String, provider: String) async throws -> Bool in
      try await PartnerStoreRegistry.shared.retire(owner: owner, provider: provider)
    }
    AsyncFunction("clearOwnerPartnerStores") { (owner: String) async throws -> Bool in
      try await PartnerStoreRegistry.shared.retire(owner: owner, provider: nil)
    }
    AsyncFunction("retryRetiredPartnerStores") { () async throws -> Bool in
      try await PartnerStoreRegistry.shared.retry()
    }
    OnCreate { Task { @MainActor in _ = try? await PartnerStoreRegistry.shared.retry() } }
    OnAppEntersForeground { Task { @MainActor in _ = try? await PartnerStoreRegistry.shared.retry() } }

    // Legacy Air India clear kept for backward compatibility.
    AsyncFunction("clear") { () async -> Bool in
      await PartnerWebsiteData.clear(in: .default())
    }

    AsyncFunction("hasPartnerData") { () async -> Bool in
      await PartnerWebsiteData.hasPartnerData(in: .default())
    }

    // Separate, explicit settings action. Never act on isolated profile stores.
    AsyncFunction("clearLegacyPartnerSignIns") { () async -> Bool in
      await PartnerWebsiteData.clearLegacyPartnerSignIns(in: .default())
    }

    // Allowlisted per-provider domain clearing; returns false for unknown providers.
    AsyncFunction("clearProvider") { (providerId: String) async -> Bool in
      await PartnerWebsiteData.clear(providerId: providerId, in: .default())
    }
  }
}
