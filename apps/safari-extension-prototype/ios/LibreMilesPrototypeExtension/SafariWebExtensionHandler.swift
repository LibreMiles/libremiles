import SafariServices
import os.log

final class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {
    private let logger = Logger(
        subsystem: PrototypeWalletConfig.extensionBundleIdentifier,
        category: "SafariSync"
    )

    func beginRequest(with context: NSExtensionContext) {
        let request = context.inputItems.first as? NSExtensionItem

        let message: Any?
        if #available(iOS 15.0, macOS 11.0, *) {
            message = request?.userInfo?[SFExtensionMessageKey]
        } else {
            message = request?.userInfo?["message"]
        }

        let responsePayload: [String: Any]
        switch BalanceValidator.validate(rawMessage: message) {
        case .success(let validated):
            let writeResult = PrototypeWalletStore.shared.recordValidatedBalance(validated)
            switch writeResult {
            case .success(let snapshot):
                logger.info("Saved a validated balance from \(validated.sourceMode.rawValue, privacy: .public)")
                responsePayload = [
                    "ok": true,
                    "balance": validated.balance,
                    "unit": validated.unit,
                    "sourceMode": validated.sourceMode.rawValue,
                    "experimental": validated.experimental,
                    "deliveredAt": snapshot.updatedAt ?? validated.capturedAt,
                ]
            case .failure(let error):
                logger.error("Failed persisting validated balance: \(error.localizedDescription, privacy: .public)")
                responsePayload = [
                    "ok": false,
                    "error": error.localizedDescription,
                ]
            }
        case .failure(let validationError):
            logger.warning("Rejected Safari extension message: \(validationError.localizedDescription, privacy: .public)")
            responsePayload = [
                "ok": false,
                "error": validationError.localizedDescription,
            ]
        }

        let response = NSExtensionItem()
        if #available(iOS 15.0, macOS 11.0, *) {
            response.userInfo = [SFExtensionMessageKey: responsePayload]
        } else {
            response.userInfo = ["message": responsePayload]
        }

        context.completeRequest(returningItems: [response], completionHandler: nil)
    }
}
