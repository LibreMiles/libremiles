import ExpoModulesCore
import WebKit

public final class AirIndiaSessionModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AirIndiaSession")

    // Legacy Air India clear kept for backward compatibility.
    AsyncFunction("clear") { () async -> Bool in
      await AirIndiaWebsiteData.clear(in: .default())
    }

    // Allowlisted per-provider domain clearing; returns false for unknown providers.
    AsyncFunction("clearProvider") { (providerId: String) async -> Bool in
      await AirIndiaWebsiteData.clear(providerId: providerId, in: .default())
    }
  }
}
