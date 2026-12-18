// Compile with AirIndiaWebsiteData.swift on macOS. Never access the user's default store.
import WebKit

@main
struct AirIndiaSessionTest {
  @MainActor
  static func main() async {
    let store = WKWebsiteDataStore.nonPersistent()
    let cookies = store.httpCookieStore
    let domains = [
      ".airindia.com",
      "www.airindia.com",
      ".goindigo.in",
      "myaccount.goindigo.in",
      "example.org",
      "notairindia.com",
      "airindia.com.example.org",
      "notgoindigo.in",
      "goindigo.in.example.org",
    ]
    for (index, domain) in domains.enumerated() {
      let cookie = HTTPCookie(properties: [
        .name: "test\(index)", .value: "synthetic", .domain: domain, .path: "/"
      ])!
      await cookies.setCookie(cookie)
    }

    let before = await cookies.allCookies()
    precondition(before.count == domains.count)

    // Unknown provider fails closed without clearing anything.
    let unknownCleared = await AirIndiaWebsiteData.clear(providerId: "unknown", in: store)
    precondition(!unknownCleared)
    let afterUnknown = await cookies.allCookies()
    precondition(afterUnknown.count == domains.count)

    // Clear IndiGo only; Air India, unrelated, and lookalike domains remain.
    let indigoCleared = await AirIndiaWebsiteData.clear(providerId: "indigo", in: store)
    precondition(indigoCleared)
    let afterIndiGo = Set((await cookies.allCookies()).map(\.name))
    precondition(afterIndiGo == ["test0", "test1", "test4", "test5", "test6", "test7", "test8"])

    // Clear Air India via legacy helper twice; unrelated and lookalike domains remain.
    for _ in 1...2 {
      let cleared = await AirIndiaWebsiteData.clear(in: store)
      precondition(cleared)
      let remaining = Set((await cookies.allCookies()).map(\.name))
      precondition(remaining == ["test4", "test5", "test6", "test7", "test8"])
    }

    print("Air India and IndiGo cookies cleared cleanly. Unknown provider rejected. Unrelated and lookalike domains preserved.")
  }
}
