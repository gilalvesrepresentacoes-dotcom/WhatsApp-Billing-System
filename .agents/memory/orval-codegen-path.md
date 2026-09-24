---
name: Orval codegen input path
description: Orval input errors may actually be malformed OpenAPI YAML and can remove generated files.
---

Orval v8 can report a generic input-resolution error when the OpenAPI YAML is malformed, and may clean generated directories before reporting the failure. An absolute input path does not fix a YAML syntax error.

**Why:** A malformed OpenAPI response block produced a vague loader error and deleted generated client and Zod artifacts before the parser problem was found.

**How to apply:** Parse/validate the YAML and inspect its reported location before changing path configuration; check and restore generated outputs if codegen fails.