---
name: InfinitePay checkout address synchronization
description: Keep hosted checkout address data aligned with the customer's current registered address.
---

## Rule
An InfinitePay checkout is a snapshot: it receives the customer address only when the link is created. Store a hash of the normalized address payload with the fatura and refresh an unpaid individual short-link checkout when the customer now has a non-empty address hash that differs from the stored value.

**Why:** Editing a customer's CEP or street cannot modify an already-created InfinitePay checkout, so a short link otherwise keeps opening a stale checkout without the newly registered address.

**How to apply:** Compute the hash from the exact `address` payload sent to InfinitePay. Do not use a raw address as the marker. New individual and grouped checkout emissions store it; public grouped redirects must preserve their existing group checkout rather than falling into the individual refresh path.