package org.libremiles.partnersession

internal object PartnerProfileScope {
  val uuid = Regex("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")

  fun matches(name: String, slot: String): Boolean =
    name.startsWith("$slot-") && uuid.matches(name.removePrefix("$slot-"))

  fun retirementCandidates(slot: String, active: String?, listed: List<String>): Set<String> =
    (listed + listOfNotNull(active)).filter { matches(it, slot) }.toSet()
}
