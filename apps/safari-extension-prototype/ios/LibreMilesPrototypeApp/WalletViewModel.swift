import Combine
import Foundation
import UIKit

@MainActor
final class WalletViewModel: ObservableObject {
    @Published private(set) var snapshot: PrototypeWalletSnapshot = PrototypeWalletSnapshot()
    @Published private(set) var isSharedContainerAvailable: Bool = false
    @Published var fixturePortText: String = "4173"
    @Published var lastActionMessage: String?

    private var foregroundObserver: NSObjectProtocol?
    private var darwinObserverRegistered = false

    init() {
        refresh()
        registerObservers()
    }

    deinit {
        if let foregroundObserver {
            NotificationCenter.default.removeObserver(foregroundObserver)
        }
        if darwinObserverRegistered {
            CFNotificationCenterRemoveObserver(
                CFNotificationCenterGetDarwinNotifyCenter(),
                Unmanaged.passUnretained(self).toOpaque(),
                CFNotificationName(PrototypeWalletConfig.darwinNotificationName as CFString),
                nil
            )
        }
    }

    func refresh() {
        isSharedContainerAvailable = PrototypeWalletStore.shared.isSharedContainerAvailable
        snapshot = PrototypeWalletStore.shared.loadSnapshot()
    }

    func clearWallet() {
        PrototypeWalletStore.shared.clear()
        refresh()
        lastActionMessage = "Cleared prototype wallet storage."
    }

    func openFixtureInSafari() {
        let port = Int(fixturePortText.trimmingCharacters(in: .whitespacesAndNewlines)) ?? 4173
        let clampedPort = (1...65535).contains(port) ? port : 4173
        guard let url = URL(string: "http://localhost:\(clampedPort)/maharaja-club-fixture") else {
            return
        }
        UIApplication.shared.open(url)
    }

    func openOfficialAirIndiaInSafari() {
        guard let url = URL(string: "https://www.airindia.com/in/en/maharaja-club.html") else {
            return
        }
        UIApplication.shared.open(url)
    }

    private func registerObservers() {
        foregroundObserver = NotificationCenter.default.addObserver(
            forName: UIApplication.willEnterForegroundNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            Task { @MainActor [weak self] in
                self?.refresh()
            }
        }

        let center = CFNotificationCenterGetDarwinNotifyCenter()
        let observerPtr = Unmanaged.passUnretained(self).toOpaque()
        CFNotificationCenterAddObserver(
            center,
            observerPtr,
            { _, observer, _, _, _ in
                guard let observer else { return }
                let vm = Unmanaged<WalletViewModel>.fromOpaque(observer).takeUnretainedValue()
                Task { @MainActor in
                    vm.refresh()
                }
            },
            PrototypeWalletConfig.darwinNotificationName as CFString,
            nil,
            .deliverImmediately
        )
        darwinObserverRegistered = true
    }
}
