---
name: Grouped InfinitePay Link
description: Architecture decisions for the "Link Agrupado InfinitePay" feature — multi-fatura single payment link for same-client bulk selection.
---

## Rule
NSU format for grouped links: `grupo-{id1}_{id2}_..._{idN}-{timestamp}`. All faturas in the group store the same `infinitepay_link`, `infinitepay_order_nsu`, and their own `/api/infinitepay/pay/:id` short-link as `link_pagamento`.

**Why:** A single InfinitePay checkout link covers all selected faturas. The short link points at one member only as an identifier; treating it as an individual payment would discard the other selected titles.

## How to apply
- Both webhook and public short-link handlers must detect `orderNsu.startsWith("grupo-")`: the webhook parses IDs from the segment before the last `-` to bulk-update non-paid faturas, and the short-link handler redirects directly to the stored grouped checkout before any individual recalculation/cache logic.
- Button "Link Agrupado" is only shown when: InfinitePay configured AND ≥2 faturas selected AND all selected share the same `clienteId`.
- Template key `templateCobrancaAgrupada` in configuracoes; variables: `{nome}`, `{primeiroNome}`, `{empresa}`, `{lista_faturas}`, `{total}`, `{link}`, `{quantidade}`.
- If no custom template is set, falls back to `gerarMensagemCobrancaAgrupada()` default.
