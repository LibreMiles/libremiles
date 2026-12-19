// Compile with PartnerWebsiteData.swift on macOS. Never access the user's default store.
import WebKit

@main
struct PartnerSessionTest {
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
      ".singaporeair.com",
      "www.singaporeair.com",
      "evil-singaporeair.com",
      "singaporeair.com.evil.com",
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
    let unknownCleared = await PartnerWebsiteData.clear(providerId: "unknown", in: store)
    precondition(!unknownCleared)
    let afterUnknown = await cookies.allCookies()
    precondition(afterUnknown.count == domains.count)

    // Clear IndiGo only; Air India, Accor, Marriott, KrisFlyer, unrelated, and lookalike domains remain.
    let indigoCleared = await PartnerWebsiteData.clear(providerId: "indigo", in: store)
    precondition(indigoCleared)
    let afterIndiGo = Set((await cookies.allCookies()).map(\.name))
    precondition(afterIndiGo == [
      "test0", "test1", "test4", "test5", "test6", "test7", "test8",
      "test9", "test10", "test11", "test12", "test13",
      "test14", "test15", "test16", "test17",
      "test18", "test19", "test20", "test21",
    ])

    // Clear Air India via legacy helper twice; unrelated, Accor, Marriott, KrisFlyer, and lookalike domains remain.
    for _ in 1...2 {
      let cleared = await PartnerWebsiteData.clear(in: store)
      precondition(cleared)
      let remaining = Set((await cookies.allCookies()).map(\.name))
      precondition(remaining == [
        "test4", "test5", "test6", "test7", "test8",
        "test9", "test10", "test11", "test12", "test13",
        "test14", "test15", "test16", "test17",
        "test18", "test19", "test20", "test21",
      ])
    }

    // Clear ALL Accor (accor.com, all.accor.com, login.accor.com). Lookalikes, Marriott, and KrisFlyer stay.
    let accorCleared = await PartnerWebsiteData.clear(providerId: "accor", in: store)
    precondition(accorCleared)
    let afterAccor = Set((await cookies.allCookies()).map(\.name))
    precondition(afterAccor == [
      "test4", "test5", "test6", "test7", "test8", "test12", "test13",
      "test14", "test15", "test16", "test17",
      "test18", "test19", "test20", "test21",
    ])
    precondition(!afterAccor.contains("test9"))
    precondition(!afterAccor.contains("test10"))
    precondition(!afterAccor.contains("test11"))

    // Clear Marriott Bonvoy (.marriott.com, www.marriott.com). Lookalikes and KrisFlyer stay.
    let marriottCleared = await PartnerWebsiteData.clear(providerId: "marriott", in: store)
    precondition(marriottCleared)
    let afterMarriott = Set((await cookies.allCookies()).map(\.name))
    precondition(afterMarriott == [
      "test4", "test5", "test6", "test7", "test8", "test12", "test13", "test16", "test17",
      "test18", "test19", "test20", "test21",
    ])
    precondition(!afterMarriott.contains("test14"))
    precondition(!afterMarriott.contains("test15"))
    precondition(afterMarriott.contains("test16"))
    precondition(afterMarriott.contains("test17"))

    // Clear Singapore KrisFlyer (.singaporeair.com, www.singaporeair.com). Lookalikes stay.
    let krisflyerCleared = await PartnerWebsiteData.clear(providerId: "singapore-airlines", in: store)
    precondition(krisflyerCleared)
    let afterKrisFlyer = Set((await cookies.allCookies()).map(\.name))
    precondition(afterKrisFlyer == [
      "test4", "test5", "test6", "test7", "test8", "test12", "test13", "test16", "test17",
      "test20", "test21",
    ])
    precondition(!afterKrisFlyer.contains("test18"))
    precondition(!afterKrisFlyer.contains("test19"))
    precondition(afterKrisFlyer.contains("test20"))
    precondition(afterKrisFlyer.contains("test21"))

    print("Air India, IndiGo, ALL Accor, Marriott Bonvoy, and Singapore KrisFlyer cookies cleared cleanly. Unknown provider rejected. Unrelated and lookalike domains preserved.")
  }
}
