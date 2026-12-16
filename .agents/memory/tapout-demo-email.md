---
name: TAPOUT demo email behavior
description: User-selected scope for checkout-link emails in the university demo.
---

TAPOUT is a university project. Keep payment-link emails simulated in the app; do not claim an email was sent or send real customer emails. Checkout links open an internal demo page and leave the order unpaid; do not use Stripe for new checkout links.

**Why:** The user selected simulated email delivery and an in-app demo checkout because this is a university project.

**How to apply:** Show demo links in the receipt, clearly state that no payment is processed, and never send real email unless the user explicitly changes delivery.
