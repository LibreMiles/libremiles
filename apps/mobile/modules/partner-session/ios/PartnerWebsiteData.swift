import WebKit

@MainActor
enum PartnerWebsiteData {
  // Explicit allowlist mapping canonical ProviderId values to exact root domains.
  static let allowedPartnerDomains: [String: String] = [
    "air-india": "airindia.com",
    "indigo": "goindigo.in",
    "accor": "accor.com",
    "marriott": "marriott.com",
    "singapore-airlines": "singaporeair.com",
    "qatar-airways": "qatarairways.com",
    "virgin-atlantic": "virginatlantic.com",
    "emirates": "emirates.com",
    "british-airways": "britishairways.com",
  ]

  static func matches(_ domain: String, root: String = "airindia.com") -> Bool {
    let host = domain.lowercased()
    return host == root || host.hasSuffix("." + root)
  }

  static func clear(providerId: String, in store: WKWebsiteDataStore) async -> Bool {
    guard let root = allowedPartnerDomains[providerId] else {
      return false
    }
    return await clear(rootDomain: root, in: store)
  }

  // Use the same app-local data store as the non-incognito partner WKWebView.
  static func clear(in store: WKWebsiteDataStore) async -> Bool {
    await clear(rootDomain: "airindia.com", in: store)
  }

  private static func clear(rootDomain: String, in store: WKWebsiteDataStore) async -> Bool {
    let types = WKWebsiteDataStore.allWebsiteDataTypes()
    let records = await store.dataRecords(ofTypes: types).filter { matches($0.displayName, root: rootDomain) }
    if !records.isEmpty {
      await store.removeData(ofTypes: types, for: records)
    }
    let cookies = store.httpCookieStore
    for cookie in await cookies.allCookies() where matches(cookie.domain, root: rootDomain) {
      await cookies.deleteCookie(cookie)
    }
    return await !cookies.allCookies().contains { matches($0.domain, root: rootDomain) }
  }
}
