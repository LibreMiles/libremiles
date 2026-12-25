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

  // Emirates sign-in also uses this exact Okta tenant. Other okta-emea.com tenants stay out of scope.
  static let emiratesOktaHost = "emirates.okta-emea.com"

  static func matches(_ domain: String, root: String = "airindia.com") -> Bool {
    let host = domain.lowercased()
    return host == root || host.hasSuffix("." + root)
  }

  static func matchesProvider(_ domain: String, providerId: String, root: String) -> Bool {
    if matches(domain, root: root) {
      return true
    }
    guard providerId == "emirates" else {
      return false
    }
    let host = domain.lowercased()
    return host == emiratesOktaHost || host == "." + emiratesOktaHost
  }

  // Only a bit crosses the bridge. A leftover record can be from a pilot
  // abandoned before a wallet account was saved, or from another owner.
  static func hasPartnerData(in store: WKWebsiteDataStore) async -> Bool {
    func isPartner(_ domain: String) -> Bool {
      allowedPartnerDomains.contains { matchesProvider(domain, providerId: $0.key, root: $0.value) }
    }
    let records = await store.dataRecords(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes())
    if records.contains(where: { isPartner($0.displayName) }) { return true }
    return await store.httpCookieStore.allCookies().contains(where: { isPartner($0.domain) })
  }

  static func clear(providerId: String, in store: WKWebsiteDataStore) async -> Bool {
    guard let root = allowedPartnerDomains[providerId] else {
      return false
    }
    return await clear(providerId: providerId, rootDomain: root, in: store)
  }

  // Use the same app-local data store as the non-incognito partner WKWebView.
  static func clear(in store: WKWebsiteDataStore) async -> Bool {
    await clear(providerId: "air-india", rootDomain: "airindia.com", in: store)
  }

  private static func clear(providerId: String, rootDomain: String, in store: WKWebsiteDataStore) async -> Bool {
    let types = WKWebsiteDataStore.allWebsiteDataTypes()
    let records = await store.dataRecords(ofTypes: types).filter {
      matchesProvider($0.displayName, providerId: providerId, root: rootDomain)
    }
    if !records.isEmpty {
      await store.removeData(ofTypes: types, for: records)
    }
    let cookies = store.httpCookieStore
    for cookie in await cookies.allCookies() where matchesProvider(cookie.domain, providerId: providerId, root: rootDomain) {
      await cookies.deleteCookie(cookie)
    }
    let recordsRemain = await store.dataRecords(ofTypes: types).contains {
      matchesProvider($0.displayName, providerId: providerId, root: rootDomain)
    }
    let cookiesRemain = await cookies.allCookies().contains {
      matchesProvider($0.domain, providerId: providerId, root: rootDomain)
    }
    return !recordsRemain && !cookiesRemain
  }
}
