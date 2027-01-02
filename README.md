# LibreMiles

A mobile rewards wallet for tracking miles, points and upcoming expiries across loyalty programs. Free and open-source. LibreMiles never stores your loyalty account credentials.

[Developer handbook](https://docs.libremiles.com/) · [Docs source](docs/README.md) · [Design gallery](design/review.html) · [Security](SECURITY.md)

![LibreMiles sign-in, wallet, accounts and notifications in light and dark mode](design/screenshots/overview.png)

## Start here

- [Contributing](CONTRIBUTING.md) · [Android beta build and install guide](docs/android-release.md) (pre-release; no download announcement)
- [Privacy and account deletion](https://docs.libremiles.com/privacy/#permanently-deleting-your-libremiles-account) · [Community help](https://discord.gg/juvyAdwPMd) · [Report a bug](https://github.com/LibreMiles/libremiles/issues/new?template=bug.yml)
- [Handbook index](docs/README.md)
- [Local testing](docs/local-testing.md)
- [Environment setup](docs/environment.md)
- [Architecture](docs/architecture.md)
- [Operations](docs/operations.md)
- [Design references](docs/design.md)
- [Website](docs/website.md)
- [Safari extension prototype](docs/safari-extension-prototype.md)

The Expo app lives in [`apps/mobile`](apps/mobile). Design prototypes use example data and require no credentials.

## GitHub automation

The [required check](docs/required-gate.md) routes relevant pull requests and merge-queue revisions to Mobile, Design, handbook, and database jobs. Database CI also runs on pushes to `main`. Android native smoke runs nightly, on demand, and on the exact release merge commit before tagging. It is not a pull-request check. Stable release publication can deploy Supabase. For the GitHub APK beta, the owner approves a manual exact-tag deployment before publication; publishing a prerelease does not deploy. See [Operations](docs/operations.md) and [Documentation site](docs/documentation-site.md).
