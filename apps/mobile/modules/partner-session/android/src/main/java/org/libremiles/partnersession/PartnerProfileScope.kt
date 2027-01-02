package org.libremiles.partnersession

internal object PartnerProfileScope {
  val uuid = Regex("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")

  fun matches(name: String, slot: String): Boolean =
    name.startsWith("$slot-") && uuid.matches(name.removePrefix("$slot-"))

  fun retirementCandidates(slot: String, active: String?, listed: List<String>): Set<String> =
    (listed + listOfNotNull(active)).filter { matches(it, slot) }.toSet()

  // Chromium's app-private WebView root uses app_webview (or app_webview_<suffix>).
  // The app doesn't configure a custom base path. Marker loss alone
  // proves nothing: we also need to read the persistent data directories.
  fun canEstablishPristineInventory(
    markerKeys: Set<String>,
    credentialProtected: Array<String>?,
    deviceProtected: Array<String>?,
  ): Boolean =
    markerKeys.isEmpty() && credentialProtected != null && deviceProtected != null &&
      sequenceOf(credentialProtected, deviceProtected).flatMap { it.asSequence() }
        .none { it == "app_webview" || it.startsWith("app_webview_") }

  // The positive snapshot is pinned to this APK installation and consumed before
  // the first profile bind. Unsupported capability alone is never enough.
  fun canConfirmEmptyWithoutInventory(
    multiProfile: Boolean?,
    markers: Map<String, *>,
    pristineKey: String,
    installedAt: Long,
  ): Boolean =
    multiProfile == false && installedAt > 0 &&
      markers.size == 1 && markers[pristineKey] == installedAt
}
