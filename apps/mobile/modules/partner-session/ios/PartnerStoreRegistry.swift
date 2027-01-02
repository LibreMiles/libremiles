import Foundation
import WebKit

/// Local selector metadata only. WebKit owns the cookies, credentials and site data.
/// The opaque WebKit identifier is never derived from an email or reused after retirement.
@MainActor
@objc(LMPartnerStoreResolver)
final class PartnerStoreRegistry: NSObject {
  static let shared = PartnerStoreRegistry()
  private struct Ledger: Codable {
    var active: [String: UUID] = [:]
    var pending: [String: String] = [:]  // retired UUID string -> exact owner/provider scope
  }
  enum Failure: Error { case invalidScope, retired, invalidRegistry }
  private let fileManager = FileManager.default
  private var deletingOwners = Set<UUID>()
  private var removals: [UUID: Task<Bool, Never>] = [:]
  private lazy var enumerationBootstrap = WKWebsiteDataStore.nonPersistent()

  private func ledgerURL() throws -> URL {
    let parent = try fileManager.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
    var dir = parent.appendingPathComponent("LibreMilesPartnerStores", isDirectory: true)
    try fileManager.createDirectory(at: dir, withIntermediateDirectories: true)
    var attrs = URLResourceValues()
    attrs.isExcludedFromBackup = true
    try dir.setResourceValues(attrs)
    return dir.appendingPathComponent("index-v1.json")
  }

  private func read() throws -> Ledger {
    let url = try ledgerURL()
    do {
      let ledger = try JSONDecoder().decode(Ledger.self, from: Data(contentsOf: url))
      let active = Set(ledger.active.values)
      guard active.count == ledger.active.count,
            ledger.pending.keys.allSatisfy({ UUID(uuidString: $0) != nil }),
            active.isDisjoint(with: ledger.pending.keys.compactMap(UUID.init(uuidString:))) else { throw Failure.invalidRegistry }
      return ledger
    } catch let error as CocoaError where error.code == .fileReadNoSuchFile {
      return Ledger()
    }
  }

  private func save(_ ledger: Ledger) throws {
    try JSONEncoder().encode(ledger).write(to: ledgerURL(), options: [.atomic, .completeFileProtection])
  }

  private func scope(_ owner: String, _ provider: String) throws -> String {
    guard let uid = UUID(uuidString: owner), PartnerWebsiteData.allowedPartnerDomains[provider] != nil else {
      throw Failure.invalidScope
    }
    return uid.uuidString + "/" + provider
  }

  func prepare(owner: String, provider: String) throws -> String {
    let key = try scope(owner, provider)
    guard let uid = UUID(uuidString: owner), !deletingOwners.contains(uid) else { throw Failure.retired }
    var ledger = try read()
    guard !ledger.pending.values.contains(key) else { throw Failure.retired }
    if let id = ledger.active[key] { return id.uuidString }
    let id = UUID()
    ledger.active[key] = id
    try save(ledger) // Do not create a store unless exact ownership is durable first.
    return id.uuidString
  }

  /// Called synchronously from RNCWebViewImpl before allocating WKWebView.
  /// Revalidate the binding here; an async prepare() result can arrive after retirement.
  @objc(storeForBinding:privateSession:)
  static func store(for binding: String, privateSession: Bool) -> WKWebsiteDataStore? {
    guard let id = UUID(uuidString: binding), id != UUID(uuid: (0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0)),
          let ledger = try? shared.read(), ledger.active.values.contains(id) else { return nil }
    return privateSession ? .nonPersistent() : WKWebsiteDataStore(forIdentifier: id)
  }

  func retire(owner: String, provider: String?) async throws -> Bool {
    guard let uid = UUID(uuidString: owner) else { throw Failure.invalidScope }
    let target = try provider.map { try scope(owner, $0) }
    let prefix = uid.uuidString + "/"
    func matches(_ key: String) -> Bool { target.map { $0 == key } ?? key.hasPrefix(prefix) }
    var ledger = try read()
    // Fence stale prepares for a confirmed deleted owner for this process. On restart
    // Auth/recovery owns that fence; no permanent UID tombstone is needed here.
    if target == nil { deletingOwners.insert(uid) }
    for (key, id) in ledger.active where matches(key) {
      ledger.pending[id.uuidString] = key
      ledger.active.removeValue(forKey: key)
    }
    // A failed physical removal cannot resurrect the binding even after process death.
    try save(ledger)
    guard await drain(ledger.pending.filter { matches($0.value) }.keys.compactMap(UUID.init(uuidString:))) else { return false }

    // UUIDs don't encode ownership. If the index was lost or partially
    // restored, don't delete unattributed stores or report a verified erase.
    let remaining = await listedStoreIdentifiers()
    let latest = try read()
    let known = Set(latest.active.values).union(latest.pending.keys.compactMap(UUID.init(uuidString:)))
    return remaining.isSubset(of: known)
      && !latest.active.keys.contains(where: matches)
      && !latest.pending.values.contains(where: matches)
  }

  func retry() async throws -> Bool {
    await drain(try read().pending.keys.compactMap(UUID.init(uuidString:)))
  }

  private func listedStoreIdentifiers() async -> Set<UUID> {
    // On cold launch iOS 26.5 can crash if enumeration is the first
    // WebKit call. Bootstrap on the main actor without touching the default store.
    _ = enumerationBootstrap.isPersistent
    return Set(await WKWebsiteDataStore.allDataStoreIdentifiers)
  }

  private func drain(_ ids: [UUID]) async -> Bool {
    var success = true
    for id in ids {
      let task: Task<Bool, Never>
      if let running = removals[id] { task = running }
      else {
        task = Task { @MainActor in
          defer { self.removals.removeValue(forKey: id) }
          do {
            // If a crash occurred between WebKit deletion and saving, absence is success.
            if await self.listedStoreIdentifiers().contains(id) {
              try await WKWebsiteDataStore.remove(forIdentifier: id)
            }
            var latest = try self.read()
            latest.pending.removeValue(forKey: id.uuidString)
            try self.save(latest)
            return true
          } catch { return false }
        }
        removals[id] = task
      }
      if !(await task.value) { success = false }
    }
    return success
  }
}
