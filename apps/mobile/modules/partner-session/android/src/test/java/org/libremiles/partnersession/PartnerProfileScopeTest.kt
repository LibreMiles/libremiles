package org.libremiles.partnersession

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PartnerProfileScopeTest {
  private val owner = "00000000-0000-4000-8000-000000000001"
  private val otherOwner = "00000000-0000-4000-8000-000000000002"
  private val generation = "00000000-0000-4000-8000-000000000003"
  private val slot = "libremiles-$owner-air-india"
  private val orphan = "$slot-$generation"

  @Test fun missingMarkerStillSelectsOnlyExactSlotGenerations() {
    assertEquals(
      setOf(orphan),
      PartnerProfileScope.retirementCandidates(slot, null, listOf(
        orphan,
        "libremiles-$otherOwner-air-india-$generation",
        "libremiles-$owner-accor-$generation",
        "$slot-extra-$generation",
        "$orphan-extra",
        "$slot-unknown",
        "Default",
      )),
    )
  }

  @Test fun recordedActiveProfileIsRetiredEvenIfNotListed() {
    assertEquals(setOf(orphan), PartnerProfileScope.retirementCandidates(slot, orphan, emptyList()))
  }

  @Test fun manualOnlyWithNoWebViewRootOrMarkersNeedsNoProfileRemoval() {
    assertTrue(PartnerProfileScope.canEstablishPristineInventory(
      emptySet(), arrayOf("files", "shared_prefs", "databases"), emptyArray(),
    ))
  }

  @Test fun missingRegistryCannotProveAbsenceWhenAnyWebViewRootExists() {
    assertFalse(PartnerProfileScope.canEstablishPristineInventory(
      emptySet(), arrayOf("app_webview"), emptyArray(),
    ))
    assertFalse(PartnerProfileScope.canEstablishPristineInventory(
      emptySet(), emptyArray(), arrayOf("app_webview_separate"),
    ))
  }

  @Test fun priorUsageOrUnreadableInventoryKeepsCleanupUnconfirmed() {
    assertFalse(PartnerProfileScope.canEstablishPristineInventory(
      setOf("active:$slot"), emptyArray(), emptyArray(),
    ))
    assertFalse(PartnerProfileScope.canEstablishPristineInventory(
      setOf("retired:$orphan"), emptyArray(), emptyArray(),
    ))
    assertFalse(PartnerProfileScope.canEstablishPristineInventory(
      emptySet(), null, emptyArray(),
    ))
    assertFalse(PartnerProfileScope.canEstablishPristineInventory(
      emptySet(), emptyArray(), null,
    ))
  }

  @Test fun manualCleanupRequiresPositiveProofForThisInstallation() {
    val proof = "pristine-install-v1"
    val installedAt = 1000L
    val pristine = mapOf(proof to installedAt)
    assertTrue(PartnerProfileScope.canConfirmEmptyWithoutInventory(false, pristine, proof, installedAt))
    assertFalse(PartnerProfileScope.canConfirmEmptyWithoutInventory(false, emptyMap<String, Long>(), proof, installedAt))
    assertFalse(PartnerProfileScope.canConfirmEmptyWithoutInventory(null, pristine, proof, installedAt))
    assertFalse(PartnerProfileScope.canConfirmEmptyWithoutInventory(true, pristine, proof, installedAt))
    assertFalse(PartnerProfileScope.canConfirmEmptyWithoutInventory(false, pristine, proof, installedAt + 1))
    assertFalse(PartnerProfileScope.canConfirmEmptyWithoutInventory(
      false, pristine + ("active:$slot" to orphan), proof, installedAt,
    ))
  }
}
