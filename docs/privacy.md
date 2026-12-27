---
title: Privacy policy
---

# LibreMiles privacy policy

This page explains what the LibreMiles app sends to its backend. LibreMiles does not ask for, collect, or store your loyalty program password or verification codes. Enter them only on the program's own site.

## Sign-in and Wallet

Guest mode uses example data. If you sign in, our authentication provider manages your app account and the profile information supplied through sign-in. Your device stores your Wallet. If you use cloud Wallet sync, a private copy of the supported Wallet records, such as program, balance, tier, history, and expiry, is associated with your LibreMiles account. See [Wallet and partner sync](wallet-sync.md) for what is and is not included.

## Old shared partner sign-ins on iOS

While signed in on a supported iOS app build, open **Profile → Privacy → Clear old shared partner sign-ins** and confirm. This signs out supported partners in LibreMiles’ old shared in-app browser on that device. It can also sign out other people who use the same installation. It does not change your Wallet, LibreMiles account, loyalty memberships or points, Safari, or other devices. This is a separate action from deleting a LibreMiles account.

## Permanently deleting your LibreMiles account

In app versions that offer account deletion, open **Profile → Danger Zone**. Review what deletion means and confirm separately. If your last sign-in is too old, LibreMiles asks you to sign in again with the same account, then asks you to confirm deletion again. Google may let you choose an account without entering a password.

- **Deleted:** your LibreMiles sign-in account and its active cloud Wallet, including saved loyalty account records, balances, balance history, expiry dates, and Wallet preferences. Account-linked community votes and editorial permissions are removed.
- **On this device:** LibreMiles clears the deleted account’s local Wallet. In iOS builds with private partner sign-ins (iOS 17+), the app also removes this LibreMiles user’s partner website sessions, even if sign-in was never finished. Removal is retried if WebKit is busy. Older shared sign-ins are never imported and are not removed automatically. On other platforms, partner sign-ins on this device may remain; to end them, sign out on the provider’s own page. Other devices, including offline devices, do not receive an instant remote wipe.
- **Unaffected:** your Google account and accounts with airlines, hotels, banks, and other programs. Deletion does not spend points, cancel bookings, or change accounts outside LibreMiles.
- **Returning later:** signing up again creates a new LibreMiles account. The deleted cloud Wallet cannot be restored to that account.
- **What may remain:** published Feed stories remain public. Unpublished drafts and submissions may remain in the private editorial queue, visible to authorized editors. Deletion does not publish a draft or remove the shared contribution; it removes your editorial permissions and your account link from audit events. Anonymous community reports may also remain. Managed security/audit logs and backups may retain limited data under their retention schedules; this action does not instantly erase those copies.

If the connection drops during deletion, choose **Check deletion status**. It checks the original account without submitting another deletion. The device saves a temporary, read-only receipt before sending the request. The receipt cannot sign in or delete an account; it expires after 30 days and may stop working sooner if the service’s credentials are rotated. A sign-in error is not proof of deletion.

If deletion still cannot be verified, the app does not automatically clear the saved wallet. When signed out with a single pending request, you can separately confirm removal of that wallet **from this device only**. Unsynced changes will be lost. This choice does not delete the cloud account or immediately change partner sign-ins. The temporary read-only receipt is kept to check again and finish the confirmed account’s device cleanup if deletion is later verified. For help verifying a cloud deletion, use the contact instructions below.

## Optional community sync reports

**Community sync reports are off until you enable them.** Open **Profile → Wallet privacy** to change your choice for this account on this device. Your choice does not affect personal Wallet or partner sync. Turning reports off stops future submissions from this device; it does not withdraw reports already submitted. If you use more than one device, manage the setting on each one.

When enabled, a signed-in partner sync can report the program, success or failure, an allowlisted error code and sync step, and the app version. The backend records when it received the report. Report rows contain no raw account ID, loyalty member ID, balance, email, device ID, page contents, or password. These rows are kept for up to 90 days, then cleaned up by a scheduled job.

To avoid counting one account many times, a separate private **pseudonymous** vote stores the most recent outcome for each reporting account and program. It can be associated with the same account and program during the 24-hour voting window. Votes stop counting after 24 hours and expired rows are removed by scheduled cleanup. Public views show aggregate community status, not private votes or individual reports. Each reported window requires at least five distinct accounts; public event and last-success times are rounded down to the UTC hour. Community status concerns sync attempts, not the availability of the partner's website.

For details on implementation and retention, see [Partner sync status](partner-sync-status.md). For privacy or security questions, see the contact instructions in [SECURITY.md](../SECURITY.md).
