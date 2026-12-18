import SwiftUI

struct PrototypeWalletView: View {
    @StateObject private var viewModel = WalletViewModel()

    private let heroGradient = LinearGradient(
        colors: [
            Color(red: 9 / 255, green: 41 / 255, blue: 68 / 255),
            Color(red: 17 / 255, green: 60 / 255, blue: 84 / 255),
        ],
        startPoint: .topLeading,
        endPoint: .bottomTrailing
    )

    private let mintAccent = Color(red: 119 / 255, green: 241 / 255, blue: 202 / 255)
    private let tealPrimary = Color(red: 0 / 255, green: 109 / 255, blue: 88 / 255)

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    isolatedPrototypeBanner
                    walletHeroCard
                    launchSafariCard
                    extensionEnablementCard
                    syncHistoryCard
                }
                .padding(16)
            }
            .background(Color(.systemGroupedBackground))
            .navigationTitle("LibreMiles Prototype")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Refresh") {
                        viewModel.refresh()
                    }
                }
            }
        }
    }

    private var isolatedPrototypeBanner: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: "shield.lefthalf.filled")
                .foregroundStyle(tealPrimary)
                .font(.title3)
            VStack(alignment: .leading, spacing: 4) {
                Text("Isolated Safari Sync Prototype")
                    .font(.subheadline.weight(.semibold))
                Text("Bundle ID: \(PrototypeWalletConfig.appBundleIdentifier) — separate from production LibreMiles.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            Spacer()
        }
        .padding(14)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 16))
    }

    private var walletHeroCard: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Text(viewModel.snapshot.programName)
                    .font(.headline)
                    .foregroundStyle(.white)
                Spacer()
                sourcePill
            }

            if let balance = viewModel.snapshot.currentBalance {
                VStack(alignment: .leading, spacing: 4) {
                    Text(balance.formatted(.number.grouping(.automatic)))
                        .font(.system(size: 40, weight: .bold, design: .rounded))
                        .monospacedDigit()
                        .foregroundStyle(.white)
                    Text("Maharaja Points · Automatic Safari Web Extension delivery")
                        .font(.caption)
                        .foregroundStyle(.white.opacity(0.82))
                }
            } else {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Waiting for sync")
                        .font(.title2.weight(.bold))
                        .foregroundStyle(.white)
                    Text("No manual typing or screenshots. Open Safari, sign in, and this wallet updates automatically.")
                        .font(.caption)
                        .foregroundStyle(.white.opacity(0.82))
                }
            }

            if let updatedAt = viewModel.snapshot.updatedAt,
               let sourceHost = viewModel.snapshot.sourceHost {
                HStack {
                    Text("Source: \(sourceHost)")
                    Spacer()
                    Text("Updated \(formattedTime(updatedAt))")
                }
                .font(.caption2)
                .foregroundStyle(mintAccent)
            }
        }
        .padding(20)
        .background(heroGradient, in: RoundedRectangle(cornerRadius: 22))
    }

    @ViewBuilder
    private var sourcePill: some View {
        if let mode = viewModel.snapshot.sourceMode {
            Text(mode.displayBadge)
                .font(.caption2.weight(.bold))
                .padding(.horizontal, 10)
                .padding(.vertical, 5)
                .background(
                    mode.isExperimental
                        ? Color.orange.opacity(0.26)
                        : mintAccent.opacity(0.22),
                    in: Capsule()
                )
                .foregroundStyle(mode.isExperimental ? Color.orange : mintAccent)
        } else {
            Text("Prototype Ready")
                .font(.caption2.weight(.bold))
                .padding(.horizontal, 10)
                .padding(.vertical, 5)
                .background(Color.white.opacity(0.16), in: Capsule())
                .foregroundStyle(.white)
        }
    }

    private var launchSafariCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Test Targets in Safari")
                .font(.headline)

            HStack(spacing: 8) {
                Text("Localhost Port")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                TextField("4173", text: $viewModel.fixturePortText)
                    .keyboardType(.numberPad)
                    .textFieldStyle(.roundedBorder)
                    .frame(width: 84)
                Spacer()
            }

            Button {
                viewModel.openFixtureInSafari()
            } label: {
                Label("Open Localhost Fixture in Safari", systemImage: "safari.fill")
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .tint(tealPrimary)

            Button {
                viewModel.openOfficialAirIndiaInSafari()
            } label: {
                Label("Open Air India (Experimental · Manual Sign-In)", systemImage: "airplane")
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.bordered)

            Text("Experimental Air India adapter reads only visible Maharaja Points on Account Summary after manual sign-in. Never reads Tier Points, passwords, OTPs, cookies, or tokens.")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
        .padding(16)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 18))
    }

    private var extensionEnablementCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text("iPhone Extension Checklist")
                    .font(.headline)
                Spacer()
                Text(viewModel.isSharedContainerAvailable ? "App Group OK" : "App Group Missing")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(viewModel.isSharedContainerAvailable ? tealPrimary : .orange)
            }

            Text("1. Open Settings → Apps → Safari → Extensions (or Settings → Safari → Extensions).")
                .font(.caption)
            Text("2. Enable \"LibreMiles Prototype Sync\".")
                .font(.caption)
            Text("3. Allow access for localhost and www.airindia.com when prompted.")
                .font(.caption)

            if !viewModel.isSharedContainerAvailable {
                Text("Shared App Group (\(PrototypeWalletConfig.appGroupIdentifier)) is unavailable under the current signing profile.")
                    .font(.caption)
                    .foregroundStyle(.orange)
            }
        }
        .padding(16)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 18))
    }

    private var syncHistoryCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("Validated Deliveries")
                    .font(.headline)
                Spacer()
                if !viewModel.snapshot.events.isEmpty {
                    Button("Clear", role: .destructive) {
                        viewModel.clearWallet()
                    }
                    .font(.caption.weight(.semibold))
                }
            }

            if viewModel.snapshot.events.isEmpty {
                Text("No extension deliveries recorded yet.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            } else {
                ForEach(viewModel.snapshot.events) { event in
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("\(event.balance.formatted()) \(event.unit)")
                                .font(.subheadline.weight(.semibold))
                                .monospacedDigit()
                            Text("\(event.sourceMode.displayBadge) · \(event.sourceHost)")
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                        }
                        Spacer()
                        Text(formattedTime(event.deliveredAt))
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                    }
                    .padding(.vertical, 4)
                }
            }

            if let message = viewModel.lastActionMessage {
                Text(message)
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        }
        .padding(16)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 18))
    }

    private func formattedTime(_ isoString: String) -> String {
        let parser = ISO8601DateFormatter()
        guard let date = parser.date(from: isoString) else { return isoString }
        return date.formatted(date: .omitted, time: .shortened)
    }
}
