---
name: TAPOUT demo email behavior
description: User-selected scope for checkout-link emails in the university demo.
---

TAPOUT is a university project. Keep payment-link emails simulated in the app; do not claim an email was sent or send real customer emails. The payment link remains in Stripe test mode.

**Why:** The user selected simulated delivery and described the payment link as fake for a university project.

**How to apply:** For checkout-email changes, show the link in the receipt unless the user explicitly changes delivery to real email.
