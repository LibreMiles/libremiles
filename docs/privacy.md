---
title: Privacy policy
---

# LibreMiles privacy policy

This page explains what the LibreMiles app sends to its backend. LibreMiles does not ask for, collect, or store your loyalty program password or verification codes. Enter them only on the program's own site.

## Sign-in and Wallet

Guest mode uses example data. If you sign in, our authentication provider manages your app account and the profile information supplied through sign-in. Your device stores your Wallet. If you use cloud Wallet sync, a private copy of the supported Wallet records, such as program, balance, tier, history, and expiry, is associated with your LibreMiles account. See [Wallet and partner sync](wallet-sync.md) for what is and is not included.

## Permanently deleting your LibreMiles account

In app versions that offer account deletion, open **Profile → Danger Zone**. Review what deletion means and confirm separately. LibreMiles may ask you to sign in again to verify the account before it can be deleted.

- **Deleted:** your LibreMiles sign-in account and its active cloud Wallet, including saved loyalty account records, balances, balance history, expiry dates, and Wallet preferences. Account-linked community votes and editorial permissions are removed.
- **On this device:** LibreMiles clears the deleted account’s local Wallet and saved partner sign-ins that can be cleared without signing out another account on this device. The app tells you if it retains shared partner sign-ins or if cleanup is incomplete. Other devices, including offline devices, do not receive an instant remote wipe.
- **Unaffected:** your Google account and accounts with airlines, hotels, banks, and other programs. Deletion does not spend points, cancel bookings, or change accounts outside LibreMiles.
- **Returning later:** signing up again creates a new LibreMiles account. The deleted cloud Wallet cannot be restored to that account.
- **What may remain:** anonymous community reports and shared editorial content remain; the app removes the deleted user’s link from editorial audit records. Managed security/audit logs and backups may retain limited data under their retention schedules; this action does not instantly erase those copies.

If the app cannot confirm deletion, it will tell you rather than showing a success message. For help, use the contact instructions below.

## Optional community sync reports

**Community sync reports are off until you enable them.** Open **Profile → Wallet privacy** to change your choice for this account on this device. Your choice does not affect personal Wallet or partner sync. Turning reports off stops future submissions from this device; it does not withdraw reports already submitted. If you use more than one device, manage the setting on each one.

When enabled, a signed-in partner sync can report the program, success or failure, an allowlisted error code and sync step, and the app version. The backend records when it received the report. Report rows contain no raw account ID, loyalty member ID, balance, email, device ID, page contents, or password. These rows are kept for up to 90 days, then cleaned up by a scheduled job.

To avoid counting one account many times, a separate private **pseudonymous** vote stores the most recent outcome for each reporting account and program. It can be associated with the same account and program during the 24-hour voting window. Votes stop counting after 24 hours and expired rows are removed by scheduled cleanup. Public views show aggregate community status, not private votes or individual reports. Each reported window requires at least five distinct accounts; public event and last-success times are rounded down to the UTC hour. Community status concerns sync attempts, not the availability of the partner's website.

For details on implementation and retention, see [Partner sync status](partner-sync-status.md). For privacy or security questions, see the contact instructions in [SECURITY.md](../SECURITY.md).
