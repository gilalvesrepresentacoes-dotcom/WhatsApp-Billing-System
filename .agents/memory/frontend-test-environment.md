---
name: Frontend test environment
description: Matcher availability in the CobraWhats component-test environment.
---

Component tests use Vitest with jsdom but do not load the Testing Library jest-dom matcher extension.

**Why:** Form matchers such as `toHaveValue` fail even when the rendered input is correct, which can obscure a real test result.

**How to apply:** Assert native element properties such as `HTMLInputElement.value` in focused tests, or add a deliberate shared matcher setup before adopting jest-dom matcher APIs.