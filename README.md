# LibreMiles

A mobile rewards wallet for tracking miles, points and upcoming expiries across loyalty programs.

[Design gallery](design/review.html) · [Interactive wallet flows](design/wallet-flows.html) · [Stitch canvas](https://stitch.google.com/projects/4921499626189983600) · [Implementation handoff](docs/mobile.md)

![LibreMiles sign-in, wallet, accounts and notifications in light and dark mode](design/screenshots/overview.png)

## Current phase

This checkout contains the designs and browser prototypes. The Expo application is the next phase. Sign-in, balances, offers, notifications and provider updates use examples. No account credentials are needed.

Open `design/review.html` locally to compare the 32 views in both themes. Use `design/wallet-flows.html` to try manual entry or recovery from an expired session. For a quick design check, run `python3 design/stitch_preview.py --check` from the repository root.

## Where to start

- [Mobile plan](docs/mobile.md) outlines the first end-to-end flow, product decisions and integration questions.
- [Design guide](design/README.md) covers screen references, assets, rendering and verification.
- [Icon preview](design/brand/icons/preview.png) shows the approved wallet artwork and interface glyphs.

The app and design references will live in this repository. No separate design checkout is needed.
