---
title: LIP-4 · Interaction polish
description: Before and after evidence for Feed interaction, Wallet refresh, and larger text, with the original design preserved.
---

# LIP-4 · Interaction polish

**Same design, smoother interactions.** Standard-size layouts and navigation stay in place. The side-by-side comparisons below show the follow-up polish, then the original Feed motion comparison.

## Follow-up: Feed search, Wallet refresh, and larger text

These before/after pairs compare the existing motion-polished app at `7e5864f` with this follow-up. The iPhone captures are from a disposable iPhone 17 simulator (iOS 26.5) using the app’s bundled guest data. The Wallet refresh comparison uses the actual Expo web app with synthetic, loopback-only Auth and wallet responses; no account or live service was used.

### Feed search on iPhone

Tapping the search field in the lowered sheet could put the keyboard over the field. Typing the first letter then changed the sheet height. Now the search sheet starts rising with the iOS keyboard instead of waiting for the query to change its layout. Closing the keyboard lets the sheet expand below the list without resetting the query, snapping the sheet back, or scrolling to the top. In the iPhone capture, the first result stayed at exactly the same screen position when the keyboard closed.

| State | Before | After |
| --- | --- | --- |
| Directly tap the lowered search field | ![Before: the iPhone keyboard reaches the search field while the sheet stays low](./images/feed-motion/before-ios-direct-open.png) | ![After: the sheet rises and the entire search field is visible above the iPhone keyboard](./images/feed-motion/after-ios-direct-open.png) |
| With “a” entered, keyboard still open | ![Before: typing the query moves the lowered sheet after the keyboard has appeared](./images/feed-motion/before-ios-direct-results.png) | ![After: the first result is already in its keyboard-dismissed location](./images/feed-motion/after-ios-direct-results.png) |
| After entering “a” and dismissing the keyboard | ![Before: the filtered sheet remains at its shorter intermediate position](./images/feed-motion/before-ios-direct-dismissed.png) | ![After: five results and the same query remain in place as the keyboard disappears](./images/feed-motion/after-ios-direct-dismissed.png) |

### Wallet refresh without reordering

The app already kept the last known balance on slow or failed requests. The issue was that a successful cloud refresh could move the rows into server ID order. Now existing rows keep their place and truly new rows append. A confirmed balance of zero is still displayed; it is not treated as a loading value. The same test delays the first restore, returns an error, retries through the existing foreground sync, and returns a successful result in reversed server order.

| State | Before | After |
| --- | --- | --- |
| While the response is pending | ![Before: HDFC and Axis retain their saved balances during the refresh](./images/feed-motion/before-wallet-in-flight.png) | ![After: the same saved balances remain visible during the refresh](./images/feed-motion/after-wallet-in-flight.png) |
| After the server returns Axis at zero | ![Before: Axis jumps above HDFC despite no requested sort](./images/feed-motion/before-wallet-settled.png) | ![After: Axis shows the confirmed zero and stays below HDFC](./images/feed-motion/after-wallet-settled.png) |

### Larger text

At the iPhone’s largest Dynamic Type setting, the existing balance has room to wrap at digit groups, expiry date badges grow rather than clipping their values, and the Feed title and Filter control no longer compete for a narrow row. At large sizes, the Wallet overview can scroll so its chart and stats stay reachable above the existing Wallet sheet. The rest of the mobile shell was not redesigned.

| State | Before | After |
| --- | --- | --- |
| Wallet overview | ![Before: the large Wallet balance and its surrounding stat columns compete for width](./images/feed-motion/before-ios-wallet-text.png) | ![After: the same main balance has room and the supporting information wraps below](./images/feed-motion/after-ios-wallet-text.png) |
| Wallet chart and stats | ![Before: Wallet stats extend past the edge and cannot be read in the overview](./images/feed-motion/before-ios-wallet-text.png) | ![After scrolling the enlarged Wallet overview: the chart and all three stat groups are readable](./images/feed-motion/after-ios-wallet-stats.png) |
| Expiry date and countdown | ![Before: the fixed date label is cramped at the largest text setting](./images/feed-motion/before-ios-expiry-row.png) | ![After: the date badge and countdown have space without losing text or changing the recorded date](./images/feed-motion/after-ios-expiry-row.png) |
| Feed filters | ![Before: the Feed title splits mid-word beside Filter at the largest text setting](./images/feed-motion/before-ios-feed-text.png) | ![After: the same title and Filter control wrap without splitting the words](./images/feed-motion/after-ios-feed-text.png) |

**Known unchanged limitation:** at the maximum iOS text size, the shared Wallet header still truncates “LibreMiles” and crowds the notification badge. The before and after screenshots show this existing behavior; this change does not alter the shared header or tab bar.

The iOS smoke and browser fixture verify these specific states. They are not a physical-device, Android runtime, VoiceOver, or app-wide typography sign-off. To reproduce, see `design/feed-motion/README.md`.

## First pass: Feed sheet motion

The original motion pass kept both resting positions and the original Feed design. The comparisons in this section are from that first pass only.

### Transition changes

| Interaction | Before | After |
| --- | --- | --- |
| Tap the Feed handle or open search | A spring could overshoot the resting position and bounce back. | The sheet settles at the same position without crossing it. |
| Reverse direction while the sheet is moving | A new spring replaced the first one. | The current animation stops explicitly, and the next one starts from the sheet’s current position. |
| Use Reduce Motion | The sheet still animated. | Tapping or opening search moves the sheet straight to its destination. Turning Reduce Motion on mid-transition also finishes the move immediately. |
| Release a drag on native | The spring did not use the drag’s release speed. | The spring carries a bounded amount of momentum toward the chosen stop. The drag thresholds and resting positions are unchanged. This last behavior is covered by unit tests, not native touch testing. |

### Compare a frame while it’s moving

**With Reduce Motion enabled, 80 ms after tapping the handle:** on the left, the old sheet is still moving. On the right, the polished sheet is already fully raised. Look at the **top edge and handle**, not the story cards.

| Before · still moving at 80 ms | After · already at the raised stop at 80 ms |
| --- | --- |
| ![Before at 80 ms with Reduce Motion enabled: the Feed sheet is partway up the screen](./images/feed-motion/before-reduced-80ms.png) | ![After at 80 ms with Reduce Motion enabled: the Feed sheet is already at its final raised position](./images/feed-motion/after-reduced-80ms.png) |

**With motion enabled, the change is subtle.** In this browser capture, both versions move the sheet from **374 px to 105 px** from the top of the viewport. The old spring goes about **4 px past** the target before bouncing back. The new spring approaches the target without crossing it. The chart shows the measured position over time, not frame rate.

![Measured sheet position over time: the original overshoots the 105 px target by about 4 px; the polished version approaches without crossing it](./images/feed-motion/normal-motion.svg)

| Before · motion enabled, 320 ms | After · motion enabled, 320 ms |
| --- | --- |
| ![Before at 320 ms: the sheet has moved just past its raised stopping position](./images/feed-motion/before-light-320ms.png) | ![After at 320 ms: the sheet approaches the same raised position without going past it](./images/feed-motion/after-light-320ms.png) |

### Original resting screens

The first pass changed only the sheet motion. Neither resting position nor the Feed design changed.

<details>
<summary>View the unchanged resting screens in light and dark</summary>

These Expo web screenshots compare the original commit `586a8a6` and the local polish at the same 402 × 874 viewport with the same guest stories. They verify that the design stays the same; they’re not intended to show the movement.

| State | Before | After |
| --- | --- | --- |
| Light · lowered | ![Before: light Feed lowered with its lead story above the sheet](./images/feed-motion/before-light-lowered.png) | ![After: same light Feed lowered with its lead story above the sheet](./images/feed-motion/after-light-lowered.png) |
| Light · raised | ![Before: light Feed raised to show the full story list](./images/feed-motion/before-light-raised.png) | ![After: same light Feed raised to show the full story list](./images/feed-motion/after-light-raised.png) |
| Dark · lowered | ![Before: dark Feed lowered with its lead story above the sheet](./images/feed-motion/before-dark-lowered.png) | ![After: same dark Feed lowered with its lead story above the sheet](./images/feed-motion/after-dark-lowered.png) |
| Dark · raised | ![Before: dark Feed raised to show the full story list](./images/feed-motion/before-dark-raised.png) | ![After: same dark Feed raised to show the full story list](./images/feed-motion/after-dark-raised.png) |

</details>

### Original motion verification

The browser check also reversed the transition before it finished, enabled Reduce Motion mid-transition, and confirmed search still raises the sheet and shows the no-results state. The mobile unit tests cover the original flick and drag thresholds plus momentum direction and bounds. iOS and Android JavaScript bundles exported successfully, but these captures do **not** demonstrate native touch, scroll performance, or screen-reader behavior.

Capture runner: `design/feed-motion/capture.mjs`.
