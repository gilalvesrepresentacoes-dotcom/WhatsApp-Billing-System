---
name: InfinitePay checkout address synchronization
description: Keep hosted checkout address data aligned with the customer's current registered address.
---

## Rule
An InfinitePay checkout is a snapshot: it receives the customer address only when the link is created. Its documented address payload is `cep`, `street`, `neighborhood`, `number`, and `complement`, with CEP normalized to eight digits. Store a hash of that exact payload with the fatura and refresh an unpaid individual short-link checkout when the customer now has a non-empty address hash that differs from the stored value.

**Why:** Editing a customer's CEP or street cannot modify an already-created InfinitePay checkout, so a short link otherwise keeps opening a stale checkout without the newly registered address.

**How to apply:** Prefer the billing address only when it is complete and has a valid eight-digit CEP; otherwise fall back to the complete primary customer address. Require CEP, logradouro, bairro, and número whenever a CEP is supplied; block incomplete emission with a clear error rather than sending a partial address. Compute the hash from the exact `address` payload, not raw address data. New individual and grouped checkout emissions store it; an unpaid grouped short-link can reissue the whole group when its address hash is stale, never as an individual checkout.