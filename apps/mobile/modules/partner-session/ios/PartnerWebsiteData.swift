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

  private static func matchesAnyPartner(_ domain: String) -> Bool {
    allowedPartnerDomains.contains { matchesProvider(domain, providerId: $0.key, root: $0.value) }
  }

  // Only a bit crosses the bridge. A leftover record can be from a pilot
  // abandoned before a wallet account was saved, or from another owner.
  static func hasPartnerData(in store: WKWebsiteDataStore) async -> Bool {
    await hasMatchingData(in: store, matching: matchesAnyPartner)
  }

  // This is for the explicit shared-store settings action, not account deletion.
  // The native entry point supplies only the app's legacy default store.
  static func clearLegacyPartnerSignIns(in store: WKWebsiteDataStore) async -> Bool {
    await clearMatchingData(in: store, matching: matchesAnyPartner)
  }

  static func clear(providerId: String, in store: WKWebsiteDataStore) async -> Bool {
    guard let root = allowedPartnerDomains[providerId] else {
      return false
    }
    return await clearMatchingData(in: store) {
      matchesProvider($0, providerId: providerId, root: root)
    }
  }

  // Use the same app-local data store as the non-incognito partner WKWebView.
  static func clear(in store: WKWebsiteDataStore) async -> Bool {
    await clear(providerId: "air-india", in: store)
  }

  private static func hasMatchingData(in store: WKWebsiteDataStore, matching: (String) -> Bool) async -> Bool {
    let records = await store.dataRecords(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes())
    if records.contains(where: { matching($0.displayName) }) { return true }
    return await store.httpCookieStore.allCookies().contains(where: { matching($0.domain) })
  }

  private static func clearMatchingData(in store: WKWebsiteDataStore, matching: (String) -> Bool) async -> Bool {
    let types = WKWebsiteDataStore.allWebsiteDataTypes()
    let records = await store.dataRecords(ofTypes: types).filter { matching($0.displayName) }
    if !records.isEmpty {
      await store.removeData(ofTypes: types, for: records)
    }
    let cookies = store.httpCookieStore
    for cookie in await cookies.allCookies() where matching(cookie.domain) {
      await cookies.deleteCookie(cookie)
    }
    return !(await hasMatchingData(in: store, matching: matching))
  }
}
