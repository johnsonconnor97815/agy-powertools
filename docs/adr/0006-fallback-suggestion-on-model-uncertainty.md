---
status: accepted
---

# Return a Fallback Suggestion Instead of Model-Level NONE Abstention

When Pre-Gate allows a prediction request, the model should no longer emit `NONE` on open-ended or uncertain endings; instead it outputs a safe Fallback Suggestion grounded in the latest assistant reply (such as verifying the result, checking remaining issues, or continuing the stated next step). Local Abstention is reserved strictly for Pre-Gate states (`pending-approval`, `interrupted-turn`, `soft-backoff`, and `standalone-qa`). In live desktop usage, seeing a brief loading indicator followed by an empty composer on open-ended replies proved jarring compared to offering an editable Fallback Suggestion, while `parsePredictedIntent` retains `NONE` filtering as a defensive guard.

## Considered Options

- **Keep model-level `NONE` abstention**: Maximizes precision among shown suggestions, but leaves the composer unexpectedly blank right after loading phrases appear on open-ended replies.
- **Hardcode local fallback phrases per language**: Guarantees non-empty output, but requires maintaining 13 locale packs and produces generic prompts ungrounded in the conversation.
- **Trigger a second model call after `NONE`**: Preserves a strict first pass, but doubles latency and token cost on open-ended turns.
