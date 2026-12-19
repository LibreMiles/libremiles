# LibreMiles design reference

[Compare 32 views in two themes](review.html) · [Wallet flows](wallet-flows.html) · [Stitch](https://stitch.google.com/projects/4921499626189983600) · [Implementation notes](../docs/mobile.md)

Open the HTML files in a browser. The [sign-in demo](stitch/light-mobile-signin.html) opens a sample wallet. The [connection demo](stitch/dark-mobile-install.html) uses Air India for a simulated approval. No real provider is contacted. Some views load Inter from Google Fonts.

## Design direction

Use the approved [smooth wallet](brand/libremiles-selected.png) and its [transparent adaptation](brand/libremiles-selected-cutout.png). Keep the brand over the hero background with no separating bar. Use tabular figures for balances and retain provider units and marks. The [portfolio](stitch/light-mobile-portfolio.html) and [first run](stitch/dark-mobile-first-run.html) illustrate the populated and empty states.

The [shared travel styles](stitch/flight.css) supply the wallet palette. The [flow styles](stitch/flows.css) and [feed styles](stitch/feed.css) contain local variations. Use the following starting values for the app and reconcile variations against the relevant screen.

| Role | Light | Dark |
| --- | --- | --- |
| Background | #EDF1F5 | #080D14 |
| Surface | #FFFFFF | #151E29 |
| Primary text | #111D29 | #F2F7FC |
| Secondary text | #536475 | #B1BFD0 |
| Accent | #006D58 | #77F1CA |
| Accent surface | #DEF5ED | #113D37 |

## Stitch snapshot

The [screen index](screens.js) maps each view to two Stitch screen IDs and the SHA-256 digest of each standalone HTML export. The gallery reads this file directly. Each frame has a local HTML file and one PNG. [Wallet flows](wallet-flows.html) is a separate interactive prototype. Local navigation and timers live in [demo.js](stitch/demo.js) and stay out of standalone Stitch frames.

From the repository root, run the following offline check with Python 3.9 or newer.

```sh
python3 design/stitch_preview.py --check
```

This compares local exports to the saved hashes. It does not query Stitch. For a fresh sync, compare the live project inventory by screen ID and download changed HTML with the Stitch connector. Preserve local interactions, reuse shared CSS and provider assets, and check both appearances. Update the index using the actual downloaded HTML hashes after confirming the intended changes. When adding a view, add both themes under the same key. To inspect the standalone markup, run `python3 design/stitch_preview.py design/stitch/light-mobile-portfolio.html`.

## Browser checks

The tools run under Node with Chrome installed. Install them in the design folder. Render only when the visual references change. Screenshots use a 390 × 844 viewport. Scrollable views can extend beyond the capture.

```sh
npm --prefix design ci
npm --prefix design run render
npm --prefix design test
```

## Artwork

[Icon preview](brand/icons/preview.png) · [Expo resources](brand/icons/expo/) · [UI vectors](brand/icons/ui/)

The selected originals and the runtime assets live in this folder. The dark iOS icon can also be used as the transparent splash artwork. Rebuild additional native and web sizes with `npm --prefix design run icons`. These release files go to the ignored `design/brand/dist/` directory. On macOS run `iconutil -c icns design/brand/dist/desktop/LibreMiles.iconset` to add the Mac package. Open `design/brand/dist/index.html` to browse the release. When changing the brand, copy the updated runtime assets into their corresponding paths under `brand/icons/` and confirm the change in Stitch.

The [aerial photograph](wing.jpg) was generated for LibreMiles. The [Google mark](providers/google.png) comes from [Google Identity](https://developers.google.com/identity/images/g-logo.png).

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
| Qatar Airways | www.qatarairways.com |
| Virgin Atlantic | www.virginatlantic.com |

Map outlines use [Natural Earth](https://www.naturalearthdata.com/). The HTML exports using Lucide icons include the icon license.
