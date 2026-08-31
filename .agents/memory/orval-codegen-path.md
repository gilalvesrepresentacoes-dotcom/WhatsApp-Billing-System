---
name: Orval codegen input path
description: The current Orval setup may fail to resolve the OpenAPI input before regenerating outputs.
---

The workspace's Orval v8 setup can fail while resolving the relative `./openapi.yaml` input from the package script, even when the file exists. It may clean generated directories before reporting the failure.

**Why:** Regenerating after an API contract change can otherwise leave tracked client and Zod artifacts deleted.

**How to apply:** Check the generated directories and restore them if codegen fails; investigate the Orval config/path resolution separately rather than treating this as an application-code failure.