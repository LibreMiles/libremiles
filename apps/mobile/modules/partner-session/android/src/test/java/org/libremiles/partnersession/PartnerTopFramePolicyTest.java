package org.libremiles.partnersession;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class PartnerTopFramePolicyTest {
    @Test
    public void allowsOfficialEntryAndHandoffsForEveryProvider() {
        assertTrue(PartnerTopFramePolicy.allows("air-india", "https://www.airindia.com/in/en.html"));
        assertTrue(PartnerTopFramePolicy.allows("indigo", "https://www.goindigo.in"));
        assertTrue(PartnerTopFramePolicy.allows("accor", "https://all.accor.com"));
        assertTrue(PartnerTopFramePolicy.allows("accor", "https://login.accor.com"));
        assertTrue(PartnerTopFramePolicy.allows("accor", "https://authentication.accor.com"));
        assertTrue(PartnerTopFramePolicy.allows("accor", "https://permalink.accor.com"));
        assertTrue(PartnerTopFramePolicy.allows("marriott", "https://www.marriott.com"));
        assertTrue(PartnerTopFramePolicy.allows("qatar-airways", "https://www.qatarairways.com"));
        assertTrue(PartnerTopFramePolicy.allows("singapore-airlines", "https://www.singaporeair.com"));
        assertTrue(PartnerTopFramePolicy.allows("virgin-atlantic", "https://www.virginatlantic.com"));
        assertTrue(PartnerTopFramePolicy.allows("virgin-atlantic", "https://flywith.virginatlantic.com"));
        assertTrue(PartnerTopFramePolicy.allows("virgin-atlantic", "https://identity.virginatlantic.com"));
        assertTrue(PartnerTopFramePolicy.allows("british-airways", "https://www.britishairways.com"));
        assertTrue(PartnerTopFramePolicy.allows("british-airways", "https://accounts.britishairways.com"));
        assertTrue(PartnerTopFramePolicy.allows("emirates", "https://www.emirates.com"));
        assertTrue(PartnerTopFramePolicy.allows("emirates", "https://accounts.emirates.com"));
        assertTrue(PartnerTopFramePolicy.allows("emirates", "https://auth.emirates.com"));
        assertTrue(PartnerTopFramePolicy.allows("emirates", "https://emirates.okta-emea.com:443"));
    }

    @Test
    public void doesNotPromoteChildOnlyOrUnrelatedOriginsToMainDocuments() {
        assertFalse(PartnerTopFramePolicy.allows("indigo", "https://myaccount.goindigo.in"));
        assertFalse(PartnerTopFramePolicy.allows("british-airways", "https://js.hcaptcha.com"));
        assertFalse(PartnerTopFramePolicy.allows("qatar-airways", "https://www.recaptcha.net"));
        assertFalse(PartnerTopFramePolicy.allows("indigo", "https://www.airindia.com"));
        assertFalse(PartnerTopFramePolicy.allows("other", "https://www.airindia.com"));
    }

    @Test
    public void requiresCanonicalHttpsOrigins() {
        assertFalse(PartnerTopFramePolicy.allows("air-india", "http://www.airindia.com"));
        assertFalse(PartnerTopFramePolicy.allows("air-india", "https://www.airindia.com:8443"));
        assertFalse(PartnerTopFramePolicy.allows("air-india", "about:blank"));
        assertFalse(PartnerTopFramePolicy.allows("air-india", null));
    }
}
