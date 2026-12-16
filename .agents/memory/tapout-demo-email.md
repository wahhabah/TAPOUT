---
name: TAPOUT demo email behavior
description: User-selected scope for checkout-link emails in the university demo.
---

TAPOUT is a university project. Checkout links open an internal demo page and leave the order unpaid (no Stripe calls for new orders), and TAPOUT emails the demo payment link via the connected Resend integration while also showing the link on the receipt.

**Why:** The user chose an in-app demo checkout (no real payments) and explicitly asked to send the demo payment link by email via Resend.

**How to apply:** Send the demo checkout link via Resend on checkout/retry, report actual delivery status accurately (including Resend test-mode recipient restrictions when no sending domain is verified), and always keep the link accessible on the receipt.
