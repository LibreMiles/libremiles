import ExpoModulesCore
import WebKit

public final class AirIndiaSessionModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AirIndiaSession")

    AsyncFunction("clear") { () async -> Bool in
      await AirIndiaWebsiteData.clear(in: .default())
    }
  }
}
