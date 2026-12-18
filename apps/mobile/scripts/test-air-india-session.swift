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
      ".accor.com",
      "all.accor.com",
      "login.accor.com",
      "evil-accor.com",
      "accor.com.evil.com",
      ".marriott.com",
      "www.marriott.com",
      "evil-marriott.com",
      "marriott.com.evil.com",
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

    // Clear IndiGo only; Air India, Accor, Marriott, unrelated, and lookalike domains remain.
    let indigoCleared = await AirIndiaWebsiteData.clear(providerId: "indigo", in: store)
    precondition(indigoCleared)
    let afterIndiGo = Set((await cookies.allCookies()).map(\.name))
    precondition(afterIndiGo == [
      "test0", "test1", "test4", "test5", "test6", "test7", "test8",
      "test9", "test10", "test11", "test12", "test13",
      "test14", "test15", "test16", "test17",
    ])

    // Clear Air India via legacy helper twice; unrelated, Accor, Marriott, and lookalike domains remain.
    for _ in 1...2 {
      let cleared = await AirIndiaWebsiteData.clear(in: store)
      precondition(cleared)
      let remaining = Set((await cookies.allCookies()).map(\.name))
      precondition(remaining == [
        "test4", "test5", "test6", "test7", "test8",
        "test9", "test10", "test11", "test12", "test13",
        "test14", "test15", "test16", "test17",
      ])
    }

    // Clear ALL Accor (accor.com, all.accor.com, login.accor.com). Lookalikes and Marriott stay.
    let accorCleared = await AirIndiaWebsiteData.clear(providerId: "accor", in: store)
    precondition(accorCleared)
    let afterAccor = Set((await cookies.allCookies()).map(\.name))
    precondition(afterAccor == [
      "test4", "test5", "test6", "test7", "test8", "test12", "test13",
      "test14", "test15", "test16", "test17",
    ])
    precondition(!afterAccor.contains("test9"))
    precondition(!afterAccor.contains("test10"))
    precondition(!afterAccor.contains("test11"))

    // Clear Marriott Bonvoy (.marriott.com, www.marriott.com). Lookalikes stay.
    let marriottCleared = await AirIndiaWebsiteData.clear(providerId: "marriott", in: store)
    precondition(marriottCleared)
    let afterMarriott = Set((await cookies.allCookies()).map(\.name))
    precondition(afterMarriott == ["test4", "test5", "test6", "test7", "test8", "test12", "test13", "test16", "test17"])
    precondition(!afterMarriott.contains("test14"))
    precondition(!afterMarriott.contains("test15"))
    precondition(afterMarriott.contains("test16"))
    precondition(afterMarriott.contains("test17"))

    print("Air India, IndiGo, ALL Accor, and Marriott Bonvoy cookies cleared cleanly. Unknown provider rejected. Unrelated and lookalike domains preserved.")
  }
}
