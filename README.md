# LibreMiles

A mobile rewards wallet for tracking miles, points and upcoming expiries across loyalty programs. Free and open-source. LibreMiles never stores your loyalty account credentials.

[Design gallery](design/review.html) · [Interactive wallet flows](design/wallet-flows.html) · [Stitch canvas](https://stitch.google.com/projects/4921499626189983600) · [Developer handbook](https://docs.libremiles.com/) · [Docs source](docs/README.md)

![LibreMiles sign-in, wallet, accounts and notifications in light and dark mode](design/screenshots/overview.png)

## Current phase

The Expo app lives in [apps/mobile](apps/mobile). Follow the [mobile setup guide](docs/mobile.md) to run it locally. The design prototypes use example data and require no credentials.

Open `design/review.html` locally to compare the 32 views in both themes. Use `design/wallet-flows.html` to try manual entry or recovery from an expired session. For a quick design check, run `python3 design/stitch_preview.py --check` from the repository root.

## Where to start

- [Documentation index](docs/README.md) lists the guides in this repository.
- [Local testing](docs/local-testing.md) covers the local Supabase stack, environment setup, and how to run the mobile app and its checks.
- [Architecture](docs/architecture.md) covers surfaces, the privacy model and data-flow rules.
- [Operations](docs/operations.md) covers infrastructure and how production deploys ship (release-triggered).
- [Mobile](docs/mobile.md) covers running the app, product decisions and integration notes.
- [Design guide](design/README.md) covers screen references, assets, rendering and verification.
- [Icon preview](design/brand/icons/preview.png) shows the approved wallet artwork and interface glyphs.

## GitHub automation

Pull requests and pushes to `main` run checks for the paths they change. You can also run workflows manually from **Actions**. Production Supabase changes deploy only on published releases — see [operations](docs/operations.md).

- [Mobile](.github/workflows/mobile.yml) checks changes to `apps/mobile/`, the Makefile or its workflow. It installs locked dependencies, checks Expo compatibility and TypeScript, runs unit tests and bundles iOS, Android and web. It does not sign or publish builds.
- [Developer handbook](.github/workflows/deploy-docs.yml) builds the docs on pull requests and publishes handbook changes through Cloudflare Pages. See [preview and deployment](docs/documentation-site.md).
- [Design](.github/workflows/design.yml) checks changes to `design/` or its workflow. It verifies the Stitch snapshots and runs the gallery and demo flows in Chromium.
- [Dependabot](.github/dependabot.yml) checks both npm lockfiles and GitHub Actions weekly. Review Expo and React updates together for SDK compatibility.

### Optional Supabase Auth check

Under **Settings → Secrets and variables → Actions**, add a repository secret named `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` with the project's `sb_publishable_…` key. Then add a repository variable named `EXPO_PUBLIC_SUPABASE_URL` with `https://<project-ref>.supabase.co`. Never supply a service role or secret API key.

Run **Actions → Supabase Auth health → Run workflow** to verify the setup. The [workflow](.github/workflows/supabase-health.yml) checks `/auth/v1/health` daily at 04:17 UTC while the URL variable is set. Remove the variable to skip scheduled checks. A successful response confirms Auth availability only. It does not exercise Google sign-in or guarantee database activity.
