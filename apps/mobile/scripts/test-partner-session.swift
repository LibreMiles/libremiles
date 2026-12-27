// Compile with PartnerWebsiteData.swift on macOS. Never access the user's default store.
import WebKit

@main
struct PartnerSessionTest {
  @MainActor
  static func main() async {
    let store = WKWebsiteDataStore.nonPersistent()
    let empty = await PartnerWebsiteData.hasPartnerData(in: store)
    precondition(!empty)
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
      ".qatarairways.com",
      "www.qatarairways.com",
      "evil-qatarairways.com",
      "qatarairways.com.evil.com",
      ".virginatlantic.com",
      "www.virginatlantic.com",
      "identity.virginatlantic.com",
      "evil-virginatlantic.com",
      "virginatlantic.com.evil.com",
      ".emirates.com",
      "www.emirates.com",
      "accounts.emirates.com",
      "evil-emirates.com",
      "emirates.com.evil.com",
      ".britishairways.com",
      "www.britishairways.com",
      "accounts.britishairways.com",
      "evil-britishairways.com",
      "britishairways.com.evil.com",
      "emirates.com",
      "emirates.okta-emea.com",
      ".emirates.okta-emea.com",
      "other-tenant.okta-emea.com",
      "okta-emea.com",
      "emirates.okta-emea.com.example.org",
    ]
    for (index, domain) in domains.enumerated() {
      let cookie = HTTPCookie(properties: [
        .name: "test\(index)", .value: "synthetic", .domain: domain, .path: "/"
      ])!
      await cookies.setCookie(cookie)
    }

    let detected = await PartnerWebsiteData.hasPartnerData(in: store)
    precondition(detected)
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
      "test22", "test23", "test24", "test25",
      "test26", "test27", "test28", "test29", "test30",
      "test31", "test32", "test33", "test34", "test35",
      "test36", "test37", "test38", "test39", "test40",
      "test41", "test42", "test43", "test44", "test45", "test46",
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
        "test22", "test23", "test24", "test25",
        "test26", "test27", "test28", "test29", "test30",
        "test31", "test32", "test33", "test34", "test35",
        "test36", "test37", "test38", "test39", "test40",
        "test41", "test42", "test43", "test44", "test45", "test46",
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
      "test22", "test23", "test24", "test25",
      "test26", "test27", "test28", "test29", "test30",
      "test31", "test32", "test33", "test34", "test35",
      "test36", "test37", "test38", "test39", "test40",
      "test41", "test42", "test43", "test44", "test45", "test46",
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
      "test22", "test23", "test24", "test25",
      "test26", "test27", "test28", "test29", "test30",
      "test31", "test32", "test33", "test34", "test35",
      "test36", "test37", "test38", "test39", "test40",
      "test41", "test42", "test43", "test44", "test45", "test46",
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
      "test22", "test23", "test24", "test25",
      "test26", "test27", "test28", "test29", "test30",
      "test31", "test32", "test33", "test34", "test35",
      "test36", "test37", "test38", "test39", "test40",
      "test41", "test42", "test43", "test44", "test45", "test46",
    ])
    precondition(!afterKrisFlyer.contains("test18"))
    precondition(!afterKrisFlyer.contains("test19"))
    precondition(afterKrisFlyer.contains("test20"))
    precondition(afterKrisFlyer.contains("test21"))

    // Clear Qatar Privilege Club (.qatarairways.com, www.qatarairways.com). Lookalikes and Virgin stay.
    let qatarCleared = await PartnerWebsiteData.clear(providerId: "qatar-airways", in: store)
    precondition(qatarCleared)
    let afterQatar = Set((await cookies.allCookies()).map(\.name))
    precondition(afterQatar == [
      "test4", "test5", "test6", "test7", "test8", "test12", "test13", "test16", "test17",
      "test20", "test21", "test24", "test25",
      "test26", "test27", "test28", "test29", "test30",
      "test31", "test32", "test33", "test34", "test35",
      "test36", "test37", "test38", "test39", "test40",
      "test41", "test42", "test43", "test44", "test45", "test46",
    ])
    precondition(!afterQatar.contains("test22"))
    precondition(!afterQatar.contains("test23"))
    precondition(afterQatar.contains("test24"))
    precondition(afterQatar.contains("test25"))

    // Clear Virgin Atlantic Flying Club, including identity.virginatlantic.com. Lookalikes stay.
    let virginCleared = await PartnerWebsiteData.clear(providerId: "virgin-atlantic", in: store)
    precondition(virginCleared)
    let afterVirgin = Set((await cookies.allCookies()).map(\.name))
    precondition(afterVirgin == [
      "test4", "test5", "test6", "test7", "test8", "test12", "test13", "test16", "test17",
      "test20", "test21", "test24", "test25", "test29", "test30",
      "test31", "test32", "test33", "test34", "test35",
      "test36", "test37", "test38", "test39", "test40",
      "test41", "test42", "test43", "test44", "test45", "test46",
    ])
    precondition(!afterVirgin.contains("test26"))
    precondition(!afterVirgin.contains("test27"))
    precondition(!afterVirgin.contains("test28"))
    precondition(afterVirgin.contains("test29"))
    precondition(afterVirgin.contains("test30"))

    // Clear Emirates Skywards, including emirates.com, accounts.emirates.com, and exact emirates.okta-emea.com.
    // Other Okta tenants, the shared Okta parent, and lookalikes stay.
    let emiratesCleared = await PartnerWebsiteData.clear(providerId: "emirates", in: store)
    precondition(emiratesCleared)
    let afterEmirates = Set((await cookies.allCookies()).map(\.name))
    precondition(afterEmirates == [
      "test4", "test5", "test6", "test7", "test8", "test12", "test13", "test16", "test17",
      "test20", "test21", "test24", "test25", "test29", "test30", "test34", "test35",
      "test36", "test37", "test38", "test39", "test40",
      "test44", "test45", "test46",
    ])
    precondition(!afterEmirates.contains("test31"))
    precondition(!afterEmirates.contains("test32"))
    precondition(!afterEmirates.contains("test33"))
    precondition(!afterEmirates.contains("test41"))
    precondition(!afterEmirates.contains("test42"))
    precondition(!afterEmirates.contains("test43"))
    precondition(afterEmirates.contains("test34"))
    precondition(afterEmirates.contains("test35"))
    precondition(afterEmirates.contains("test44"))
    precondition(afterEmirates.contains("test45"))
    precondition(afterEmirates.contains("test46"))

    // Clear British Airways Club, including accounts.britishairways.com. Lookalikes stay.
    let britishAirwaysCleared = await PartnerWebsiteData.clear(providerId: "british-airways", in: store)
    precondition(britishAirwaysCleared)
    let afterBritishAirways = Set((await cookies.allCookies()).map(\.name))
    precondition(afterBritishAirways == [
      "test4", "test5", "test6", "test7", "test8", "test12", "test13", "test16", "test17",
      "test20", "test21", "test24", "test25", "test29", "test30", "test34", "test35",
      "test39", "test40",
      "test44", "test45", "test46",
    ])
    precondition(!afterBritishAirways.contains("test36"))
    precondition(!afterBritishAirways.contains("test37"))
    precondition(!afterBritishAirways.contains("test38"))
    precondition(afterBritishAirways.contains("test39"))
    precondition(afterBritishAirways.contains("test40"))
    precondition(afterBritishAirways.contains("test44"))
    precondition(afterBritishAirways.contains("test45"))
    precondition(afterBritishAirways.contains("test46"))

    let lookalikesOnly = await PartnerWebsiteData.hasPartnerData(in: store)
    precondition(!lookalikesOnly)
    // Simulate abandoning setup before saving any account; inspecting the store
    // must detect the residual partner domain without removing even one cookie.
    let abandoned = HTTPCookie(properties: [
      .name: "abandoned-signin", .value: "synthetic", .domain: "www.marriott.com", .path: "/",
    ])!
    await cookies.setCookie(abandoned)
    let hasAbandoned = await PartnerWebsiteData.hasPartnerData(in: store)
    let afterInspect = Set((await cookies.allCookies()).map(\.name))
    precondition(hasAbandoned && afterInspect == afterBritishAirways.union(["abandoned-signin"]))

    // Exercise the explicit settings action, with every supported domain + exact
    // Emirates tenant seeded again. A second store must be unaffected.
    let separateStore = WKWebsiteDataStore.nonPersistent()
    await separateStore.httpCookieStore.setCookie(abandoned)
    for domain in PartnerWebsiteData.allowedPartnerDomains.values.sorted() + [PartnerWebsiteData.emiratesOktaHost] {
      let fixture = HTTPCookie(properties: [
        .name: "settings-" + domain, .value: "synthetic", .domain: domain, .path: "/",
      ])!
      await cookies.setCookie(fixture)
    }
    let clearedSharedSignIns = await PartnerWebsiteData.clearLegacyPartnerSignIns(in: store)
    precondition(clearedSharedSignIns)
    let sharedRemaining = Set((await cookies.allCookies()).map(\.name))
    let separateRemaining = Set((await separateStore.httpCookieStore.allCookies()).map(\.name))
    precondition(sharedRemaining == afterBritishAirways)
    precondition(separateRemaining == ["abandoned-signin"])
    print("Explicit legacy clear removed all allowlisted partner cookies, preserved unrelated cookies, and did not touch the separate store.")

    print("Air India, IndiGo, ALL Accor, Marriott Bonvoy, Singapore KrisFlyer, Qatar Privilege Club, Virgin Atlantic, Emirates, and British Airways cookies cleared cleanly. Emirates Okta tenant cookies cleared. Unknown provider rejected. Unrelated, other-tenant, and lookalike domains preserved.")
  }
}
