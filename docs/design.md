# Design references

**Implemented** as offline references. These files document the interface. They are not the production app. Prototypes use example balances and simulated sign-in. No real provider is contacted.

[Compare 36 views in two themes](../design/review.html) · [Wallet flows](../design/wallet-flows.html) · [Stitch](https://stitch.google.com/projects/4921499626189983600) · [Mobile](mobile.md) · [Icon library](design-icons.md)

Open the HTML files in a browser. The [sign-in demo](../design/stitch/light-mobile-signin.html) opens a sample wallet. The [connection demo](../design/stitch/dark-mobile-install.html) uses Air India for a simulated approval. Some views load Inter from Google Fonts.

```mermaid
flowchart TD
    Current["Capture the running app"] --> Index["Update screens.js hashes"]
    Concept["Edit a Stitch concept"] --> Index
    Index --> Check["python3 design/stitch_preview.py --check"]
    Check --> Gallery["design/review.html"]
    Check -->|Hash mismatch| Fix["Restore the intended export"]
    classDef hold stroke-width:1.5px
    classDef public stroke-width:1.5px
    classDef ok stroke-width:1.5px
    classDef bad stroke-width:1.5px
    class Current hold
    class Concept,Gallery public
    class Check ok
    class Fix bad
```

Keep **Current** native captures separate from editable concepts. Label current frames with platform, app revision, and guest or test context. Use guest or synthetic data only.

## Design direction

Use the approved [smooth wallet](../design/brand/libremiles-selected.png) and its [transparent adaptation](../design/brand/libremiles-selected-cutout.png). Keep the brand over the hero background with no separating bar. Use tabular figures for balances and retain provider units and marks. The [portfolio](../design/stitch/light-mobile-portfolio.html) and [first run](../design/stitch/dark-mobile-first-run.html) illustrate the populated and empty states.

The [shared travel styles](../design/stitch/flight.css) supply the wallet palette. The [flow styles](../design/stitch/flows.css) and [feed styles](../design/stitch/feed.css) contain local variations. Use the following starting values for the app and reconcile variations against the relevant screen.

| Role | Light | Dark |
| --- | --- | --- |
| Background | `#EDF1F5` | `#080D14` |
| Surface | `#FFFFFF` | `#151E29` |
| Primary text | `#111D29` | `#F2F7FC` |
| Secondary text | `#536475` | `#B1BFD0` |
| Accent | `#006D58` | `#77F1CA` |
| Accent surface | `#DEF5ED` | `#113D37` |

## Stitch snapshot

The [screen index](../design/screens.js) maps each view to two Stitch canvas IDs and SHA-256 digests. For editable Stitch frames, the digest covers the standalone HTML export. For native captures, it covers the local HTML wrapper with the original PNG embedded; Stitch displays the same uploaded PNG as an image frame. The gallery reads this file directly. Each frame has a local HTML file and one PNG. [Wallet flows](../design/wallet-flows.html) is a separate interactive prototype. Local navigation and timers live in [demo.js](../design/stitch/demo.js) and stay out of standalone Stitch frames.

From the repository root, run the following offline check with Python 3.9 or newer.

```sh
python3 design/stitch_preview.py --check
```

This compares local exports to the saved hashes. It does not query Stitch. For a fresh sync of editable frames, compare the live project inventory by screen ID and download changed HTML with the Stitch connector. Image references must be checked on the canvas by their frame IDs and asset filenames. Preserve local interactions, reuse shared CSS and provider assets, and check both appearances. Update the index using the actual downloaded HTML hashes after confirming the intended changes. When adding a view, add both themes under the same key. To inspect the standalone markup, run `python3 design/stitch_preview.py design/stitch/light-mobile-portfolio.html`.

Follow the [Stitch design skill](../.agents/skills/libremiles-stitch-design/SKILL.md) when creating or syncing frames.

## Current Feed on iOS

Open **Feed · Current iOS guest** in the [design gallery](../design/review.html), or find the **Current · Guest** frames in the [Stitch reader lane](https://stitch.google.com/projects/4921499626189983600). These are screenshots of the running app, captured on an iPhone 17 simulator (iOS 26.5) from app revision `233ac1a` on `feat/feed-search-thumbnail-catalog`. The frames are static references, not interactive prototypes.

| State | What to check |
| --- | --- |
| Guest Latest | The lowered sheet shows the featured story; search and Filter are still visible. |
| Guest For You | The raised sheet exposes the list and a sample Wallet match. |
| Guest Search & filters | Filter reveals inline pills below search; Hotels narrows the results. |
| Guest article | Opening the lead story shows the same guest badge and clearly illustrative offer copy. |

To refresh the captures, launch normally, choose **Explore as guest → Feed**, and capture each state in light and dark mode. Do not use signed-in or customer data. Keep the full native viewport, scale the captures to 402 px wide without cropping, and upload the PNGs unchanged to Stitch. Record the image frame IDs and uploaded filenames in [the index](../design/screens.js). The local standalone HTML is only a wrapper for the same image; use its saved hash to verify the local export. `npm run render` skips the native captures so it cannot overwrite them.

The other Feed frames cover design concepts. The guest captures do not represent signed-in Feed, publishing, contributor submission, Saved, notifications, or offline behavior.

## Browser checks

The tools run under Node with Chrome installed. Install them in the design folder. Keep design tooling separate from application dependencies. Render only when the visual references change. Screenshots use a 390 × 844 viewport. Scrollable views can extend beyond the capture.

```sh
npm --prefix design ci
npm --prefix design run render
npm --prefix design test
```

The [design workflow](../.github/workflows/design.yml) runs `npm test` in `design/` on relevant pull requests and pushes.

## Artwork

[Icon preview](../design/brand/icons/preview.png) · [Expo resources](../design/brand/icons/expo/) · [UI vectors](../design/brand/icons/ui/) · [Icon library](design-icons.md)

The selected originals and the runtime assets live under `design/brand/`. The dark iOS icon can also be used as the transparent splash artwork. Rebuild additional native and web sizes with `npm --prefix design run icons`. These release files go to the ignored `design/brand/dist/` directory. On macOS run `iconutil -c icns design/brand/dist/desktop/LibreMiles.iconset` to add the Mac package. Open `design/brand/dist/index.html` to browse the release. When changing the brand, copy the updated runtime assets into their corresponding paths under `design/brand/icons/` and confirm the change in Stitch.

The [aerial photograph](../design/wing.jpg) was generated for LibreMiles. The [Google mark](../design/providers/google.png) comes from [Google Identity](https://developers.google.com/identity/images/g-logo.png).

Provider icons in [providers](../design/providers/) are snapshots of website favicons retrieved through Google’s favicon service. The marks belong to their respective providers. They identify the provider, including when a rewards program shares its parent company’s mark.

| Icon | Source domain |
| --- | --- |
| Air India | www.airindia.com |
| IndiGo | www.goindigo.in |
| Marriott | www.marriott.com |
| Singapore Airlines | www.singaporeair.com |
| Accor | all.accor.com |
| Emirates | www.emirates.com |
| Qatar Airways | www.qatarairways.com |
| Virgin Atlantic | www.virginatlantic.com |
| British Airways | www.britishairways.com |
| Cathay Pacific | www.cathaypacific.com |
| United | www.united.com |
| Flying Blue | www.flyingblue.com |
| Aeroplan | www.aircanada.com |
| Etihad | www.etihad.com |
| Turkish Airlines | www.turkishairlines.com |
| Vietnam Airlines | www.vietnamairlines.com |
| IHG | www.ihg.com |
| Hilton | www.hilton.com |
| ITC Hotels | www.itchotels.com |
| Wyndham | www.wyndhamhotels.com |
| Radisson | www.radissonhotels.com |

Map outlines use [Natural Earth](https://www.naturalearthdata.com/). The HTML exports using Lucide icons include the icon license.
