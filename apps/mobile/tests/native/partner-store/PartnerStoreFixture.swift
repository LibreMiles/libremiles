import Foundation
import UIKit
import WebKit

struct FixtureError: Error, CustomStringConvertible { let description: String; init(_ why: String) { description = why } }

@MainActor final class Probe: NSObject, WKNavigationDelegate {
  let controller: UIViewController
  let port: Int
  init(_ controller: UIViewController,_ port: Int) { self.controller = controller; self.port = port }
  var waiter: CheckedContinuation<Void,Error>?
  var view: WKWebView?
  func open(_ store: WKWebsiteDataStore) async throws {
    close()
    let config = WKWebViewConfiguration(); config.websiteDataStore = store
    let v = WKWebView(frame: controller.view.bounds, configuration: config)
    view = v; v.navigationDelegate = self; controller.view.addSubview(v)
    let url = URL(string: "http://127.0.0.1:\(port)/fixture")!
    try await withCheckedThrowingContinuation { c in waiter = c; v.load(URLRequest(url: url)) }
    guard (try await js("document.title")) == "Synthetic LibreMiles Store Fixture" else { throw FixtureError("local fixture not visible") }
  }
  func js(_ code: String) async throws -> String {
    guard let v = view else { throw FixtureError("no mounted fixture view") }
    return (try await v.evaluateJavaScript(code) as? String) ?? "<non-string>"
  }
  func marker() async throws -> String { try await js("[(document.cookie.split('; ').find(x=>x.startsWith('lmStage2='))||'').slice(9),localStorage.getItem('lmStage2')||''].join('|')") }
  func write(_ label: String) async throws {
    guard ["A","A2","AS","B","CS","C","CR","LEGACY","PRIVATE"].contains(label) else { throw FixtureError("unknown synthetic label") }
    _ = try await js("document.cookie='lmStage2=\(label); Max-Age=604800; Path=/; SameSite=Lax'; localStorage.setItem('lmStage2','\(label)'); 'ok'")
  }
  func close() { view?.stopLoading(); view?.navigationDelegate = nil; view?.removeFromSuperview(); view = nil }
  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { waiter?.resume(); waiter = nil }
  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { waiter?.resume(throwing:error); waiter=nil }
  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { waiter?.resume(throwing:error); waiter=nil }
}

@main @MainActor final class Fixture: UIResponder, UIApplicationDelegate {
  var window: UIWindow?
  let A = "A0000000-0000-4000-8000-000000000001", B = "B0000000-0000-4000-8000-000000000002", C = "C0000000-0000-4000-8000-000000000003"
  let primary = "air-india", other = "singapore-airlines"
  let registry = PartnerStoreRegistry.shared
  var checks = [String]()
  var phase = ""
  var probe: Probe!
  var resultURL: URL { FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("stage2-\(phase).json") }
  func arg(_ name: String) -> String? { let a = ProcessInfo.processInfo.arguments; guard let i = a.firstIndex(of: name), i+1<a.count else { return nil }; return a[i+1] }
  func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey:Any]? = nil) -> Bool {
    let c = UIViewController(); let w = UIWindow(frame:UIScreen.main.bounds); w.rootViewController=c; w.makeKeyAndVisible(); window=w
    phase = arg("--stage2-phase") ?? "invalid"
    probe = Probe(c,Int(arg("--stage2-port") ?? "") ?? 0)
    Task { @MainActor in
      do {
        trace("started")
        switch phase { case "seed": try await seed(); case "resume": try await resume(); case "recover": try await recover(); default: throw FixtureError("invalid launch phase") }
        try writeResult("PASS", nil)
      } catch { try? writeResult("FAIL", String(describing: error)) }
    }
    return true
  }
  func writeResult(_ status: String,_ issue: String?) throws {
    let obj: [String:Any] = ["phase":phase,"status":status,"checks":checks,"error":issue ?? "","runtime":UIDevice.current.systemVersion,"bundleMinimum":Bundle.main.object(forInfoDictionaryKey:"MinimumOSVersion") as? String ?? ""]
    try JSONSerialization.data(withJSONObject:obj,options:[.prettyPrinted,.sortedKeys]).write(to:resultURL,options:.atomic)
  }
  func trace(_ message: String) {
    let url=resultURL.deletingPathExtension().appendingPathExtension("progress")
    let value=(try? String(contentsOf:url, encoding:.utf8)) ?? ""
    try? (value+"\(Date()) \(message)\n").write(to:url,atomically:true,encoding:.utf8)
  }
  func check(_ condition: Bool,_ description:String) throws { guard condition else { throw FixtureError(description) }; checks.append(description); trace(description) }
  func id(_ owner:String,_ provider:String) throws -> String { try registry.prepare(owner:owner,provider:provider) }
  func resolve(_ binding:String, _ ephemeral:Bool=false) throws -> WKWebsiteDataStore { guard let s = PartnerStoreRegistry.store(for:binding,privateSession:ephemeral) else { throw FixtureError("live binding unexpectedly unavailable") }; return s }
  func named(_ owner:String,_ provider:String) async throws { try await probe.open(resolve(id(owner,provider))) }
  func assertMarker(_ label:String,_ description:String) async throws { try check(try await probe.marker() == "\(label)|\(label)",description) }
  func storeCookie(_ store: WKWebsiteDataStore,_ domain:String,_ value:String) async throws {
    guard let c=HTTPCookie(properties:[.name:"lmStage2Allowlist", .value:value,.domain:domain,.path:"/",.expires:Date().addingTimeInterval(86400)]) else { throw FixtureError("fixture cookie creation") }
    await store.httpCookieStore.setCookie(c)
    try check(await hasCookie(store,domain,value),"set synthetic matching-domain cookie "+value+" in original store")
  }
  func hasCookie(_ store:WKWebsiteDataStore,_ domain:String,_ value:String) async -> Bool {
    await store.httpCookieStore.allCookies().contains { $0.name == "lmStage2Allowlist" && $0.domain.trimmingCharacters(in:CharacterSet(charactersIn:".")) == domain && $0.value == value }
  }
  func seed() async throws {
    try await probe.open(.default()); try await probe.write("LEGACY")
    try await storeCookie(.default(),"airindia.com","LEGACY"); try await storeCookie(.default(),"outside.invalid","CONTROL")
    try await named(A,primary); try await assertMarker("","A did not import legacy default origin cookie or localStorage")
    try await probe.write("A"); try await assertMarker("A","A saved persistent cookie and localStorage")
    try await storeCookie(resolve(id(A,primary)),"airindia.com","A")
    try await named(B,primary); try await assertMarker("","B starts empty on the same origin and provider")
    try await probe.write("B"); try await assertMarker("B","B saved independent cookie and localStorage")
    try await storeCookie(resolve(id(B,primary)),"airindia.com","B")
    try await named(A,primary); try await assertMarker("A","A receives A data after A → B → A")
    try await named(A,other); try await assertMarker("","A second provider starts empty on the same origin"); try await probe.write("AS")
    try await probe.open(resolve(id(A,primary),true)); try await assertMarker("","private retry did not inherit persistent A data")
    try await probe.write("PRIVATE"); try await probe.open(resolve(id(A,primary),true)); try await assertMarker("","next private retry gets a fresh ephemeral store")
    try await named(A,primary); try await assertMarker("A","private retry did not alter A persistent store")
    try await named(C,primary); try await probe.write("C"); try await named(C,other); try await probe.write("CS")
    try check(PartnerStoreRegistry.store(for:UUID().uuidString,privateSession:false) == nil, "unregistered binding refused")
    probe.close()
  }
  func resume() async throws {
    try await named(B,primary); try await assertMarker("B","cold relaunch preserved B cookie and localStorage")
    try await named(A,primary); try await assertMarker("A","cold relaunch preserved A cookie and localStorage")
    try await named(A,other); try await assertMarker("AS","cold relaunch preserved A other provider")
    try await proveLegacySeparate()
    probe.close()
    let old = try id(A,primary)
    try check(try await registry.retire(owner:A,provider:primary),"unlink A first provider physically completed")
    try check(PartnerStoreRegistry.store(for:old,privateSession:false) == nil,"unlink revokes stale binding")
    try check(!((await WKWebsiteDataStore.allDataStoreIdentifiers).contains(UUID(uuidString:old)!)),"WebKit no longer lists unlinked physical store")
    try await named(A,primary); try await assertMarker("","A relink starts empty with fresh store")
    try await probe.write("A2"); try await named(A,other); try await assertMarker("AS","unlink did not touch A other provider")
    try await named(B,primary); try await assertMarker("B","unlink did not touch B same provider")
    probe.close()
    let c1=try id(C,primary), c2=try id(C,other)
    try check(try await registry.retire(owner:C,provider:nil),"confirmed-deletion native entry erased C across two providers")
    let listed=await WKWebsiteDataStore.allDataStoreIdentifiers
    try check(!listed.contains(UUID(uuidString:c1)!) && !listed.contains(UUID(uuidString:c2)!),"both C physical stores gone")
    try check(PartnerStoreRegistry.store(for:c1,privateSession:false) == nil && PartnerStoreRegistry.store(for:c2,privateSession:true) == nil,"both C bindings reject late persistent and private resolves")
    var fenced=false; do { _ = try id(C,primary) } catch { fenced=true }
    try check(fenced,"confirmed deleted C fenced against late prepare in this process")
    try await named(B,primary); try await assertMarker("B","C deletion preserved B same provider")
    try await named(A,primary); try await assertMarker("A2","C deletion preserved A same provider")
    probe.close()
    let nativeStores = await WKWebsiteDataStore.allDataStoreIdentifiers
    // TEST-ONLY simulated crash boundary: disk after logical revocation, before physical WebKit removal.
    // No production files are edited; this is only the disposable fixture app's container.
    let a1=try id(A,primary),a2=try id(A,other)
    try check([a1,a2].allSatisfy { nativeStores.contains(UUID(uuidString:$0)!) },"both pending A physical stores present before interruption")
    UserDefaults.standard.set([a1,a2],forKey:"syntheticPendingA"); _ = UserDefaults.standard.synchronize()
    let dir = try FileManager.default.url(for:.applicationSupportDirectory,in:.userDomainMask,appropriateFor:nil,create:false)
    let url=dir.appendingPathComponent("LibreMilesPartnerStores/index-v1.json")
    var obj = try JSONSerialization.jsonObject(with:Data(contentsOf:url)) as! [String:Any]
    var active=obj["active"] as! [String:String]; var pending=obj["pending"] as! [String:String]
    for opaque in [a1,a2] {
      guard let scope = active.first(where:{ $0.value == opaque })?.key else { throw FixtureError("synthetic recovery seed format changed") }
      active.removeValue(forKey:scope); pending[opaque]=scope
    }
    obj["active"]=active; obj["pending"]=pending; try JSONSerialization.data(withJSONObject:obj).write(to:url,options:.atomic)
    try check(PartnerStoreRegistry.store(for:a1,privateSession:false) == nil,"crash fixture: durable retired binding unusable before physical retry")
  }
  func proveLegacySeparate() async throws {
    // Inject these browser-domain fixtures in this launch. Persistence is asserted
    // separately above using actual WebKit navigation/JS cookies and localStorage.
    let legacyStore=WKWebsiteDataStore.default(), aStore=try resolve(id(A,primary)), bStore=try resolve(id(B,primary))
    try await storeCookie(legacyStore,"airindia.com","LEGACY"); try await storeCookie(legacyStore,"outside.invalid","CONTROL")
    try await storeCookie(aStore,"airindia.com","A"); try await storeCookie(bStore,"airindia.com","B")
    try check(await hasCookie(.default(),"airindia.com","LEGACY"),"legacy allowlisted cookie present immediately before action")
    try check(await hasCookie(try resolve(id(A,primary)),"airindia.com","A"),"A allowlisted cookie present immediately before action")
    try check(await hasCookie(try resolve(id(B,primary)),"airindia.com","B"),"B allowlisted cookie present immediately before action")
    try check(await PartnerWebsiteData.clearLegacyPartnerSignIns(in:.default()),"explicit shared-store action completed")
    try check(!(await hasCookie(.default(),"airindia.com","LEGACY")),"legacy-only action removed allowed partner cookie in default")
    try check(await hasCookie(.default(),"outside.invalid","CONTROL"),"legacy-only action preserved unrelated cookie in default")
    try check(await hasCookie(try resolve(id(A,primary)),"airindia.com","A"),"legacy clear did not remove matching-domain A named cookie")
    try check(await hasCookie(try resolve(id(B,primary)),"airindia.com","B"),"legacy clear did not remove matching-domain B named cookie")
    try await named(A,primary); try await assertMarker("A","legacy clear did not affect A browser-written data")
    try await named(B,primary); try await assertMarker("B","legacy clear did not affect B browser-written data")
  }
  func recover() async throws {
    // This is intentionally the first WebKit operation in this process.
    // Pure ledger checks before it must not allocate WKWebsiteDataStore/WKWebView.
    let ids=UserDefaults.standard.stringArray(forKey:"syntheticPendingA") ?? []
    try check(ids.count == 2,"cold restart after pending A deletion")
    var blocked=false; do { _ = try id(A,primary) } catch { blocked=true }
    try check(blocked,"before retry A cannot reopen retired provider on cold restart")
    try check(try await registry.retry(),"cold pending deletion retry completed without a pre-existing WebView")
    let after=await WKWebsiteDataStore.allDataStoreIdentifiers
    try check(ids.allSatisfy { !after.contains(UUID(uuidString:$0)!) },"retry removed both A physical stores")
    try check(ids.allSatisfy { PartnerStoreRegistry.store(for:$0,privateSession:false) == nil },"stale A bindings still cannot resolve")
    try await named(B,primary); try await assertMarker("B","A cleanup/retry preserved B across process restart")

    try check(try await registry.retry(),"empty recovery retry is idempotent")
    probe.close()

    try check(try await registry.retire(owner:A,provider:primary),"empty target can be verified with another owner's tracked store")
    let b = try id(B,primary)
    let dir = try FileManager.default.url(for:.applicationSupportDirectory,in:.userDomainMask,appropriateFor:nil,create:false)
    try FileManager.default.removeItem(at: dir.appendingPathComponent("LibreMilesPartnerStores/index-v1.json"))
    try check(!(try await registry.retire(owner:A,provider:primary)),"missing index with orphaned WebKit data is not reported cleared")
    try check(!(try await registry.retire(owner:A,provider:nil)),"an empty replacement index does not hide orphaned data during owner erase")
    try check((await WKWebsiteDataStore.allDataStoreIdentifiers).contains(UUID(uuidString:b)!), "unattributed physical store remains untouched")
    try check(PartnerStoreRegistry.store(for:b,privateSession:false) == nil, "unattributed binding cannot be reopened")
  }
}
