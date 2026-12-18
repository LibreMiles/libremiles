// Compile with AirIndiaWebsiteData.swift on macOS. Never access the user's default store.
import WebKit

@main
struct AirIndiaSessionTest {
  @MainActor
  static func main() async {
    let store = WKWebsiteDataStore.nonPersistent()
    let cookies = store.httpCookieStore
    let domains = [".airindia.com", "www.airindia.com", "example.org", "notairindia.com", "airindia.com.example.org"]
    for (index, domain) in domains.enumerated() {
      let cookie = HTTPCookie(properties: [
        .name: "test\(index)", .value: "synthetic", .domain: domain, .path: "/"
      ])!
      await cookies.setCookie(cookie)
    }
    let before = await cookies.allCookies()
    precondition(before.count == domains.count)
    for _ in 1...2 {
      let cleared = await AirIndiaWebsiteData.clear(in: store)
      precondition(cleared)
      let remaining = await cookies.allCookies()
      precondition(Set(remaining.map(\.name)) == ["test2", "test3", "test4"])
    }
    print("Air India cookies cleared twice. Unrelated and lookalike domains preserved.")
  }
}
