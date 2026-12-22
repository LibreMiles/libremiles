---
name: libremiles-source-inbox
description: Queue a public discovery URL in the private LibreMiles Feed Source inbox for verification. Use when an authorized submitter wants to share a candidate link without writing a draft.
---

# Queue a LibreMiles source link

1. Confirm the approved target environment and the public HTTPS discovery URL the submitter supplied. Do not visit the link. Keep private destinations, signed links, credentials, or links that require sign-in out of the inbox.
2. Use the dedicated source submitter identity configured as described in [the Feed workflow](../../../docs/feed-agent-drafts.md). Run the following from the repository root, passing the URL as one literal argument.

   `node .agents/skills/libremiles-source-inbox/scripts/submit-source.mjs '<discovery-url>'`

3. Report whether the source was queued or already present. Repeat the same URL if the receipt is lost. Editors can see status in **Profile → Feed editor → Source inbox**. Use the drafting skill only when explicitly asked to process the inbox with the separate worker identity.
