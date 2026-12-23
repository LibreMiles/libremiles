---
name: libremiles-stitch-design
description: Create or refine LibreMiles screens in Stitch, organize its canvas, or sync approved Stitch references and native screenshots into design/. Use for design work, not for implementing app screens.
---

# Design in Stitch

1. Use the existing project linked from the [design guide](../../../design/README.md). Inspect the relevant entries in [screens.js](../../../design/screens.js) and their light/dark references. Identify the audience, entry point and necessary states. Keep reader, contributor and editor designs distinct. Check whether the task is to document the running app or propose a new UI.
2. **Current app:** Capture the actual flow using [iOS simulator validation](../libremiles-ios-simulator/SKILL.md). Use guest or synthetic data. Add the original full-screen PNGs as image references, not AI redraws. Label the lane **Current**, with platform, app revision and guest/test context. Keep editable concepts separate.
3. **New or revised concept:** Use the available Stitch connector, or the project's browser UI if needed. Keep the established brand and shared components; pair light/dark states, verify readable layouts, and organize the targeted frames with clear names and no overlaps. Make new concepts separately unless an in-place revision is requested. Don't delete, publish or change sharing settings as part of a design update.
4. **Repository sync:** Follow the design guide's separate workflows for editable HTML and native captures. Inspect the result on the actual canvas. Pair both themes under the same key, record real frame IDs and the appropriate asset filenames/hashes, and preserve local prototype interactions and other designs. Run `python3 design/stitch_preview.py --check` and, when the gallery or demo changed, `npm --prefix design test` after installing the design dependencies.

Report the Stitch lane or frames, repo paths and checks. Say explicitly if only one side was updated; the offline checker cannot establish that Stitch changed.
