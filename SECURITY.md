# Security Policy

LibreMiles is a free, open-source, privacy-first rewards wallet. Because it
handles loyalty balances and syncs with airline, hotel and bank programs,
security reports are taken seriously and are very welcome.

## Supported versions

LibreMiles is **pre-release** (coming soon to iOS and Android). There are no
supported release branches yet.

| Version | Supported |
| --- | --- |
| Latest `main` | ✅ |
| Anything older | ❌ |

Please test against the latest `main` before reporting, so we do not chase
issues that are already fixed.

## Reporting a vulnerability

**Please report privately — do not open a public issue, discussion or pull
request for a security vulnerability, and do not disclose it publicly before
a fix is available.**

Use GitHub's private vulnerability reporting for this repository:

1. Go to the repository's **Security** tab:
   https://github.com/LibreMiles/libremiles/security
2. Choose **Report a vulnerability** (private vulnerability reporting is
   enabled).
3. Submit the report there. This is the only supported contact channel for
   security reports — please do not email personal addresses.

### What to include

- A clear description of the issue and its impact.
- Steps to reproduce, ideally with a minimal proof of concept.
- Affected component (mobile app, browser extension, Supabase schema/config,
  website, or other) and version/commit if known.
- Any suggested fix, if you have one.
- Whether the issue is already known or disclosed anywhere else.

Please use **synthetic data only** in reports. Never include real credentials,
OTPs, cookies, session exports, card numbers, membership numbers or other
people's personal data.

## Response expectations

LibreMiles is maintained by volunteers, so timelines are best-effort:

- **Acknowledgement:** within 7 days of your report.
- **Initial assessment:** within 14 days, including whether we can reproduce
  the issue and a rough severity.
- **Fix:** prioritised by severity; critical issues affecting user data or
  credentials are treated as urgent.
- **Disclosure:** coordinated with you. We will credit reporters in the
  advisory/release notes unless you prefer to stay anonymous.

If you do not hear back within the acknowledgement window, please add a
comment to your private report to nudge us.

## Scope

In scope:

- The mobile app (`apps/mobile`).
- The browser extension and its sync/parser code.
- Supabase schema, migrations, row-level security policies and configuration
  in this repository.
- The project website (`apps/website`).

Out of scope:

- Vulnerabilities in third-party services themselves (airlines, hotels,
  banks, Supabase, GitHub, app stores) — please report those to the
  respective provider.
- Issues requiring a compromised device, rooted/jailbroken OS, or physical
  access to an unlocked device.
- Social engineering, phishing, spam, or denial-of-service against project
  infrastructure.
- Reports based solely on automated scanner output without a demonstrated
  impact.

By design, LibreMiles never asks for or stores program/bank passwords, OTPs,
cookies, card numbers, PINs or CVVs, and never parses your inbox. If you
find a path where the app does any of these, or leaks balances, membership
identifiers or tokens, that is exactly the kind of report we want.

## Safe harbour

We will not pursue or support legal action against anyone who, in good faith:

- Reports a vulnerability privately through the channel above and gives us a
  reasonable time to fix it before any public disclosure.
- Only accesses data that is their own, or synthetic/test data, and stops as
  soon as they have demonstrated the issue.
- Does not degrade, disrupt or deny service to other users, and does not
  modify or delete other people's data.

Good-faith security research that follows this policy is authorised, and we
will work with you to understand and resolve the issue quickly.

Privacy and data-boundary notes for contributors live in the [handbook architecture](docs/architecture.md) and [Wallet sync](docs/wallet-sync.md) pages.

Thank you for helping keep LibreMiles and its users safe. ✈️
