---
status: accepted
---

# Move Turn Identity and Approval Gating From DOM to Native Store

Intent Prediction read paths read `turnId`, `pendingApproval`, `interrupted`, and recent `turns` from Antigravity's native React and Redux store via `adapter.predictionSnapshot(conversationId)` instead of scraping conversation DOM nodes. Virtualized message lists, inline activity translations, and unrelated composer toolbar buttons such as `permissions-selector-trigger` previously caused `turnId` drift and false-positive approval blocking. DOM checks are retained only as a backward-compatible fallback when native store state is unavailable, while DOM event handlers remain focused on overlay reconciliation, Enter submit grace, and IME composition recovery.

## Considered Options

- **Keep expanding DOM selector exclusions**: Easy per bug, but breaks whenever Antigravity changes virtual scrolling, markdown containers, or toolbar attributes.
- **Query the sidecar for every focus and state poll**: Adds IPC round trips on every sync tick and does not reflect unsaved in-memory store wait states immediately.
