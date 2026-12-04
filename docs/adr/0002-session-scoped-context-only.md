---
status: accepted
---

# Restrict Prediction Context to Session-Scoped Records

The Session Brief is built exclusively from the active conversation's local records (transcript history, task progress, and turn outcome) rather than invoking external workspace probes such as `git status` or `git log`. This avoids subprocess latency jitter across large repositories and WSL2/SSH setups, preserves a strict privacy boundary so unmentioned repository paths are never sent to external AI providers, and keeps the change aligned with upstream acceptance standards.

## Considered Options

- **Session records plus read-only `git status --short`**: Would detect manual edits made outside the chat, but adds subprocess overhead, platform/SSH edge cases, and extra metadata exposure outside the conversation scope.

## Consequences

- Edits performed manually outside Antigravity without being mentioned in chat are invisible to Intent Prediction.
- Because the Session Brief is structured by signal source, an opt-in workspace probe can still be added later without redesigning the predictor.
