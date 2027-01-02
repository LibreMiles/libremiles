package org.libremiles.partnersession

import org.junit.Assert.assertEquals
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
}
