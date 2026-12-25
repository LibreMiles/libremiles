---
title: LIP-4 · Interaction polish
description: Compare the original LibreMiles Feed with a smoother transition that leaves its design unchanged.
---

# LIP-4 · Interaction polish

**Only the reader Feed sheet transition changed.** If you’re comparing the fully open or closed screenshots, they’re supposed to look the same. This is a motion change, not a redesign or a change to what the handle does.

## What I actually changed

| Interaction | Before | After |
| --- | --- | --- |
| Tap the Feed handle or open search | A spring could overshoot the resting position and bounce back. | The sheet settles at the same position without crossing it. |
| Reverse direction while the sheet is moving | A new spring replaced the first one. | The current animation stops explicitly, and the next one starts from the sheet’s current position. |
| Use Reduce Motion | The sheet still animated. | Tapping or opening search moves the sheet straight to its destination. Turning Reduce Motion on mid-transition also finishes the move immediately. |
| Release a drag on native | The spring did not use the drag’s release speed. | The spring carries a bounded amount of momentum toward the chosen stop. The drag thresholds and resting positions are unchanged. This last behavior is covered by unit tests, not native touch testing. |

## Start here: compare a frame while it’s moving

**With Reduce Motion enabled, 80 ms after tapping the handle:** on the left, the old sheet is still moving. On the right, the polished sheet is already fully raised. Look at the **top edge and handle**, not the story cards.

| Before · still moving at 80 ms | After · already at the raised stop at 80 ms |
| --- | --- |
| ![Before at 80 ms with Reduce Motion enabled: the Feed sheet is partway up the screen](./images/feed-motion/before-reduced-80ms.png) | ![After at 80 ms with Reduce Motion enabled: the Feed sheet is already at its final raised position](./images/feed-motion/after-reduced-80ms.png) |

**With motion enabled, the change is subtle.** In this browser capture, both versions move the sheet from **374 px to 105 px** from the top of the viewport. The old spring goes about **4 px past** the target before bouncing back. The new spring approaches the target without crossing it. The chart shows the measured position over time, not frame rate.

![Measured sheet position over time: the original overshoots the 105 px target by about 4 px; the polished version approaches without crossing it](./images/feed-motion/normal-motion.svg)

| Before · motion enabled, 320 ms | After · motion enabled, 320 ms |
| --- | --- |
| ![Before at 320 ms: the sheet has moved just past its raised stopping position](./images/feed-motion/before-light-320ms.png) | ![After at 320 ms: the sheet approaches the same raised position without going past it](./images/feed-motion/after-light-320ms.png) |

## What did not change

The handle, both resting positions, hero, story order, search and filters, tabs, and layouts are unchanged. No changes were made to Wallet, Expiries, Accounts, Profile, or partner sync.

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

## Verification and scope

The browser check also reversed the transition before it finished, enabled Reduce Motion mid-transition, and confirmed search still raises the sheet and shows the no-results state. The mobile unit tests cover the original flick and drag thresholds plus momentum direction and bounds. iOS and Android JavaScript bundles exported successfully, but these captures do **not** demonstrate native touch, scroll performance, or screen-reader behavior.

Capture runner: `design/feed-motion/capture.mjs`.
