---
status: accepted
---

# Prioritize Display Precision Over Coverage

Composer Intent Prediction deliberately prefers Abstention over low-confidence guesses, suppressing suggestions whenever workflow timing or next-step cues are weak. Optimizing for Display Precision instead of per-turn coverage avoids visual distraction and wasted external API calls, while raising the likelihood that any displayed Intent Suggestion is immediately usable with `Tab`.

## Consequences

- Some completed turns (such as open-ended Q&A, error-terminated turns, or ambiguous endings) will show no ghost text by design.
- Offline and local evaluation treat Abstention separately from errors and measure Display Precision alongside Coverage rather than a single accuracy number.

Amended by ADR-0006: when the model is uncertain it now returns a Fallback Suggestion; Abstention is limited to Pre-Gate states.
