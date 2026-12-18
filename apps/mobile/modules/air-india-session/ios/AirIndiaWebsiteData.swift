import WebKit

@MainActor
enum AirIndiaWebsiteData {
  static func matches(_ domain: String) -> Bool {
    let host = domain.lowercased()
    return host == "airindia.com" || host.hasSuffix(".airindia.com")
  }

  // Use the same app-local data store as the non-incognito Air India WKWebView.
  static func clear(in store: WKWebsiteDataStore) async -> Bool {
    let types = WKWebsiteDataStore.allWebsiteDataTypes()
    let records = await store.dataRecords(ofTypes: types).filter { matches($0.displayName) }
    if !records.isEmpty {
      await store.removeData(ofTypes: types, for: records)
    }
    let cookies = store.httpCookieStore
    for cookie in await cookies.allCookies() where matches(cookie.domain) {
      await cookies.deleteCookie(cookie)
    }
    return await !cookies.allCookies().contains { matches($0.domain) }
  }
}
