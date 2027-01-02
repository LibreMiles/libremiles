---
title: Android beta QA and release record
description: A blank evidence sheet for the first GitHub APK beta.
---

# Android beta QA and release record

Copy this record to the release gate issues. **Blank fields mean not verified.** Rehearsals, emulator smoke, a merged PR and a signed staging test do not prove a public APK works. Do not publish credentials, unmasked screens, backend backups or personal data.

| Record | Evidence to fill in |
| --- | --- |
| Candidate | Tag, exact tested merge SHA, release smoke run and guest/Wallet results |
| Signing | Owner confirmation of key custody and two usable backups; public cert fingerprint |
| Production / staging | Separate APK names and SHA-256s; expected hosts, package, version, version code, minimum SDK, tool versions |
| QA | Device model, Android/API and WebView versions, date, environment, result, issue links; no serials or account IDs |
| Operator | Staging run, approved exact-tag production run, health/alert evidence, production phone result, public install result |
| Release | Signed-out exact-tag URL, final notes and announcement links only after verification |

## Before production: staging phone and backend rehearsal

- [ ] Record both signed artifacts using the [build procedure](android-release.md). Use a clean, dedicated device/profile and the staging APK. Confirm supported install, fresh launch, guest demo, real Google sign-in and return to the app.
- [ ] Create, edit and remove named and custom manual Wallet accounts, with and without expiry. Relaunch and restore. Rehearse an **in-place upgrade** over a lower-version staging candidate with the same signer, without losing the test Wallet; if this first release has no older compatible build, record that limitation.
- [ ] For each partner you will advertise, record authorized test access, device/WebView, sign-in, refresh, expiry or missing-data handling, wrong membership rejection and correct relink. Check unsupported WebView/manual fallback. A representative sample cannot justify a claim about all partners.
- [ ] Check large text and TalkBack, including consent, errors and the delete confirmation. With two approved synthetic owners, delete only the first via Profile → Danger Zone. Verify its account and Wallet are gone, the other owner's Wallet is unchanged, and signing up with the same Google email starts empty.
- [ ] Rehearse all pending migrations and Edge Functions on a disposable/staging backend. Check owner-isolated Wallet reads/writes, Feed access, account deletion, Cron and partner status. Record results and unresolved blockers before asking for production approval.

## Exact-tag production deploy and private phone test

- [ ] Verify intended production project, current migration history, required Cron and approved OAuth/deep-link configuration. Confirm a usable backup/restore plan, owner, secure location, abort criteria and fix-forward plan. No backup contents in GitHub. A migration dry run lists pending work; it does not prove migrations will execute successfully.
- [ ] With the pinned CLI and explicit target, run the [deploy workflow's](../.github/workflows/deploy-supabase.yml) read-only partner preflight, inspect migration list, and preview with `supabase db push --remote="$SUPABASE_PROJECT_ID" --dry-run`. **Stop on unexpected target, history, preflight, backup state, or staging failure.**
- [ ] With owner approval, select the **release tag**, not main, for the manual Deploy Supabase run while the release is a draft. Confirm the run's checked-out SHA matches the tested SHA. Record migration versions, deployed functions, Auth health and one privacy-safe test alert delivered to the intended channel. If a write partly succeeds, hold publication and use the reviewed fix-forward/restore plan, not a blind rerun.
- [ ] On an isolated physical phone/profile, compare the downloaded draft production APK to the locally recorded production digest and signer. Install **those exact bytes**, verify real Google sign-in/return, fresh Wallet, and a basic save/relaunch with approved test data. Record only sanitized observations. Do not rebuild to pass this check.

- [ ] **Before publishing**, verify the release-notes [privacy and deletion instructions](privacy.md#permanently-deleting-your-libremiles-account), the in-app deletion route, community help, bug form and private security contact as a new tester. Hold publication for a broken or misleading support link.

## Public verification, then announcements

- [ ] Publish the checked draft as a **GitHub prerelease**. Prerelease publication intentionally skips automatic Supabase deploy. Download the APK and sidecar while signed out, recheck independent hash and signer, then install and complete onboarding/basic Wallet on a physical Android phone. If either check fails, hold announcements and investigate; never swap the APK silently.
- [ ] Only then switch website/docs/repo download copy and invite the first 20 testers through approved channels. Link the **exact release tag**. Do not claim Play, iOS, F-Droid, background sync or untested live integrations.

### Draft release notes (fill before publishing)

> LibreMiles Android beta v[version] is for testing guest mode, manual Wallet and single-account sync with the partners listed below. Android [minimum verified OS / API] or newer; tested on [devices, OS and WebView]. Verified live partners: [list only passing partners]. Known limitations: [list untested features, devices and partners].
>
> Download: [exact GitHub prerelease URL]. APK: [filename]. SHA-256: [production APK digest]. Signing certificate SHA-256: [public fingerprint]. Follow the [install and verification instructions](android-release.md#installing-a-published-beta).
>
> [Report a bug](https://github.com/LibreMiles/libremiles/issues/new?template=bug.yml) with version, Android/WebView, steps and expected vs actual result. Mask screenshots. Never send passwords, OTPs, membership numbers, tokens or Wallet balances. [Ask for help](https://discord.gg/juvyAdwPMd) or [report security issues privately](../SECURITY.md).

Replace relative handbook links with public URLs when copying notes to a release. Leave prelaunch copy in place until the signed-out public install succeeds.
