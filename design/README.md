# LibreMiles mobile wallet

[Browse all 42 screens](review.html) · [Stitch](https://stitch.google.com/projects/4921499626189983600) · [Preview](screenshots/overview-v2.png)

Compare 21 mobile views in light and dark mode at 390 × 844. The gallery uses local previews. HTML mockups load Inter from Google Fonts.

[Sign in](stitch/light-mobile-signin.html) demonstrates Google sign-in and guest access using sample data. No authentication takes place. The [Google logo](https://developers.google.com/identity/images/g-logo.png) is from Google Identity.

## Connect a rewards account

Open [mobile setup](stitch/light-mobile-install.html), choose Air India and continue to the simulated provider screen. Select **Simulate approval** to preview the update. Try [Sync now](stitch/dark-mobile-enabled.html) for a connected account.

These designs use sample data and do not access accounts. The proposed implementation uses a system authentication session and authorized provider access where available. Opening a website alone does not provide balance data. Offer manual updates for unsupported programs. Validate sign-in, consent, return to app and balance retrieval for each provider on both iOS and Android.

Earlier desktop and extension concepts are archived under `archive/`.

## Artwork

The [aerial photograph](wing.jpg) was generated for LibreMiles. The welcome and linking screens use it through the [shared stylesheet](stitch/flight.css). Keep the design folder together when opening local HTML files. Stitch embeds these assets in the individual screens.

Provider icons in [providers](providers/) are snapshots of website favicons retrieved through Google’s favicon service. The marks belong to their respective providers. They identify the provider, including when a rewards program shares its parent company’s mark.

| Icon | Source domain |
| --- | --- |
| Air India | www.airindia.com |
| IndiGo | www.goindigo.in |
| Marriott | www.marriott.com |
| Singapore Airlines | www.singaporeair.com |
| HDFC Bank | www.hdfcbank.com |
| Axis Bank | www.axisbank.com |
| American Express | www.americanexpress.com |
| Accor | all.accor.com |
| Emirates | www.emirates.com |

Map outlines use [Natural Earth](https://www.naturalearthdata.com/). The HTML exports using Lucide icons include the icon license.
