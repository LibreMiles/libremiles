package org.libremiles.partnersession;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;

/**
 * Native origin backstop for main documents. Keep these domains aligned with
 * the corresponding JS adapter policies; child-frame exceptions do not apply.
 */
final class PartnerTopFramePolicy {
    private PartnerTopFramePolicy() {}

    static boolean allows(String provider, String url) {
        if (url == null) return false;
        try {
            URI uri = new URI(url);
            if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getRawUserInfo() != null ||
                    (uri.getPort() != -1 && uri.getPort() != 443) || uri.getHost() == null) {
                return false;
            }
            String host = uri.getHost().toLowerCase(Locale.ROOT);
            return switch (provider) {
                case "air-india" -> host.equals("www.airindia.com");
                case "indigo" -> host.equals("www.goindigo.in");
                case "accor" -> domain(host, "accor.com");
                case "marriott" -> domain(host, "marriott.com");
                case "qatar-airways" -> domain(host, "qatarairways.com");
                case "singapore-airlines" -> domain(host, "singaporeair.com");
                case "virgin-atlantic" -> domain(host, "virginatlantic.com");
                case "british-airways" -> domain(host, "britishairways.com");
                case "emirates" -> domain(host, "emirates.com") || host.equals("emirates.okta-emea.com");
                default -> false;
            };
        } catch (URISyntaxException ignored) {
            return false;
        }
    }

    private static boolean domain(String host, String root) {
        return host.equals(root) || host.endsWith("." + root);
    }
}
